import test from 'node:test';
import assert from 'node:assert/strict';
import { assetCatalog, sessionCatalog } from '../js/session-catalog.js';
import { musicLibrary } from '../js/music-library.js';
import { reinforcementCatalog } from '../js/reinforcements.js';
import { renderSessionStep } from '../js/session-renderer.js';

const lesson = (id) => sessionCatalog.find((session) => session.id === id);
const step = (id, key) => lesson(id).steps.find(({ id }) => id === key);
const render = (id, key) => renderSessionStep(lesson(id), lesson(id).steps.indexOf(step(id, key)), {}, {
  music: musicLibrary, assets: assetCatalog, reinforcements: reinforcementCatalog
});

test('the paired mini-score cue names every attack, hold and silent beat in P03 measures 6–7', () => {
  const expected = [];
  for (const measure of musicLibrary.P03.measures.slice(5, 7)) {
    const beats = Array(4).fill('rest');
    for (const [clef, hand] of [['treble', 'right'], ['bass', 'left']]) {
      let onset = 0;
      for (const event of measure.staves[clef].events) {
        if (event.kind === 'note') {
          beats[onset] = `${hand} ${event.pitch[0]}`;
          for (let hold = 1; hold < event.beats; hold += 1) beats[onset + hold] = 'hold';
        }
        onset += event.beats;
      }
    }
    expected.push(...beats);
  }
  for (const [session, key] of [['021', 'isolate-six-seven'], ['022', 'one-targeted-repair']]) {
    const score = step(session, key).blocks.find(({ type }) => type === 'notation');
    assert.deepEqual(score.options.measureIndexes, [5, 6]);
    const cues = [...score.options.caption.matchAll(/\b([1-4]) (left [A-G]|right [A-G]|hold|rest)/g)];
    assert.deepEqual(cues.map(([, beat]) => Number(beat)), [1, 2, 3, 4, 1, 2, 3, 4]);
    assert.deepEqual(cues.map(([, , action]) => action), expected);
    assert.ok(render(session, key).includes(score.options.caption));
  }
  const preparation = step('021', 'prepare-each-hand').blocks.filter(({ type }) => type === 'notation');
  assert.deepEqual(preparation.map(({ options }) => options.measureIndexes), [[5], [0, 1]]);
});

test('beat-boundary instructions match the written attacks, rests and tie continuations', () => {
  const checks = [
    ['005', 'hold-middle-c', 'R001-D', 0, 'C4:1–2 C4:3–4', /again as count 3 arrives/],
    ['005', 'move-the-pitches', 'R001-A', 0, 'C4:1 C4:2 C4:3–4', /E for two beats.*as the next 1/],
    ['006', 'echo-method', 'R002-A', 0, 'C4:1 C4:2 C4:3–4', /Tap on new sounds only/],
    ['017', 'quarter-rest-meaning', 'R003-A', 0, 'C4:1 rest:2 D4:3 E4:4', /lift C as beat 2 begins.*D as beat 3 begins/],
    ['017', 'play-rest-patterns', 'R003-B', 0, 'C4:1–2 rest:3 C4:4', /holding C through 2, lifting on 3 and pressing C again on 4/],
    ['030', 'play', 'C02-030', 1, 'E4:1–2', /hold E through beat 2.*press E again as the next 1 arrives/],
    ['030', 'play', 'C02-030', 2, 'E4:1 D4:2', /press E again as the next 1 arrives/],
    ['031', 'play', 'C02-031', 0, 'C3:1 rest:2', /lift as beat 2 begins/],
    ['032', 'model', 'C02-032', 0, 'C4:1–2 D4:3', /C down through 2.*play D on 3/],
    ['033', 'play', 'C02-033', 0, 'C3:1–4', /C down through 4.*play D on the next 1/],
    ['033', 'play', 'C02-033', 1, 'D3:1 E3:2 D3:3–4', /play D on the next 1/],
    ['036', 'preview', 'C02-036-DEMO', 0, 'C3:1 D3:2 rest:3–4', /release D as beat 3 arrives/],
    ['036', 'play', 'C02-036', 0, 'C3:1 rest:2 rest:3 D3:4', /Release C as beat 2 arrives and play D on 4/],
    ['036', 'model', 'C02-036', 1, 'E3:1–2 D3:3 C3:4', /E down through beat 2.*play D on beat 3/],
    ['042', 'play', 'C02-042-A', 1, 'hold C4:1 D4:2', /hold C through bar 2 beat 1.*play D on beat 2/],
    ['042', 'play', 'C02-042-B', 1, 'C4:1 D4:2', /press C again as the new 1 arrives/],
    ['043', 'play', 'C02-043', 1, 'hold C3:1 D3:2–3', /Release C as beat 2 arrives and play D/]
  ];
  for (const [id, key, ref, index, expected, words] of checks) {
    const { measures, meter } = musicLibrary[ref];
    let beat = 1;
    const timeline = measures[index].events.map((event, eventIndex) => {
      const continuing = eventIndex === 0 && measures[index - 1]?.events.at(-1).tieToNext;
      const label = event.kind === 'rest' ? 'rest' : `${continuing ? 'hold ' : ''}${event.pitch}`;
      const end = beat + event.beats - 1;
      const cell = `${label}:${beat}${end > beat ? `–${end}` : ''}`;
      beat += event.beats;
      return cell;
    });
    assert.equal(timeline.join(' '), expected, ref);
    assert.equal(beat - 1, meter.beats, ref);
    assert.match(JSON.stringify(step(id, key)), words, id);
  }
  assert.match(render('036', 'play'), /Half rest on beats 3 and 4/);
});

test('early practice names a small first attempt and useful optional work in all ten lessons', () => {
  const examples = [
    ['001', 'first-melody', /opening C–D or C–D–E.*enough for a first try/],
    ['002', 'same-or-different', /Try one pair first.*other two are extra practice/],
    ['003', 'tap-sixteen', /Tap one group of 1–4.*try up to four groups/],
    ['004', 'walk-with-the-beat', /On the next 1 start.*turn at D or E instead/],
    ['005', 'four-duration-patterns', /For Pattern A.*Try one more card only if/],
    ['006', 'echo-b-c', /Echo A is enough.*For extra practice, pick B or C/],
    ['007', 'play-the-shapes', /Try one shape.*others for extra practice/],
    ['008', 'play-landmark-patterns', /play Pattern A.*Pattern B is extra practice/],
    ['009', 'read-card-b-c', /one attempt.*only after playing.*other card is extra practice/],
    ['010', 'prepare-two-sections', /Count and tap Measure 1.*If comfortable, add Measure 2/]
  ];
  for (const [id, key, words] of examples) assert.match(render(id, key), words, id);
  assert.match(render('005', 'one-or-two-beats'), /vertical lines called barlines/);
  assert.match(render('006', 'echo-method'), /count-in: four even beats/);
  assert.match(render('008', lesson('008').steps[0].id), /ledger line.*short line/);
});

test('milestones retain representative tasks, manageable attempts and reflective stopping points', () => {
  assert.match(render('022', 'first-complete-run'), /Measures? 1.*choose one four-measure section/s);
  assert.match(render('024', 'milestone-setup-patterns'), /use Next to reach reflection.*leave a part unfinished/s);
  assert.match(render('024', 'milestone-reading'), /Try one new line.*try the other clef/);
  assert.match(render('024', 'milestone-performance'), /full piece or one four-measure section/);
  assert.match(render('052', 'model'), /clap the three bars from the page once.*Hear the rhythm reference after clapping/s);
  const milestone = render('052', 'play');
  assert.match(milestone, /treble or bass.*three-beat count-in.*stop after one bar/);
  assert.match(milestone, /one four-bar section of each.*even if you did only part of the milestone/s);
  assert.doesNotMatch(milestone, /<details[^>]* open|class="pitch-label"/);
});

test('short score rows retain both pieces, bar numbers, accessible staff positions, rests and beams', () => {
  for (const [id, rhythmMark, totalMarks] of [['046', 'quarter-rest', 1], ['048', 'eighth-beam', 2]]) {
    const contents = render(id, 'play');
    const rows = contents.match(/<details class="score-short-rows">(.+?)<\/details>/s)?.[1];
    assert.ok(rows, id);
    assert.equal((rows.match(/viewBox="0 0 300 /g) ?? []).length, 4, id);
    assert.equal((rows.match(new RegExp(`class="${rhythmMark}"`, 'g')) ?? []).length, totalMarks, id);
    assert.deepEqual([...rows.matchAll(/class="measure-number"[^>]+>(\d)<\/text>/g)].map(match => Number(match[1])), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.match(rows, /aria-label="[^"]+Measure 7:/);
    assert.doesNotMatch(rows, /(?:pitch|finger)-label/);
    assert.match(contents, /Open an enlarged score/);
  }
});

test('tempo labels and fixed-volume alternatives make a separate distinction from dynamics', () => {
  const reference = render('010', 'repair-and-replay');
  assert.match(reference, /Play the faster reference at 64 bpm/);
  assert.match(reference, /faster reference changes the pace/);
  assert.doesNotMatch(reference, /musical version/);
  assert.match(render('019', 'meet-p-and-f'), /one volume.*soft and strong sounds/);
  for (const id of ['046', '048', '050']) assert.match(render(id, 'preview'), /always sound at one volume/);
  assert.match(render('052', 'play'), /always sound at one volume/);
});

test('first melody names both skips and the Chapter 01 rhythm answer stays behind its reveal', () => {
  assert.deepEqual(musicLibrary.M001.events.map(({ pitch }) => pitch), ['C4', 'D4', 'E4', 'G4', 'E4', 'D4', 'C4']);
  assert.match(render('001', 'first-melody'), /skips over F to G, then skips back over F to E/);

  const challenge = render('023', 'rhythm-reading-challenges');
  assert.doesNotMatch(challenge, /Count 1 D\?/);
  const firstCard = challenge.match(/<article class="notation-card"><h4>Rhythm card<\/h4>(.*?)<\/article>/s)?.[1];
  const [unrevealed, answer] = firstCard.split('<details class="score-reveal">');
  assert.doesNotMatch(unrevealed, /C3 quarter|D3 quarter/);
  assert.match(answer, /C3 quarter.*D3 quarter.*quarter rest.*E3 quarter/);
});
