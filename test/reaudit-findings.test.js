import test from 'node:test';
import assert from 'node:assert/strict';
import { assetCatalog, sessionCatalog } from '../js/session-catalog.js';
import { musicLibrary } from '../js/music-library.js';
import { reinforcementCatalog } from '../js/reinforcements.js';
import { renderSessionStep } from '../js/session-renderer.js';

const session = (id) => sessionCatalog.find((item) => item.id === id);
const context = { music: musicLibrary, assets: assetCatalog, reinforcements: reinforcementCatalog };
const render = (id, step, state = {}) => {
  const item = session(id);
  return renderSessionStep(item, item.steps.findIndex(({ id }) => id === step), state, context);
};

test('the one-bar milestone attempt uses the authored hold and rest and keeps its answer folded', () => {
  const item = session('024').steps.find(({ id }) => id === 'milestone-rhythm');
  const instruction = item.blocks.find(({ type }) => type === 'practice').instruction;
  const bar = Number(instruction.match(/Use Measure (\d) for your rhythm attempt/)[1]);
  const [rhythm] = item.blocks.find(({ type }) => type === 'notation').musicRefs;
  const durations = musicLibrary[rhythm].measures[bar - 1].events.map(({ kind, beats }) => [kind, beats]);
  assert.deepEqual(durations, [['note', 2], ['rest', 1], ['note', 1]]);
  assert.match(instruction, /If you want a warm-up, try Measure 1 first/);
  const [visible, reveal] = render('024', 'milestone-rhythm').split('<details class="score-reveal">');
  assert.doesNotMatch(visible, /pitch-label|C4 half|class="beat-grid"/);
  assert.match(reveal, /C4 half/);
});
