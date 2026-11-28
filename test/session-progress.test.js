import { TEST_RECORD, testProgressStore } from '../test-support/progress-store.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROGRESS_KEY as LEGACY_PROGRESS_KEY } from '../js/progress.js';
import { sessionCatalog } from '../js/session-catalog.js';
import { PREVIOUS_SESSION_PROGRESS_KEY, calculateAssessmentProgress } from '../js/session-progress.js';

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    value: (key) => values.get(key)
  };
}

test('session progress keeps completion, assessments, readiness, and current position independent', async () => {
  const storage = memoryStorage();
  const store = testProgressStore(storage, sessionCatalog);
  await store.setStepAssessment('001', 'discover-keyboard', 'understands', true);
  await store.setSessionAssessment('001', 'understanding', true);
  await store.setReadiness('001', 'stuck');
  await store.completeSession('001');
  const progress = await store.load();
  assert.equal(progress.currentSessionId, '001');
  assert.equal(progress.sessions['001'].completed, true);
  assert.equal(progress.sessions['001'].understanding, true);
  assert.equal(progress.sessions['001'].playing, false);
  assert.equal(progress.sessions['001'].readiness, 'stuck');
  assert.equal(progress.sessions['001'].stepAssessments['discover-keyboard'].understands, true);
});

test('completion and independent reflection state survive a new store instance', async () => {
  const storage = memoryStorage();
  const first = testProgressStore(storage, sessionCatalog);
  await first.setSessionAssessment('001', 'understanding', true);
  await first.setReadiness('001', 'practicing');
  await first.completeSession('001');
  const reloaded = await testProgressStore(storage, sessionCatalog).load();
  assert.equal(reloaded.sessions['001'].completed, true);
  assert.equal(reloaded.sessions['001'].understanding, true);
  assert.equal(reloaded.sessions['001'].playing, false);
  assert.equal(reloaded.sessions['001'].readiness, 'practicing');
});

test('repeating a completed session changes its step without erasing completion or reflections', async () => {
  const store = testProgressStore(memoryStorage(), sessionCatalog);
  await store.completeSession('001');
  await store.setSessionAssessment('001', 'playing', true);
  await store.setStepIndex('001', 4);
  const repeated = await store.setStepIndex('001', 0);
  assert.equal(repeated.sessions['001'].stepIndex, 0);
  assert.equal(repeated.sessions['001'].completed, true);
  assert.equal(repeated.sessions['001'].playing, true);
});

test('self-assessment percentage is independent from position, repeat, and completion', async () => {
  const store = testProgressStore(memoryStorage(), sessionCatalog);
  await store.setStepAssessment('001', 'discover-keyboard', 'understands', true);
  await store.setStepAssessment('001', 'discover-keyboard', 'canPlay', true);
  await store.setStepIndex('001', 4);
  await store.completeSession('001');
  const atEnd = (await store.load()).sessions['001'];
  assert.equal(calculateAssessmentProgress(sessionCatalog[0], atEnd), 20);
  const repeated = (await store.setStepIndex('001', 0)).sessions['001'];
  assert.equal(repeated.completed, true);
  assert.equal(calculateAssessmentProgress(sessionCatalog[0], repeated), 20);
});

test('revisiting a prior session reads its preserved assessment percentage', async () => {
  const sessions = [
    { id: '001', steps: [{ id: 'one' }, { id: 'two' }] },
    { id: '002', steps: [{ id: 'three' }] }
  ];
  const store = testProgressStore(memoryStorage(), sessions);
  await store.setStepAssessment('001', 'one', 'understands', true);
  await store.setStepAssessment('001', 'one', 'canPlay', true);
  await store.setCurrentSession('002');
  await store.setStepIndex('001', 0);
  const progress = await store.load();
  assert.equal(progress.currentSessionId, '002');
  assert.equal(calculateAssessmentProgress(sessions[0], progress.sessions['001']), 50);
});

test('v0.1 progress migrates without modifying the legacy storage record', async () => {
  const legacy = JSON.stringify({ currentStep: 2, steps: { 0: { understands: true, canPlay: true }, 2: { understands: true, canPlay: false } } });
  const storage = memoryStorage({ [LEGACY_PROGRESS_KEY]: legacy });
  const store = testProgressStore(storage, sessionCatalog);
  const progress = await store.load();
  assert.equal(progress.sessions['001'].stepIndex, 2);
  assert.deepEqual(progress.sessions['001'].stepAssessments['discover-keyboard'], { understands: true, canPlay: true });
  assert.deepEqual(progress.sessions['001'].stepAssessments['learn-five-notes'], { understands: true, canPlay: false });
  assert.equal(progress.sessions['001'].completed, false);
  assert.equal(calculateAssessmentProgress(sessionCatalog[0], progress.sessions['001']), 30);
  assert.equal(storage.value(LEGACY_PROGRESS_KEY), legacy);
  await store.setReadiness('001', 'practicing');
  assert.ok(storage.value(TEST_RECORD));
  assert.equal(storage.value(LEGACY_PROGRESS_KEY), legacy);
});

test('reset writes a fresh current record so legacy progress is preserved but not re-imported', async () => {
  const legacy = JSON.stringify({ currentStep: 4, steps: { 4: { understands: true, canPlay: true } } });
  const storage = memoryStorage({ [LEGACY_PROGRESS_KEY]: legacy });
  const store = testProgressStore(storage, sessionCatalog);
  await store.load();
  const reset = await store.reset();
  assert.equal(reset.sessions['001'].stepIndex, 0);
  assert.equal(storage.value(LEGACY_PROGRESS_KEY), legacy);
  assert.equal(JSON.parse(storage.value(TEST_RECORD)).sessions['001'].stepIndex, 0);
});

test('reinforcement history is supportive metadata and does not alter completion', async () => {
  const store = testProgressStore(memoryStorage(), sessionCatalog);
  await store.recordReinforcement('RF-KG-1', 'stuck');
  const progress = await store.recordReinforcement('RF-KG-1', 'stuck');
  assert.deepEqual(progress.reinforcementHistory, [{ reinforcementId: 'RF-KG-1', kind: 'stuck', count: 2 }]);
  assert.equal(progress.sessions['001'].completed, false);
});

test('session progress remains in memory when storage reads or writes fail', async () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const store = testProgressStore(blocked, sessionCatalog);
  await store.setReadiness('001', 'practicing');
  await store.setStepIndex('001', 3);
  assert.equal((await store.load()).sessions['001'].readiness, 'practicing');
  assert.equal((await store.load()).sessions['001'].stepIndex, 3);
});

test('a failed write cannot let stale storage replace in-session progress', async () => {
  const saved = JSON.stringify({ schemaVersion: 3, currentSessionId: '001', sessions: { '001': { stepIndex: 1 } }, reinforcementHistory: [] });
  const failing = { getItem: (key) => key === TEST_RECORD ? saved : null, setItem() { throw new Error('quota'); } };
  const store = testProgressStore(failing, sessionCatalog);
  assert.equal((await store.load()).sessions['001'].stepIndex, 1);
  await store.setStepIndex('001', 4);
  assert.equal((await store.load()).sessions['001'].stepIndex, 4);
});

test('an unknown future schema is never overwritten by this version', async () => {
  const future = JSON.stringify({ schemaVersion: 4, futureData: { keep: true } });
  const storage = memoryStorage({ [TEST_RECORD]: future });
  const store = testProgressStore(storage, sessionCatalog);
  await store.load();
  await store.setStepIndex('001', 3);
  assert.equal((await store.load()).sessions['001'].stepIndex, 3);
  assert.equal(storage.value(TEST_RECORD), future);
});

test('an existing four-session v2 record gains new session defaults without losing saved progress', async () => {
  const oldCatalog = sessionCatalog.slice(0, 4);
  const oldStore = testProgressStore(memoryStorage(), oldCatalog);
  await oldStore.setCurrentSession('004');
  await oldStore.setSessionAssessment('002', 'understanding', true);
  await oldStore.completeSession('001');
  const saved = JSON.stringify(await oldStore.load());
  const expanded = await testProgressStore(memoryStorage({ [TEST_RECORD]: saved }), sessionCatalog).load();
  assert.equal(expanded.currentSessionId, '004');
  assert.equal(expanded.sessions['001'].completed, true);
  assert.equal(expanded.sessions['002'].understanding, true);
  assert.equal(expanded.sessions['005'].completed, false);
  assert.equal(expanded.sessions['010'].stepIndex, 0);
});

test('an existing ten-session v2 record gains Sessions 011–016 without losing saved progress', async () => {
  const oldCatalog = sessionCatalog.slice(0, 10);
  const storage = memoryStorage();
  const oldStore = testProgressStore(storage, oldCatalog);
  await oldStore.setCurrentSession('010');
  await oldStore.setReadiness('010', 'ready');
  await oldStore.completeSession('010');
  const expanded = await testProgressStore(storage, sessionCatalog).load();
  assert.equal(expanded.currentSessionId, '010');
  assert.equal(expanded.sessions['010'].completed, true);
  assert.equal(expanded.sessions['010'].readiness, 'ready');
  assert.equal(expanded.sessions['011'].completed, false);
  assert.equal(expanded.sessions['016'].stepIndex, 0);
});

test('an existing twenty-session record gains Sessions 021–024 without losing saved progress', async () => {
  const oldCatalog = sessionCatalog.slice(0, 20);
  const storage = memoryStorage();
  const oldStore = testProgressStore(storage, oldCatalog);
  await oldStore.setCurrentSession('020');
  await oldStore.setReadiness('020', 'practicing');
  await oldStore.completeSession('019');
  const expanded = await testProgressStore(storage, sessionCatalog).load();
  assert.equal(expanded.currentSessionId, '020');
  assert.equal(expanded.sessions['019'].completed, true);
  assert.equal(expanded.sessions['020'].readiness, 'practicing');
  assert.equal(expanded.sessions['021'].completed, false);
  assert.equal(expanded.sessions['024'].stepIndex, 0);
});

test('progress and independent readiness survive reload across all twenty-four sessions', async () => {
  const storage = memoryStorage();
  const store = testProgressStore(storage, sessionCatalog);
  for (const session of sessionCatalog) {
    await store.setCurrentSession(session.id);
    await store.setSessionAssessment(session.id, 'understanding', session.id !== '003');
    await store.setSessionAssessment(session.id, 'playing', session.id === '001' || session.id === '004');
    await store.setReadiness(session.id, session.id === '002' ? 'stuck' : 'practicing');
    await store.completeSession(session.id);
  }
  await store.setCurrentSession('024');
  const reloaded = await testProgressStore(storage, sessionCatalog).load();
  assert.equal(reloaded.currentSessionId, '024');
  assert.equal(reloaded.sessions['002'].readiness, 'stuck');
  assert.equal(reloaded.sessions['003'].understanding, false);
  assert.equal(reloaded.sessions['004'].playing, true);
  assert.equal(reloaded.sessions['024'].readiness, 'practicing');
  assert.equal(Object.values(reloaded.sessions).every(({ completed }) => completed), true);
});

test('interleaved stale tabs preserve completion, field edits and counted reinforcement', async () => {
  const storage = memoryStorage();
  const a = testProgressStore(storage, sessionCatalog);
  const b = testProgressStore(storage, sessionCatalog);
  await a.load();
  await b.load();
  const reloaded = () => testProgressStore(storage, sessionCatalog).load();

  await a.setSessionAssessment('001', 'understanding', true);
  await a.setReadiness('001', 'stuck');
  await a.completeSession('001', '002');
  await b.setStepIndex('001', 2);
  let saved = await reloaded();
  assert.equal(saved.currentSessionId, '002');
  assert.equal(saved.sessions['001'].completed, true);
  assert.equal(saved.sessions['001'].stepIndex, 2);
  assert.equal(saved.sessions['001'].understanding, true);
  assert.equal(saved.sessions['001'].readiness, 'stuck');

  await Promise.all([
    a.setStepAssessment('001', 'discover-keyboard', 'understands', true),
    b.setStepAssessment('001', 'discover-keyboard', 'canPlay', true),
    a.recordReinforcement('RF-KG-1', 'stuck'),
    b.recordReinforcement('RF-KG-1', 'stuck')
  ]);
  saved = await reloaded();
  assert.deepEqual(saved.sessions['001'].stepAssessments['discover-keyboard'], { understands: true, canPlay: true });
  assert.deepEqual(saved.reinforcementHistory, [{ reinforcementId: 'RF-KG-1', kind: 'stuck', count: 2 }]);

  await Promise.all([
    a.setSessionAssessment('001', 'understanding', true),
    b.setSessionAssessment('001', 'understanding', false)
  ]);
  assert.equal((await reloaded()).sessions['001'].understanding, false);
  assert.equal((await reloaded()).sessions['001'].stepAssessments['discover-keyboard'].canPlay, true);
  assert.equal((await a.refresh()).sessions['001'].understanding, false);
});

test('Reset invalidates queued old-generation actions and preserves the previous formats', async () => {
  const v2 = JSON.stringify({
    schemaVersion: 2, currentSessionId: '025',
    sessions: { '024': { completed: true, understanding: true }, '025': { stepIndex: 1, readiness: 'practicing' } }
  });
  const storage = memoryStorage({ [PREVIOUS_SESSION_PROGRESS_KEY]: v2 });
  const a = testProgressStore(storage, sessionCatalog);
  const b = testProgressStore(storage, sessionCatalog);
  assert.equal((await a.load()).sessions['024'].completed, true);
  assert.equal((await b.load()).sessions['025'].readiness, 'practicing');
  await a.setSessionAssessment('025', 'playing', true);
  assert.equal((await testProgressStore(storage, sessionCatalog).load()).sessions['024'].understanding, true);

  const pendingReset = a.reset();
  const staleCompletion = b.completeSession('025', '026');
  const staleCheck = b.setSessionAssessment('025', 'understanding', true);
  const [reset, completion, check] = await Promise.all([pendingReset, staleCompletion, staleCheck]);
  assert.equal(reset.resetGeneration, 1);
  assert.deepEqual(completion, reset);
  assert.deepEqual(check, reset);
  assert.equal((await testProgressStore(storage, sessionCatalog).load()).currentSessionId, '001');
  assert.equal(storage.value(PREVIOUS_SESSION_PROGRESS_KEY), v2);
  await b.setStepIndex('001', 1);
  assert.equal((await testProgressStore(storage, sessionCatalog).load()).sessions['001'].stepIndex, 1);
});

test('unavailable persistence keeps practice in memory and leaves browser storage alone', async () => {
  const previous = JSON.stringify({ schemaVersion: 2, currentSessionId: '002', sessions: { '001': { completed: true } } });
  const storage = memoryStorage({ [PREVIOUS_SESSION_PROGRESS_KEY]: previous });
  for (const repository of [null, { read: () => Promise.reject(new Error('unavailable')) }]) {
    let warnings = 0;
    const store = testProgressStore(storage, sessionCatalog, { repository, onUnavailable: () => { warnings += 1; } });
    assert.equal((await store.load()).sessions['001'].completed, true);
    await store.setSessionAssessment('002', 'playing', true);
    assert.equal((await store.refresh()).sessions['002'].playing, true);
    assert.equal(warnings, 1);
    assert.equal(storage.value(TEST_RECORD), undefined);
    assert.equal(storage.value(PREVIOUS_SESSION_PROGRESS_KEY), previous);
  }
});
