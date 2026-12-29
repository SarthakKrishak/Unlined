// The canvas contents. Elements are never mutated: every change makes a new object, which keeps
// undo exact, lets the renderer reuse drawings, and makes "what needs saving" a pointer comparison.
import { uid } from '../../shared/content.ts';
import type { El, LineEl } from '../../shared/types.ts';
import { carryPicture, fit, isFormula, lineLabelBox, routeLine } from './picture.ts';
import { grow, inside, union, type Box } from './shapes.ts';
import { boxOf } from './turn.ts';

export type Changes = Map<string, El | null>;
/** Who a change comes from: this person, a diagram that finished its layout, or other people on a shared board. */
export type By = 'me' | 'layout' | 'others';
interface Step { before: Changes; after: Changes; merge?: string; hold?: object; at: number; sel: string[] }

/** The area an element may paint, which is a little more than its box. */
export function outer(el: El): Box {
  let b = grow(boxOf(el), 'sw' in el ? 10 + el.sw * 4 : 8);
  if (el.type === 'figure') b = { x: b.x, y: b.y - 24, w: Math.max(b.w, 400), h: b.h + 24 };
  if (el.type === 'line') { const l = lineLabelBox(el); if (l) b = union(b, grow(l, 2)); }
  if (el.type === 'icon' && el.label) b = grow(b, 60);
  return b;
}

export class Scene {
  els = new Map<string, El>();
  private sorted: El[] | null = null;
  private index: Map<string, number> | null = null;
  private bound = new Map<string, Set<string>>(); // element -> connectors attached to it
  private past: Step[] = [];
  private future: Step[] = [];
  private subs = new Set<(changed: Changes, before: Changes, by: By) => void>();
  readonly = false;
  /** Set when other people work on the same items. Undo then takes back only what this person changed. */
  shared = false;

  subscribe(fn: (changed: Changes, before: Changes, by: By) => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  get(id: string) { return this.els.get(id); }

  /** Elements from back to front. */
  get list(): El[] {
    if (!this.sorted) {
      this.sorted = [...this.els.values()].sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
      this.index = null;
    }
    return this.sorted;
  }
  topZ() { const l = this.list; return l.length ? l[l.length - 1].z + 1 : 1; }
  bottomZ() { const l = this.list; return l.length ? l[0].z - 1 : 0; }

  load(list: El[]) {
    const before: Changes = new Map([...this.els].map(([id, e]) => [id, e]));
    this.els = new Map(list.map((e) => [e.id, e]));
    this.sorted = null; this.past = []; this.future = [];
    this.bound.clear();
    for (const e of list) this.bind(e, true);
    for (const s of this.subs) s(new Map(this.els), before, 'me');
  }
  private bind(e: El | null | undefined, on: boolean) {
    if (e?.type !== 'line') return;
    for (const a of [e.from, e.to]) if (a) {
      let s = this.bound.get(a.id);
      if (!s) this.bound.set(a.id, (s = new Set()));
      if (on) s.add(e.id); else s.delete(e.id);
    }
  }
  linesOf(ids: Iterable<string>): Set<string> {
    const out = new Set<string>();
    for (const id of ids) for (const l of this.bound.get(id) ?? []) out.add(l);
    return out;
  }

  /** Applies changes as one undoable step. Connectors follow whatever they are attached to. */
  change(input: Changes, o: { history?: boolean; merge?: string; /** What belongs to one movement of the hand is one step back, however long it takes. */ hold?: object; sel?: Iterable<string>; route?: boolean; by?: By } = {}) {
    if (this.readonly || !input.size) return;
    const next: Changes = new Map();
    for (const [id, e] of input) next.set(id, e && fit(e));
    if (o.route !== false) this.reroute(next);
    const before: Changes = new Map();
    for (const id of next.keys()) before.set(id, this.els.get(id) ?? null);
    this.apply(next);
    if (o.history !== false) {
      const last = this.past[this.past.length - 1];
      const now = Date.now();
      if (last && (o.hold ? last.hold === o.hold : o.merge && last.merge === o.merge && now - last.at < 1200)) {
        for (const [id, e] of before) if (!last.before.has(id)) last.before.set(id, e);
        for (const [id, e] of next) last.after.set(id, e);
        last.at = now;
      } else {
        this.past.push({ before, after: next, merge: o.merge, hold: o.hold, at: now, sel: [...(o.sel ?? [])] });
        if (this.past.length > 400) this.past.shift();
      }
      this.future = [];
    }
    for (const s of this.subs) s(next, before, o.by ?? 'me');
  }
  /** Puts in what other people did, exactly as it is. It is not theirs to undo, so it is no step here. */
  take(input: Changes) {
    if (!input.size) return;
    const before: Changes = new Map();
    for (const id of input.keys()) before.set(id, this.els.get(id) ?? null);
    this.apply(input);
    for (const s of this.subs) s(input, before, 'others');
  }
  private reroute(next: Changes) {
    const lookup = (id: string) => { const n = next.get(id); return n === undefined ? this.els.get(id) : n ?? undefined; };
    const touched = new Set<string>();
    for (const [id, e] of next) { if (e?.type === 'line') touched.add(id); for (const l of this.bound.get(id) ?? []) touched.add(l); }
    for (const id of touched) { const l = lookup(id); if (l?.type === 'line') next.set(id, routeLine(l, lookup)); }
  }
  private apply(changes: Changes) {
    let resort = false;
    if (this.sorted && !this.index) this.index = new Map(this.sorted.map((e, i) => [e.id, i]));
    for (const [id, e] of changes) {
      const old = this.els.get(id);
      this.bind(old, false);
      if (!e) { this.els.delete(id); resort ||= !!old; continue; }
      if (old && old.w === e.w && old.h === e.h && (old.x !== e.x || old.y !== e.y || old.rot !== e.rot) && sameLook(old, e)) carryPicture(old, e);
      this.els.set(id, e);
      this.bind(e, true);
      const i = this.index?.get(id);
      if (i === undefined || !old || old.z !== e.z) resort = true;
      else if (this.sorted) this.sorted[i] = e;
    }
    if (resort) { this.sorted = null; this.index = null; }
  }

  canUndo() { return this.past.length > 0; }
  canRedo() { return this.future.length > 0; }
  undo(): string[] | null { return this.travel(this.past, this.future, 'before'); }
  redo(): string[] | null { return this.travel(this.future, this.past, 'after'); }
  private travel(from: Step[], to: Step[], side: 'before' | 'after'): string[] | null {
    if (this.readonly) return null;
    const s = from.pop();
    if (!s) return null;
    to.push(s);
    s.merge = undefined;
    const target = s[side], left = s[side === 'before' ? 'after' : 'before'];
    const next: Changes = new Map([...target].map(([id, to]) => { const e = this.shared ? rebase(this.els.get(id) ?? null, left.get(id) ?? null, to) : to; return [id, e && (e.type === 'diagram' || isFormula(e)) ? fit(e) : e]; }));
    if (this.shared) this.reroute(next);
    const old: Changes = new Map();
    for (const id of next.keys()) old.set(id, this.els.get(id) ?? null);
    this.apply(next);
    for (const f of this.subs) f(next, old, 'me');
    return [...target].filter(([, e]) => e).map(([id]) => id);
  }

  /** Everything belonging with the given elements: their groups, and the contents of figures. */
  expand(ids: Iterable<string>, figures = false): Set<string> {
    const out = new Set(ids);
    const groups = new Set<string>();
    for (const id of out) { const g = this.els.get(id)?.group; if (g) groups.add(g); }
    if (groups.size) for (const e of this.els.values()) if (e.group && groups.has(e.group)) out.add(e.id);
    if (figures) for (const id of [...out]) { const f = this.els.get(id); if (f?.type === 'figure') for (const e of this.within(f)) out.add(e.id); }
    return out;
  }
  within(f: Box): El[] {
    const out: El[] = [];
    for (const e of this.els.values()) if (e !== f && !e.locked && inside(f, boxOf(e))) out.push(e);
    return out;
  }
  /** Whether something lies within this item, which makes it a frame around other things. Lines across it do not count. */
  holds(f: El): boolean {
    const b = boxOf(f);
    for (const e of this.els.values()) if (e !== f && e.type !== 'line' && inside(b, boxOf(e))) return true;
    return false;
  }
  bounds(ids?: Iterable<string>): Box | null {
    let b: Box | null = null;
    for (const e of ids ? [...ids].map((i) => this.els.get(i)) : this.els.values()) if (e) b = union(b, boxOf(e));
    return b;
  }
  /** Copies elements with new ids, keeping groups and connections between them intact. */
  clone(list: El[], dx: number, dy: number): El[] {
    const ids = new Map(list.map((e) => [e.id, uid()])), groups = new Map<string, string>();
    let z = this.topZ();
    return [...list].sort((a, b) => a.z - b.z).map((e) => {
      const c = { ...e, id: ids.get(e.id)!, x: e.x + dx, y: e.y + dy, z: z++ } as El;
      delete c.locked;
      if (c.group) { if (!groups.has(c.group)) groups.set(c.group, uid()); c.group = groups.get(c.group); }
      return c.type === 'line' ? shiftLine(c, dx, dy, (id) => ids.get(id)) : c;
    });
  }
}
/** Goes from one state of an item to another, but keeps what somebody else has changed on it since. */
function rebase(now: El | null, from: El | null, to: El | null): El | null {
  if (now === from || !to || !from) return to;
  if (!now) return null; // somebody deleted it
  const out: any = { ...now }, a: any = from, b: any = to;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k] && JSON.stringify(a[k]) !== JSON.stringify(b[k])) { if (b[k] === undefined) delete out[k]; else out[k] = b[k]; }
  return out;
}
export function shiftLine(l: LineEl, dx: number, dy: number, remap?: (id: string) => string | undefined): LineEl {
  const m = (p: [number, number]): [number, number] => [p[0] + dx, p[1] + dy];
  const out: LineEl = { ...l, a: m(l.a), b: m(l.b) };
  if (l.bend) out.bend = m(l.bend);
  if (l.path) out.path = l.path.map(m);
  if (remap) for (const k of ['from', 'to'] as const) { const a = l[k]; const id = a && remap(a.id); if (a && id) out[k] = { ...a, id }; else delete out[k]; }
  return out;
}
export function moveEl(e: El, dx: number, dy: number): El {
  const m = { ...e, x: e.x + dx, y: e.y + dy };
  return m.type === 'line' ? shiftLine(m, dx, dy) : m;
}
const PLACE = new Set(['x', 'y', 'z', 'rot']);
function sameLook(a: any, b: any): boolean {
  for (const k in b) if (!PLACE.has(k) && a[k] !== b[k]) return false;
  for (const k in a) if (!PLACE.has(k) && !(k in b)) return false;
  return true;
}
