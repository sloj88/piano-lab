import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { withBrowser, readProgress } from './browser.js';
import { active, step } from './browser-navigation.js';
import { lessonFixture, seedProgress } from './curriculum-fixture.js';
import { smokeCatalog } from './curriculum-smoke.js';

export function appendProbe(catalog) {
  const previous = catalog.at(-1);
  const id = String(Number(previous.id) + 1).padStart(previous.id.length, '0');
  const probe = {
    ...previous,
    id,
    chapter: previous.chapter + 1,
    title: 'Temporary catalog append test',
    prerequisites: [previous.id]
  };
  return [...catalog, probe];
}

export async function checkExtension(catalog, assets, width) {
  const expanded = appendProbe(catalog);
  const previous = catalog.at(-1);
  const probe = expanded.at(-1);
  const modulePath = '/js/session-catalog.js';
  const module = await readFile(new URL('..' + modulePath, import.meta.url), 'utf8');
  const overrides = new Map([[modulePath, module + `\nsessionCatalog.push(${JSON.stringify(probe)});\n`]]);
  await withBrowser(width, async ({ tab }) => {
    const page = await tab();
    const saved = lessonFixture(catalog, { sessionId: previous.id, stepId: previous.steps.at(-1).id, state: 'completed' });
    assert.ok(!Object.hasOwn(saved.sessions, probe.id));
    await seedProgress(page, saved);
    await page.load();
    assert.equal(await page.evaluate(`Boolean(document.querySelector('[data-home-session="${probe.id}"]'))`), false);
    await page.click(`[data-continue-learning="${previous.id}"]`);
    await page.wait(step(previous.steps.length - 1));
    await page.click(`[data-continue-session][data-target-session="${probe.id}"]`);
    await page.wait(active(probe.id));
    const after = await page.evaluate(readProgress);
    assert.equal(after.currentSessionId, probe.id);
    assert.equal(after.sessions[probe.id].completed, false);
    for (const [id, record] of Object.entries(saved.sessions)) assert.deepEqual(after.sessions[id], record, `prior Session ${id} changed`);
    assert.deepEqual(after.reinforcementHistory, saved.reinforcementHistory);

    const result = await smokeCatalog(page, expanded, [{ session: probe, indexes: probe.steps.map((_, index) => index) }], assets, width);
    assert.equal(result.steps, probe.steps.length, result.errors.join('\n'));
    assert.deepEqual(result.errors, []);
  }, { overrides });
  console.log(`${width}px · temporary Session ${probe.id} · ${probe.steps.length} steps · locked before Continue · saved history preserved`);
}
