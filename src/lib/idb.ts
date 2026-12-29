// A very small IndexedDB wrapper. Holds unsent edits and remembered diagram layouts.
import { EMBED } from './where.ts';
type Store = 'drafts' | 'layouts';
let db: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  if (EMBED) return Promise.reject(new Error('Nothing is stored in an embedded board'));
  db ??= new Promise((ok, fail) => {
    const r = indexedDB.open('unlined', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('drafts'); r.result.createObjectStore('layouts'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { db = null; fail(r.error); };
  });
  return db;
}
async function run<T>(store: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await open();
  return new Promise((ok, fail) => {
    const t = d.transaction(store, mode, mode === 'readwrite' && store === 'drafts' ? { durability: 'strict' } : undefined);
    const r = fn(t.objectStore(store));
    t.commit?.(); // the write goes ahead even if this window closes right now
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => fail(t.error);
  });
}
export const idb = {
  get: (s: Store, k: string): Promise<any> => run(s, 'readonly', (o) => o.get(k)),
  set: (s: Store, k: string, v: unknown) => run(s, 'readwrite', (o) => o.put(v, k)),
  many: (s: Store, keys: string[]): Promise<any[]> => open().then((d) => new Promise((ok, fail) => { const t = d.transaction(s, 'readonly'), o = t.objectStore(s), r = keys.map((k) => o.get(k)); t.oncomplete = () => ok(r.map((x) => x.result)); t.onerror = t.onabort = () => fail(t.error); })),
  setMany: (s: Store, list: [string, unknown][]) => open().then((d) => new Promise<void>((ok, fail) => { const t = d.transaction(s, 'readwrite'), o = t.objectStore(s); for (const [k, v] of list) o.put(v, k); t.oncomplete = () => ok(); t.onerror = t.onabort = () => fail(t.error); })),
  del: (s: Store, k: string) => run(s, 'readwrite', (o) => o.delete(k)),
  keys: (s: Store): Promise<IDBValidKey[]> => run(s, 'readonly', (o) => o.getAllKeys()),
};
