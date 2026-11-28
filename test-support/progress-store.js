import { createSessionProgressStore } from '../js/session-progress.js';

// The test repository serializes full read-write operations like an object store.
export const TEST_RECORD = 'test.progress';
const repositories = new WeakMap();

export function memoryProgressRepository(storage) {
  let tail = Promise.resolve();
  const read = () => {
    const saved = storage.getItem(TEST_RECORD);
    return saved == null ? undefined : JSON.parse(saved);
  };
  return {
    read: async () => read(),
    update(apply) {
      const result = tail.then(() => {
        const saved = read();
        const next = apply(saved);
        if (next !== undefined) storage.setItem(TEST_RECORD, JSON.stringify(next));
        return next ?? saved;
      });
      tail = result.catch(() => {});
      return result;
    }
  };
}

export function testProgressStore(storage, sessions, options = {}) {
  if (storage && !repositories.has(storage)) repositories.set(storage, memoryProgressRepository(storage));
  return createSessionProgressStore(storage, sessions, { repository: repositories.get(storage), ...options });
}
