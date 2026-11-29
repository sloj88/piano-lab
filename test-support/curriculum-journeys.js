import assert from 'node:assert/strict';
import { readProgress, waitFor } from './browser.js';
import { active, activateByKeyboard, field, imageNames, openSession, openStep, step } from './browser-navigation.js';
import { lessonFixture, resolveLesson, seedProgress } from './curriculum-fixture.js';

async function openFixture(page, catalog, sessionId, stepId, state) {
  const progress = lessonFixture(catalog, { sessionId, stepId, state });
  await seedProgress(page, progress);
  await page.load();
  await page.click(`[data-continue-learning="${sessionId}"]`);
  await page.wait(active(sessionId));
  await page.wait(step(progress.sessions[sessionId].stepIndex));
  assert.deepEqual(await page.evaluate(readProgress), progress);
  return progress;
}

const lessonText = (page) => page.evaluate("document.querySelector('#lesson-step').innerText");
const named = (page, selector, title) => page.evaluate(
  `[...document.querySelectorAll(${JSON.stringify(selector)})].some(node => node.textContent.trim() === ${JSON.stringify(title)})`);

function findBlock(catalog, predicate) {
  for (const session of catalog) for (const item of session.steps) {
    const block = item.blocks.find(predicate);
    if (block) return { session, item, block };
  }
  throw new Error('No published lesson with the requested sample component');
}

async function sampleComponents(page, catalog, music) {
  const pulse = findBlock(catalog, (block) => block.type === 'pulse-guide');
  await openFixture(page, catalog, pulse.session.id, pulse.item.id);
  await activateByKeyboard(page, '[data-pulse-start]');
  await page.wait('[data-pulse-index][aria-current="true"]');
  await page.click('[data-pulse-reset]');
  assert.equal(await page.evaluate("document.querySelector('[data-pulse-index][aria-current]')"), null);

  const echo = findBlock(catalog, (block) => block.type === 'rhythm-echo');
  await openFixture(page, catalog, echo.session.id, echo.item.id);
  const recording = music[echo.block.musicRefs[0]].countedAudioRef;
  const button = `[data-audio-control="${recording}"]`;
  const sample = (selector, expression) => page.evaluate(`((node) => ${expression})(document.querySelector(${JSON.stringify(selector)}))`);
  const original = await sample(button, "node.getAttribute('aria-label')");
  const sound = `audio[data-audio-id="${recording}"]`;
  assert.ok(await sample(sound, 'node.paused && !node.autoplay'));
  await activateByKeyboard(page, button);
  await waitFor(() => sample(sound, 'node.currentTime > 0.07 && !node.paused && !node.error'), 'counted recording playback');
  assert.equal(await sample(button, "node.getAttribute('aria-label')"), original + ' again');
  await activateByKeyboard(page, button);
  assert.ok(await sample(button, "node.getAttribute('aria-label') === " + JSON.stringify(original + ' again')));

  const listening = findBlock(catalog, (block) => block.type === 'audio-listening');
  await openFixture(page, catalog, listening.session.id, listening.item.id);
  const pair = '[data-listening-pair]:first-child';
  const reveal = pair + ' [data-reveal-answer]';
  assert.ok(await sample(reveal, 'node.disabled'));
  assert.ok(await sample(pair + ' [data-listening-reveal]', 'node.hidden'));
  await activateByKeyboard(page, pair + ' [data-listening-answer="same"]');
  await activateByKeyboard(page, reveal);
  await page.wait(pair + ' [data-listening-reveal]:not([hidden])');
  assert.ok(await sample(reveal, 'node.disabled'));
}

async function historicalLessons(page, catalog) {
  await openFixture(page, catalog, '001', 'discover-keyboard');
  assert.ok((await imageNames(page)).some((label) => /groups alternate between two and three/.test(label)));
  await openStep(page, resolveLesson(catalog, '001', 'find-c').index);
  assert.ok((await imageNames(page)).some((label) => /Middle C.*just left of a complete/.test(label)));
  assert.match(await lessonText(page), /fourth C from the left[\s\S]+If C3 is missing, play only your confirmed C4/);

  await openFixture(page, catalog, '007', 'play-the-shapes');
  assert.match(await lessonText(page), /Contour A on middle C.*Contour B on E.*Contour C on middle C/);
  assert.ok((await imageNames(page)).filter((label) => /Direction practice/.test(label)).length >= 3);

  for (const [id, stepId, title] of [
    ['010', 'repair-and-replay', 'Three-Step Walk'],
    ['016', 'play-two-hand-conversation', 'Hello, Down There']
  ]) {
    await openFixture(page, catalog, id, stepId);
    assert.ok(await named(page, '.notation-card h4', title));
    await page.wait('.notation-card > .score-figure svg');
    await page.wait('.audio-details:not([open]) > summary');
    await activateByKeyboard(page, '.score-enlarge summary');
    await page.wait('.score-enlarge[open] svg');
    assert.ok(await page.evaluate(`(() => {
      const score = document.querySelector('.score-enlarge[open] .score-scroll');
      score.focus();
      score.scrollLeft = score.scrollWidth;
      return document.activeElement === score && score.scrollLeft > 0;
    })()`));
  }

  await openFixture(page, catalog, '021', 'preview-across-keys');
  assert.match(await lessonText(page), /Written bass G \(G3\) is in the space just above F/);
  assert.ok(await page.evaluate(`(() => {
    const [bass, piece] = document.querySelectorAll('.notation-card > .score-figure svg');
    const height = pitch => Number(bass.querySelector('[data-pitch="' + pitch + '"] ellipse').getAttribute('cy'));
    return height('F3') > height('G3') &&
      piece.querySelector('.grand-staff-brace') &&
      piece.querySelectorAll('.finger-label').length === 6 &&
      [...piece.querySelectorAll('.active-hand-label')].some(node => node.textContent === 'LH') &&
      [...piece.querySelectorAll('.active-hand-label')].some(node => node.textContent === 'RH');
  })()`));

  const restLesson = resolveLesson(catalog, '036');
  const practiceIndex = restLesson.session.steps.findIndex(({ blocks }) =>
    blocks.some(({ musicRefs }) => musicRefs?.includes('C02-036-DEMO') && musicRefs.includes('C02-036')));
  assert.ok(practiceIndex >= 0);
  await openFixture(page, catalog, '036', restLesson.session.steps[practiceIndex].id);
  assert.ok(await page.evaluate(`(() => {
    const [demo, model] = document.querySelectorAll('.notation-card > .score-figure svg');
    return demo.querySelectorAll('.half-rest').length === 1 &&
      model.querySelectorAll('.quarter-rest').length === 2 && !model.querySelector('.half-rest');
  })()`));
}

async function protectedScore(page, selector = '.notation-card > .score-figure') {
  const label = await page.evaluate(`document.querySelector(${JSON.stringify(selector + ' svg')})?.getAttribute('aria-label')`);
  assert.ok(label && /line|space|rest/i.test(label), 'missing neutral notation description');
  assert.doesNotMatch(label, /\b[A-G][34] (?:quarter|half|eighth|whole)/);
  assert.equal(await page.evaluate(`document.querySelector(${JSON.stringify(selector + ' .pitch-label')})`), null);
}

async function visibleQuarterRest(page, selector, staff = '.staff-lines') {
  await page.wait(selector);
  const { box, middle, anchor, clip, label, scoreLabel } = await page.evaluate(`(() => {
    const rest = document.querySelector(${JSON.stringify(selector)});
    const path = rest.querySelector('path');
    if (!path || rest.querySelector('text')) throw new Error('Quarter rest must be drawn without text');
    rest.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const { x, y, width, height } = path.getBBox();
    const onscreen = path.getBoundingClientRect();
    const scrollBox = rest.closest('.score-scroll').getBoundingClientRect();
    if (onscreen.left < Math.max(0, scrollBox.left) || onscreen.right > Math.min(innerWidth, scrollBox.right) ||
        onscreen.top < 0 || onscreen.bottom > innerHeight) throw new Error('Quarter rest is clipped');
    const svg = rest.ownerSVGElement;
    return {
      box: { x, y, width, height },
      middle: svg.querySelector(${JSON.stringify(staff)}).children[2].y1.baseVal.value,
      anchor: rest.transform.baseVal.getItem(0).matrix.f,
      clip: { x: Math.floor(onscreen.left + scrollX), y: Math.floor(onscreen.top + scrollY),
        width: Math.ceil(onscreen.right) - Math.floor(onscreen.left),
        height: Math.ceil(onscreen.bottom) - Math.floor(onscreen.top), scale: 1 },
      label: rest.getAttribute('aria-label'),
      scoreLabel: svg.getAttribute('aria-label')
    };
  })()`);
  assert.equal(label, 'quarter rest, one silent beat');
  assert.equal(anchor, middle);
  assert.ok(box.x >= -7 && box.x + box.width <= 7);
  assert.ok(box.y < -12 && box.y + box.height > 12 && box.height < 48);

  // Subtract the underlying staff to check for real ink across the symbol.
  const capture = async () => (await page.send('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: true, clip
  })).data;
  const painted = await capture();
  const toggle = (value) => page.evaluate(`document.querySelector(${JSON.stringify(selector)}).style.visibility = '${value}'`);
  await toggle('hidden');
  const staffOnly = await capture().finally(() => toggle(''));
  const rows = await page.evaluate(`(async () => {
    const pixels = async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const [before, after] = await Promise.all([${JSON.stringify(staffOnly)}, ${JSON.stringify(painted)}].map(pixels));
    return Array.from({ length: ${clip.height} }, (_, y) => {
      const start = y * ${clip.width} * 4;
      return before.slice(start, start + ${clip.width} * 4)
        .some((channel, offset) => Math.abs(channel - after[start + offset]) > 24);
    }).filter(Boolean).length;
  })()`);
  assert.ok(rows >= clip.height * 0.7, `Quarter rest only paints ${rows} of ${clip.height} rows: ${selector}`);
  assert.ok(scoreLabel?.includes(label));
  assert.ok((await imageNames(page)).includes(scoreLabel));
}

async function quarterRestRendering(page, catalog) {
  await openFixture(page, catalog, '017', 'quarter-rest-meaning');
  await visibleQuarterRest(page, '.notation-card > .score-figure .quarter-rest');
  await activateByKeyboard(page, '.score-enlarge summary');
  await visibleQuarterRest(page, '.score-enlarge[open] .quarter-rest');

  await openFixture(page, catalog, '021', 'isolate-six-seven');
  await visibleQuarterRest(page, '.paired-score-figure .quarter-rest:nth-child(1 of .quarter-rest)', '.treble-staff');
  await visibleQuarterRest(page, '.paired-score-figure .quarter-rest:nth-child(3 of .quarter-rest)', '.bass-staff');

  const finalStep = resolveLesson(catalog, '052').session.steps.at(-1).id;
  await openFixture(page, catalog, '052', finalStep);
  await activateByKeyboard(page, '.score-short-rows summary');
  await visibleQuarterRest(page, '.score-short-rows[open] .quarter-rest');
}

async function milestones(page, catalog) {
  await openFixture(page, catalog, '024', 'milestone-rhythm');
  assert.match(await lessonText(page), /Use Measure 2.*Measure 1 first/);
  await protectedScore(page);
  await activateByKeyboard(page, '.score-reveal summary');
  assert.ok((await imageNames(page)).some((label) => /C4 half/.test(label)));
  await openStep(page, resolveLesson(catalog, '024', 'milestone-reading').index);
  assert.ok(await named(page, '.notation-card h4', 'New treble line'));
  assert.ok(await named(page, '.notation-card h4', 'New bass line'));
  await page.wait('.treble-clef');
  await page.wait('.bass-clef');
  await openStep(page, resolveLesson(catalog, '024', 'milestone-performance').index);
  assert.match(await lessonText(page), /one four-measure section/);
  await page.wait('.paired-score-figure');
  await openStep(page, resolveLesson(catalog, '024', 'milestone-reflection').index);
  await page.click('[data-finish-session]');
  await waitFor(async () => (await page.evaluate(readProgress)).sessions['024'].completed, 'Chapter 01 milestone completion');

  const finalLesson = resolveLesson(catalog, '052').session;
  await openFixture(page, catalog, '052', finalLesson.steps.at(-1).id, 'stuck');
  const rhythm = finalLesson.steps.findIndex(({ blocks }) => blocks.some(({ musicRefs }) => musicRefs?.includes('C02-052-R')));
  await openStep(page, rhythm);
  await protectedScore(page);
  assert.equal(await page.evaluate("Boolean(document.querySelector('.audio-details[open]'))"), false);
  await openStep(page, finalLesson.steps.length - 1);
  for (const title of ['Milestone treble line', 'Milestone bass line', 'Window Lights', 'Footpath']) {
    assert.ok(await named(page, '.notation-card h4', title), title);
  }
  await protectedScore(page);
  assert.match(await lessonText(page), /one bar and reflect[\s\S]+one four-bar section of each/);
  await activateByKeyboard(page, '.score-short-rows summary');
  assert.equal(await page.evaluate("document.querySelector('.score-short-rows[open]').querySelectorAll('svg').length"), 4);
  assert.ok(await page.evaluate("[...document.querySelectorAll('.score-short-rows[open] .score-scroll')].every(row => row.scrollWidth === row.clientWidth)"));
  await page.wait('.session-ending');
  await page.click('[data-finish-session]');
  await waitFor(async () => (await page.evaluate(readProgress)).sessions['052'].completed, 'Chapter 02 milestone completion');
}

async function supportAndHistory(page, catalog, reinforcement) {
  const end = resolveLesson(catalog, '052').session.steps.at(-1).id;
  let expected = await openFixture(page, catalog, '052', end, 'stuck');
  // Open support from the current ending, then use the real route back without rewriting the fixture.
  await page.evaluate("[...document.querySelectorAll('.recovery-choice summary')].find(node => node.textContent.includes('start on the staff')).click()");
  await page.click('[data-revisit-session="027"]');
  await page.wait(active('027'));
  await page.click('[data-return-from-support]');
  await page.wait(active('052'));
  await page.wait(step(expected.sessions['052'].stepIndex));
  assert.deepEqual(await page.evaluate(readProgress), expected);

  const earlier = resolveLesson(catalog, '008').session;
  await openSession(page, earlier.id);
  await openStep(page, earlier.steps.length - 1);
  await page.click('input[value="practicing"]');
  await waitFor(async () => (await page.evaluate(readProgress)).sessions['008'].readiness === 'practicing', 'practicing save');
  assert.equal(await page.evaluate("document.querySelector('[data-readiness-guidance] [data-revisit-session=\"008\"]')"), null);
  await page.click('input[value="stuck"]');
  await page.wait('[data-readiness-guidance] details > summary');
  await activateByKeyboard(page, '[data-readiness-guidance] details > summary');
  assert.ok((await imageNames(page)).some((label) => /C4 quarter/.test(label)));
  assert.match(reinforcement['RF-BASS-2'].repeat, /landmark to find the first written note.*Start on that note/);
  await page.click('#repeat-session');
  await page.wait(step(0));
  expected = await page.evaluate(readProgress);
  assert.equal(expected.currentSessionId, '052');
  assert.equal(expected.sessions['008'].completed, true);
  assert.equal(expected.sessions['008'].understanding, true);
  assert.ok(Object.values(expected.sessions['008'].stepAssessments).some(({ understands }) => understands));
  assert.equal(expected.sessions['008'].readiness, 'stuck');

  // Render every former self-link in the applicable readiness state, without progressing through the course.
  for (const id of ['005', '007', '011', '013', '015', '021', '038']) {
    const last = resolveLesson(catalog, id).session.steps.at(-1);
    await openFixture(page, catalog, id, last.id, 'practicing');
    assert.equal(await page.evaluate(`document.querySelector('[data-readiness-guidance] [data-revisit-session="${id}"]')`), null);
    await page.wait('#repeat-session');
  }
}

export async function runCurriculumJourneys(page, catalog, music, reinforcement) {
  await page.send('Page.bringToFront');
  const failures = [];
  const groups = [
    ['keyboard and score regression cases', () => historicalLessons(page, catalog)],
    ['quarter-rest geometry and rendered pixels', () => quarterRestRendering(page, catalog)],
    ['milestones and hidden answers', () => milestones(page, catalog)],
    ['practice, repeat and Stuck return', () => supportAndHistory(page, catalog, reinforcement)],
    ['audio playback, listening and beat guide', () => sampleComponents(page, catalog, music)]
  ];
  for (const [name, run] of groups) {
    const before = page.errors.length;
    try {
      await run();
      assert.deepEqual(page.errors.slice(before), []);
    } catch (error) {
      failures.push(`${name}: ${error.message}\n${page.errors.slice(before).join('\n')}`);
    }
  }
  return { passed: groups.length - failures.length, failures };
}
