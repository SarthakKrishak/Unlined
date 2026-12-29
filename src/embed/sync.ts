// Keeps the boards of everybody in a room the same, over a connection that only has to carry text.
// Messages may be lost, repeated or late: items carry versions, and boards compare their sums now and then.
import type { MessageKind } from '../../sdk/unlined-sdk.js';
import type { Entry } from '../../sdk/unlined-sdk.js';
import type { El } from '../../shared/types.ts';
import { uid } from '../../shared/content.ts';
import type { Board } from './board.ts';
import { clean, cleanEntries } from './clean.ts';

export interface Who { id: string; name: string; color: string; ro: boolean }
export type Live = { t: 'pen'; id: string; color: string; sw: number; pts: number[] } | { t: 'new'; el: El } | { t: 'move'; ids: string[]; dx: number; dy: number };
/** What somebody points at, has selected, looks at and is in the middle of. */
export interface State { at: [number, number] | null; sel: string[]; view: [number, number, number, number] | null; live: Live | null }
export interface Peer extends State { client: string; who: Who; n: number; seen: number; away: boolean; sum: string; size: number; apart: number; tries: number; next: number }

const BEAT = 5000, GONE = 16_000, GONE_AWAY = 100_000, BATCH = 50, MAX = 14_000, PEERS = 500, BUFFER = 64e6;
const HUES = ['#E5484D', '#2F7DE1', '#1F9D66', '#C2570C', '#8E4EC6', '#0E8C9B', '#C13584', '#8A6D00'];
const hashed = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0; return h; };
export function whoOf(u: any, client: string, ro: boolean): Who {
  const id = typeof u?.id === 'string' || typeof u?.id === 'number' ? String(u.id).slice(0, 200) : client;
  return { id: id || client, name: (typeof u?.name === 'string' && u.name.trim().slice(0, 60)) || 'Guest', color: /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(u?.color) ? u.color : HUES[hashed(id || client) % HUES.length], ro };
}

export interface Wires {
  /** Hands a message to the connection. */
  send(text: string, kind: MessageKind): void;
  /** Items that came from others. `all` if somebody handed over what was already there. */
  news(ids: string[], all: boolean): void;
  /** Items that changed here, in batches. */
  mine(list: Entry[]): void;
  /** Somebody came, went or changed their name. */
  people(): void;
  /** Somebody pointed elsewhere, or draws. */
  moved(p: Peer): void;
}

export class Sync {
  readonly peers = new Map<string, Peer>();
  who: Who;
  max = MAX;
  private board: Board; private o: Wires;
  private on = false; private n = 0; private sent = 0; private hidden = false;
  private dirty = new Map<string, Entry>();
  private state: State = { at: null, sel: [], view: null, live: null }; private told: State = this.state; private penSent = 0;
  private timer: ReturnType<typeof setTimeout> | undefined; private beat: ReturnType<typeof setInterval> | undefined;
  private answers = new Map<string, ReturnType<typeof setTimeout>>();
  private parts = new Map<string, { list: (string | undefined)[]; left: number; at: number; size: number }>(); private held = 0;
  private out: [string, MessageKind][] = []; private pump: ReturnType<typeof setTimeout> | undefined;
  private saidAt = 0;

  constructor(board: Board, who: Who, o: Wires) { this.board = board; this.who = who; this.o = o; }

  /** Starts or stops talking to the others. Starting again also compares with them again. */
  link(on: boolean) {
    this.on = on;
    clearInterval(this.beat); this.beat = undefined;
    for (const t of this.answers.values()) clearTimeout(t);
    this.answers.clear();
    if (!on) { if (this.peers.size) { this.peers.clear(); this.o.people(); } return; }
    this.beat = setInterval(() => this.tick(), BEAT);
    this.hello();
  }
  hello() { if (!this.on) return; this.flush(); this.post('hello', { who: this.who, sum: this.board.sum(), size: this.board.all().length }); }
  setWho(w: Who) { this.who = w; this.o.people(); this.presence(); }
  setHidden(v: boolean) { this.hidden = v; if (this.on) this.presence(); }

  /** Something changed here. */
  changed(e: Entry) { this.dirty.set(e[0], e); this.soon(); }
  /** What this person points at and does. Goes out a few times a second at most. */
  show(s: State) { this.state = s; if (this.on) this.soon(); }
  private soon() { this.timer ??= setTimeout(() => this.flush(), Math.max(0, this.sent + BATCH - Date.now())); }
  flush() {
    clearTimeout(this.timer); this.timer = undefined; this.sent = Date.now();
    if (this.dirty.size) {
      const list = [...this.dirty.values()];
      this.dirty.clear();
      this.o.mine(list);
      this.post('change', { items: list });
    }
    // A change goes first, so that nobody sees a moved item jump back between the two.
    if (this.on && this.peers.size && this.state !== this.told && !same(this.state, this.told)) this.presence();
  }
  private presence(beat = false) {
    if (!this.on) return;
    const s = this.state, l = s.live;
    let live: any = l;
    if (l?.t === 'pen') { // only the new part of the stroke
      const going = this.told.live?.t === 'pen' && this.told.live.id === l.id && !beat, from = going ? this.penSent : 0;
      live = { ...l, from, pts: l.pts.slice(from).map((v) => Math.round(v * 100) / 100) };
      this.penSent = l.pts.length;
    }
    this.told = l?.t === 'pen' ? { ...s, live: { ...l, pts: [] } } : s;
    this.saidAt = Date.now();
    this.post('presence', { who: this.who, at: s.at, sel: s.sel.slice(0, 100), view: s.view, live, ...(this.hidden ? { away: true } : {}), ...(beat ? { sum: this.board.sum(), size: this.board.all().length } : {}) });
  }
  bye() { if (!this.on) return; this.flush(); this.post('bye', {}); this.drain(true); this.link(false); }
  /** The app knows that somebody left its room. */
  left(user: string) { let any = false; for (const p of [...this.peers.values()]) if (p.who.id === user || p.client === user) { this.peers.delete(p.client); any = true; this.o.moved(p); } if (any) this.o.people(); }

  private tick() {
    const now = Date.now();
    let any = false;
    for (const p of [...this.peers.values()]) if (now - p.seen > (p.away ? GONE_AWAY : GONE)) { this.peers.delete(p.client); any = true; this.o.moved(p); }
    if (any) this.o.people();
    for (const [k, p] of this.parts) if (now - p.at > 60_000) { this.parts.delete(k); this.held -= p.size; }
    this.presence(true);
    // Boards that stay different have missed something. One of the two asks, the other joins in if that does not help.
    const p = [...this.peers.values()].find((q) => q.apart >= (this.board.me < q.client ? 2 : 4) && q.sum !== this.board.sum() && now >= q.next);
    if (p) { p.next = now + Math.min(300_000, 10_000 * 2 ** p.tries++); this.compare(p.client); }
  }
  private compare(to: string) { this.post('hello', { to, have: this.board.all().map(([id, v]) => [id, v]), sum: this.board.sum(), size: this.board.all().length, who: this.who }); }

  // ------------------------------------------------------------ receiving
  receive(text: string) {
    let m: any;
    try { m = JSON.parse(text); } catch { return; }
    if (m?.unlined !== 1 || typeof m.from !== 'string' || !/^[\w-]{1,40}$/.test(m.from) || m.from === this.board.me || !this.on) return;
    if (m.part) { const whole = this.join(m); if (whole) this.receive(whole); return; }
    const { from } = m, p = this.peers.get(from);
    if (m.kind === 'bye') { if (p) { this.peers.delete(from); this.o.moved(p); this.o.people(); } return; }
    if (m.kind === 'hello' || m.kind === 'presence') this.meet(m);
    if (m.kind === 'hello') return this.asked(m);
    if (m.kind === 'change' || m.kind === 'state') {
      if (p && m.kind === 'change') { p.n = Math.max(p.n, +m.n || 0); p.seen = Date.now(); if (p.live) { p.live = null; this.o.moved(p); } }
      if (typeof m.to === 'string' && m.to !== this.board.me) this.settled(m.to);
      const ids = this.board.take(cleanEntries(m.items));
      if (ids.length) this.o.news(ids, m.kind === 'state');
    }
  }
  private meet(m: any) {
    let p = this.peers.get(m.from);
    const who = whoOf(m.who, m.from, !!m.who?.ro), fresh = !p;
    if (!p) {
      if (this.peers.size >= PEERS) return;
      this.peers.set(m.from, (p = { client: m.from, who, n: 0, seen: 0, away: false, sum: '', size: 0, apart: 0, tries: 0, next: 0, at: null, sel: [], view: null, live: null }));
    }
    const renamed = JSON.stringify(p.who) !== JSON.stringify(who);
    p.who = who; p.seen = Date.now(); p.away = m.away === true;
    if (typeof m.sum === 'string') {
      p.sum = m.sum; p.size = +m.size || 0;
      if (m.kind === 'presence') { if (p.sum === this.board.sum()) { p.apart = 0; p.tries = 0; } else p.apart++; }
    }
    if (m.kind === 'presence' && !(+m.n < p.n)) {
      p.n = +m.n || 0;
      p.at = pair(m.at); p.sel = Array.isArray(m.sel) ? m.sel.filter((s: unknown) => typeof s === 'string').slice(0, 100) : [];
      const v = m.view; p.view = Array.isArray(v) && v.length === 4 && v.every((x) => Number.isFinite(x)) && v[2] > 0 && v[3] > 0 ? (v as State['view']) : null;
      p.live = this.liveOf(m.live, p.live);
      this.o.moved(p);
    }
    if (fresh || renamed) this.o.people();
    // Newcomers learn who is here without having to wait for the next beat.
    if (fresh && Date.now() - this.saidAt > 300) setTimeout(() => { if (this.on && Date.now() - this.saidAt > 300) this.presence(); }, 20 + Math.random() * 250);
  }
  private liveOf(l: any, old: Live | null): Live | null {
    if (l?.t === 'pen' && typeof l.id === 'string' && Array.isArray(l.pts) && l.pts.length % 3 === 0 && l.pts.every((v: unknown) => Number.isFinite(v))) {
      const had = old?.t === 'pen' && old.id === l.id ? old.pts : [], from = +l.from || 0;
      if (from > had.length || from + l.pts.length > 300_000) return had.length ? old : null; // a piece is missing, and the whole stroke will come
      const el = clean({ id: 'p', type: 'draw', pts: [0, 0, 0], color: l.color, sw: l.sw }) as any;
      return { t: 'pen', id: l.id, color: el.color, sw: el.sw, pts: had.slice(0, from).concat(l.pts) };
    }
    if (l?.t === 'new') { const el = clean(l.el); return el && { t: 'new', el }; }
    if (l?.t === 'move' && Array.isArray(l.ids) && Number.isFinite(l.dx) && Number.isFinite(l.dy)) return { t: 'move', ids: l.ids.filter((s: unknown) => typeof s === 'string').slice(0, 500), dx: l.dx, dy: l.dy };
    return null;
  }

  /** Somebody joined, came back, or found that our boards differ. */
  private asked(m: any) {
    if (typeof m.to === 'string') {
      if (m.to !== this.board.me) this.settled(m.to);
      else if (Array.isArray(m.have)) this.reply(m.from, m.have);
      else if (Array.isArray(m.want)) this.give(m.want, m.from);
      return;
    }
    if (m.sum === this.board.sum()) return;
    // One of us answers. The others wait a little longer each, and stop when they hear that answer.
    // Those who may only watch do so only among themselves, as an app may refuse content that comes from them.
    const others = [...this.peers.values()].filter((p) => p.client !== m.from), writers = others.filter((p) => !p.who.ro);
    if (this.who.ro && writers.length) return;
    const rank = (this.who.ro ? others : writers).filter((p) => p.client < this.board.me).length;
    clearTimeout(this.answers.get(m.from));
    this.answers.set(m.from, setTimeout(() => {
      this.answers.delete(m.from);
      const p = this.peers.get(m.from);
      if (!this.on || (p && p.sum === this.board.sum())) return;
      if (!m.size) this.give(null, m.from); else this.compare(m.from);
    }, rank * 250));
  }
  private settled(client: string) { clearTimeout(this.answers.get(client)); this.answers.delete(client); }
  /** Sends what they lack and asks for what we lack. */
  private reply(to: string, have: unknown[]) {
    const list = have.filter((h) => Array.isArray(h) && typeof h[0] === 'string' && Array.isArray(h[1])) as Entry[];
    const want = this.board.lacking(list), items = this.who.ro ? [] : this.board.missing(list);
    if (items.length) this.post('state', { to, items });
    if (want.length) this.post('hello', { to, want, who: this.who });
  }
  private give(ids: unknown[] | null, to: string) {
    if (this.who.ro && [...this.peers.values()].some((p) => !p.who.ro)) return;
    const want = ids && new Set(ids), items = this.board.all().filter((e) => !want || want.has(e[0]));
    if (items.length) this.post('state', { to, items });
  }

  // ------------------------------------------------------------ sending
  private post(kind: MessageKind, m: object) {
    if (!this.on) return;
    const text = JSON.stringify({ unlined: 1, kind, from: this.board.me, n: ++this.n, ...m });
    if (text.length * 3 <= this.max || enc.encode(text).length <= this.max) this.out.push([text, kind]);
    else {
      const id = uid(8), list = split(text, Math.max(500, this.max - 160));
      list.forEach((t, i) => this.out.push([JSON.stringify({ unlined: 1, kind, from: this.board.me, part: [id, i, list.length], text: t }), kind]));
    }
    this.drain();
  }
  /** Large contents go out in steady portions, which leaves room for the voices in a call. */
  private drain(all = false) {
    if (this.pump && !all) return;
    clearTimeout(this.pump); this.pump = undefined;
    for (const [t, k] of this.out.splice(0, all ? Infinity : 24)) this.o.send(t, k);
    if (this.out.length) this.pump = setTimeout(() => { this.pump = undefined; this.drain(); }, 40);
  }
  private join(m: any): string | null {
    const [id, i, total] = Array.isArray(m.part) ? m.part : [];
    if (typeof id !== 'string' || !Number.isInteger(i) || !Number.isInteger(total) || total < 1 || total > 20_000 || i < 0 || i >= total || typeof m.text !== 'string') return null;
    const k = `${m.from} ${id}`;
    let p = this.parts.get(k);
    if (!p) this.parts.set(k, (p = { list: new Array(total), left: total, at: 0, size: 0 }));
    if (p.list.length !== total || p.list[i] !== undefined) return null;
    p.list[i] = m.text; p.left--; p.at = Date.now(); p.size += m.text.length; this.held += m.text.length;
    if (p.left && this.held < BUFFER) return null;
    this.parts.delete(k); this.held -= p.size;
    return p.left ? null : p.list.join('');
  }
}
const same = (a: State, b: State) => a.live === b.live && !(a.live?.t === 'pen') && JSON.stringify(a) === JSON.stringify(b);
const pair = (v: unknown): [number, number] | null => (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(x)) ? [v[0], v[1]] : null);
const enc = new TextEncoder();
/** Cuts a text so that each piece stays under `max` bytes once it is inside JSON. */
export function split(s: string, max: number): string[] {
  const out: string[] = [];
  let from = 0, size = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i), pair = c >= 0xd800 && c < 0xdc00 && i + 1 < s.length, cost = c === 34 || c === 92 ? 2 : c < 32 ? 6 : c < 128 ? 1 : c < 2048 ? 2 : 6;
    if (size + cost > max) { out.push(s.slice(from, i)); from = i; size = 0; }
    size += cost;
    if (pair) i++;
  }
  out.push(s.slice(from));
  return out;
}
