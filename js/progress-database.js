export const PROGRESS_DATABASE = 'piano-lab.learning';
export const PROGRESS_STORE = 'progress';
export const PROGRESS_RECORD = 'sessions';

// All tabs transact on this single IndexedDB object-store scope.
export function createProgressRepository(indexedDB) {
  if (!indexedDB) return null;
  let connection;

  function connect() {
    connection ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(PROGRESS_DATABASE, 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore(PROGRESS_STORE);
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Browser progress database is blocked.'));
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => database.close();
        if (blocked) database.close();
        else resolve(database);
      };
    });
    return connection;
  }

  async function transact(mutate) {
    const database = await connect();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(PROGRESS_STORE, mutate ? 'readwrite' : 'readonly');
      const records = transaction.objectStore(PROGRESS_STORE);
      const request = records.get(PROGRESS_RECORD);
      let value;
      let failure;
      request.onsuccess = () => {
        value = request.result;
        if (!mutate) return;
        try {
          const next = mutate(value);
          if (next !== undefined) {
            records.put(next, PROGRESS_RECORD);
            value = next;
          }
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(value);
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Progress transaction aborted.'));
    });
  }

  return { read: () => transact(), update: transact };
}
