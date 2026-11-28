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
});
