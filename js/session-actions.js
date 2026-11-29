export function finishSession(store, sessionId) {
  return store.completeSession(sessionId);
}

export function continueSession(store, sessionId, targetSessionId, advancesCurrent) {
  return store.completeSession(sessionId, advancesCurrent ? targetSessionId : undefined);
}
