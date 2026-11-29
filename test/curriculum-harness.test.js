import assert from 'node:assert/strict';
import test from 'node:test';
import { sessionCatalog } from '../js/session-catalog.js';
import { SESSION_PROGRESS_VERSION, normalizeSessionProgress } from '../js/session-progress.js';
import { availableSessionIds, continueTarget } from '../js/session-navigation.js';
import { appendProbe } from '../test-support/curriculum-extension.js';
import { lessonFixture, resolveLesson, seedProgress } from '../test-support/curriculum-fixture.js';
import { assertStableCatalog, selectLessons } from '../test-support/curriculum-scope.js';

test('test fixtures resolve a published step and keep completion, assessments and readiness independent', () => {
  const first = lessonFixture(sessionCatalog, { state: 'first-time' });
  assert.equal(first.schemaVersion, SESSION_PROGRESS_VERSION);
  assert.deepEqual(availableSessionIds(sessionCatalog, first), [sessionCatalog[0].id]);
  const item = sessionCatalog.at(-1);
  const last = item.steps.at(-1);
  for (const state of ['in-progress', 'completed', 'practicing', 'stuck']) {
    const record = lessonFixture(sessionCatalog, { sessionId: item.id, stepId: last.id, state });
    assert.deepEqual(record, normalizeSessionProgress(record, sessionCatalog));
    const saved = record.sessions[item.id];
    assert.equal(record.currentSessionId, item.id);
    assert.equal(saved.stepIndex, item.steps.length - 1);
    assert.equal(saved.completed, state === 'completed');
    assert.equal(saved.readiness, ['practicing', 'stuck'].includes(state) ? state : null);
    assert.deepEqual(saved.stepAssessments[last.id], { understands: true, canPlay: false });
    assert.equal(saved.understanding, true);
    assert.equal(saved.playing, false);
    assert.ok(item.prerequisites.every((id) => record.sessions[id].completed));
  }
  assert.throws(() => resolveLesson(sessionCatalog, 'not-published'), /Unknown published session/);
  assert.throws(() => resolveLesson(sessionCatalog, item.id, 'not-published'), /Unknown step/);
  assert.throws(() => lessonFixture(sessionCatalog, { sessionId: item.id, state: 'first-time' }), /first published step/);
});

test('fixture seeding rejects an incorrect schema and guards the document origin before writing', async () => {
  const source = [];
  const page = {
    origin: 'http://127.0.0.1:23000',
    navigate: async (path) => { assert.equal(path, '/__fixture__'); },
    evaluate: async (expression) => { source.push(expression); }
  };
  await assert.rejects(seedProgress(page, { schemaVersion: 2 }), /current progress schema/);
  await seedProgress(page, lessonFixture(sessionCatalog, { state: 'first-time' }));
  assert.equal(source.length, 1);
  assert.match(source[0], /location\.href !== "http:\/\/127\.0\.0\.1:23000\/__fixture__"/);
  assert.match(source[0], /store\.put\(/);
});

test('catalog selections follow chapter, changed data, shared dependencies and append-only identity', () => {
  const baseline = { catalog: sessionCatalog, changedFiles: [] };
  const initial = sessionCatalog[0];
  assert.ok(selectLessons(sessionCatalog, { chapter: String(initial.chapter).padStart(2, '0') }, baseline)
    .every(({ session }) => session.chapter === initial.chapter));
  assert.deepEqual(selectLessons(sessionCatalog, { session: initial.id, step: initial.steps.at(-1).id }, baseline)[0].indexes,
    [initial.steps.length - 1]);
  assert.deepEqual(selectLessons(sessionCatalog, { changed: true }, baseline), []);
  const typo = [{ ...initial, title: 'Changed title for this test' }, ...sessionCatalog.slice(1)];
  assert.deepEqual(selectLessons(typo, { changed: true }, baseline).map(({ session }) => session.id), [initial.id]);
  assert.equal(selectLessons(typo, { changed: true }, { ...baseline, changedFiles: ['js/session-renderer.js'] }).length, sessionCatalog.length);

  const broken = [{ ...initial, steps: [{ ...initial.steps[0], id: 'changed-id' }, ...initial.steps.slice(1)] }, ...sessionCatalog.slice(1)];
  assert.throws(() => assertStableCatalog(broken, sessionCatalog), /Published step IDs or order changed/);
});

test('a hypothetical next chapter is discovered and accepts both migrated and directly tested progress', () => {
  const expanded = appendProbe(sessionCatalog);
  const previous = sessionCatalog.at(-1);
  const next = expanded.at(-1);
  assertStableCatalog(expanded, sessionCatalog);
  assert.deepEqual(selectLessons(expanded, { changed: true }, { catalog: sessionCatalog, changedFiles: ['js/session-catalog.js'] })
    .map(({ session }) => session.id), [next.id]);
  const old = lessonFixture(sessionCatalog, { sessionId: previous.id, stepId: previous.steps.at(-1).id, state: 'completed' });
  const upgraded = normalizeSessionProgress(old, expanded);
  for (const [id, saved] of Object.entries(old.sessions)) assert.deepEqual(upgraded.sessions[id], saved);
  assert.ok(!availableSessionIds(expanded, upgraded).includes(next.id));
  assert.deepEqual(continueTarget(previous.id, expanded, upgraded), { sessionId: next.id, advancesCurrent: true });
  const direct = lessonFixture(expanded, { sessionId: next.id, stepId: next.steps.at(-1).id });
  assert.equal(direct.currentSessionId, next.id);
  assert.equal(direct.sessions[next.id].stepIndex, next.steps.length - 1);
});
