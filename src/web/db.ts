// The website's page store: one IndexedDB database per browser, shared by every open tab.
import { HttpError } from '../../shared/page.ts';

const NAME = 'unlined-pages', VERSION = 1;
export type StoreName = 'heads' | 'content' | 'journal' | 'text' | 'vinfo' | 'vdata' | 'trash' | 'trashed' | 'folders' | 'assets' | 'kv' | 'copies';
const ALL: StoreName[] = ['heads', 'content', 'journal', 'text', 'vinfo', 'vdata', 'trash', 'trashed', 'folders', 'assets', 'kv', 'copies'];

let db: Promise<IDBDatabase> | null = null;
/** Called when a newer version of the app needs to change the database, so this tab has to reload. */
let onOutdated = () => {};
export function whenOutdated(fn: () => void) { onOutdated = fn; }

function open(): Promise<IDBDatabase> {
  db ??= new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of ALL) {
        if (d.objectStoreNames.contains(s)) continue;
        const st = d.createObjectStore(s);
        if (s === 'text') st.createIndex('links', 'links', { multiEntry: true });
      }
    };
    r.onsuccess = () => {
      r.result.onclose = () => { db = null; };
      r.result.onversionchange = () => { r.result.close(); db = null; onOutdated(); };
      ok(r.result);
    };
    r.onerror = () => { db = null; fail(explain(r.error)); };
  });
  return db;
}

/** Says what went wrong in words a person can act on. */
export function explain(e: unknown): Error {
  if (e instanceof HttpError) return e;
  const n = (e as DOMException | null)?.name;
  if (n === 'QuotaExceededError') return new HttpError(507, 'This browser has no room left. Free some disk space, or empty the trash');
  if (n === 'InvalidStateError' || n === 'SecurityError') return new HttpError(503, 'This browser does not let the site store pages. Private windows and some privacy settings block it');
  return e instanceof Error ? e : new Error('The browser could not save this');
}

const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
export class Tx {
  private t: IDBTransaction;
  constructor(t: IDBTransaction) { this.t = t; }
  get<T = any>(s: StoreName, k: IDBValidKey): Promise<T | undefined> { return ask(this.t.objectStore(s).get(k)); }
  all<T = any>(s: StoreName, range?: IDBKeyRange): Promise<T[]> { return ask(this.t.objectStore(s).getAll(range)); }
  keys(s: StoreName, range?: IDBKeyRange): Promise<IDBValidKey[]> { return ask(this.t.objectStore(s).getAllKeys(range)); }
  byLink(id: string): Promise<IDBValidKey[]> { return ask(this.t.objectStore('text').index('links').getAllKeys(id)); }
  put(s: StoreName, v: unknown, k: IDBValidKey) { this.t.objectStore(s).put(v, k); }
  del(s: StoreName, k: IDBValidKey | IDBKeyRange) { this.t.objectStore(s).delete(k); }
}

/** Runs one all-or-nothing step. It resolves only once the browser says the step is on disk, except in
 *  bulk, where the source is still there to try again from. */
export async function tx<T>(stores: StoreName[], mode: 'readonly' | 'readwrite', fn: (t: Tx) => Promise<T> | T, bulk = false): Promise<T> {
  for (let tries = 0; ; tries++) {
    let t: IDBTransaction;
    try { t = (await open()).transaction(stores, mode, mode === 'readwrite' && !bulk ? { durability: 'strict' } : undefined); } catch (e: any) {
      db = null; // the browser closed the connection behind our back, which Safari does after sleep
      if (e?.name === 'InvalidStateError' && tries < 2) continue;
      throw explain(e);
    }
    const done = new Promise<void>((ok, fail) => { t.oncomplete = () => ok(); t.onabort = () => fail(t.error ?? new Error('stopped')); });
    let v: T;
    try { v = await fn(new Tx(t)); } catch (e) { done.catch(() => {}); try { t.abort(); } catch { /* it already ended */ } throw explain(e instanceof HttpError ? e : (t.error ?? e)); }
    try { await done; } catch (e) { throw explain(e); }
    return v;
  }
}
/** All keys that start with this page's id, in stores keyed by [page, something]. */
export const within = (id: string) => IDBKeyRange.bound([id], [id, []]);
