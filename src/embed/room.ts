// One embedded board: ties the canvas to the shared content, the other people, and the app around it.
import type { Entry, MessageKind } from '../../sdk/unlined-sdk.js';
import { uid } from '../../shared/content.ts';
import type { El, LineEl } from '../../shared/types.ts';
import { LOOKS, type Look } from '../canvas/colors.ts';
import { Engine } from '../canvas/engine.ts';
import { toPng, toSvg } from '../canvas/export.ts';
import { fit, routeLine } from '../canvas/picture.ts';
import type { Changes } from '../canvas/scene.ts';
import { modelOf, onLaidOut } from '../diagram/store.ts';
import { storeImages } from '../lib/api.ts';
import { faces } from '../lib/faces.ts';
import { setPrefs, usePrefs } from '../lib/prefs.ts';
import { onMaths } from '../math/store.ts';
import { toast } from '../ui/kit.tsx';
import { Board } from './board.ts';
import { clean, cleanEntries, goodLink, goodPicture } from './clean.ts';
import { Others } from './others.ts';
import { shrink } from './pictures.ts';
import { Sync, whoOf, type Live, type Peer, type State } from './sync.ts';

export interface Start { user?: unknown; readOnly?: boolean; theme?: string; look?: string; maxMessage?: number; uploads?: boolean; items?: unknown; connected?: boolean }
export interface Person { id: string; name: string; color: string; me: boolean }
type Post = (m: object) => void;

export function setTheme(theme: unknown, look: unknown) {
  setPrefs({ ...(theme === 'light' || theme === 'dark' || theme === 'system' ? { theme } : {}), ...(typeof look === 'string' && Object.hasOwn(LOOKS, look) ? { look: look as Look } : {}) });
}
const words = (list: Iterable<El | null>) => { let s = ''; for (const e of list) if (e) s += ('text' in e ? e.text ?? '' : '') + ('label' in e ? e.label ?? '' : '') + ('name' in e ? e.name ?? '' : '') + ('code' in e ? e.code : '') + ('cells' in e ? e.cells.flat().join('') : ''); return s; };
const soon = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<void>((ok) => setTimeout(ok, ms))]);

export class Room {
  readonly engine = new Engine();
  readonly board = new Board(uid(10));
  readonly sync: Sync;
  readOnly: boolean;
  following: string | null = null;
  people: Person[] = [];
  private post: Post; private others: Others; private subs = new Set<() => void>(); private ver = 0;
  private loose = new Set<string>(); private settling = 0;
  private uploads = new Map<number, { ok(src: string): void; no(e: Error): void }>(); private n = 0;
  private user: unknown;
  /** Shows the whole board, unless this person has already chosen what to look at. */
  private frame = () => {};

  constructor(o: Start, post: Post) {
    const { engine, board } = this, { scene } = engine;
    this.post = post; this.user = o.user; this.readOnly = !!o.readOnly;
    setTheme(o.theme, o.look);
    this.sync = new Sync(board, whoOf(o.user, board.me, this.readOnly), {
      send: (text: string, kind: MessageKind) => post({ t: 'out', text, kind }),
      news: (ids, all) => { const first = all && !scene.els.size; this.show(ids); if (first) this.frame(); post({ t: 'items', by: 'others', list: ids.map((id) => board.entry(id)!) }); },
      mine: (list: Entry[]) => post({ t: 'items', by: 'me', list }),
      people: () => this.gather(),
      moved: (p) => { this.others.moved(p); if (p.who.id === this.following) this.watch(p); },
    });
    if (typeof o.maxMessage === 'number' && o.maxMessage >= 1000) this.sync.max = Math.floor(o.maxMessage);
    this.others = new Others(engine, this.sync.peers);
    engine.model = modelOf; scene.shared = true;
    engine.vet = (e) => { const c = clean(e); if (!c && e.type === 'image') toast('Pictures from your own Unlined pages have to be pasted as files here', 'bad'); return c; };
    engine.onLink = (href) => { if (goodLink(href)) window.open(href, '_blank', 'noopener,noreferrer'); };
    storeImages((f) => (o.uploads ? new Promise<string>((ok, no) => { const id = ++this.n; this.uploads.set(id, { ok, no }); post({ t: 'upload', id, file: f }); }) : shrink(f)));
    scene.subscribe((changed, _before, by) => {
      if (by === 'others') return;
      const found: Entry[] = [];
      for (const [id, e] of changed) {
        if (e === board.get(id)) continue;
        // Every copy finds the size of a diagram by itself. Only the one who changed it last passes it on.
        if (by === 'layout' && e && board.entry(id)?.[1][1] !== board.me) { const f = board.fill(id, e); if (f) found.push(f); } else this.sync.changed(board.set(id, e));
      }
      if (found.length) post({ t: 'items', by: 'layout', list: found });
    });
    const tell = () => this.sync.show(this.state());
    engine.subscribe(tell); engine.onPoint = tell;
    board.take(cleanEntries(o.items));
    this.gather();
  }

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  version = () => this.ver;
  private notify() { this.ver++; for (const f of this.subs) f(); }

  /** Puts the first content on the canvas, once its letters can be measured, and keeps all of it in view until somebody moves the view. */
  async open(connected: boolean) {
    const { engine } = this;
    await soon(faces(words(this.board.all().map((e) => e[2]))), 2500);
    this.show(this.board.all().map((e) => e[0]));
    engine.scene.readonly = this.readOnly;
    // Diagrams get their size a little later, and the app may still be opening its panel.
    let auto = true, own = false, v = engine.view;
    const all = this.frame = () => { if (!auto || !engine.scene.els.size || engine.size().w < 2) return; own = true; engine.fly(engine.scene.bounds(), { ms: 0, max: 1 }); own = false; v = engine.view; };
    all();
    engine.subscribe(() => { if (!own && engine.view !== v) auto = false; });
    const size = new ResizeObserver(all), off = [onLaidOut(all), onMaths(() => { if (!engine.editing) all(); }), () => size.disconnect()];
    size.observe(document.documentElement);
    setTimeout(() => off.forEach((f) => f()), 8000);
    if (connected) this.sync.link(true);
  }

  // ------------------------------------------------------------ content
  /** Brings the canvas in line with the board. Connectors are drawn to where their ends are now, which can be news to the one who drew them. */
  private show(ids: Iterable<string>) {
    const { board, engine: { scene } } = this, all = new Set(ids), c: Changes = new Map();
    for (const id of [...all]) for (const l of board.linesOf(id)) all.add(l);
    for (const id of all) {
      const e = board.get(id), d = e?.type === 'line' ? this.attached(e) : e;
      if (d !== e) { this.loose.add(id); if (!this.settling) this.settling = window.setTimeout(() => this.settle(), 400 + Math.random() * 200); }
      if ((scene.get(id) ?? null) !== d) c.set(id, d);
    }
    scene.take(c);
  }
  private attached(l: LineEl): LineEl {
    if ((!l.from && !l.to) || (l.from && !this.board.get(l.from.id)) || (l.to && !this.board.get(l.to.id))) return l;
    const r = routeLine(l, (id) => this.board.get(id) ?? undefined), far = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) > 0.5 || Math.abs(a[1] - b[1]) > 0.5;
    const p = r.path ?? [], q = l.path ?? [];
    return far(r.a, l.a) || far(r.b, l.b) || p.length !== q.length || p.some((x, i) => far(x, q[i])) ? r : l;
  }
  /** One person passes on where such connectors really go, so that saved content has it too. */
  private settle() {
    this.settling = 0;
    const ids = [...this.loose];
    this.loose.clear();
    const mine = !this.readOnly && ![...this.sync.peers.values()].some((p) => !p.who.ro && p.client < this.board.me);
    for (const id of ids) { const e = this.board.get(id); if (e?.type !== 'line') continue; const r = this.attached(e); if (r === e) continue;
      // Nobody has changed this one since it was written by hand, so every copy works it out by itself.
      if (!this.board.entry(id)![1][0]) { const f = this.board.fill(id, r); if (f) this.post({ t: 'items', by: 'layout', list: [f] }); } else if (mine) this.sync.changed(this.board.set(id, r)); else continue;
      this.engine.scene.take(new Map([[id, r]]));
    }
  }
  private async replace(list: unknown) {
    const els = (Array.isArray(list) ? list : []).map(clean).filter((e) => !!e), empty = !this.engine.scene.els.size;
    await soon(faces(words(els)), 2500);
    const ids = new Set(els.map((e) => e.id)), touched: string[] = [];
    const put = (id: string, e: El | null) => { if (JSON.stringify(e) === JSON.stringify(this.board.get(id))) return; touched.push(id); this.sync.changed(this.board.set(id, e)); };
    for (const [id, , e] of this.board.all()) if (e && !ids.has(id)) put(id, null);
    for (const e of els) put(e.id, fit(e));
    this.show(touched);
    if (empty) this.engine.fly(this.engine.scene.bounds(), { ms: 0, max: 1 });
  }

  // ------------------------------------------------------------ people
  private state(): State {
    const { engine } = this, v = engine.view, s = engine.size(), at = engine.pointing(), d = this.readOnly ? null : engine.doing(), sel: string[] = [], ids: string[] = [];
    for (const id of engine.sel) { if (sel.length >= 100) break; sel.push(id); }
    if (d?.t === 'move') for (const id of d.ids) { if (ids.length >= 500) break; ids.push(id); }
    const live: Live | null = d?.t === 'move' ? { t: 'move', ids, dx: d.dx, dy: d.dy } : d?.t === 'pen' ? { t: 'pen', id: d.id, color: d.color, sw: d.sw, pts: d.pts } : d;
    // Someone who follows shows what they follow. Two people following each other then stay where they are.
    const led = this.following && this.leader()?.view;
    return { at: at && [Math.round(at[0] * 10) / 10, Math.round(at[1] * 10) / 10], sel, view: led || [v.x, v.y, s.w / v.k, s.h / v.k], live };
  }
  private gather() {
    const { who, peers } = this.sync ?? { who: whoOf(this.user, this.board.me, this.readOnly), peers: new Map<string, Peer>() };
    const list = new Map<string, Person>([[who.id, { id: who.id, name: who.name, color: who.color, me: true }]]);
    for (const p of peers.values()) if (!list.has(p.who.id)) list.set(p.who.id, { id: p.who.id, name: p.who.name, color: p.who.color, me: false });
    this.people = [...list.values()];
    if (this.following && !list.has(this.following)) this.follow(null);
    this.post({ t: 'people', list: this.people });
    this.notify();
  }
  private leader() { let best: Peer | null = null; for (const p of this.sync.peers.values()) if (p.who.id === this.following && p.view && (!best || p.seen > best.seen)) best = p; return best; }
  follow(id: string | null) {
    const next = id !== null && this.people.some((p) => p.id === id && !p.me) ? id : null;
    if (next === this.following) return;
    this.following = next;
    this.post({ t: 'follow', id: next });
    const p = this.leader();
    if (p) this.watch(p);
    this.notify();
  }
  private watch(p: Peer) { if (p.view) { const [x, y, w, h] = p.view; this.engine.fly({ x, y, w, h }, { pad: 0, max: 8, ms: 130 }); } }

  // ------------------------------------------------------------ the app around it
  setReadOnly(v: boolean) {
    this.readOnly = v;
    if (v && this.engine.editing) this.engine.stopEditing();
    if (v) this.engine.setTool('select');
    this.engine.scene.readonly = v;
    this.sync.setWho({ ...this.sync.who, ro: v });
    this.notify();
  }
  uploaded(m: { id: number; src?: unknown; error?: string }) {
    const u = this.uploads.get(m.id);
    this.uploads.delete(m.id);
    if (m.error !== undefined) u?.no(new Error(m.error || 'The picture could not be stored'));
    else if (goodPicture(m.src)) u?.ok(m.src);
    else { u?.no(new Error('The picture could not be stored')); this.post({ t: 'error', message: 'Unlined: uploadImage has to return an address that starts with https://' }); }
  }
  /** Once a call is answered, the app also has everything that it changed. */
  async call(name: string, args: any[]): Promise<unknown> { try { return await this.run(name, args); } finally { this.sync.flush(); } }
  private async run(name: string, args: any[]): Promise<unknown> {
    const { engine, board, sync } = this, [a, b] = args;
    switch (name) {
      case 'replace': return this.replace(a);
      case 'merge': { const list = cleanEntries(a); await soon(faces(words(list.map((e) => e[2]))), 2500); const ids = board.take(list); this.show(ids); for (const id of ids) sync.changed(board.entry(id)!); return; }
      case 'left': sync.left(a); return;
      case 'follow': this.follow(a === null ? null : String(a)); return;
      case 'readOnly': this.setReadOnly(!!a); return;
      case 'theme': setTheme(a, b); return;
      case 'user': this.user = a; sync.setWho(whoOf(a, board.me, this.readOnly)); return;
      case 'picture': {
        const p = usePrefs.getState().theme, tone = a?.theme === 'light' || a?.theme === 'dark' ? a.theme : p === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : p, o = { theme: tone, background: a?.background !== false };
        if (a?.type === 'svg') return new Blob([(await toSvg(engine.scene.list, o)).svg], { type: 'image/svg+xml' });
        return toPng(engine.scene.list, { ...o, scale: Math.max(0.1, Math.min(8, +a?.scale || 2)) });
      }
      case 'file': return new Blob([JSON.stringify({ format: 'unlined/1', meta: { title: typeof a === 'string' && a.trim() ? a.trim() : 'Whiteboard' }, rev: 0, doc: [], canvas: engine.scene.list })], { type: 'application/json' });
      case 'fit': engine.fitAll(); return;
      case 'undo': engine.undo(); return;
      case 'redo': engine.redo(); return;
      case 'focus': document.querySelector<HTMLElement>('.stage')?.focus({ preventScroll: true }); return;
      case 'bye': if (engine.editing) engine.stopEditing(); sync.bye(); return;
      default: throw new Error(`Unlined: this version of the board does not know "${name}"`);
    }
  }
}
