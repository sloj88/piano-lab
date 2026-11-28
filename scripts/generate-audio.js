import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { musicLibrary } from '../js/music-library.js';

export const SAMPLE_RATE = 16000;
const BEAT_SECONDS = 1;
const TONE_SECONDS = 0.78;

export function pitchFrequency(pitch) {
  const match = /^([A-G])(#|b)?([0-8])$/.exec(pitch);
  if (!match) throw new Error(`Invalid pitch: ${pitch}`);
  const semitones = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  const distanceFromA4 = semitones[match[1]] + accidental + (Number(match[3]) - 4) * 12;
  return 440 * (2 ** (distanceFromA4 / 12));
}

function addTone(samples, startSeconds, pitch, toneSeconds = TONE_SECONDS, gain = 0.36) {
  const start = Math.round(startSeconds * SAMPLE_RATE);
  const length = Math.round(toneSeconds * SAMPLE_RATE);
  const frequency = pitchFrequency(pitch);
  for (let index = 0; index < length; index += 1) {
    const time = index / SAMPLE_RATE;
    const attack = Math.min(1, time / 0.02);
    const release = Math.min(1, (toneSeconds - time) / 0.08);
    const envelope = Math.max(0, attack * release) * Math.exp(-1.4 * time);
    const fundamental = Math.sin(2 * Math.PI * frequency * time);
    const harmonic = 0.16 * Math.sin(2 * Math.PI * frequency * 2 * time);
    samples[start + index] += (fundamental + harmonic) * envelope * gain;
  }
}

export function decodeCountWav(wav, source = 'WAV buffer') {
  const invalid = (reason) => new Error(`Invalid count sample ${source}: ${reason}`);
  if (wav.length < 12 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw invalid('expected a RIFF/WAVE header');
  }
  const riffEnd = wav.readUInt32LE(4) + 8;
  if (riffEnd !== wav.length) throw invalid('RIFF size does not match the file length');

  const chunks = new Map();
  for (let offset = 12; offset < riffEnd;) {
    if (riffEnd - offset < 8) throw invalid('truncated chunk header');
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    offset = end + (size % 2);
    if (offset > riffEnd) throw invalid(`truncated "${id}" chunk or missing padding`);
    if (id !== 'fmt ' && id !== 'data') continue;
    if (chunks.has(id)) throw invalid(`duplicate "${id}" chunk`);
    chunks.set(id, wav.subarray(start, end));
  }

  const format = chunks.get('fmt ');
  const data = chunks.get('data');
  if (!format || !data) throw invalid('expected both "fmt " and "data" chunks');
  if (format.length !== 16 && (format.length < 18 || format.readUInt16LE(16) + 18 !== format.length)) {
    throw invalid('malformed PCM format chunk');
  }
  const bytesPerSample = 2;
  if (format.readUInt16LE(0) !== 1 || format.readUInt16LE(2) !== 1 ||
      format.readUInt32LE(4) !== SAMPLE_RATE || format.readUInt16LE(14) !== 16) {
    throw invalid(`expected mono 16-bit PCM at ${SAMPLE_RATE} Hz`);
  }
  if (format.readUInt16LE(12) !== bytesPerSample || format.readUInt32LE(8) !== SAMPLE_RATE * bytesPerSample) {
    throw invalid('incorrect PCM block alignment or byte rate');
  }
  if (data.length === 0 || data.length % bytesPerSample !== 0) throw invalid('empty or incomplete PCM data');
  const samples = new Float32Array(data.length / bytesPerSample);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = data.readInt16LE(index * bytesPerSample) / 32768;
  }
  return samples;
}

function mix(samples, source, startSeconds, gain = 0.72) {
  const start = Math.round(startSeconds * SAMPLE_RATE);
  for (let index = 0; index < source.length && start + index < samples.length; index += 1) samples[start + index] += source[index] * gain;
}

function synthesizeMetered(example, bpm, countSamples, spokenDuring = false, gains = []) {
  const beatSeconds = 60 / bpm;
  const countInBeats = example.meter.beats;
  const musicBeats = example.measures.length * example.meter.beats;
  const dynamic = example.kind === 'paired-score' ? null : example.measures[0].dynamic;
  const gain = dynamic === 'p' ? 0.23 : dynamic === 'f' ? 0.46 : 0.36;
  const samples = new Float32Array(Math.ceil((countInBeats + musicBeats) * beatSeconds * SAMPLE_RATE));
  for (let beat = 0; beat < countInBeats; beat += 1) mix(samples, countSamples[beat], beat * beatSeconds + 0.04);
  let noteIndex = 0;
  let carryingTie = false;
  example.measures.forEach((measure, measureIndex) => {
    const timedEvents = [];
    const addTimeline = (events) => {
      let onset = 0;
      for (const event of events) {
        if (event.kind === 'note') timedEvents.push({ event, onset });
        onset += event.beats;
      }
    };
    if (example.kind === 'paired-score') {
      addTimeline(measure.staves.treble.events);
      addTimeline(measure.staves.bass.events);
      timedEvents.sort((a, b) => a.onset - b.onset);
    } else addTimeline(measure.events);
    timedEvents.forEach(({ event, onset }) => {
      if (carryingTie) {
        carryingTie = false;
        return;
      }
      carryingTie = event.tieToNext === true;
      const startBeat = countInBeats + measureIndex * example.meter.beats + onset;
      const duration = (event.beats + (carryingTie ? 1 : 0)) * beatSeconds;
      const releaseGap = event.rhythm === 'eighth' ? 0.06 : 0.12;
      addTone(samples, startBeat * beatSeconds, event.pitch, Math.max(0.2, duration - releaseGap), gains[noteIndex] ?? gain);
      noteIndex += 1;
    });
  });
  if (spokenDuring) {
    for (let beat = 0; beat < musicBeats; beat += 1) mix(samples, countSamples[beat % countInBeats], (countInBeats + beat) * beatSeconds + 0.04, 0.82);
  }
  return samples;
}

function synthesizeDynamics(countSamples) {
  const bpm = 56;
  const beatSeconds = 60 / bpm;
  const totalBeats = 13;
  const samples = new Float32Array(Math.ceil(totalBeats * beatSeconds * SAMPLE_RATE));
  for (let beat = 0; beat < 4; beat += 1) mix(samples, countSamples[beat], beat * beatSeconds + 0.04);
  for (let beat = 0; beat < 4; beat += 1) addTone(samples, (4 + beat) * beatSeconds, 'C4', beatSeconds - 0.12, 0.19);
  for (let beat = 0; beat < 4; beat += 1) addTone(samples, (9 + beat) * beatSeconds, 'C4', beatSeconds - 0.12, 0.48);
  return samples;
}

function concatenateSamples(parts, silenceSeconds = 0) {
  const gap = Math.round(silenceSeconds * SAMPLE_RATE);
  const length = parts.reduce((sum, part) => sum + part.length, 0) + gap * Math.max(0, parts.length - 1);
  const samples = new Float32Array(length);
  let offset = 0;
  parts.forEach((part, index) => {
    samples.set(part, offset);
    offset += part.length + (index < parts.length - 1 ? gap : 0);
  });
  return samples;
}

function synthesizePitchEcho(pitches, bpm, countSamples) {
  const beatSeconds = 60 / bpm;
  const samples = new Float32Array(Math.ceil((4 + pitches.length) * beatSeconds * SAMPLE_RATE));
  for (let beat = 0; beat < 4; beat += 1) mix(samples, countSamples[beat], beat * beatSeconds + 0.04);
  pitches.forEach((pitch, index) => addTone(samples, (4 + index) * beatSeconds, pitch, Math.max(0.2, beatSeconds - 0.12)));
  return samples;
}

export function synthesizePair(pair) {
  const patternSeconds = pair.first.length * BEAT_SECONDS;
  const secondStart = patternSeconds + BEAT_SECONDS;
  const durationSeconds = secondStart + pair.second.length * BEAT_SECONDS;
  const samples = new Float32Array(Math.round(durationSeconds * SAMPLE_RATE));
  pair.first.forEach((pitch, index) => addTone(samples, index * BEAT_SECONDS, pitch));
  pair.second.forEach((pitch, index) => addTone(samples, secondStart + index * BEAT_SECONDS, pitch));
  return samples;
}

export function encodeWav(samples) {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * bytesPerSample, 28);
  buffer.writeUInt16LE(bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  samples.forEach((sample, index) => buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), 44 + index * bytesPerSample));
  return buffer;
}

export function generateListeningAudio(outputDirectory, voiceDirectory = resolve(dirname(fileURLToPath(import.meta.url)), 'audio-voice')) {
  const counts = [1, 2, 3, 4].map((number) => {
    const path = resolve(voiceDirectory, `count-${number}.wav`);
    return decodeCountWav(readFileSync(path), path);
  });
  mkdirSync(outputDirectory, { recursive: true });
  for (const pair of [...musicLibrary.E001.pairs, ...musicLibrary.E003.pairs]) {
    const filename = `${pair.audioRef}.wav`;
    writeFileSync(resolve(outputDirectory, filename), encodeWav(synthesizePair(pair)));
  }
  for (const suffix of ['A', 'B', 'C', 'D']) {
    const example = musicLibrary[`R002-${suffix}`];
    writeFileSync(resolve(outputDirectory, `r002-${suffix.toLowerCase()}-pattern.wav`), encodeWav(synthesizeMetered(example, 60, counts, false)));
    writeFileSync(resolve(outputDirectory, `r002-${suffix.toLowerCase()}-counted.wav`), encodeWav(synthesizeMetered(example, 60, counts, true)));
  }
  writeFileSync(resolve(outputDirectory, 'n001-a-shape.wav'), encodeWav(synthesizeMetered(musicLibrary['N001-A'], 60, counts, false)));
  writeFileSync(resolve(outputDirectory, 'p01-practice.wav'), encodeWav(synthesizeMetered(musicLibrary.P01, 56, counts, false)));
  writeFileSync(resolve(outputDirectory, 'p01-musical.wav'), encodeWav(synthesizeMetered(musicLibrary.P01, 64, counts, false)));
  for (const echo of musicLibrary.E002.echoes) writeFileSync(resolve(outputDirectory, `e002-${echo.id.toLowerCase()}.wav`), encodeWav(synthesizePitchEcho(echo.pitches, 60, counts)));
  writeFileSync(resolve(outputDirectory, 'p02-practice.wav'), encodeWav(synthesizeMetered(musicLibrary.P02, 52, counts, false)));
  writeFileSync(resolve(outputDirectory, 'p02-musical.wav'), encodeWav(synthesizeMetered(musicLibrary.P02, 60, counts, false)));
  writeFileSync(resolve(outputDirectory, 'd001-soft-strong.wav'), encodeWav(synthesizeDynamics(counts)));
  writeFileSync(resolve(outputDirectory, 'm001-even.wav'), encodeWav(synthesizeMetered(musicLibrary['M001-METERED'], 60, counts, false)));
  writeFileSync(resolve(outputDirectory, 'm001-shaped.wav'), encodeWav(synthesizeMetered(musicLibrary['M001-METERED'], 60, counts, false, [0.24, 0.29, 0.34, 0.44, 0.34, 0.28, 0.22])));
  const questionAnswer = {
    ...musicLibrary['M001-METERED'],
    measures: [...musicLibrary['M001-METERED'].measures, ...musicLibrary['C001-A'].measures]
  };
  writeFileSync(resolve(outputDirectory, 'c001-question-answer.wav'), encodeWav(synthesizeMetered(questionAnswer, 60, counts, false, [0.24, 0.29, 0.34, 0.44, 0.34, 0.28, 0.22, 0.31, 0.27, 0.2])));
  writeFileSync(resolve(outputDirectory, 'p03-rhythm-count.wav'), encodeWav(synthesizeMetered(musicLibrary.P03, 52, counts, true)));
  const p03First = { ...musicLibrary.P03, measures: musicLibrary.P03.measures.slice(0, 4) };
  const p03Second = { ...musicLibrary.P03, measures: musicLibrary.P03.measures.slice(4) };
  writeFileSync(resolve(outputDirectory, 'p03-sections.wav'), encodeWav(concatenateSamples([
    synthesizeMetered(p03First, 52, counts, false), synthesizeMetered(p03Second, 52, counts, false)
  ], 2 * 60 / 52)));
  writeFileSync(resolve(outputDirectory, 'p03-performance.wav'), encodeWav(synthesizeMetered(musicLibrary.P03, 62, counts, false, [
    ...Array(12).fill(0.23), ...Array(12).fill(0.46)
  ])));
  for (const id of ['C02-030', 'C02-032', 'C02-033', 'C02-036', 'C02-037-A', 'C02-037-B', 'C02-038', 'C02-040',
    'C02-041-A', 'C02-041-B', 'C02-042-A', 'C02-042-B', 'C02-043', 'C02-P01', 'C02-P02', 'C02-052-R']) {
    const example = musicLibrary[id];
    writeFileSync(resolve(outputDirectory, `${example.audioRef}.wav`), encodeWav(synthesizeMetered(example, example.tempo.model, counts)));
  }
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  generateListeningAudio(resolve(dirname(scriptPath), '../assets/audio'));
}
