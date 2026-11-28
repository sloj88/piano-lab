import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assetCatalog } from '../js/session-catalog.js';
import { musicLibrary } from '../js/music-library.js';
import { decodeCountWav } from '../scripts/generate-audio.js';

// Read the RIFF directory independently of the generator, including voice sources
// that carry filler before PCM. DataView keeps sample decoding explicit.
function readPcm(url) {
  const wav = readFileSync(url);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  const chunks = new Map();
  let remainder = wav.subarray(12);
  while (remainder.length >= 8) {
    const size = remainder.readUInt32LE(4);
    chunks.set(remainder.toString('ascii', 0, 4), remainder.subarray(8, 8 + size));
    remainder = remainder.subarray(8 + size + (size % 2));
  }
  const format = chunks.get('fmt ');
  const pcm = chunks.get('data');
  assert.ok(format && pcm, url.href);
  assert.equal(format.readUInt16LE(0), 1, 'PCM format');
  assert.equal(format.readUInt16LE(2), 1, 'mono');
  assert.equal(format.readUInt32LE(4), 16_000, 'sample rate');
  assert.equal(format.readUInt16LE(14), 16, 'bit depth');
  const data = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  return Int16Array.from({ length: data.byteLength / 2 }, (_, index) => data.getInt16(index * 2, true));
}

const readAsset = (id) => readPcm(new URL(`../${assetCatalog[id].src}`, import.meta.url));
const voice = [1, 2, 3, 4].map((count) => readPcm(new URL(`../scripts/audio-voice/count-${count}.wav`, import.meta.url)));
const frame = (seconds) => Math.round(seconds * 16_000);
const peak = (samples) => samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);

function assertCount(samples, offset, number, gain, message) {
  const source = voice[number - 1];
  const actual = samples.subarray(offset, offset + source.length);
  assert.equal(actual.length, source.length, message);
  assert.ok(peak(actual) > 1_000, `${message}: spoken count ${number} is silent or too quiet`);
  const residual = actual.reduce((max, sample, index) => Math.max(max, Math.abs(sample - source[index] * gain)), 0);
  assert.ok(residual <= 2, `${message}: count ${number} does not match the source at the expected frame`);
}

test('all count-bearing WAVs start with the correct audible sequence for their meter', () => {
  const chapterTwo = Object.values(musicLibrary).filter((example) => example.id.startsWith('C02-') && example.audioRef);
  const fixtures = [
    ...['a', 'b', 'c', 'd'].flatMap((id) => [[`r002-${id}-pattern`, 60], [`r002-${id}-counted`, 60]]),
    ['n001-a-shape', 60], ['p01-practice', 56], ['p01-musical', 64],
    ['e002-a', 60], ['e002-b', 60], ['e002-c', 60],
    ['p02-practice', 52], ['p02-musical', 60], ['d001-soft-strong', 56],
    ['m001-even', 60], ['m001-shaped', 60], ['c001-question-answer', 60],
    ['p03-rhythm-count', 52], ['p03-sections', 52], ['p03-performance', 62],
    ...chapterTwo.map(({ audioRef, tempo, meter }) => [audioRef, tempo.model, meter.beats])
  ];
  const listeningPairs = new Set(Object.values(musicLibrary).filter(({ kind }) => kind === 'listening-set')
    .flatMap(({ pairs }) => pairs.map(({ audioRef }) => audioRef)));
  assert.deepEqual(fixtures.map(([id]) => id).sort(),
    Object.values(assetCatalog).filter(({ type, id }) => type === 'audio' && !listeningPairs.has(id)).map(({ id }) => id).sort());
  for (const [id, bpm, countIn = 4] of fixtures) {
    const samples = readAsset(id);
    const beat = 60 / bpm;
    let afterPreviousCount = 0;
    for (let index = 0; index < countIn; index += 1) {
      const offset = frame(index * beat + 0.04);
      assert.equal(peak(samples.subarray(afterPreviousCount, offset)), 0, `${id}: silence between counts`);
      assertCount(samples, offset, index + 1, 0.72, id);
      afterPreviousCount = offset + voice[index].length;
    }
    const firstNote = frame(countIn * beat);
    assert.equal(peak(samples.subarray(afterPreviousCount, firstNote)), 0, `${id}: music must wait for the count-in`);
    assert.ok(peak(samples.subarray(firstNote, firstNote + frame(0.035))) > 1_000, `${id}: first musical onset`);
  }
  const sections = readAsset('p03-sections');
  const beat = 60 / 52;
  const firstSectionEnd = Math.ceil(20 * beat * 16_000);
  const secondCountIn = firstSectionEnd + frame(2 * beat);
  assert.equal(peak(sections.subarray(firstSectionEnd, secondCountIn)), 0, 'intentional inter-section silence');
  for (let index = 0; index < 4; index += 1) {
    assertCount(sections, secondCountIn + frame(index * beat + 0.04), index + 1, 0.72, 'p03-sections second section');
  }
  const secondSectionFirstNote = secondCountIn + frame(4 * beat);
  assert.ok(peak(sections.subarray(secondSectionFirstNote, secondSectionFirstNote + frame(0.035))) > 1_000,
    'second section starts on time after its count-in');
});

test('each counted echo adds speech during the music while preserving its shared count-in', () => {
  for (const suffix of ['a', 'b', 'c', 'd']) {
    const pattern = readAsset(`r002-${suffix}-pattern`);
    const counted = readAsset(`r002-${suffix}-counted`);
    assert.equal(counted.length, pattern.length);
    assert.deepEqual(counted.subarray(0, frame(4)), pattern.subarray(0, frame(4)));
    assert.notDeepEqual(counted, pattern, `echo ${suffix} recordings must differ`);
    const extra = Int16Array.from(counted, (sample, index) => sample - pattern[index]);
    let afterPreviousCount = frame(4);
    for (let i = 4; i < pattern.length / 16_000; i += 1) {
      const number = (i % 4) + 1;
      const offset = frame(i + 0.04);
      assert.equal(peak(extra.subarray(afterPreviousCount, offset)), 0);
      assertCount(extra, offset, number, 0.82, `echo ${suffix} beat ${i - 3}`);
      afterPreviousCount = offset + voice[number - 1].length;
    }
    assert.equal(peak(extra.subarray(afterPreviousCount)), 0);
  }
});

test('Across the Keys carries the matching spoken count through all eight measures', () => {
  const counted = readAsset('p03-rhythm-count');
  const beat = 60 / 52;
  for (let i = 0; i < 32; i += 1) {
    const source = voice[i % 4];
    const offset = frame((i + 4) * beat + 0.04);
    // A second difference suppresses the low piano-model frequencies while
    // retaining the speech fingerprint. Project the mixed signal onto it.
    let sourcePower = 0;
    let mixedPower = 0;
    let shared = 0;
    for (let j = 2; j < source.length; j += 1) {
      const speech = source[j] - 2 * source[j - 1] + source[j - 2];
      const mixed = counted[offset + j] - 2 * counted[offset + j - 1] + counted[offset + j - 2];
      sourcePower += speech * speech;
      mixedPower += mixed * mixed;
      shared += speech * mixed;
    }
    const similarity = shared / Math.sqrt(sourcePower * mixedPower);
    assert.ok(similarity > 0.9, `beat ${i + 1}: missing or incorrect spoken count (correlation ${similarity})`);
    assert.ok(Math.abs(shared / sourcePower - 0.82) < 0.03, `beat ${i + 1}: spoken level`);
  }
});

function chunk(id, content) {
  const header = Buffer.alloc(8);
  header.write(id);
  header.writeUInt32LE(content.length, 4);
  return Buffer.concat([header, content, Buffer.alloc(content.length % 2)]);
}

function wave(...chunks) {
  const header = Buffer.from('RIFF0000WAVE', 'ascii');
  const wav = Buffer.concat([header, ...chunks]);
  wav.writeUInt32LE(wav.length - 8, 4);
  return wav;
}

// Mono 16-bit PCM, 16 kHz, 32 kB/s, two-byte blocks.
const pcmFormat = Buffer.from('01000100803e0000007d000002001000', 'hex');
const pcmData = Buffer.from('008000000040ff7f', 'hex');

test('the count decoder reads both canonical PCM and PCM after padded unknown chunks', () => {
  const format = chunk('fmt ', pcmFormat);
  const data = chunk('data', pcmData);
  const cases = [
    wave(format, data),
    wave(chunk('JUNK', Buffer.from([8, 9, 10])), format, chunk('FLLR', Buffer.alloc(7)), data)
  ];
  for (const wav of cases) {
    assert.deepEqual([...decodeCountWav(wav)], [-1, 0, 0.5, 32767 / 32768]);
  }
});

test('the count decoder rejects malformed RIFF and unsupported sample formats with explicit errors', () => {
  const format = chunk('fmt ', pcmFormat);
  const data = chunk('data', pcmData);
  const missingPad = wave(format, data, chunk('JUNK', Buffer.from([1])).subarray(0, 9));
  const wrongWave = wave(format, data);
  wrongWave.write('AVI ', 8);
  const truncatedData = Buffer.from(data.subarray(0, -2));
  const cases = [
    [Buffer.from('RIFF'), /RIFF\/WAVE header/],
    [wrongWave, /RIFF\/WAVE header/],
    [wave(format, data).subarray(0, -1), /RIFF size/],
    [wave(format, Buffer.from('bad')), /truncated chunk header/],
    [wave(format, truncatedData), /truncated "data" chunk/],
    [missingPad, /missing padding/],
    [wave(format), /expected both/],
    [wave(data), /expected both/],
    [wave(format, data, data), /duplicate "data" chunk/],
    [wave(chunk('fmt ', pcmFormat.subarray(0, 15)), data), /malformed PCM format chunk/],
    [wave(format, chunk('data', Buffer.from([1]))), /incomplete PCM data/],
    [wave(format, chunk('data', Buffer.alloc(0))), /empty.*PCM data/]
  ];
  for (const [offset, value] of [[0, 3], [2, 2], [4, 44_100], [14, 8]]) {
    const unsupported = Buffer.from(pcmFormat);
    if (offset === 4) unsupported.writeUInt32LE(value, offset);
    else unsupported.writeUInt16LE(value, offset);
    cases.push([wave(chunk('fmt ', unsupported), data), /mono 16-bit PCM at 16000 Hz/]);
  }
  const wrongAlignment = Buffer.from(pcmFormat);
  wrongAlignment.writeUInt16LE(1, 12);
  cases.push([wave(chunk('fmt ', wrongAlignment), data), /incorrect PCM block alignment/]);
  for (const [wav, error] of cases) assert.throws(() => decodeCountWav(wav, 'test-count.wav'), error);
});

test('the faster P01 reference retains its tone level while the equal-tempo M001 comparison shapes it', () => {
  const noteLevel = (samples, seconds) => {
    const window = samples.subarray(frame(seconds + 0.10), frame(seconds + 0.23));
    return Math.sqrt(window.reduce((sum, sample) => sum + sample ** 2, 0) / window.length);
  };
  const practice = readAsset('p01-practice');
  const faster = readAsset('p01-musical');
  for (const beat of [4, 5, 6, 8, 9, 10, 12, 13, 14, 16, 18]) {
    const slowerLevel = noteLevel(practice, beat * 60 / 56);
    const fasterLevel = noteLevel(faster, beat * 60 / 64);
    assert.ok(slowerLevel > 500 && Math.abs(fasterLevel - slowerLevel) <= 1, `P01 beat ${beat}`);
  }

  const even = readAsset('m001-even');
  const shaped = readAsset('m001-shaped');
  const relativeLevel = (beat) => noteLevel(shaped, beat) / noteLevel(even, beat);
  assert.equal(even.length, shaped.length);
  assert.ok(relativeLevel(4) < 0.75, 'the shaped opening is softer');
  assert.ok(relativeLevel(8) > 1.15, 'the shaped destination is stronger at the same onset');
  assert.ok(relativeLevel(11) < relativeLevel(4), 'the shaped ending eases further');
});
