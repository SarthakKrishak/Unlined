// What is on a shared board. Every item carries a version [number, who]. The higher one counts, so copies
// end up the same however late, twice or out of order the messages between them arrive.
import { newer, type Entry, type Version } from '../../sdk/unlined-sdk.js';
import type { El } from '../../shared/types.ts';

const hash = (s: string, h: number) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); h ^= h >>> 15; return Math.imul(h, 0x2c1b3c6d) >>> 0; };
export class Board {
  readonly me: string;
  private clock = 0;
  private items = new Map<string, { v: Version; el: El | null }>();
  private lines = new Map<string, Set<string>>(); // item -> connectors that say they are attached to it
  private a = 0; private b = 0;
  constructor(me: string) { this.me = me; }

  get(id: string): El | null { return this.items.get(id)?.el ?? null; }
  entry(id: string): Entry | null { const i = this.items.get(id); return i ? [id, i.v, i.el] : null; }
  linesOf(id: string): Iterable<string> { return this.lines.get(id) ?? []; }
  all(): Entry[] { return [...this.items].map(([id, i]) => [id, i.v, i.el]); }
  /** Short, and the same for two boards exactly when they hold the same versions. */
  sum(): string { return `${this.items.size}.${this.a.toString(36)}.${this.b.toString(36)}`; }

  /** Something this person did. */
  set(id: string, el: El | null): Entry { const v: Version = [++this.clock, this.me]; this.put(id, v, el); return [id, v, el]; }
  /** Something every copy works out by itself, such as the size of a diagram. It is no change, so the version stays. */
  fill(id: string, el: El): Entry | null { const i = this.items.get(id); if (!i?.el) return null; this.put(id, i.v, el); return [id, i.v, el]; }
  /** What somebody else sent. Returns the items that are news. */
  take(list: Entry[]): string[] {
    const out: string[] = [];
    for (const [id, v, el] of list) { this.clock = Math.max(this.clock, v[0]); if (newer(v, this.items.get(id)?.v)) { this.put(id, v, el); out.push(id); } }
    return out;
  }
  /** What the sender of `list` does not have yet. */
  missing(list: Entry[]): Entry[] { const theirs = new Map(list.map((e) => [e[0], e[1]])); return this.all().filter(([id, v]) => newer(v, theirs.get(id))); }

  /** The ids of what the sender of `list` has newer. */
  lacking(list: Entry[]): string[] { return list.filter(([id, v]) => newer(v, this.items.get(id)?.v)).map((e) => e[0]); }

  private put(id: string, v: Version, el: El | null) {
    const old = this.items.get(id);
    if (old) { this.mark(id, old.v, -1); this.tie(old.el, id, false); }
    this.items.set(id, { v, el }); this.mark(id, v, 1); this.tie(el, id, true);
  }
  private mark(id: string, v: Version, by: 1 | -1) { const k = `${id}|${v[0]}|${v[1]}`; this.a = (this.a + by * hash(k, 0x811c9dc5)) >>> 0; this.b = (this.b + by * hash(k, 0x1b873593)) >>> 0; }
  private tie(el: El | null, id: string, on: boolean) {
    if (el?.type !== 'line') return;
    for (const end of [el.from, el.to]) if (end) { let s = this.lines.get(end.id); if (!s) this.lines.set(end.id, (s = new Set())); if (on) s.add(id); else s.delete(id); }
  }
}
