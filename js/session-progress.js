import { PROGRESS_KEY as LEGACY_PROGRESS_KEY } from './progress.js';

export const PREVIOUS_SESSION_PROGRESS_KEY = 'piano-lab.progress.v2';
export const SESSION_PROGRESS_VERSION = 3;
export const READINESS_STATES = ['ready', 'practicing', 'stuck'];

function defaultSessionState(session) {
  return {
    completed: false,
    stepIndex: 0,
    understanding: false,
    playing: false,
    readiness: null,
    stepAssessments: Object.fromEntries(session.steps.map((step) => [step.id, { understands: false, canPlay: false }]))
  };
}

export function createEmptySessionProgress(sessions) {
  return {
    schemaVersion: SESSION_PROGRESS_VERSION,
    resetGeneration: 0,
    currentSessionId: sessions[0]?.id ?? null,
    sessions: Object.fromEntries(sessions.map((session) => [session.id, defaultSessionState(session)])),
    reinforcementHistory: []
  };
}

function normalizeSessionState(value, session) {
  const defaults = defaultSessionState(session);
  const safe = value && typeof value === 'object' ? value : {};
  const stepAssessments = { ...defaults.stepAssessments };
  for (const step of session.steps) {
    const assessment = safe.stepAssessments?.[step.id] ?? {};
    stepAssessments[step.id] = { understands: assessment.understands === true, canPlay: assessment.canPlay === true };
  }
  return {
    completed: safe.completed === true,
    stepIndex: Number.isInteger(safe.stepIndex) ? Math.max(0, Math.min(safe.stepIndex, session.steps.length - 1)) : 0,
    understanding: safe.understanding === true,
    playing: safe.playing === true,
    readiness: READINESS_STATES.includes(safe.readiness) ? safe.readiness : null,
    stepAssessments
  };
}

export function normalizeSessionProgress(value, sessions) {
  const empty = createEmptySessionProgress(sessions);
  const safe = value && [2, SESSION_PROGRESS_VERSION].includes(value.schemaVersion) ? value : {};
  const sessionIds = sessions.map(({ id }) => id);
  const currentSessionId = sessionIds.includes(safe.currentSessionId) ? safe.currentSessionId : empty.currentSessionId;
  const reinforcementHistory = Array.isArray(safe.reinforcementHistory)
    ? safe.reinforcementHistory.filter((entry) => entry && typeof entry.reinforcementId === 'string').map((entry) => ({
      reinforcementId: entry.reinforcementId,
      kind: typeof entry.kind === 'string' ? entry.kind : 'repeat',
      count: Number.isInteger(entry.count) && entry.count > 0 ? entry.count : 1
    }))
    : [];
  return {
    schemaVersion: SESSION_PROGRESS_VERSION,
    resetGeneration: Number.isSafeInteger(safe.resetGeneration) && safe.resetGeneration >= 0 ? safe.resetGeneration : 0,
    currentSessionId,
    sessions: Object.fromEntries(sessions.map((session) => [session.id, normalizeSessionState(safe.sessions?.[session.id], session)])),
    reinforcementHistory
  };
}

export function migrateLegacyProgress(legacy, sessions) {
  const migrated = createEmptySessionProgress(sessions);
  const session = sessions.find(({ id }) => id === '001') ?? sessions[0];
  if (!session || !legacy || typeof legacy !== 'object') return migrated;
  const state = migrated.sessions[session.id];
  state.stepIndex = Number.isInteger(legacy.currentStep) ? Math.max(0, Math.min(legacy.currentStep, session.steps.length - 1)) : 0;
  session.steps.forEach((step, index) => {
    const assessment = legacy.steps?.[index] ?? {};
    state.stepAssessments[step.id] = { understands: assessment.understands === true, canPlay: assessment.canPlay === true };
  });
  const assessments = Object.values(state.stepAssessments);
  state.understanding = assessments.length > 0 && assessments.every(({ understands }) => understands);
  state.playing = assessments.length > 0 && assessments.every(({ canPlay }) => canPlay);
  state.completed = state.understanding && state.playing;
  state.readiness = state.completed ? 'ready' : null;
  migrated.currentSessionId = session.id;
  return migrated;
}

export function createSessionProgressStore(legacyStorage, sessions, {
  repository, onUnavailable = () => {}, onCommit = () => {}
} = {}) {
  let memory = createEmptySessionProgress(sessions);
  let persistent = Boolean(repository);
  let loading;
  let initialized = false;
  let warned = false;

  function useMemory() {
    persistent = false;
    if (!warned) {
      warned = true;
      onUnavailable();
    }
  }

  function readLegacy() {
    const previous = legacyStorage?.getItem(PREVIOUS_SESSION_PROGRESS_KEY);
    if (previous != null) {
      const saved = JSON.parse(previous);
      if (saved?.schemaVersion !== 2) throw new Error('Unsupported previous progress version.');
      return normalizeSessionProgress(saved, sessions);
    }
    const original = legacyStorage?.getItem(LEGACY_PROGRESS_KEY);
    return original == null ? createEmptySessionProgress(sessions) : migrateLegacyProgress(JSON.parse(original), sessions);
  }

  function readRecord(saved) {
    if (saved === undefined) return readLegacy();
    if (saved?.schemaVersion !== SESSION_PROGRESS_VERSION) throw new Error('Unsupported progress version.');
    return normalizeSessionProgress(saved, sessions);
  }

  async function initialize() {
    try {
      memory = persistent ? readRecord(await repository.read()) : readLegacy();
    } catch {
      useMemory();
      try { memory = readLegacy(); } catch { /* Leave unavailable records intact. */ }
    }
    if (!persistent) useMemory();
    initialized = true;
  }

  async function load() {
    loading ??= initialize();
    await loading;
    return memory;
  }

  async function refresh() {
    await load();
    if (persistent) {
      try { memory = readRecord(await repository.read()); } catch { useMemory(); }
    }
    return memory;
  }

  async function update(mutate, { reset = false } = {}) {
    const generation = initialized ? memory.resetGeneration : (await load()).resetGeneration;
    let changed;
    function apply(latest) {
      // An action from a view of the old record cannot recreate data after Reset.
      if (latest.resetGeneration !== generation) return undefined;
      const next = reset ? createEmptySessionProgress(sessions) : JSON.parse(JSON.stringify(latest));
      if (reset) next.resetGeneration = latest.resetGeneration + 1;
      else mutate(next);
      changed = normalizeSessionProgress(next, sessions);
      return changed;
    }

    if (persistent) {
      try {
        const saved = await repository.update((current) => apply(readRecord(current)));
        memory = readRecord(saved);
        if (changed) onCommit(memory);
        return memory;
      } catch {
        useMemory();
      }
    }
    memory = changed ?? apply(memory) ?? memory;
    return memory;
  }

  return {
    load,
    refresh,
    setCurrentSession(sessionId) {
      return update((next) => { if (next.sessions[sessionId]) next.currentSessionId = sessionId; });
    },
    setStepIndex(sessionId, stepIndex) {
      return update((next) => { if (next.sessions[sessionId]) next.sessions[sessionId].stepIndex = stepIndex; });
    },
    setStepAssessment(sessionId, stepId, field, checked) {
      return update((next) => {
        const assessment = next.sessions[sessionId]?.stepAssessments?.[stepId];
        if (assessment && ['understands', 'canPlay'].includes(field)) assessment[field] = Boolean(checked);
      });
    },
    setSessionAssessment(sessionId, field, checked) {
      return update((next) => {
        const state = next.sessions[sessionId];
        if (state && ['understanding', 'playing'].includes(field)) state[field] = Boolean(checked);
      });
    },
    setReadiness(sessionId, readiness) {
      return update((next) => { if (next.sessions[sessionId] && READINESS_STATES.includes(readiness)) next.sessions[sessionId].readiness = readiness; });
    },
    completeSession(sessionId, advanceTo) {
      return update((next) => {
        const index = sessions.findIndex((session) => session.id === sessionId);
        const current = sessions.findIndex((session) => session.id === next.currentSessionId);
        if (index < 0 || index > current) return;
        next.sessions[sessionId].completed = true;
        if (index === current && advanceTo && sessions[index + 1]?.id === advanceTo) next.currentSessionId = advanceTo;
      });
    },
    recordReinforcement(reinforcementId, kind) {
      return update((next) => {
        const existing = next.reinforcementHistory.find((entry) => entry.reinforcementId === reinforcementId && entry.kind === kind);
        if (existing) existing.count += 1;
        else next.reinforcementHistory.push({ reinforcementId, kind, count: 1 });
      });
    },
    reset() { return update(null, { reset: true }); }
  };
}

export function calculateAssessmentProgress(session, state) {
  if (!session?.steps?.length || !state) return 0;
  const checked = session.steps.reduce((total, step) => {
    const assessment = state.stepAssessments?.[step.id] ?? {};
    return total + Number(assessment.understands === true) + Number(assessment.canPlay === true);
  }, 0);
  return Math.round((checked / (session.steps.length * 2)) * 100);
}
