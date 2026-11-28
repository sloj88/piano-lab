import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionCatalog, assetCatalog } from '../js/session-catalog.js';
import { musicLibrary } from '../js/music-library.js';
import { reinforcementCatalog } from '../js/reinforcements.js';
import { renderReadinessGuidance, renderSessionStep } from '../js/session-renderer.js';
import { validateCurriculum } from '../js/content-validator.js';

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

test('independent Chapter 01 cards give staff positions before revealing names or count guides', () => {
  const attempts = [['007', 3], ['008', 3], ['009', 2], ['009', 3], ['013', 3], ['014', 2], ['014', 3],
    ['018', 3], ['023', 0], ['023', 1], ['023', 3], ['024', 1], ['024', 2]];
  for (const [id, step] of attempts) {
    const html = render(id, step);
    const visible = html.split('<section class="session-ending"')[0].replace(/<details\b[^>]*>[\s\S]*?<\/details>/g, '');
    assert.doesNotMatch(visible, /class="pitch-label"|class="finger-label"|class="beat-grids"|[A-G][34] (?:quarter|half)|undefined/, id);
    const descriptions = [...visible.matchAll(/role="img" aria-label="([^"]+)"/g)].map((match) => match[1]);
    assert.ok(descriptions.some((label) => /(?:line|space)/.test(label)), id);
    assert.ok(descriptions.every((label) => !/Treble G and middle C|Bass F and C/.test(label)), id);
    if (id !== '007') assert.match(html, /<details class="score-reveal"><summary>Check after trying<\/summary>[\s\S]+class="pitch-label"/, id);
  }
  const rhythm = render('023', 1);
  assert.doesNotMatch(rhythm.replace(/<details\b[^>]*>[\s\S]*?<\/details>/g, ''), /silent beat 3/);
  assert.match(rhythm, /class="beat-grids"/);
  assert.match(render('008', 0), /class="pitch-label"/);
  assert.match(render('013', 0), /class="finger-label"/);
});

test('Session 024 reserves two fresh one-bar reading lines and marks the familiar listening pair as review', () => {
  const prior = new Set(sessionCatalog.slice(0, 23).flatMap(({ musicRefs }) => musicRefs));
  for (const [ref, clef, pitches, fingers] of [
    ['N003-E', 'treble', ['D4', 'E4', 'D4', 'C4'], [2, 3, 2, 1]],
    ['N005-E', 'bass', ['D3', 'E3', 'E3', 'D3'], [4, 3, 3, 4]]
  ]) {
    const example = musicLibrary[ref];
    assert.ok(session('024').musicRefs.includes(ref) && !prior.has(ref));
    assert.deepEqual(example.meter, { beats: 4, beatValue: 4 });
    assert.equal(example.notation.clef, clef);
    assert.equal(example.measures.length, 1);
    assert.deepEqual(example.measures[0].events.map(({ pitch, finger, beats }) => [pitch, finger, beats]),
      pitches.map((pitch, i) => [pitch, fingers[i], 1]));
  }
  assert.match(render('024', 3), /Review the listening pair from Session 023/);
  assert.match(render('023', 2), /data-reveal-answer disabled/);
  assert.match(render('023', 2), /data-listening-reveal hidden/);
  assert.match(render('007', 3), /Reveal the accessible audio description after choosing/);
});

test('Stuck offers collapsed symptom choices with only earlier revisit destinations', () => {
  const prioritized = ['001', '002', '007', '023', '024', '034', '044', '050', '052'];
  for (const id of prioritized) {
    const lesson = session(id);
    const choices = lesson.readiness.stuck.choices;
    assert.ok(choices.length >= 2 && choices.length <= 6, id);
    const guidance = renderReadinessGuidance(lesson, { readiness: 'stuck' }, reinforcementCatalog, context);
    assert.equal((guidance.match(/<details class="recovery-choice" name="stuck-recovery">/g) ?? []).length, choices.length);
    assert.doesNotMatch(guidance, /<details[^>]*\bopen\b/);
    for (const choice of choices) {
      assert.ok(choice.instruction);
      for (const { sessionId } of choice.revisits ?? []) assert.ok(session(sessionId) && sessionId < id, id);
    }
  }
  const two = renderReadinessGuidance(session('002'), { readiness: 'stuck' }, reinforcementCatalog, context);
  assert.match(two, /Two single notes[\s\S]+e003-pair-a\.wav[\s\S]+data-reveal-answer disabled/);
  const milestone = renderReadinessGuidance(session('052'), { readiness: 'stuck' }, reinforcementCatalog, context);
  for (const [target, label] of [['027', 'Treble'], ['028', 'Bass'], ['030', 'Two-beat count-in'], ['045', 'Build Window Lights'], ['047', 'Build Footpath']]) {
    assert.match(milestone, new RegExp(`data-revisit-session="${target}">Revisit Session ${target} — ${label}`));
  }
  assert.match(renderSessionStep(session('027'), 0, {}, { ...context, supportOriginId: '052' }),
    /data-return-from-support>Return to Session 052/);
});

test('the validator rejects invalid recovery links and listening pairs', () => {
  const lessons = structuredClone(sessionCatalog);
  lessons[1].readiness.stuck.choices[0].listening.pairIds.push('missing');
  lessons[33].readiness.stuck.choices[0].revisits.push({ sessionId: '999', label: 'Missing' });
  lessons[33].readiness.stuck.choices[1].revisits.push({ sessionId: '034', label: 'Same session' });
  lessons[33].readiness.stuck.choices[2].revisits.push({ sessionId: '035', label: 'Future session' });
  const { errors } = validateCurriculum({ sessions: lessons, ...context });
  assert.deepEqual(errors.map(({ code }) => code), ['listening-pair-reference', 'reinforcement-session',
    'reinforcement-revisit-order', 'reinforcement-revisit-order']);
});
