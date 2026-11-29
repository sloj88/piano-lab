import { testProgressStore } from '../test-support/progress-store.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { continueSession, finishSession } from '../js/session-actions.js';
import { sessionCatalog } from '../js/session-catalog.js';

test('Finish for today records completion without moving curriculum position', async () => {
  const store = testProgressStore(null, sessionCatalog);
  const progress = await finishSession(store, '001');
  assert.equal(progress.sessions['001'].completed, true);
  assert.equal(progress.currentSessionId, '001');
});

test('Continue records completion and advances only when requested', async () => {
  const store = testProgressStore(null, sessionCatalog);
  let progress = await continueSession(store, '001', '002', true);
  assert.equal(progress.sessions['001'].completed, true);
  assert.equal(progress.currentSessionId, '002');
  await store.setCurrentSession('004');
  progress = await continueSession(store, '001', '002', false);
  assert.equal(progress.currentSessionId, '004');
  assert.equal(progress.sessions['001'].completed, true);
});
