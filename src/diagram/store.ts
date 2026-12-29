// Lays diagrams out once and remembers the result, both in memory and between visits.
import ELK from 'elkjs/lib/elk-api.js';
import workerUrl from 'elkjs/lib/elk-worker.min.js?url';
import type { DiagramEl } from '../../shared/types.ts';
import { currentLook, type Theme } from '../canvas/colors.ts';
import { faces } from '../lib/faces.ts';
import { idb } from '../lib/idb.ts';
import { draw, layout, setElk, type Drawn, type Laid } from './layout.ts';
import { parse, type Model } from './parse.ts';

const LAYOUT_VERSION = 1; // raise when layout output changes, so remembered results are dropped
let elk: { layout(g: any): Promise<any> } | null = null;
const hash = (s: string) => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) + c) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + s.length.toString(36); };
setElk(async (g) => {
  const key = `elk${LAYOUT_VERSION}:${hash(JSON.stringify(g))}`;
  const kept = await idb.get('layouts', key).catch(() => undefined);
  if (kept) return kept;
  elk ??= new ELK({ workerUrl });
  const out = await elk.layout(g);
  void idb.set('layouts', key, out).catch(() => {});
  return out;
});

interface Entry { laid?: Laid; model: Model; error?: string; drawn: Map<string, Drawn>; used: number }
const cache = new Map<string, Entry>();
const jobs = new Map<string, Promise<void>>();
const listeners = new Set<(key: string) => void>();
export function onLaidOut(fn: (key: string) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export const keyOf = (d: Pick<DiagramEl, 'kind' | 'code'>) => `${d.kind}\n${d.code}`;

const models = new Map<string, Model>();
export function modelOf(d: Pick<DiagramEl, 'kind' | 'code'>): Model {
  const k = keyOf(d);
  let m = models.get(k);
  if (!m) { m = parse(d.kind, d.code); models.set(k, m); if (models.size > 300) models.delete(models.keys().next().value!); }
  return m;
}
/** The finished drawing if there is one. Otherwise starts the work and returns null. */
export function drawnOf(d: DiagramEl, theme: Theme): Drawn | null {
  const k = keyOf(d);
  const e = cache.get(k);
  if (!e?.laid) { if (!e?.error) void ensure(d); return null; }
  e.used = performance.now();
  const dk = theme + currentLook() + (d.moved ? JSON.stringify(d.moved) : '');
  let out = e.drawn.get(dk);
  if (!out) {
    out = draw(e.laid, theme, d.moved);
    if (e.drawn.size > 6) e.drawn.clear();
    e.drawn.set(dk, out);
  }
  return out;
}
export const errorOf = (d: DiagramEl) => cache.get(keyOf(d))?.error;
export function ensure(d: Pick<DiagramEl, 'kind' | 'code'>): Promise<void> {
  const k = keyOf(d);
  if (cache.get(k)?.laid) return Promise.resolve();
  let j = jobs.get(k);
  if (!j) {
    const model = modelOf(d);
    j = faces(d.code).then(() => layout(model)).then(
      (laid) => { cache.set(k, { laid, model, drawn: new Map(), used: performance.now() }); },
      (err) => { cache.set(k, { model, error: String(err?.message ?? err), drawn: new Map(), used: performance.now() }); },
    ).then(() => {
      jobs.delete(k);
      if (cache.size > 400) for (const [key] of [...cache].sort((a, b) => a[1].used - b[1].used).slice(0, 100)) cache.delete(key);
      for (const l of listeners) l(k);
    });
    jobs.set(k, j);
  }
  return j;
}
