import { createEmptySessionProgress, normalizeSessionProgress, SESSION_PROGRESS_VERSION } from '../js/session-progress.js';
import { recordKey, useDatabase } from './browser.js';

export function resolveLesson(catalog, sessionId, stepId) {
  const session = catalog.find(({ id }) => id === sessionId);
  if (!session) throw new Error(`Unknown published session ${sessionId}`);
  const index = stepId === undefined ? 0 : session.steps.findIndex(({ id }) => id === stepId);
  if (index < 0) throw new Error(`Unknown step "${stepId}" in Session ${sessionId}`);
  return { session, step: session.steps[index], index };
}

export function lessonFixture(catalog, { sessionId = catalog[0]?.id, stepId, state = 'in-progress' } = {}) {
  const { session, step, index } = resolveLesson(catalog, sessionId, stepId);
  if (!['first-time', 'in-progress', 'completed', 'practicing', 'stuck'].includes(state)) {
    throw new Error(`Unknown learner fixture state "${state}"`);
  }
  const progress = createEmptySessionProgress(catalog);
  if (state === 'first-time') {
    if (session !== catalog[0] || index !== 0) throw new Error('A first-time fixture can only start at the first published step.');
    return progress;
  }
  for (const earlier of catalog) {
    if (earlier === session) break;
    const saved = progress.sessions[earlier.id];
    saved.completed = true;
    saved.understanding = true;
    saved.stepAssessments[earlier.steps[0].id].understands = true;
  }
  progress.currentSessionId = session.id;
  const saved = progress.sessions[session.id];
  saved.stepIndex = index;
  saved.completed = state === 'completed';
  saved.understanding = true;
  saved.stepAssessments[step.id].understands = true;
  saved.readiness = state === 'practicing' || state === 'stuck' ? state : null;
  return normalizeSessionProgress(progress, catalog);
}

export async function seedProgress(page, progress) {
  if (progress.schemaVersion !== SESSION_PROGRESS_VERSION) throw new Error('Only the current progress schema can be seeded.');
  await page.navigate('/__fixture__');
  const expected = page.origin + '/__fixture__';
  await page.evaluate(`(() => {
    if (location.href !== ${JSON.stringify(expected)} || location.hostname !== '127.0.0.1') {
      throw new Error('Progress fixtures require the isolated loopback fixture page.');
    }
    return ${useDatabase('readwrite', `store => store.put(${JSON.stringify(progress)}, ${recordKey})`)};
  })()`);
}
