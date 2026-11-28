import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionCatalog, assetCatalog } from '../js/session-catalog.js';
import { musicLibrary } from '../js/music-library.js';
import { reinforcementCatalog } from '../js/reinforcements.js';
import { renderSessionStep } from '../js/session-renderer.js';

const session = (id) => sessionCatalog.find((lesson) => lesson.id === id);
const context = { music: musicLibrary, assets: assetCatalog, reinforcements: reinforcementCatalog };
const render = (id, step, state = {}) => renderSessionStep(session(id), step, state, context);

test('Session 007 gives each authored starting key beside the contour cards', () => {
  const step = session('007').steps.find(({ id }) => id === 'play-the-shapes');
  const cards = step.blocks.find(({ type }) => type === 'notation').musicRefs;
  const instruction = step.blocks.find(({ type }) => type === 'practice').instruction;
  assert.deepEqual(cards.map((id) => musicLibrary[id].measures[0].events.map(({ pitch }) => pitch)), [
    ['C4', 'C4', 'D4', 'E4'], ['E4', 'D4', 'D4', 'C4'], ['C4', 'D4', 'E4', 'D4']
  ]);
  for (const ref of cards) {
    const start = musicLibrary[ref].measures[0].events[0].pitch;
    assert.match(instruction, new RegExp(`Contour ${ref.at(-1)} on [^()]+\\(${start}\\)`));
  }
  assert.match(reinforcementCatalog['RF-READ-1'].repeat, /A and C on middle C or B on the E/);
  assert.match(render('007', 2), /Contour A[\s\S]+Contour B[\s\S]+Contour C/);
});

test('middle C setup distinguishes actual sounding register from keyboard geography', () => {
  const setup = render('001', 1);
  assert.match(setup, /88-key acoustic piano[\s\S]+fourth/);
  assert.match(setup, /Short or travel keyboard[\s\S]+octave shift and transpose to 0[\s\S]+key-range diagram/);
  assert.match(setup, /verified middle C[\s\S]+next C to its left, called C3/);
  assert.match(render('002', 0), /changed instruments[\s\S]+Session 001/);
  assert.match(render('011', 0), /confirm C4 again[\s\S]+keyboard has C3/);
  assert.doesNotMatch(setup + render('002', 0) + render('011', 0) + reinforcementCatalog['RF-KG-1'].repeat, /C nearest/);
});

test('Session 001 sets up a stable instrument before playing and offers a smaller hand position', () => {
  const firstStep = render('001', 0);
  assert.match(firstStep, /stable seat[\s\S]+keyboard does not wobble[\s\S]+Support both feet[\s\S]+reach the keys easily/);
  const fingers = render('001', 3);
  assert.match(fingers, /wrist roughly in line[\s\S]+free to move/);
  assert.match(fingers, /C–D–C[\s\S]+C–D–E–D–C/);
  assert.match(fingers, /Stop playing if you feel pain, numbness, tingling, or tension/);
  assert.match(render('001', 4), /That is enough for a first try/);
  assert.doesNotMatch(fingers + reinforcementCatalog['RF-RH-1'].prerequisite, /keep your wrist level|Lift only|without moving the wrist/);
});

test('Session 021 teaches the bass G landmark before previewing Across the Keys', () => {
  const preview = render('021', 0);
  assert.match(preview, /space just above F[\s\S]+Find written bass G from F[\s\S]+Across the Keys/);
  assert.ok(session('021').prerequisites.includes('013'));
  const bass = musicLibrary.P03.measures[5].staves.bass.events;
  assert.deepEqual(bass.map(({ pitch, finger, beats }) => [pitch, finger, beats]), [['C3', 5, 1], ['E3', 3, 1], ['G3', 1, 2]]);
  assert.equal(musicLibrary.P03.measures[6].staves.bass.events[0].pitch, 'C3');
  const preparation = session('021').steps.findIndex(({ id }) => id === 'prepare-each-hand');
  assert.match(render('021', preparation), /Hold G for beats 3 and 4[\s\S]+Release G as the next 1 arrives/);
});
