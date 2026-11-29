import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { assetCatalog, sessionCatalog } from '../js/session-catalog.js';
import { assertValidCurriculum } from '../js/content-validator.js';
import { musicLibrary } from '../js/music-library.js';
import { reinforcementCatalog } from '../js/reinforcements.js';
import { readProgress, withBrowser } from '../test-support/browser.js';
import { readCatalogBaseline, assertStableCatalog, selectLessons } from '../test-support/curriculum-scope.js';
import { checkExtension } from '../test-support/curriculum-extension.js';
import { runCurriculumJourneys } from '../test-support/curriculum-journeys.js';
import { checkAudioResponses, smokeCatalog } from '../test-support/curriculum-smoke.js';

const { values } = parseArgs({ options: {
  chapter: { type: 'string' },
  session: { type: 'string' },
  step: { type: 'string' },
  width: { type: 'string' },
  base: { type: 'string', default: 'origin/main' },
  changed: { type: 'boolean' },
  'extension-check': { type: 'boolean' },
  'smoke-only': { type: 'boolean' }
} });

assert.ok([values.chapter, values.session, values.changed, values['extension-check']].filter(Boolean).length <= 1,
  'Choose at most one of --chapter, --session, --changed, or --extension-check.');
assert.ok(!values.step || values.session, '--step requires --session.');
const widths = values.width ? [Number(values.width)] : [1280, 390];
assert.ok(widths.every((width) => Number.isSafeInteger(width) && width > 0), '--width requires a positive pixel width.');

const started = performance.now();
assertValidCurriculum({ sessions: sessionCatalog, music: musicLibrary, reinforcements: reinforcementCatalog, assets: assetCatalog });
const baseline = await readCatalogBaseline(values.base);
assertStableCatalog(sessionCatalog, baseline.catalog);
if (values['extension-check']) {
  for (const width of widths) await checkExtension(sessionCatalog, assetCatalog, width);
  console.log(`Catalog append verification finished in ${((performance.now() - started) / 1000).toFixed(1)}s.`);
} else {
  const selection = selectLessons(sessionCatalog, values, baseline);
  const plannedSteps = selection.reduce((total, item) => total + item.indexes.length, 0);
  console.log(`Stable IDs against ${baseline.sha.slice(0, 7)} · ${selection.length} selected sessions / ${plannedSteps} steps`);

  const runJourneys = !values['smoke-only'] && !values.chapter && !values.session && !values.changed;
  let failures = 0;
  for (const width of plannedSteps ? widths : []) {
    const start = performance.now();
    await withBrowser(width, async ({ tab, origin }) => {
      const scopedAssets = values.chapter || values.session || values.changed
        ? [...new Set(selection.flatMap(({ session }) => session.assetRefs))]
        : undefined;
      const recordings = await checkAudioResponses(origin, assetCatalog, scopedAssets);
      const page = await tab();
      await page.navigate('/__fixture__');
      assert.equal(await page.evaluate(readProgress), undefined, 'the disposable browser must start without a progress record');
      const result = await smokeCatalog(page, sessionCatalog, selection, assetCatalog, width);
      failures += result.errors.length;
      for (const failure of result.errors) console.error(`${width}px · ${failure.trim()}`);
      if (runJourneys && !result.errors.length) {
        const journeys = await runCurriculumJourneys(page, sessionCatalog, musicLibrary, reinforcementCatalog);
        failures += journeys.failures.length;
        for (const failure of journeys.failures) console.error(`${width}px · ${failure.trim()}`);
        console.log(`${width}px · ${journeys.passed} learner/component groups passed · ${journeys.failures.length} errors`);
      }
      console.log(`${width}px · ${result.sessions}/${selection.length} sessions · ${result.steps}/${plannedSteps} steps · ${recordings} WAVs · ${result.errors.length} errors · ${((performance.now() - start) / 1000).toFixed(1)}s`);
    });
  }
  console.log(`Curriculum browser checks finished in ${((performance.now() - started) / 1000).toFixed(1)}s with ${failures} errors.`);
  if (failures) process.exitCode = 1;
}
