import assert from 'node:assert/strict';
import { readProgress } from './browser.js';
import { active, openStep, step as activeStep } from './browser-navigation.js';
import { lessonFixture, seedProgress } from './curriculum-fixture.js';

const blockSelectors = {
  text: '.learning-block',
  practice: '.try-block',
  reflection: '.reflect-block',
  keyboard: '.keyboard-figure',
  'finger-position': '.finger-guide',
  'musical-pattern': '.melody',
  'audio-listening': '.listening-set',
  'audio-reference': '.audio-reference, .audio-details',
  'pulse-guide': '.pulse-guide',
  notation: '.notation-set',
  'rhythm-echo': '.echo-set:not(.pitch-echo-set)',
  'pitch-echo': '.pitch-echo-set',
  'hand-lanes': '.hand-lanes',
  'dynamic-demo': '.dynamic-demo'
};

function expectedBlocks(blocks) {
  return blocks.map((block) => {
    const selector = blockSelectors[block.type];
    assert.ok(selector, `Add a browser expectation for the new "${block.type}" block`);
    return {
      selector,
      type: block.type,
      phase: block.phase,
      scores: block.type === 'notation' ? block.musicRefs.length : undefined
    };
  });
}

async function viewEvidence(page, selectors) {
  return page.evaluate(`((selectors) => {
    const view = document.querySelector('#lesson-step');
    const blocks = [...view.querySelectorAll(':scope > :not(.step-header, .session-ending, [data-return-from-support])')];
    const through = (list) => Array.from(list);
    const checkBlocks = (items, expected) => ({
      count: items.length,
      mismatches: expected.flatMap(({ selector, type, phase, scores }, index) => {
        const element = items[index];
        if (!element?.matches(selector)) return [index + ': missing ' + type];
        if (phase && element.querySelector('.phase')?.textContent.replace(/^\\d+\\s*/, '').trim() !== element.getAttribute('aria-label')) {
          return [index + ': missing phase label'];
        }
        if (scores !== undefined && element.querySelectorAll(':scope > .notation-card').length !== scores) {
          return [index + ': incorrect score count'];
        }
        return [];
      })
    });
    const extension = through(view.querySelectorAll('.keep-playing > :not(p, h3, ul)'));
    return {
      title: view.querySelector('.step-header h2')?.textContent,
      header: view.querySelector('.step-header .eyebrow')?.textContent,
      navTitle: document.querySelector('#session-list [aria-current="page"] .session-nav-title')?.textContent,
      activeSteps: document.querySelectorAll('#step-list [aria-current="step"]').length,
      primary: checkBlocks(blocks, selectors.primary),
      extension: checkBlocks(extension, selectors.extension),
      help: Boolean(view.querySelector('.step-header button[data-ask-chatgpt]')),
      ending: through(view.querySelectorAll('.session-ending')).length,
      readiness: through(view.querySelectorAll('.readiness-choices input')).map(input => input.value),
      reflections: through(view.querySelectorAll('[data-session-assessment]')).map(input => input.dataset.sessionAssessment),
      audio: through(view.querySelectorAll('audio')).map(node => ({
        id: node.dataset.audioId, source: node.getAttribute('src'), paused: node.paused,
        hasError: node.error !== null
      })),
      audioButtons: through(view.querySelectorAll('button[data-audio-control]')).map(button => ({
        audio: Boolean(button.closest('[data-audio-card]')?.querySelector('audio[data-audio-id="' + CSS.escape(button.dataset.audioControl) + '"]')),
        named: Boolean(button.getAttribute('aria-label')?.trim())
      })),
      diagrams: through(view.querySelectorAll('.keyboard')).every(diagram =>
        diagram.getAttribute('role') === 'img' && diagram.getAttribute('aria-label')?.trim() && diagram.querySelector('.white-key')),
      scores: through(view.querySelectorAll('svg.music-score')).every(svg =>
        svg.getAttribute('role') === 'img' && svg.getAttribute('aria-label')?.trim() && svg.closest('.score-scroll')?.tabIndex === 0),
      badMarkup: through(view.querySelectorAll('[src], [aria-label], [href]')).some(node =>
        ['src', 'aria-label', 'href'].some(key => /\\b(?:undefined|null)\\b/.test(node.getAttribute(key) ?? ''))),
      badText: /\\bundefined\\b|\\[object Object\\]/.test(view.innerText),
      storageWarning: Boolean(document.querySelector('#progress-save-status')?.getClientRects().length),
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth
    };
  })(${JSON.stringify(selectors)})`);
}

export async function smokeCatalog(page, catalog, selection, assets, width) {
  const result = { sessions: 0, steps: 0, errors: [] };
  for (const { session, indexes } of selection) {
    let initial;
    const errors = page.errors.length;
    try {
      initial = lessonFixture(catalog, { sessionId: session.id, stepId: session.steps[indexes[0]].id });
      await seedProgress(page, initial);
      await page.load();
      await page.click(`[data-continue-learning="${session.id}"]`);
      await page.wait(active(session.id));
      result.sessions += 1;
    } catch (error) {
      result.errors.push(`Session ${session.id} could not open: ${error.message}\n${page.errors.slice(errors).join('\n')}`);
      continue;
    }
    for (const [position, index] of indexes.entries()) {
      const item = session.steps[index];
      const errorIndex = position === 0 ? errors : page.errors.length;
      try {
        if (position === 0) await page.wait(activeStep(index));
        else await openStep(page, index);
        const isLast = index === session.steps.length - 1;
        const primary = expectedBlocks(item.blocks);
        const extension = expectedBlocks(isLast ? session.keepPlayingBlocks ?? [] : []);
        const evidence = await viewEvidence(page, { primary, extension });
        assert.equal(evidence.title, item.title);
        assert.equal(evidence.navTitle, session.title);
        assert.ok(evidence.header?.includes(`Session ${session.id} · ${session.type} · Step ${index + 1} of ${session.steps.length} ·`));
        assert.equal(evidence.activeSteps, 1);
        assert.deepEqual(evidence.primary, { count: primary.length, mismatches: [] });
        assert.deepEqual(evidence.extension, { count: extension.length, mismatches: [] });
        assert.ok(evidence.help && evidence.diagrams && evidence.scores);
        assert.equal(evidence.ending, Number(isLast));
        if (isLast) {
          assert.deepEqual(evidence.readiness, ['ready', 'practicing', 'stuck']);
          assert.deepEqual(evidence.reflections, ['understanding', 'playing']);
        }
        assert.ok(!evidence.badMarkup && !evidence.badText && !evidence.storageWarning, 'broken markup or unavailable storage');
        assert.equal(evidence.width, width);
        assert.equal(evidence.scrollWidth, width, 'page overflows the viewport');
        for (const { id, source, paused, hasError } of evidence.audio) {
          assert.equal(source, assets[id]?.src, `incorrect audio path for ${id}`);
          assert.ok(source && paused && !hasError, `audio should be available and initially paused for ${id}`);
        }
        assert.ok(evidence.audioButtons.every(({ audio, named }) => audio && named), 'unbound or unnamed audio control');
        initial.sessions[session.id].stepIndex = index;
        const saved = await page.evaluate(readProgress);
        assert.equal(session.steps[saved.sessions[session.id]?.stepIndex]?.id, item.id);
        assert.deepEqual(saved, initial, 'opening this step changed saved history outside of its position');
        assert.deepEqual(page.errors.slice(errorIndex), []);
        result.steps += 1;
      } catch (error) {
        result.errors.push(`Session ${session.id} / ${item.id}: ${error.message}\n${page.errors.slice(errorIndex).join('\n')}`);
      }
    }
  }
  return result;
}

export async function checkAudioResponses(origin, assets, ids = Object.keys(assets)) {
  const paths = [...new Set(ids.map((id) => assets[id]).filter(({ type }) => type === 'audio').map(({ src }) => src))];
  // Every recording is checked once; individual visits do not play every track.
  for (const path of paths) {
    const response = await fetch(`${origin}/${path}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const header = new TextDecoder().decode(bytes.slice(0, 12));
    assert.ok(response.ok && header.startsWith('RIFF') && header.endsWith('WAVE') && bytes.length > 44, `unavailable WAV: ${path}`);
  }
  return paths.length;
}
