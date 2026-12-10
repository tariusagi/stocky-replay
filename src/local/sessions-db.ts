/** Replay sessions kept in this browser's IndexedDB: one record per session, the whole of it. */

const DB_NAME = 'stocky-replay';
const STORE = 'sessions';

export interface StoredSession {
  id: string;
  name: string;
  description: string;
  reviewComment: unknown;
  symbolId: string;
  initialBalance: string;
  startTime: number;
  cursorTime: number;
  initialInterval: string;
  baseInterval: string;
  randomStart: boolean;
  hideDates: boolean;
  hideSymbol: boolean;
  disableReset: boolean;
  fillMode: string;
  feePct: number;
  sellTaxPct: number;
  equity: string;
  realizedPnl: string;
  lockedAt: number | null;
  createdAt: number;
  lastActiveAt: number;
  state: unknown;
  chart: unknown;
  drawings: unknown;
}

let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!opened) {
    opened = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    opened.catch(() => {
      opened = null;
    });
  }
  return opened;
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const request = work(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }),
  );
}

export const sessionsDb = {
  all: () => run<StoredSession[]>('readonly', (store) => store.getAll()),
  get: (id: string) => run<StoredSession | undefined>('readonly', (store) => store.get(id)),
  put: (session: StoredSession) => run('readwrite', (store) => store.put(session)).then(() => undefined),
  delete: (id: string) => run('readwrite', (store) => store.delete(id)).then(() => undefined),
};
