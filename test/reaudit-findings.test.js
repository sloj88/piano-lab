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

test('each practice score is visible before optional playback on its work screen', () => {
  const points = [
    ['010', 'repair-and-replay', 'Three-Step Walk', 'p01-practice'],
    ['016', 'play-two-hand-conversation', 'Hello, Down There', 'p02-practice']
  ];
  for (const [id, step, title, asset] of points) {
    const html = render(id, step);
    assert.match(html, new RegExp(`<figure class="score-figure[^"]*">.*?<svg[^>]+aria-label="${title}`, 's'));
    assert.match(html, /tabindex="0" aria-label="Scrollable (?:paired-staff )?music notation"/);
    assert.match(html, /Open an enlarged score/);
    assert.match(html, new RegExp(`<details class="audio-details">.*?data-audio-id="${asset}"`, 's'));
  }
});

test('keyboard setup scopes the landmark and permits a smaller or deferred physical action', () => {
  const setup = render('001', 'find-c');
  assert.match(setup, /complete group.*two black keys.*when the white key|complete group.*two black keys.*When the white key/s);
  assert.match(setup, /highest C of an 88-key piano has no black keys to its right/);
  assert.match(setup, /88-key acoustic piano, middle C is the fourth C from the left/);
  assert.match(setup, /Before playing, check.*If C3 is missing, play only your confirmed C4/s);
  assert.match(setup, /If C4 is unavailable or uncertain, practise finding a C.*ask for help/s);
  assert.match(render('002', 'retrieve-landmarks'), /second group if your keyboard has one/);
  assert.doesNotMatch(setup, /Every C on the keyboard follows this rule/);
});

test('keyboard diagram names describe visible relationships and keep hint diagrams folded', () => {
  assert.match(render('001', 'discover-keyboard'), /role="img" aria-label="Piano keyboard diagram\. Complete black-key groups alternate between two and three\./);
  assert.match(render('001', 'find-c'), /aria-label="[^"]+Middle C \(C4\) is the white key just left of a complete two-black-key group/);
  const first = session('001').steps.find(({ blocks }) => blocks.some(({ labels }) => labels === 'fingers'));
  assert.match(render('001', first.id), /aria-label="[^"]+C thumb 1.*G little finger 5/);
  const lower = session('011').steps[0];
  assert.match(render('011', lower.id), /aria-label="[^"]+Lower C \(C3\) is the next C to the left of middle C \(C4\)/);
  assert.match(render('011', 'place-release-reset'), /aria-label="[^"]+C little finger 5.*G thumb 1/);
  const retrieval = render('002', 'retrieve-landmarks');
  assert.doesNotMatch(retrieval.split('<details>')[0], /role="img"/);
  assert.match(retrieval, /<details><summary>Need a hint\?<\/summary>.*?role="img".*?C4/s);
});
