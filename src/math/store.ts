// Finished formulas, by what was typed. The work happens in a worker that only starts when a formula has to be
// drawn for the first time; after that they come from memory, or from the last visit.
import { idb } from '../lib/idb.ts';
import type { Answer, Side } from './tex.ts';
import type { Job } from './tex-worker.ts';

export type { Answer, Maths, Side } from './tex.ts';
const VERSION = 1; // raise when the drawing changes, so that remembered formulas are dropped
const BATCH = 12, PATIENCE = 12_000;
const cache = new Map<string, Answer>(), wanted = new Map<string, Job>(), listeners = new Set<() => void>();
const keyOf = (src: string, display: boolean, side: Side) => `${display ? 'd' : 'i'}${side[0]}${src}`;

/** Called after new formulas are ready. */
export function onMaths(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
/** A finished formula, or null while it is being drawn. Asking is enough to start the work. */
export function mathsOf(src: string, display = true, side: Side = 'center'): Answer | null {
  const k = keyOf(src, display, side), a = cache.get(k);
  if (a) { if (cache.size > 1500) { cache.delete(k); cache.set(k, a); } return a; } // the ones in use stay the youngest
  if (!wanted.has(k)) { wanted.set(k, { src, display, side }); if (!busy) queueMicrotask(flush); }
  return null;
}
/** The same, but only looks. */
export const mathsNow = (src: string, display = true, side: Side = 'center') => cache.get(keyOf(src, display, side)) ?? null;
export async function ensureMaths(src: string, display = true, side: Side = 'center'): Promise<Answer> {
  for (;;) {
    const a = mathsOf(src, display, side);
    if (a) return a;
    await new Promise<void>((ok) => { const off = onMaths(() => { off(); ok(); }); });
  }
}
function keep(k: string, a: Answer) {
  cache.set(k, a);
  if (cache.size > 3000) for (const old of cache.keys()) { cache.delete(old); if (cache.size <= 2500) break; }
}

/** While somebody writes a formula every letter gives another one, and those are not worth remembering. */
let writing = 0;
export function whileWriting() { writing++; let on = true; return () => { if (on) { on = false; writing--; } }; }
const hash = (s: string) => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) + c) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + s.length.toString(36); };
const kept = (k: string) => `tex${VERSION}:${hash(k)}`;

let worker: Worker | null = null, reply: ((out: Answer[] | null) => void) | null = null, busy = false, count = 0, resting = 0;
function start() {
  worker = new Worker(new URL('./tex-worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => { if (data.n === count) reply?.(data.out); };
  worker.onerror = (e) => { e.preventDefault(); stop(); resting = Date.now(); reply?.(null); };
}
function stop() { worker?.terminate(); worker = null; }
function work(jobs: Job[]): Promise<Answer[] | null> {
  if (!worker) start();
  return new Promise((ok) => {
    const t = setTimeout(() => { stop(); reply?.(null); }, PATIENCE);
    reply = (out) => { reply = null; clearTimeout(t); ok(out); };
    worker!.postMessage({ n: ++count, jobs });
  });
}
const LATE: Answer = { error: 'Equations could not be loaded. Check your connection.' };

async function flush() {
  if (busy) return;
  busy = true;
  const looked = new Set<string>();
  while (wanted.size) {
    // What was drawn on an earlier visit is there at once, without the worker.
    const fresh = [...wanted.keys()].filter((k) => !looked.has(k));
    if (fresh.length && !writing) {
      for (const k of fresh) looked.add(k);
      const old = await idb.many('layouts', fresh.map(kept)).catch(() => []);
      let some = false;
      old.forEach((r, i) => { if (r?.k === fresh[i]) { keep(r.k, r.a); wanted.delete(r.k); some = true; } });
      if (some) { tell(); continue; }
    }
    const batch = [...wanted].slice(0, BATCH);
    if (Date.now() - resting < 5000) { await new Promise((ok) => setTimeout(ok, 5000)); continue; } // it could not be fetched just now
    let out = await work(batch.map(([, j]) => j));
    if (!out && !resting && batch.length > 1) { // one of them never ends: find it, and draw the others
      out = [];
      for (const [, j] of batch) out.push((await work([j]))?.[0] ?? { error: 'This equation takes too long to draw' });
    }
    if (!out) {
      const a = resting ? LATE : { error: 'This equation takes too long to draw' };
      for (const [k] of batch) { wanted.delete(k); keep(k, a); if (resting) setTimeout(() => { cache.delete(k); tell(); }, 15_000); }
    } else {
      resting = 0;
      batch.forEach(([k], i) => { wanted.delete(k); keep(k, out[i]); });
      if (!writing) void idb.setMany('layouts', batch.flatMap(([k], i) => ('error' in out[i] ? [] : [[kept(k), { k, a: out[i] }] as [string, unknown]]))).catch(() => {});
    }
    tell();
  }
  busy = false;
}
function tell() { for (const l of [...listeners]) l(); }
