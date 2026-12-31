// Draws the scene and turns pointer and keyboard input into changes.
//
// Rendering: the scene is painted into an off-screen buffer slightly larger than the window. Panning
// only copies that buffer. A repaint that takes too long is spread over several frames while the old
// buffer stays on screen, so interaction never waits for a big page. Edits repaint just their area.
import { uid } from '../../shared/content.ts';
import type { Anchor, Dash, DiagramEl, El, Face, FillMode, Head, LineEl, Route, ShapeKind, TableEl, TableLook } from '../../shared/types.ts';
import { drawnOf, keyOf, onLaidOut } from '../diagram/store.ts';
import { onMaths } from '../math/store.ts';
import { currentLook, ink, PAPER, PICK, type Theme } from './colors.ts';
import { whenIconsLoad } from './icons.ts';
import { paint, whenArtLoads } from './ops.ts';
import { fit, forgetPictures, formulaReady, fsOf, isFormula, linePts, pictureOf, routeLine, strokePath } from './picture.ts';
import { distToLine, pointAlong } from './route.ts';
import { grow, hits, inside, insideShape, rectPath, shapePath, union, type Box, type Pt } from './shapes.ts';
import { moveEl, outer, Scene, shiftLine, type Changes } from './scene.ts';
import { addCol, addRow, cellAt, gridOf, leastOf, newTable, putCells, setCell, setCol, setRow, stretch, tableFor, tableOf, tableOps, type Manner } from './table.ts';
import { FAMILY, LINE, nextSize, sizeText } from './text.ts';
import { boxOf, canTurn, middle, place, turn, turned } from './turn.ts';

export type Tool = 'select' | 'hand' | 'rectangle' | 'ellipse' | 'diamond' | 'table' | 'arrow' | 'line' | 'pen' | 'text' | 'math' | 'note' | 'figure' | 'eraser';
export interface View { x: number; y: number; k: number }
export interface Defaults { color: string; fill: FillMode; sw: number; dash: Dash; face: Face; /** 'auto' runs straight to a free spot, and at right angles between two items. */ route: Route | 'auto'; h2: Head; pen: string; penSw: number; note: string; tc: string; fs: number; table: TableLook }
/** What a person is in the middle of, which is not part of the drawing yet. */
export type Doing = { t: 'pen'; id: string; pts: number[]; color: string; sw: number } | { t: 'new'; el: El } | { t: 'move'; ids: Iterable<string>; dx: number; dy: number };
export type Editing = { id: string; what: 'text' | 'label' | 'name' | 'code' } | { id: string; what: 'cell'; r: number; c: number; /** Begun by typing, so more is on its way. */ typed?: boolean } | null;
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'a' | 'b' | 'bend' | 'turn' | 'row' | 'col';

/** A picture of many items, shown in their place while they are turned or resized. The items themselves change once, at the end. */
interface Bulk { bmp: HTMLCanvasElement; at: Box; lines: Set<string> }
type Drag =
  | { t: 'pan'; sx: number; sy: number; v: View }
  | { t: 'press'; x: number; y: number; sx: number; sy: number; id: string; add: boolean; was: boolean; node: string | null; cell: [number, number] | null; /** Another cell was being written in, so this click goes on with the next one. */ write: boolean }
  | { t: 'move'; x: number; y: number; ids: Set<string>; dx: number; dy: number; lines: Set<string>; box: Box; copy: boolean; snaps: Box[]; bmp: HTMLCanvasElement | null; bmpAt: Box }
  | { t: 'node'; x: number; y: number; id: string; node: string; base: [number, number] }
  | { t: 'grid'; x: number; y: number; from: TableEl; axis: 'row' | 'col'; at: number }
  | { t: 'marquee'; x: number; y: number; to: Pt; base: Set<string> }
  | { t: 'resize'; h: Handle; box: Box; ids: Set<string>; from: Map<string, El>; to: Box; bulk: Bulk | null }
  | { t: 'turn'; c: Pt; from: Map<string, El>; box: Box; start: number; base: number; by: number; bulk: Bulk | null }
  | { t: 'end'; h: 'a' | 'b' | 'bend'; id: string }
  | { t: 'create'; x: number; y: number; el: El; from?: Anchor }
  | { t: 'pen'; id: string; pts: number[]; color: string; sw: number; at: number; done: Path2D[] }
  | { t: 'erase'; hit: Set<string> };

const ZMIN = 0.04, ZMAX = 8;
const clampK = (k: number) => Math.max(ZMIN, Math.min(ZMAX, k));
const now = () => performance.now();

export class Engine {
  scene = new Scene();
  view: View = { x: -60, y: -60, k: 1 };
  tool: Tool = 'select';
  sel = new Set<string>();
  node: string | null = null; // a node picked inside the one selected diagram
  editing: Editing = null;
  private picked: { id: string; r: number; c: number } | null = null; // a cell in the one selected table
  theme: Theme = 'light'; look = currentLook();
  style: Defaults = { color: 'ink', fill: 'none', sw: 1.5, dash: 'solid', face: 'hand', route: 'auto', h2: 'triangle', pen: 'ink', penSw: 3, note: 'yellow', tc: 'ink', fs: 20, table: 'clean' };
  onMenu: (x: number, y: number) => void = () => {};
  onInsert: () => void = () => {};
  onLink: (href: string) => void = () => {};
  onCode: (id: string) => void = () => {};
  /** Looks over pasted items before they go in, and may refuse one. */
  vet: (e: El) => El | null = (e) => e;
  /** For a shared board: called when the pointer moves, and to draw what other people are doing. It returns true while something still moves. */
  onPoint: () => void = () => {};
  overlay: ((c: CanvasRenderingContext2D, draw: (e: El, dx?: number, dy?: number) => void, dpr: number) => boolean) | null = null;
  lastFrames: number[] = []; // recent frame costs in ms, for the benchmark

  /** Width on the right that a panel covers. */
  inset = 0;

  private root: HTMLElement | null = null;
  private base!: HTMLCanvasElement; private live!: HTMLCanvasElement;
  private bctx!: CanvasRenderingContext2D; private lctx!: CanvasRenderingContext2D;
  private W = 1; private H = 1; private dpr = 1;
  private buf: { c: HTMLCanvasElement; area: Box; k: number } | null = null;
  private spare: HTMLCanvasElement | null = null;
  private job: { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D; area: Box; k: number; list: El[]; i: number; cost: number } | null = null;
  private stale = true;
  private dirty: Box[] = [];
  private fullCost = 0;
  private movedAt = 0;
  private raf = 0;
  private hidden = new Set<string>(); // drawn on the live layer instead
  private lifted = new Set<string>(); // the same, for items other people are moving
  private drag: Drag | null = null;
  private pointer: Pt = [0, 0]; private inside = false; private space = false;
  private guides: [Pt, Pt][] = [];
  private hover: string | null = null;
  private touches = new Map<number, Pt>(); private pinch: { d: number; v: View; mid: Pt } | null = null;
  private anim: { from: View; to: View; t0: number; ms: number } | null = null;
  private subs = new Set<() => void>(); private ver = 0;
  private off: (() => void)[] = [];
  private art = new Set<() => void>();
  private deaf: (() => void) | null = null;
  /** Pictures and icons arrive for everything on the screen. This one listens while it is shown, or while something draws from it. */
  private hear() {
    const on = !!this.root || this.art.size > 0;
    if (on === !!this.deaf) return;
    if (!on) { this.deaf!(); this.deaf = null; return; }
    const go = () => { this.repaint(); for (const f of [...this.art]) f(); }, a = whenArtLoads(go), b = whenIconsLoad(go);
    this.deaf = () => { a(); b(); };
  }
  /** Called when an image or icon that was missing becomes available. */
  onArt(fn: () => void) { this.art.add(fn); this.hear(); return () => { this.art.delete(fn); this.hear(); }; }

  // ------------------------------------------------------------ wiring
  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  version = () => this.ver;
  /** Counts everything but moves of the view, for whatever looks the same wherever the view is. */
  changes = () => this.cver;
  private cver = 0;
  notify() { this.cver++; this.moved(); }
  /** The view is somewhere else, and nothing more. This happens on every frame while panning and zooming. */
  private moved() { this.ver++; for (const s of this.subs) s(); }

  mount(root: HTMLElement) {
    this.root = root; this.hear();
    const mk = () => { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; root.prepend(c); return c; };
    this.live = mk(); this.base = mk();
    this.bctx = this.base.getContext('2d')!; this.lctx = this.live.getContext('2d')!;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(root);
    this.resize();
    const listen = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { root.addEventListener(k, f, o); this.off.push(() => root.removeEventListener(k, f, o)); };
    listen('pointerdown', (e) => this.down(e)); listen('pointermove', (e) => { this.inside = true; this.move(e); this.onPoint(); }); listen('pointerup', (e) => { this.up(e); if (e.pointerType === 'touch') this.inside = false; this.onPoint(); }); listen('pointercancel', (e) => this.up(e));
    listen('pointerleave', () => { this.inside = false; this.onPoint(); });
    // Focus is handled in down(). Left alone, the browser would take it back from a text box that just opened.
    listen('mousedown', (e) => { if (e.target === root) e.preventDefault(); });
    listen('dblclick', (e) => this.dbl(e)); listen('wheel', (e) => this.wheel(e), { passive: false });
    listen('keydown', (e) => this.key(e));
    // The key may come up somewhere else, or in another window. The next drag must not pan because of that.
    const freed = (e: Event) => { if (this.space && (e.type === 'blur' || (e as KeyboardEvent).code === 'Space')) { this.space = false; this.cursor(); } };
    window.addEventListener('keyup', freed, true); window.addEventListener('blur', freed);
    this.off.push(() => { window.removeEventListener('keyup', freed, true); window.removeEventListener('blur', freed); });
    listen('contextmenu', (e) => { if (e.target !== root) return; e.preventDefault(); this.context(e); });
    this.off.push(() => ro.disconnect(), this.scene.subscribe((c, b) => this.changed(c, b)), onLaidOut((k) => this.laidOut(k)), onMaths(() => this.formulas()));
    // Letters of an alphabet that was not here yet change how text breaks into lines.
    const faced = () => { forgetPictures(); this.repaint(); };
    document.fonts.addEventListener('loadingdone', faced); this.off.push(() => document.fonts.removeEventListener('loadingdone', faced));
  }
  unmount() {
    for (const f of this.off) f();
    this.off = []; cancelAnimationFrame(this.raf); this.raf = 0;
    this.base?.remove(); this.live?.remove(); this.root = null; this.buf = this.job = this.spare = null; this.stale = true; this.space = false; this.hear();
  }
  setTheme(t: Theme) { const look = currentLook(); if (t !== this.theme || look !== this.look) { this.theme = t; this.look = look; this.repaint(); this.notify(); } }
  private resize() {
    const r = this.root!.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.W = r.width; this.H = r.height;
    for (const c of [this.base, this.live]) { c.width = Math.round(r.width * this.dpr); c.height = Math.round(r.height * this.dpr); }
    this.repaint();
  }
  private changed(c: Changes, before: Changes) {
    for (const [id, e] of c) { const b = before.get(id); if (b) this.damage(outer(b)); if (e) this.damage(outer(e)); else { this.sel.delete(id); if (this.editing?.id === id) this.editing = null; } }
    if (!this.sel.size) this.node = null;
    this.notify();
  }
  /** A layout finished: take the diagram's real size, without adding an undo step. */
  private laidOut(k: string) {
    const c: Changes = new Map();
    for (const e of this.scene.els.values()) if (e.type === 'diagram' && keyOf(e) === k) { const f = fit(e); if (f !== e && !this.scene.readonly) c.set(e.id, f); this.damage(outer(f)); }
    this.scene.change(c, { history: false, by: 'layout' });
    this.invalidate();
  }

  private known = new WeakSet<El>();
  /** Formulas were drawn: show them, and give them the size they turned out to have. */
  private formulas() {
    const c: Changes = new Map();
    let any = false;
    for (const e of this.scene.els.values()) {
      if (!isFormula(e) || this.known.has(e) || !formulaReady(e)) continue;
      const f = fit(e);
      // Letters differ a little between computers. That is no reason to change a page that is only looked at.
      if (f !== e && !this.scene.readonly && (this.editing?.id === e.id || Math.abs(f.w - e.w) > 2 || Math.abs(f.h - e.h) > 2)) c.set(e.id, f); else this.known.add(e);
      any = true; this.damage(outer(f));
    }
    if (c.size) { this.scene.change(c, { history: false, by: 'layout' }); for (const e of c.values()) this.known.add(this.scene.get(e!.id)!); }
    if (any) this.notify();
  }

  // ------------------------------------------------------------ rendering
  repaint() { this.stale = true; this.invalidate(); }
  private damage(b: Box) { this.dirty.push(b); this.invalidate(); }
  invalidate() { if (!this.raf && this.root) this.raf = requestAnimationFrame(() => { this.raf = 0; this.frame(); }); }
  private viewBox(m = 0): Box { const w = this.W / this.view.k, h = this.H / this.view.k; return { x: this.view.x - w * m, y: this.view.y - h * m, w: w * (1 + 2 * m), h: h * (1 + 2 * m) }; }

  private startJob() {
    const area = this.viewBox(this.fullCost > 5 ? 0.3 : 0.08), k = this.view.k;
    const c = this.spare ?? document.createElement('canvas');
    this.spare = null;
    const w = Math.ceil(area.w * k * this.dpr), h = Math.ceil(area.h * k * this.dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    this.job = { c, ctx, area, k, list: this.scene.list.filter((e) => hits(outerFast(e), area)), i: 0, cost: 0 };
    this.stale = false;
    this.dirty = [];
  }
  private stepJob(budget: number): boolean {
    const j = this.job!, t0 = now();
    while (j.i < j.list.length) {
      this.paintEl(j.ctx, j.list[j.i++], j.area, j.k);
      if ((j.i & 15) === 0 && now() - t0 > budget) break;
    }
    j.cost += now() - t0;
    if (j.i < j.list.length) return false;
    this.spare = this.buf?.c ?? null;
    this.buf = { c: j.c, area: j.area, k: j.k };
    this.fullCost = j.cost;
    this.job = null;
    return true;
  }
  private bad = new WeakSet<El>();
  /** An item that cannot be drawn, say from a damaged file, is left out. It must not keep the others from being shown. */
  private paintEl(ctx: CanvasRenderingContext2D, e: El, area: Box, k: number, dx = 0, dy = 0, force = false) {
    if (!force && (this.hidden.has(e.id) || this.lifted.has(e.id))) return;
    try { this.paintOne(ctx, e, area, k, dx, dy); } catch (err) { ctx.globalAlpha = 1; if (!this.bad.has(e)) { this.bad.add(e); console.error('This item could not be drawn:', e.id, err); } }
  }
  private paintOne(ctx: CanvasRenderingContext2D, e: El, area: Box, k: number, dx: number, dy: number) {
    const s = k * this.dpr, z = e.type === 'diagram' ? (e.k ?? 1) : 1;
    place(ctx, e, (e.x + dx - area.x) * s, (e.y + dy - area.y) * s, s * z);
    ctx.globalAlpha = e.opacity ?? 1;
    const ed = this.editing;
    let ops = ed?.what === 'cell' && ed.id === e.id && e.type === 'table' ? tableOps(e, this.theme, [ed.r, ed.c]) : pictureOf(e, this.theme);
    if (this.editing?.id === e.id && this.editing.what === 'text' && !isFormula(e)) ops = ops.filter((o) => o.k !== 1);
    paint(ctx, ops, s * z, e.type === 'diagram' || ((e.type === 'code' || e.type === 'table') && !e.rot) ? { x: (area.x - e.x - dx) / z, y: (area.y - e.y - dy) / z, w: area.w / z, h: area.h / z } : undefined);
    ctx.globalAlpha = 1;
  }
  private patch() {
    const buf = this.buf!;
    let region: Box | null = null;
    for (const d of this.dirty) region = union(region, d);
    this.dirty = [];
    if (!region || !hits(region, buf.area)) return;
    const s = buf.k * this.dpr;
    // Snap to whole pixels so repeated patches leave no seams.
    const x0 = Math.max(0, Math.floor((region.x - buf.area.x) * s) - 1), y0 = Math.max(0, Math.floor((region.y - buf.area.y) * s) - 1);
    const x1 = Math.min(buf.c.width, Math.ceil((region.x + region.w - buf.area.x) * s) + 1), y1 = Math.min(buf.c.height, Math.ceil((region.y + region.h - buf.area.y) * s) + 1);
    const world: Box = { x: buf.area.x + x0 / s, y: buf.area.y + y0 / s, w: (x1 - x0) / s, h: (y1 - y0) / s };
    const list = this.scene.list.filter((e) => hits(outerFast(e), world));
    if (this.fullCost > 30 && list.length > 1500) { this.stale = true; return; }
    const ctx = buf.c.getContext('2d')!;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
    ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
    for (const e of list) this.paintEl(ctx, e, buf.area, buf.k);
    ctx.restore();
  }
  private frame() {
    if (!this.root) return;
    const t0 = now();
    if (this.anim) {
      const a = this.anim, t = Math.min(1, (t0 - a.t0) / a.ms), e = 1 - (1 - t) ** 3;
      const k = a.from.k * (a.to.k / a.from.k) ** e;
      const cx = (v: View) => [v.x + this.W / 2 / v.k, v.y + this.H / 2 / v.k];
      const [ax, ay] = cx(a.from), [bx, by] = cx(a.to);
      this.view = { k, x: ax + (bx - ax) * e - this.W / 2 / k, y: ay + (by - ay) * e - this.H / 2 / k };
      this.movedAt = t0;
      if (t >= 1) { this.view = a.to; this.anim = null; }
      this.moved();
    }
    const busy = t0 - this.movedAt < 90;
    if (this.job && (this.stale || this.dirty.length)) { this.spare ??= this.job.c; this.job = null; this.stale = true; }
    if (this.dirty.length && this.buf && !this.stale) this.patch();
    const vb = this.viewBox();
    const covers = !!this.buf && this.buf.k === this.view.k && this.buf.area.x <= vb.x + 0.01 && this.buf.area.y <= vb.y + 0.01 && this.buf.area.x + this.buf.area.w >= vb.x + vb.w - 0.01 && this.buf.area.y + this.buf.area.h >= vb.y + vb.h - 0.01;
    if (!this.job && (this.stale || !covers)) this.startJob();
    if (this.job) {
      const at = this.job;
      this.stepJob(busy ? 6 : 12);
      // The first picture of a page should appear whole, and a late one should catch up with the view.
      if (this.job || at.k !== this.view.k) this.invalidate();
    }
    const c = this.bctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.base.width, this.base.height);
    if (this.buf) {
      const s = (this.view.k / this.buf.k);
      const px = (this.buf.area.x - this.view.x) * this.view.k * this.dpr, py = (this.buf.area.y - this.view.y) * this.view.k * this.dpr;
      if (s === 1) c.drawImage(this.buf.c, Math.round(px), Math.round(py));
      else c.drawImage(this.buf.c, px, py, this.buf.c.width * s, this.buf.c.height * s);
    }
    this.drawLive();
    if (this.overlay?.(this.lctx, (e, dx, dy) => this.paintEl(this.lctx, e, this.viewBox(), this.view.k, dx, dy, true), this.dpr)) this.invalidate();
    this.grid();
    this.lastFrames.push(now() - t0);
    if (this.lastFrames.length > 600) this.lastFrames.shift();
    if (this.anim) this.invalidate();
  }
  private grid() {
    let g = 24;
    while (g * this.view.k < 14) g *= 4;
    const s = g * this.view.k;
    this.root!.style.setProperty('--grid', `${s}px`);
    this.root!.style.setProperty('--gx', `${(-this.view.x * this.view.k) % s}px`);
    this.root!.style.setProperty('--gy', `${(-this.view.y * this.view.k) % s}px`);
  }
  /** Leaves these items to the overlay to draw. */
  lift(ids: Set<string>) {
    const was = this.lifted;
    this.lifted = ids;
    for (const id of was) if (!ids.has(id)) this.repaintEl(id);
    for (const id of ids) if (!was.has(id)) this.repaintEl(id);
  }
  /** Where this person points, and what they are drawing or moving. */
  pointing(): Pt | null { return this.inside ? this.pointer : null; }
  doing(): Doing | null {
    const d = this.drag;
    return d?.t === 'pen' ? d : d?.t === 'create' && (d.el.w || d.el.h) ? { t: 'new', el: d.el } : d?.t === 'move' && !d.copy && (d.dx || d.dy) ? { t: 'move', ids: d.ids, dx: d.dx, dy: d.dy } : null;
  }
  isSettled() { return !this.raf && !this.job && !this.stale && !this.anim; }

  private drawLive() {
    const c = this.lctx, d = this.drag, k = this.view.k, accent = PICK[this.theme];
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.live.width, this.live.height);
    c.lineCap = 'round'; c.lineJoin = 'round';
    const area = this.viewBox();
    if (d?.t === 'move') {
      if (d.bmp) { const s = k * this.dpr; c.drawImage(d.bmp, (d.bmpAt.x + d.dx - area.x) * s, (d.bmpAt.y + d.dy - area.y) * s, d.bmpAt.w * s, d.bmpAt.h * s); }
      else for (const e of this.scene.list) if (d.ids.has(e.id)) this.paintEl(c, e, area, k, d.dx, d.dy, true);
      if (d.lines.size <= 300) {
        const get = (id: string) => { const e = this.scene.get(id); return e && d.ids.has(id) ? moveEl(e, d.dx, d.dy) : e; };
        for (const id of d.lines) { const l = this.scene.get(id); if (l?.type === 'line') this.paintEl(c, routeLine(l, get), area, k, 0, 0, true); }
      }
    } else if ((d?.t === 'turn' || d?.t === 'resize') && d.bulk) {
      const s = k * this.dpr, { bmp, at, lines } = d.bulk, b = d.box;
      c.setTransform(s, 0, 0, s, -area.x * s, -area.y * s);
      if (d.t === 'turn') { c.translate(...d.c); c.rotate((d.by * Math.PI) / 180); c.translate(-d.c[0], -d.c[1]); }
      else { c.translate(d.to.x, d.to.y); c.scale(b.w ? d.to.w / b.w : 1, b.h ? d.to.h / b.h : 1); c.translate(-b.x, -b.y); }
      c.drawImage(bmp, at.x, at.y, at.w, at.h);
      if (lines.size && lines.size <= 300) {
        const now = d.t === 'turn' ? null : this.resized(d), get = (id: string) => { const o = d.from.get(id); return !o ? this.scene.get(id) : d.t === 'turn' ? turned(o, d.c, d.by) : now?.get(id) ?? undefined; };
        for (const id of lines) { const l = this.scene.get(id); if (l?.type === 'line') this.paintEl(c, routeLine(l, get), area, k, 0, 0, true); }
      }
    } else if (d?.t === 'create') this.paintEl(c, d.el, area, k, 0, 0, true);
    else if (d?.t === 'pen') this.drawPen(c, d);

    c.setTransform(k * this.dpr, 0, 0, k * this.dpr, -this.view.x * k * this.dpr, -this.view.y * k * this.dpr);
    const px = 1 / k;
    c.strokeStyle = accent; c.fillStyle = accent; c.lineWidth = 1.5 * px;
    const off = d?.t === 'move' ? [d.dx, d.dy] : [0, 0];
    /** Draws in the upright box of something turned. */
    const askew = (b: Box, rot: number | undefined, f: () => void) => { if (!rot) return f(); const [cx, cy] = middle(b); c.save(); c.translate(cx, cy); c.rotate((rot * Math.PI) / 180); c.translate(-cx, -cy); f(); c.restore(); };
    if (d?.t === 'erase') { c.globalAlpha = 0.35; c.fillStyle = '#C2412F'; for (const id of d.hit) { const e = this.scene.get(id); if (e) askew(e, e.rot, () => c.fillRect(e.x, e.y, Math.max(e.w, 4), Math.max(e.h, 4))); } c.globalAlpha = 1; }
    // Where a connector would attach.
    if (this.hover && (d?.t === 'create' || d?.t === 'end' || this.tool === 'arrow')) {
      const h = this.scene.get(this.hover);
      if (h) askew(h, h.rot, () => {
        c.lineWidth = 2 * px;
        c.stroke(new Path2D(h.type === 'shape' ? shapePath(h.shape, h.x, h.y, h.w, h.h, h.round ?? true) : rectPath(h.x - 3 * px, h.y - 3 * px, h.w + 6 * px, h.h + 6 * px, 4 * px)));
        for (const [fx, fy] of [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]) { c.beginPath(); c.arc(h.x + h.w * fx, h.y + h.h * fy, 3.5 * px, 0, 7); c.fill(); }
      });
    }
    // Text that is being written gets this frame and no second one; other fields bring their own.
    if (this.sel.size && !(d?.t === 'create') && !(d?.t === 'pen') && (!this.editing || this.editing.what === 'text' || this.editing.what === 'cell')) {
      let box: Box | null = null, rot = 0;
      const many = this.sel.size > 1;
      let drawn = 0;
      for (const id of this.sel) {
        const e = this.scene.get(id);
        if (!e) continue;
        box = union(box, many ? boxOf(e) : e);
        if (drawn++ > 1200 || !many || ((d?.t === 'turn' || d?.t === 'resize') && d.bulk) || !hits(grow(boxOf(e), 4), area)) continue;
        c.lineWidth = px; c.globalAlpha = 0.65; askew({ ...e, x: e.x + off[0], y: e.y + off[1] }, e.rot, () => c.strokeRect(e.x + off[0], e.y + off[1], e.w, e.h)); c.globalAlpha = 1;
      }
      const one = !many ? this.scene.get([...this.sel][0]) : undefined;
      if (one && canTurn(one)) rot = one.rot ?? 0;
      else if (d?.t === 'turn' && many) { box = d.box; rot = d.by; }
      else if (d?.t === 'resize' && d.bulk) box = d.to;
      if (one?.type === 'line' && (d?.t !== 'move')) {
        for (const h of this.lineHandles(one)) this.knob(c, h.p[0], h.p[1], px, h.h === 'bend');
      } else if (box) {
        const g = 3 * px, b: Box = { ...box, x: box.x + off[0], y: box.y + off[1] };
        askew(b, rot, () => {
          c.lineWidth = 1.5 * px;
          if (many) c.setLineDash([5 * px, 4 * px]);
          c.strokeRect(b.x - g, b.y - g, b.w + 2 * g, b.h + 2 * g);
          c.setLineDash([]);
          const cell = !this.editing && one?.type === 'table' && this.cell;
          if (cell) { const { xs, ys } = gridOf(one), [r, k] = cell; c.lineWidth = 2 * px; c.strokeRect(b.x + xs[k], b.y + ys[r], xs[k + 1] - xs[k], ys[r + 1] - ys[r]); }
          if (d?.t === 'move' || this.editing) return;
          const list = this.handles(b, one), up = list.find((h) => h.h === 'turn');
          if (up) { c.lineWidth = px; c.beginPath(); c.moveTo(up.p[0], this.low ? b.y + b.h + g : b.y - g); c.lineTo(up.p[0], up.p[1]); c.stroke(); }
          for (const h of list) this.knob(c, h.p[0], h.p[1], px, h.h === 'turn', h.h === 'row' || h.h === 'col');
        });
      }
      if (one?.type === 'diagram' && this.node) {
        const n = drawnOf(one, this.theme)?.nodes.find((x) => x.name === this.node), z = one.k ?? 1;
        if (n) { c.lineWidth = 2 * px; c.strokeRect(one.x + n.x * z - 2 * px + off[0], one.y + n.y * z - 2 * px + off[1], n.w * z + 4 * px, n.h * z + 4 * px); }
      }
    }
    if (d?.t === 'marquee') { const b = norm(d.x, d.y, d.to[0], d.to[1]); c.globalAlpha = 0.1; c.fillRect(b.x, b.y, b.w, b.h); c.globalAlpha = 1; c.lineWidth = px; c.strokeRect(b.x, b.y, b.w, b.h); }
    if (d?.t === 'turn' && d.by) this.tag(c, `${((d.base + d.by) % 360 + 360) % 360}°`);
    if (d?.t === 'create' && d.el.type === 'table' && d.el.w > 6) this.tag(c, `${d.el.cols.length} × ${d.el.cells.length}`);
    if (this.guides.length) { c.strokeStyle = '#C74A8A'; c.lineWidth = px; c.beginPath(); for (const [a, b] of this.guides) { c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); }
  }
  /** A small label next to the pointer. */
  private tag(c: CanvasRenderingContext2D, s: string) {
    const [x, y] = this.toScreen(...this.pointer);
    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.font = `600 12px ${FAMILY.sans}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    const w = c.measureText(s).width + 14;
    c.fillStyle = PICK[this.theme]; c.beginPath(); c.roundRect(x + 14, y + 14, w, 22, 6); c.fill();
    c.fillStyle = PAPER[this.theme]; c.fillText(s, x + 14 + w / 2, y + 25.5);
    c.restore();
  }
  private knob(c: CanvasRenderingContext2D, x: number, y: number, px: number, round = false, plus = false) {
    const accent = c.strokeStyle;
    if (plus) { // adds a row or a column
      c.beginPath(); c.arc(x, y, 8 * px, 0, 7); c.fill();
      c.strokeStyle = PAPER[this.theme]; c.lineWidth = 1.6 * px; c.beginPath(); c.moveTo(x - 4 * px, y); c.lineTo(x + 4 * px, y); c.moveTo(x, y - 4 * px); c.lineTo(x, y + 4 * px); c.stroke(); c.strokeStyle = accent;
      return;
    }
    c.fillStyle = this.theme === 'light' ? '#fff' : PAPER.dark; c.lineWidth = 1.5 * px;
    c.beginPath();
    if (round) c.arc(x, y, 4.5 * px, 0, 7); else c.roundRect(x - 4 * px, y - 4 * px, 8 * px, 8 * px, 2 * px);
    c.fill(); c.stroke();
    c.fillStyle = accent;
  }
  private low = false;
  /** Whether everything selected can be turned together. */
  private turnable(): boolean { let some = false; for (const id of this.sel) { const e = this.scene.get(id); if (e && !canTurn(e) && e.type !== 'line') return false; if (e && !e.locked) some = true; } return some; }
  /** The frame around the selection, before turning it. */
  private frameOf(): { b: Box; rot: number; one?: El } | null {
    const one = this.sel.size === 1 ? this.scene.get([...this.sel][0]) : undefined;
    if (one) return { b: one, rot: canTurn(one) ? one.rot ?? 0 : 0, one };
    const b = this.scene.bounds(this.sel);
    return b && { b, rot: 0 };
  }
  private handleAt(x: number, y: number, r: number): { h: Handle; rot: number } | null {
    const f = this.sel.size ? this.frameOf() : null;
    if (!f) return null;
    const list = f.one?.type === 'line' ? this.lineHandles(f.one) : this.handles(f.b, f.one), [px, py] = turn([x, y], middle(f.b), -f.rot);
    const h = list.find((k) => Math.abs(k.p[0] - px) <= r && Math.abs(k.p[1] - py) <= r);
    return h ? { h: h.h, rot: f.rot } : null;
  }
  private handles(b: Box, one?: El): { h: Handle; p: Pt }[] {
    if (one?.locked) return [];
    const g = 3 / this.view.k, x0 = b.x - g, y0 = b.y - g, x1 = b.x + b.w + g, y1 = b.y + b.h + g, mx = b.x + b.w / 2, my = b.y + b.h / 2;
    const up: { h: Handle; p: Pt }[] = [];
    if (one ? canTurn(one) : this.turnable()) {
      // Under the item if it would be hidden behind the bar at the top. It stays on its side while it is held.
      const far = 24 / this.view.k, sy = (p: Pt) => this.toScreen(...turn(p, middle(b), one?.rot ?? 0))[1];
      if (this.drag?.t !== 'turn') this.low = sy([mx, y0 - far]) < 58 && sy([mx, y1 + far]) > 58 && sy([mx, y1 + far]) < (this.root?.clientHeight ?? 0) - 60;
      up.push({ h: 'turn', p: [mx, this.low ? y1 + far : y0 - far] });
    }
    if (one?.type === 'text' && !one.tex) return [{ h: 'w', p: [x0, my] }, { h: 'e', p: [x1, my] }, ...up];
    if (one?.type === 'code') return up;
    const corners: { h: Handle; p: Pt }[] = [{ h: 'nw', p: [x0, y0] }, { h: 'ne', p: [x1, y0] }, { h: 'se', p: [x1, y1] }, { h: 'sw', p: [x0, y1] }, ...up];
    if (!one || one.type === 'diagram' || one.type === 'icon' || one.type === 'image' || one.type === 'draw' || one.type === 'text') return corners;
    const small = 40 / this.view.k, out = 21 / this.view.k;
    if (one.type === 'table') corners.push({ h: 'col', p: [x1 + out, my] }, { h: 'row', p: [mx - (this.low ? 26 / this.view.k : 0), y1 + out] });
    return corners.concat(b.w > small ? [{ h: 'n', p: [mx, y0] }, { h: 's', p: [mx, y1] }] : [], b.h > small ? [{ h: 'w', p: [x0, my] }, { h: 'e', p: [x1, my] }] : []);
  }
  private lineHandles(l: LineEl): { h: Handle; p: Pt }[] {
    if (l.locked) return [];
    const out: { h: Handle; p: Pt }[] = [{ h: 'a', p: l.a }, { h: 'b', p: l.b }];
    if (l.route === 'arc') out.push({ h: 'bend', p: l.bend ?? pointAlong(linePts(l)) });
    return out;
  }

  // ------------------------------------------------------------ tables
  /** The one selected table, if that is all there is. */
  get table(): TableEl | null { const e = this.sel.size === 1 ? this.scene.get([...this.sel][0]) : undefined; return e?.type === 'table' ? e : null; }
  /** The row and column picked in it. */
  get cell(): [number, number] | null { const t = this.table, p = this.picked; return t && p?.id === t.id && t.cells[p.r]?.[p.c] !== undefined ? [p.r, p.c] : null; }
  pickCell(at: [number, number] | null) { const t = this.table; this.picked = t && at && { id: t.id, r: Math.max(0, Math.min(t.cells.length - 1, at[0])), c: Math.max(0, Math.min(t.cols.length - 1, at[1])) }; this.invalidate(); this.notify(); }
  private cellUnder(t: TableEl, x: number, y: number): [number, number] { const [px, py] = turn([x, y], middle(t), -(t.rot ?? 0)); return cellAt(t, px - t.x, py - t.y); }
  /** The line between two rows or columns of the selected table, which can be dragged. */
  private borderAt(x: number, y: number, r: number): { axis: 'row' | 'col'; at: number } | null {
    const t = this.table;
    if (!t || t.locked || this.scene.readonly) return null;
    const [px, py] = turn([x, y], middle(t), -(t.rot ?? 0)), { xs, ys, w, h } = gridOf(t), u = px - t.x, v = py - t.y, near = (l: number[], q: number) => { for (let i = 1; i < l.length - 1; i++) if (Math.abs(l[i] - q) <= Math.min(r, (l[i + 1] - l[i]) / 4, (l[i] - l[i - 1]) / 4)) return i - 1; return -1; };
    if (u < 0 || v < 0 || u > w || v > h) return null;
    const col = near(xs, u), row = near(ys, v);
    return col >= 0 ? { axis: 'col', at: col } : row >= 0 ? { axis: 'row', at: row } : null;
  }
  /** Changes the selected table, and goes to another cell of it. */
  reshape(fn: (t: TableEl) => TableEl, to?: [number, number] | null) { if (to !== undefined && this.editing) this.stopEditing(); const t = this.table; if (!t || t.locked) return; const n = fn(t); if (n !== t) this.scene.change(new Map([[t.id, n]])); if (to !== undefined) this.pickCell(to); }
  write(r: number, c: number, s: string) { const t = this.table; if (t) this.scene.change(new Map([[t.id, setCell(t, r, c, s)]]), { merge: `edit${t.id}:${r}:${c}` }); }
  /** Copied cells go in from the picked one on. */
  fill(cells: string[][]) { const at = this.cell; if (at) this.reshape((t) => putCells(t, ...at, cells)); }
  editCell(r: number, c: number, typed?: string) {
    const t = this.table;
    if (!t || t.locked || this.scene.readonly) return;
    this.edit({ id: t.id, what: 'cell', r, c, ...(typed !== undefined ? { typed: true } : {}) });
    if (typed !== undefined) this.write(r, c, typed);
  }
  /** Goes on writing in the next cell, with a new row after the last one. */
  nextCell(dir: 1 | -1) {
    const ed = this.editing, t = this.table;
    if (ed?.what !== 'cell' || !t) return;
    const n = t.cols.length, i = ed.r * n + ed.c + dir;
    if (i < 0) return;
    if (i >= n * t.cells.length) this.reshape((x) => addRow(x, x.cells.length));
    this.editCell(Math.floor(i / n), i % n);
  }
  private manner(x: number, y: number): Manner { const s = this.style; return { id: uid(), x, y, z: this.scene.topZ(), color: s.color, look: s.table, face: s.face, fs: 16 }; }
  addTable(cells?: string[][]) {
    const m = this.manner(0, 0), t = cells ? tableOf(m, cells) : newTable(m), [x, y] = this.spot(t.w, t.h);
    this.add({ ...t, x, y }, { edit: !cells });
  }

  // ------------------------------------------------------------ view
  toWorld(sx: number, sy: number): Pt { return [this.view.x + sx / this.view.k, this.view.y + sy / this.view.k]; }
  toScreen(x: number, y: number): Pt { return [(x - this.view.x) * this.view.k, (y - this.view.y) * this.view.k]; }
  size() { return { w: this.W, h: this.H }; }
  setView(v: View) { this.view = { x: v.x, y: v.y, k: clampK(v.k) }; this.anim = null; this.movedAt = now(); this.invalidate(); setTimeout(() => this.invalidate(), 110); this.moved(); }
  zoomAt(k: number, sx = this.W / 2, sy = this.H / 2) { k = clampK(k); const [wx, wy] = this.toWorld(sx, sy); this.setView({ k, x: wx - sx / k, y: wy - sy / k }); }
  fly(b: Box | null, o: { max?: number; pad?: number; ms?: number } = {}) {
    if (!b) return;
    const pad = o.pad ?? 60, W = this.W - this.inset, k = clampK(Math.min((W - pad * 2) / Math.max(b.w, 1), (this.H - pad * 2) / Math.max(b.h, 1), o.max ?? 1.25));
    const to = { k, x: b.x + b.w / 2 - W / 2 / k, y: b.y + b.h / 2 - this.H / 2 / k };
    if (o.ms === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return this.setView(to);
    this.anim = { from: this.view, to, t0: now(), ms: o.ms ?? 320 };
    this.invalidate();
  }
  fitAll(ms?: number) { this.fly(this.scene.bounds(), { ms }); }
  goTo(id: string) { const e = this.scene.get(id); if (!e) return; this.select([id]); this.fly(boxOf(e), { max: 1.4 }); }

  // ------------------------------------------------------------ selection
  select(ids: Iterable<string>) { this.sel = this.scene.expand(ids); this.node = null; this.invalidate(); this.notify(); }
  selected(): El[] { const out: El[] = []; for (const id of this.sel) { const e = this.scene.get(id); if (e) out.push(e); } return out; }
  setTool(t: Tool) { this.tool = t; this.hover = null; if (t !== 'select') { this.sel.clear(); this.node = null; } this.cursor(); this.invalidate(); this.notify(); }
  /** Everything done to a formula while its box is open is one step back. */
  hold: object = {};
  edit(e: Editing) { if (e?.id !== this.editing?.id) { this.finish(); this.hold = {}; } this.editing = e; if (e) this.sel = new Set([e.id]); if (e?.what === 'cell') this.picked = { id: e.id, r: e.r, c: e.c }; this.repaintEl(e?.id); this.notify(); }
  stopEditing() { this.finish(); this.notify(); this.focus(); }
  /** Text left empty goes away again, and a figure needs a name. */
  private finish() {
    const ed = this.editing, e = ed && this.scene.get(ed.id);
    this.editing = null;
    if (!e) return;
    if (isFormula(e) && !e.text?.trim()) { const n = { ...e } as El & { tex?: boolean }; delete n.tex; this.scene.change(new Map([[e.id, e.type === 'text' ? null : n]]), { hold: this.hold }); }
    else if (e.type === 'text' && !e.text.trim()) this.scene.change(new Map([[e.id, null]]), { merge: `edit${e.id}` });
    else if (e.type === 'figure' && !e.name.trim()) this.scene.change(new Map([[e.id, { ...e, name: 'Figure' }]]), { merge: `edit${e.id}` });
    this.repaintEl(e.id);
  }
  /** Makes the keyboard work on the canvas. */
  focus() { this.root?.focus({ preventScroll: true }); }
  private repaintEl(id?: string) { const e = id && this.scene.get(id); if (e) this.damage(outer(e)); }
  private cursor(h?: string) {
    if (!this.root) return;
    this.root.style.cursor = h ?? (this.drag?.t === 'pan' ? 'grabbing' : this.space || this.tool === 'hand' ? 'grab' : this.tool === 'select' ? 'default' : this.tool === 'text' || this.tool === 'math' ? 'text' : 'crosshair');
  }

  hit(wx: number, wy: number, o: { locked?: boolean; bind?: boolean; skip?: string; rim?: boolean } = {}): El | null {
    const list = this.scene.list, t = 6 / this.view.k, hollow: El[] = [];
    // An empty outline can be taken anywhere inside; one drawn around other things only by its edge.
    const open = (on?: El) => (o.rim ? undefined : hollow.find((h) => (!on || inside(boxOf(on), boxOf(h))) && !this.scene.holds(h)));
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if ((e.locked && !o.locked) || e.id === o.skip) continue;
      let x = wx, y = wy;
      if (e.rot) [x, y] = turn([wx, wy], middle(e), -e.rot);
      if (x < e.x - t || y < e.y - t - (e.type === 'figure' ? 26 : 0) || x > Math.max(e.x + e.w, e.type === 'figure' ? e.x + 200 : 0) + t || y > e.y + e.h + t) {
        if (e.type !== 'line' || !e.label) continue;
      }
      const inBox = x >= e.x && y >= e.y && x <= e.x + e.w && y <= e.y + e.h;
      if (this.bad.has(e)) { if (inBox) return e; continue; } // not drawn, but it can still be taken away
      if (e.type === 'line') {
        if (o.bind) continue;
        if (distToLine(linePts(e), x, y) < t + e.sw) return e;
        if (e.label) { const [cx, cy] = pointAlong(linePts(e)), s = sizeText(e.label, e.face ?? 'sans', e.fs ?? 14, 220); if (Math.abs(x - cx) < s.w / 2 + 5 && Math.abs(y - cy) < s.h / 2 + 3) return e; }
        continue;
      }
      if (e.type === 'draw') {
        if (o.bind) continue;
        if (nearStroke(e.pts, x - e.x, y - e.y, t + e.sw)) return e;
        continue;
      }
      if (e.type === 'figure') {
        if (o.bind) continue;
        const name = y < e.y && y > e.y - 24 && x > e.x - t && x < e.x + sizeText(e.name, 'sans', 13, Infinity, true).w + 10;
        const rim = x > e.x - t && x < e.x + e.w + t && y > e.y - t && y < e.y + e.h + t && !(x > e.x + t && x < e.x + e.w - t && y > e.y + t && y < e.y + e.h - t);
        if (name || rim) return e;
        continue;
      }
      if (e.type === 'device' && !o.bind) { if (inBox && (x < e.x + 14 || x > e.x + e.w - 14 || y < e.y + 40 || y > e.y + e.h - 14 || this.sel.has(e.id))) return e; continue; }
      if (e.type === 'shape') {
        const within = (px: number, py: number) => (e.shape === 'star' || e.shape === 'cloud' ? px >= e.x && py >= e.y && px <= e.x + e.w && py <= e.y + e.h : insideShape(e.shape, e, px, py));
        const filled = within(x, y), rim = [[t, 0], [-t, 0], [0, t], [0, -t]].some(([dx, dy]) => within(x + dx, y + dy) !== filled);
        if (!filled && !rim) continue;
        if (e.fill === 'none' && !e.text && !rim && !this.sel.has(e.id)) { hollow.push(e); continue; }
        return open(e) ?? e;
      }
      if (inBox) return open(e) ?? e;
    }
    return open() ?? null;
  }
  nodeAt(d: DiagramEl, x: number, y: number): string | null {
    const z = d.k ?? 1, lx = (x - d.x) / z, ly = (y - d.y) / z;
    let best: string | null = null, size = Infinity;
    for (const n of drawnOf(d, this.theme)?.nodes ?? []) if (lx >= n.x && ly >= n.y && lx <= n.x + n.w && ly <= n.y + n.h && n.w * n.h < size) { best = n.name; size = n.w * n.h; }
    return best;
  }

  // ------------------------------------------------------------ pointer
  private at(e: { clientX: number; clientY: number }): [number, number, number, number] {
    const r = this.root!.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, [x, y] = this.toWorld(sx, sy);
    return [x, y, sx, sy];
  }
  private down(e: PointerEvent) {
    if (e.target !== this.root) return;
    this.root!.focus({ preventScroll: true });
    const wrote = this.editing?.what === 'cell' ? this.editing.id : null;
    if (this.editing) this.stopEditing();
    const [x, y, sx, sy] = this.at(e);
    this.pointer = [x, y];
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, [sx, sy]);
      if (this.touches.size === 2) { const [a, b] = [...this.touches.values()]; this.cancel(); this.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), v: this.view, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
    }
    try { this.root!.setPointerCapture(e.pointerId); } catch { /* the pointer may already be gone */ }
    if (e.button === 1 || this.space || (this.tool === 'hand' && e.button === 0)) { e.preventDefault(); this.drag = { t: 'pan', sx, sy, v: this.view }; this.cursor(); return; }
    if (e.button !== 0) return;
    if (this.scene.readonly) { this.drag = { t: 'pan', sx, sy, v: this.view }; return; }
    switch (this.tool) {
      case 'select': return this.downSelect(e, x, y, sx, sy, wrote);
      case 'pen': this.drag = { t: 'pen', id: uid(), pts: [x, y, e.pressure || 0.5], color: this.style.pen, sw: this.style.penSw, at: 0, done: [] }; break;
      case 'eraser': this.drag = { t: 'erase', hit: new Set() }; this.erase(x, y); break;
      case 'arrow': case 'line': {
        // A line is only a line: it goes exactly where it is drawn. An arrow holds on to what it points at.
        const from = this.tool === 'arrow' && !e.ctrlKey ? this.anchorAt(x, y) : undefined;
        this.drag = { t: 'create', x, y, from, el: { id: uid(), type: 'line', x, y, w: 0, h: 0, z: this.scene.topZ(), a: [x, y], b: [x, y], route: 'straight', h1: 'none', h2: this.tool === 'arrow' ? this.style.h2 : 'none', color: 'ink', sw: this.style.sw || 1.5, dash: this.style.dash, face: this.style.face } };
        break;
      }
      case 'text': case 'math': { this.addText(x, y, this.tool === 'math'); return; }
      default: this.drag = { t: 'create', x, y, el: this.fresh(this.tool as 'rectangle', x, y) };
    }
    this.invalidate();
  }
  private fresh(t: Exclude<Tool, 'select' | 'hand' | 'text' | 'math' | 'pen' | 'eraser' | 'arrow' | 'line'>, x: number, y: number): El {
    const b = { id: uid(), x, y, w: 0, h: 0, z: this.scene.topZ() }, s = this.style;
    if (t === 'note') return { ...b, type: 'note', color: s.note, text: '' };
    if (t === 'table') return { ...newTable(this.manner(x, y)), w: 0, h: 0 };
    if (t === 'figure') { let n = 1; for (const e of this.scene.els.values()) if (e.type === 'figure') n++; return { ...b, type: 'figure', name: `Figure ${n}`, z: this.scene.bottomZ() }; }
    return { ...b, type: 'shape', shape: t as ShapeKind, color: s.color, fill: s.fill, sw: s.sw, dash: s.dash, face: s.face };
  }
  /** Starts writing with the first line at the given spot. */
  addText(x: number, y: number, tex = false) {
    const s = this.style, el = fit({ id: uid(), type: 'text', x, y: y - (s.fs * LINE) / 2, w: 10, h: 26, z: this.scene.topZ(), text: '', face: s.face, fs: s.fs, auto: true, ...(s.tc !== 'ink' ? { tc: s.tc } : {}), ...(tex ? { tex } : {}) }), hold = {};
    this.setTool('select');
    this.scene.change(new Map([[el.id, el]]), tex ? { hold } : {});
    this.edit({ id: el.id, what: 'text' });
    this.hold = hold;
  }
  /** Shows the selected words as formulas, or as words again. */
  setTex(on: boolean) {
    this.update((e) => {
      if (e.locked || (e.type !== 'text' && e.type !== 'shape' && e.type !== 'note') || !!e.tex === on) return null;
      const n = { ...e };
      if (on) { n.tex = true; if (n.type === 'text') n.auto = true; } else delete n.tex;
      return n;
    });
  }
  /** Where something is in the window. */
  inWindow(b: Box): DOMRect | null { if (!this.root) return null; const r = this.root.getBoundingClientRect(), [x, y] = this.toScreen(b.x, b.y); return new DOMRect(r.left + x, r.top + y, b.w * this.view.k, b.h * this.view.k); }
  private downSelect(e: PointerEvent, x: number, y: number, sx: number, sy: number, wrote: string | null) {
    const add = e.shiftKey, r = 9 / this.view.k;
    const h = this.handleAt(x, y, r)?.h;
    if (h) {
      if (h === 'row' || h === 'col') { this.reshape((t) => (h === 'row' ? addRow(t, t.cells.length) : addCol(t, t.cols.length))); return; }
      if (h === 'a' || h === 'b' || h === 'bend') { this.drag = { t: 'end', h, id: [...this.sel][0] }; return; }
      const ids = new Set([...this.sel].filter((i) => !this.scene.get(i)?.locked)), from = new Map([...ids].map((i) => [i, this.scene.get(i)!]));
      const one = from.size === 1 ? [...from.values()][0] : null, box: Box = one ? { x: one.x, y: one.y, w: one.w, h: one.h } : this.scene.bounds(ids)!, c = middle(box);
      this.drag = h === 'turn' ? { t: 'turn', c, from, box, start: Math.atan2(y - c[1], x - c[0]), base: one?.rot ?? 0, by: 0, bulk: null } : { t: 'resize', h, box, ids, from, to: box, bulk: null };
      if (h === 'turn') this.cursor('grabbing');
      if (ids.size > 120) {
        const v = this.viewBox(1), far = Math.max(...[[v.x, v.y], [v.x + v.w, v.y], [v.x, v.y + v.h], [v.x + v.w, v.y + v.h]].map(([a, b]) => Math.hypot(a - c[0], b - c[1])));
        const see = h === 'turn' ? { x: c[0] - far, y: c[1] - far, w: 2 * far, h: 2 * far } : this.viewBox(2), b = grow(box, 40), x0 = Math.max(see.x, b.x), y0 = Math.max(see.y, b.y);
        const at = { x: x0, y: y0, w: Math.max(1, Math.min(see.x + see.w, b.x + b.w) - x0), h: Math.max(1, Math.min(see.y + see.h, b.y + b.h) - y0) }, lines = this.scene.linesOf(ids);
        for (const id of ids) lines.delete(id);
        (this.drag as { bulk: Bulk }).bulk = { bmp: this.snapshot(ids, at), at, lines };
        this.hide(ids, lines);
      }
      return;
    }
    const border = add ? null : this.borderAt(x, y, 5 / this.view.k);
    if (border) { this.drag = { t: 'grid', x, y, from: this.table!, ...border }; return; }
    const el = this.hit(x, y);
    if (el && (e.ctrlKey || e.metaKey) && el.link) { this.onLink(el.link); return; }
    if (!el) {
      if (!add) { this.sel = new Set(); this.node = null; }
      this.drag = { t: 'marquee', x, y, to: [x, y], base: new Set(this.sel) };
      this.invalidate(); this.notify();
      return;
    }
    const was = this.sel.has(el.id);
    if (!was) this.select(add ? [...this.sel, el.id] : [el.id]);
    if (!was) this.picked = null;
    this.drag = { t: 'press', x, y, sx, sy, id: el.id, add, was, node: was && this.sel.size === 1 && el.type === 'diagram' && !el.locked ? this.nodeAt(el, x, y) : null, cell: was && this.sel.size === 1 && el.type === 'table' && !el.locked ? this.cellUnder(el, x, y) : null, write: wrote === el.id };
  }
  private move(e: PointerEvent): void {
    if (this.touches.has(e.pointerId)) {
      const [, , sx, sy] = this.at(e);
      this.touches.set(e.pointerId, [sx, sy]);
      if (this.pinch && this.touches.size === 2) {
        const [a, b] = [...this.touches.values()], p = this.pinch, k = clampK((p.v.k * Math.hypot(a[0] - b[0], a[1] - b[1])) / (p.d || 1)), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        this.setView({ k, x: p.v.x + p.mid[0] / p.v.k - mx / k, y: p.v.y + p.mid[1] / p.v.k - my / k });
        return;
      }
    }
    if (e.target !== this.root && !this.drag) return;
    const [x, y, sx, sy] = this.at(e), d = this.drag;
    this.pointer = [x, y];
    if (!d) return this.hoverAt(x, y);
    switch (d.t) {
      case 'pan': this.setView({ k: d.v.k, x: d.v.x - (sx - d.sx) / d.v.k, y: d.v.y - (sy - d.sy) / d.v.k }); return;
      case 'press': {
        if (Math.hypot(sx - d.sx, sy - d.sy) < 4) return;
        if (d.node) {
          const el = this.scene.get(d.id) as DiagramEl;
          this.node = d.node;
          this.drag = { t: 'node', x: d.x, y: d.y, id: d.id, node: d.node, base: el.moved?.[d.node] ?? [0, 0] };
          this.notify();
          return this.move(e);
        }
        this.startMove(d.x, d.y, e.altKey);
        return this.move(e);
      }
      case 'move': {
        let dx = x - d.x, dy = y - d.y;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        this.guides = [];
        if (!e.ctrlKey && !e.metaKey) [dx, dy] = this.snap({ x: d.box.x + dx, y: d.box.y + dy, w: d.box.w, h: d.box.h }, d.snaps, dx, dy);
        d.dx = dx; d.dy = dy;
        break;
      }
      case 'node': {
        const el = this.scene.get(d.id) as DiagramEl | undefined;
        if (!el) return;
        const z = el.k ?? 1;
        const moved = { ...el.moved, [d.node]: [Math.round(d.base[0] + (x - d.x) / z), Math.round(d.base[1] + (y - d.y) / z)] as [number, number] };
        this.scene.change(new Map([[el.id, this.anchored(el, { ...el, moved })]]), { merge: `node${d.id}` });
        break;
      }
      case 'grid': {
        const [ux, uy] = turn([x - d.x, y - d.y], [0, 0], -(d.from.rot ?? 0)), { xs, ys } = gridOf(d.from), i = d.at, now = this.scene.get(d.from.id);
        if (now?.type === 'table') { const n = d.axis === 'col' ? setCol(d.from, i, xs[i + 1] - xs[i] + ux) : setRow(d.from, i, ys[i + 1] - ys[i] + uy); this.scene.change(new Map([[now.id, { ...now, cols: n.cols, rows: n.rows }]]), { hold: d }); }
        break;
      }
      case 'marquee': {
        d.to = [x, y];
        const b = norm(d.x, d.y, x, y), pick = new Set(d.base);
        for (const el of this.scene.els.values()) {
          if (el.locked || !hits(b, el.rot ? boxOf(el) : { x: el.x, y: el.y, w: el.w || 1, h: el.h || 1 })) continue;
          if ((el.type === 'figure' || el.type === 'device') && !(b.x <= el.x && b.y <= el.y && b.x + b.w >= el.x + el.w && b.y + b.h >= el.y + el.h)) continue;
          pick.add(el.id);
        }
        this.sel = this.scene.expand(pick);
        this.notify();
        break;
      }
      case 'resize': this.resizeTo(d, x, y, e.shiftKey); break;
      case 'turn': {
        const raw = d.base + ((Math.atan2(y - d.c[1], x - d.c[0]) - d.start) * 180) / Math.PI;
        // Whole degrees, in steps with Shift, and with a slight hold at the straight positions.
        const near = Math.round(raw / 45) * 45, to = e.shiftKey ? Math.round(raw / 15) * 15 : !e.ctrlKey && Math.abs(raw - near) < 3 ? near : Math.round(raw);
        d.by = to - d.base;
        if (!d.bulk) this.scene.change(this.turnedBy(d), { hold: d });
        break;
      }
      case 'end': {
        const l = this.scene.get(d.id) as LineEl | undefined;
        if (!l) return;
        if (d.h === 'bend') { this.scene.change(new Map([[l.id, { ...l, bend: [x, y] }]]), { merge: 'end' }); break; }
        // A plain line stays free, as when it was drawn.
        const an = e.ctrlKey || (l.h1 === 'none' && l.h2 === 'none' && !l.from && !l.to) ? undefined : this.anchorAt(x, y, l.id);
        this.scene.change(new Map([[l.id, { ...l, [d.h]: [x, y], [d.h === 'a' ? 'from' : 'to']: an } as LineEl]]), { merge: 'end' });
        break;
      }
      case 'create': this.sizeNew(d, x, y, e); break;
      case 'pen': {
        // Fast mice report many times per pixel, which would only make the stroke heavy.
        const r = this.root!.getBoundingClientRect(), near = 0.8 / this.view.k, l = d.pts;
        for (const p of e.getCoalescedEvents?.() ?? [e]) { const [wx, wy] = this.toWorld(p.clientX - r.left, p.clientY - r.top); if (Math.hypot(wx - l[l.length - 3], wy - l[l.length - 2]) >= near) l.push(wx, wy, p.pressure || 0.5); }
        break;
      }
      case 'erase': this.erase(x, y); break;
    }
    this.invalidate();
  }
  /** Keeps the diagram's other nodes still on screen when one node changes the overall bounds. */
  private anchored(old: DiagramEl, next: DiagramEl): DiagramEl {
    const a = drawnOf(old, this.theme), b = drawnOf(next, this.theme), skip = this.node;
    if (!a || !b) return next;
    const still = a.nodes.find((n) => n.name !== skip && JSON.stringify(old.moved?.[n.name]) === JSON.stringify(next.moved?.[n.name]) && !n.group);
    const same = still && b.nodes.find((n) => n.name === still.name), z = next.k ?? 1;
    return same ? { ...next, x: next.x + (still.x - same.x) * z, y: next.y + (still.y - same.y) * z } : next;
  }
  private hoverAt(x: number, y: number) {
    if (this.tool === 'arrow') { const h = this.hit(x, y, { bind: true })?.id ?? null; if (h !== this.hover) { this.hover = h; this.invalidate(); } return; }
    if (this.tool !== 'select' || this.space) return;
    const h = this.handleAt(x, y, 8 / this.view.k);
    if (h) { const side = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].indexOf(h.h); return this.cursor(h.h === 'row' || h.h === 'col' ? 'pointer' : side < 0 ? 'grab' : `${['ns', 'nesw', 'ew', 'nwse'][(side + Math.round(h.rot / 45)) % 4]}-resize`); }
    const b = this.borderAt(x, y, 5 / this.view.k);
    if (b) return this.cursor((Math.round((this.table!.rot ?? 0) / 90) % 2 ? b.axis === 'row' : b.axis === 'col') ? 'col-resize' : 'row-resize');
    this.cursor(this.hit(x, y) ? 'move' : undefined);
  }
  private startMove(x: number, y: number, copy: boolean) {
    const ids = new Set([...this.scene.expand(this.sel, true)].filter((i) => !this.scene.get(i)?.locked));
    // A connector whose two ends both move travels along; otherwise it stays attached and re-routes.
    for (const id of [...ids]) { const e = this.scene.get(id); if (e?.type === 'line' && ((e.from && !ids.has(e.from.id)) || (e.to && !ids.has(e.to.id)))) ids.delete(id); }
    const lines = copy ? new Set<string>() : this.scene.linesOf(ids);
    for (const id of ids) lines.delete(id);
    const box = this.scene.bounds(ids);
    if (!box) { this.drag = null; return; }
    const view = this.viewBox();
    const snaps = this.scene.list.filter((e) => !ids.has(e.id) && e.type !== 'line' && e.type !== 'draw' && hits(boxOf(e), view)).slice(-300).map(boxOf);
    let bmp: HTMLCanvasElement | null = null, bmpAt = view;
    if (ids.size > 120) {
      bmpAt = this.viewBox(0.5);
      bmp = this.snapshot(ids, bmpAt);
    }
    this.drag = { t: 'move', x, y, ids, dx: 0, dy: 0, lines, box, copy, snaps, bmp, bmpAt };
    if (!copy) this.hide(ids, lines);
  }
  /** These are drawn on top for as long as they are held. Connectors come along unless there are too many. */
  private hide(ids: Set<string>, lines: Set<string>) { this.hidden = new Set([...ids, ...(lines.size <= 300 ? lines : [])]); if (ids.size > 400) this.stale = true; else for (const id of this.hidden) this.repaintEl(id); }
  private unhide(): Set<string> { const was = this.hidden; this.hidden = new Set(); return was; }
  private redraw(was: Set<string>) { if (was.size > 400) this.stale = true; else for (const id of was) this.repaintEl(id); }
  /** A picture of some items. It is less sharp if it would get too large. */
  private snapshot(ids: Set<string>, at: Box): HTMLCanvasElement {
    const s = Math.min(this.view.k * this.dpr, Math.sqrt(24e6 / (at.w * at.h)), 8000 / Math.max(at.w, at.h)), bmp = document.createElement('canvas');
    bmp.width = Math.max(1, Math.ceil(at.w * s)); bmp.height = Math.max(1, Math.ceil(at.h * s));
    const c = bmp.getContext('2d')!;
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const e of this.scene.list) if (ids.has(e.id) && hits(outerFast(e), at)) this.paintEl(c, e, at, s / this.dpr, 0, 0, true);
    return bmp;
  }
  private snap(b: Box, near: Box[], dx: number, dy: number): [number, number] {
    const t = 5 / this.view.k;
    let bx = t, by = t, sx = 0, sy = 0, gx: [Pt, Pt] | null = null, gy: [Pt, Pt] | null = null;
    const xs = [b.x, b.x + b.w / 2, b.x + b.w], ys = [b.y, b.y + b.h / 2, b.y + b.h];
    for (const o of near) {
      for (const ox of [o.x, o.x + o.w / 2, o.x + o.w]) for (const mx of xs) { const g = ox - mx; if (Math.abs(g) < bx) { bx = Math.abs(g); sx = g; gx = [[ox, Math.min(o.y, b.y)], [ox, Math.max(o.y + o.h, b.y + b.h)]]; } }
      for (const oy of [o.y, o.y + o.h / 2, o.y + o.h]) for (const my of ys) { const g = oy - my; if (Math.abs(g) < by) { by = Math.abs(g); sy = g; gy = [[Math.min(o.x, b.x), oy], [Math.max(o.x + o.w, b.x + b.w), oy]]; } }
    }
    if (gx) this.guides.push(gx);
    if (gy) this.guides.push(gy);
    return [dx + sx, dy + sy];
  }
  private anchorAt(x: number, y: number, skip?: string): Anchor | undefined {
    const h = this.hit(x, y, { bind: true, skip });
    this.hover = h?.id ?? null;
    if (!h) return undefined;
    if (h.rot) [x, y] = turn([x, y], middle(h), -h.rot);
    let fx = (x - h.x) / (h.w || 1), fy = (y - h.y) / (h.h || 1);
    const tx = 12 / this.view.k / (h.w || 1), ty = 12 / this.view.k / (h.h || 1);
    if (fx < tx || fx > 1 - tx || fy < ty || fy > 1 - ty) { // near the rim: pin to that spot, favouring the middle of a side
      const d = [fx / tx, (1 - fx) / tx, fy / ty, (1 - fy) / ty], m = d.indexOf(Math.min(...d));
      if (m === 0) fx = 0; else if (m === 1) fx = 1; else if (m === 2) fy = 0; else fy = 1;
      if (m < 2 && Math.abs(fy - 0.5) < 0.12) fy = 0.5;
      if (m > 1 && Math.abs(fx - 0.5) < 0.12) fx = 0.5;
      return { id: h.id, fx: +fx.toFixed(3), fy: +fy.toFixed(3) };
    }
    return { id: h.id, fx: 0.5, fy: 0.5 };
  }
  private sizeNew(d: Extract<Drag, { t: 'create' }>, x: number, y: number, e: PointerEvent) {
    if (d.el.type === 'line') {
      let b: Pt = [x, y], to = this.tool === 'line' || e.ctrlKey ? undefined : this.anchorAt(x, y), from = e.ctrlKey ? undefined : d.from;
      // Within one item there is nothing to connect, so the arrow stays where it is drawn. The same goes for an end in the open part of what surrounds the other end.
      const A = from && this.scene.get(from.id), B = to && this.scene.get(to.id), mid = (a: Anchor) => a.fx === 0.5 && a.fy === 0.5;
      if (A && (!B || A === B)) { if (this.over(A, x, y)) from = to = undefined; }
      else if (A && B) { if (mid(to!) && inside(boxOf(B), boxOf(A))) to = undefined; else if (mid(from!) && inside(boxOf(A), boxOf(B))) from = undefined; }
      if (!to) this.hover = null;
      if (e.shiftKey && !to) { const a = Math.round(Math.atan2(y - d.y, x - d.x) / (Math.PI / 12)) * (Math.PI / 12), l = Math.hypot(x - d.x, y - d.y); b = [d.x + Math.cos(a) * l, d.y + Math.sin(a) * l]; }
      const route = this.tool === 'line' ? 'straight' : this.style.route === 'auto' ? (from && to ? 'elbow' : 'straight') : this.style.route;
      d.el = routeLine({ ...d.el, a: [d.x, d.y], b, from, to, route }, (id) => this.scene.get(id));
      return;
    }
    let w = x - d.x, h = y - d.y;
    if (e.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
    d.el = { ...d.el, ...(e.altKey ? norm(d.x - w, d.y - h, d.x + w, d.y + h) : norm(d.x, d.y, d.x + w, d.y + h)) } as El;
    if (d.el.type === 'table') d.el = tableFor(d.el, d.el.w, d.el.h);
  }
  private over(e: El, x: number, y: number): boolean { const [px, py] = turn([x, y], middle(e), -(e.rot ?? 0)); return px >= e.x && py >= e.y && px <= e.x + e.w && py <= e.y + e.h; }
  private turnedBy(d: Extract<Drag, { t: 'turn' }>): Changes {
    const c: Changes = new Map();
    for (const [id, o] of d.from) {
      const cur = this.scene.get(id);
      if (!cur) continue; // somebody else deleted it
      const n = turned(o, d.c, d.by) as any, now = { ...cur } as any;
      for (const k of ['x', 'y', 'rot', 'a', 'b', 'bend', 'path']) if (n[k] === undefined) delete now[k]; else now[k] = n[k];
      c.set(id, now);
    }
    return c;
  }
  private resizeTo(d: Extract<Drag, { t: 'resize' }>, x: number, y: number, shift: boolean) {
    const b = d.box, one = d.ids.size === 1 ? [...d.from.values()][0] : null, rot = one?.rot ?? 0;
    if (rot) [x, y] = turn([x, y], middle(b), -rot); // sizes are worked out in the item's own upright box
    let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
    const h = d.h as string, [lw, lh] = one?.type === 'table' ? leastOf(one) : [8, 8];
    if (h.includes('w')) x0 = Math.min(x, x1 - lw);
    if (h.includes('e')) x1 = Math.max(x, x0 + lw);
    if (h.includes('n')) y0 = Math.min(y, y1 - lh);
    if (h.includes('s')) y1 = Math.max(y, y0 + lh);
    const keep = shift || !one || one.type === 'image' || one.type === 'icon' || one.type === 'diagram' || one.type === 'draw' || one.type === 'text';
    if (keep && h.length === 2 && b.w && b.h) {
      const s = Math.max((x1 - x0) / b.w, (y1 - y0) / b.h);
      if (h.includes('w')) x0 = x1 - b.w * s; else x1 = x0 + b.w * s;
      if (h.includes('n')) y0 = y1 - b.h * s; else y1 = y0 + b.h * s;
    }
    d.to = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    if (!d.bulk) this.scene.change(this.resized(d), { hold: d });
  }
  private resized(d: Extract<Drag, { t: 'resize' }>): Changes {
    const b = d.box, one = d.ids.size === 1 ? [...d.from.values()][0] : null, rot = one?.rot ?? 0, { x: x0, y: y0 } = d.to;
    const kx = b.w ? d.to.w / b.w : 1, ky = b.h ? d.to.h / b.h : 1;
    const fx = (v: number) => x0 + (v - b.x) * kx, fy = (v: number) => y0 + (v - b.y) * ky;
    const c: Changes = new Map();
    for (const [id, e] of d.from) {
      const now = this.scene.get(id);
      if (!now) continue; // somebody else deleted it
      let n = { ...now, x: fx(e.x), y: fy(e.y), w: e.w * kx, h: e.h * ky } as El;
      if (n.type === 'line' && e.type === 'line') { n.a = [fx(e.a[0]), fy(e.a[1])]; n.b = [fx(e.b[0]), fy(e.b[1])]; if (e.bend) n.bend = [fx(e.bend[0]), fy(e.bend[1])]; }
      else if (n.type === 'draw' && e.type === 'draw') n = { ...n, pts: e.pts.map((v, i) => (i % 3 === 0 ? v * kx : i % 3 === 1 ? v * ky : v)) };
      else if (n.type === 'text' && e.type === 'text') { if (one && !e.tex) n = { ...n, auto: false, h: e.h, y: e.y }; else n = { ...n, fs: Math.max(6, Math.round((e.fs ?? 20) * ky * 100) / 100) }; }
      else if (n.type === 'table' && e.type === 'table') n = { ...n, ...stretch(e, kx, ky) };
      else if (n.type === 'diagram') n.k = +(((e as DiagramEl).k ?? 1) * kx).toFixed(4);
      if (rot) { const [cx, cy] = turn(middle(n), middle(b), rot); n = { ...n, x: cx - n.w / 2, y: cy - n.h / 2 }; } // the opposite side stays put
      c.set(id, n);
    }
    return c;
  }
  /** Only the newest part of a stroke is worked out for each frame, so a long one is as quick as a short one. */
  private drawPen(c: CanvasRenderingContext2D, d: Extract<Drag, { t: 'pen' }>) {
    const part = (from: number, to: number) => { const out: number[][] = []; for (let i = from * 3; i < to * 3; i += 3) out.push([d.pts[i], d.pts[i + 1], d.pts[i + 2]]); return new Path2D(strokePath(out, d.sw)); };
    const n = d.pts.length / 3, s = this.view.k * this.dpr;
    while (n - d.at > 260) { d.done.push(part(d.at, d.at + 200)); d.at += 190; }
    c.setTransform(s, 0, 0, s, -this.view.x * s, -this.view.y * s);
    c.fillStyle = ink(d.color, this.theme).line;
    for (const p of d.done) c.fill(p);
    c.fill(part(d.at, n));
  }
  private penEl(d: Extract<Drag, { t: 'pen' }>): El {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < d.pts.length; i += 3) { x0 = Math.min(x0, d.pts[i]); x1 = Math.max(x1, d.pts[i]); y0 = Math.min(y0, d.pts[i + 1]); y1 = Math.max(y1, d.pts[i + 1]); }
    const pts = d.pts.map((v, i) => +(i % 3 === 0 ? v - x0 : i % 3 === 1 ? v - y0 : v).toFixed(i % 3 === 2 ? 2 : 1));
    return { id: d.id, type: 'draw', x: x0, y: y0, w: x1 - x0, h: y1 - y0, z: this.scene.topZ(), pts, color: d.color, sw: d.sw };
  }
  private erase(x: number, y: number) { const d = this.drag; const h = this.hit(x, y, { rim: true }); if (d?.t === 'erase' && h) for (const id of this.scene.expand([h.id])) d.hit.add(id); }

  private up(e: PointerEvent) {
    this.touches.delete(e.pointerId);
    if (this.pinch) { if (this.touches.size < 2) this.pinch = null; return; }
    const d = this.drag;
    this.drag = null; this.guides = []; this.hover = null;
    const [x, y] = this.at(e);
    if (!d) return;
    switch (d.t) {
      case 'press': {
        const el = this.scene.get(d.id);
        if (d.add && d.was) { const gone = this.scene.expand([d.id]); this.sel = new Set([...this.sel].filter((i) => !gone.has(i))); this.node = null; }
        else if (d.was && this.sel.size > 1 && !d.add) this.select([d.id]);
        else if (el?.type === 'diagram') this.node = d.node;
        else if (d.cell && !d.add) { if (d.write) this.editCell(...d.cell); else this.pickCell(d.cell); }
        this.notify();
        break;
      }
      case 'move': {
        const was = this.unhide();
        if (d.dx || d.dy) {
          if (d.copy) { const c = this.scene.clone([...d.ids].map((i) => this.scene.get(i)!), d.dx, d.dy); this.scene.change(new Map(c.map((n) => [n.id, n]))); this.select(c.map((n) => n.id)); }
          else { const c: Changes = new Map(); for (const id of d.ids) { const n = this.scene.get(id); if (n) c.set(id, moveEl(n, d.dx, d.dy)); } this.scene.change(c); }
        }
        this.redraw(was);
        break;
      }
      case 'turn': case 'resize':
        if (d.bulk) { const was = this.unhide(); if (d.t === 'turn' ? d.by : d.to !== d.box) this.scene.change(d.t === 'turn' ? this.turnedBy(d) : this.resized(d)); this.redraw(was); }
        break;
      case 'create': {
        let el = d.el;
        if (el.type === 'line') { if (Math.hypot(el.b[0] - el.a[0], el.b[1] - el.a[1]) < 6 / this.view.k) { this.setTool('select'); break; } }
        else if (el.type === 'table') { if (Math.hypot(x - d.x, y - d.y) < 6 / this.view.k) { const t = newTable(this.manner(0, 0)); el = { ...t, x: x - t.w / 2, y: y - t.h / 2 }; } }
        else if (el.w < 6 || el.h < 6) { const [w, h] = el.type === 'note' ? [190, 190] : el.type === 'figure' ? [640, 400] : el.type === 'shape' && el.shape === 'diamond' ? [150, 110] : el.type === 'shape' && el.shape === 'ellipse' ? [110, 110] : [150, 80]; el = { ...el, x: x - (el.type === 'figure' ? 0 : w / 2), y: y - (el.type === 'figure' ? 0 : h / 2), w, h }; }
        this.setTool('select');
        this.scene.change(new Map([[el.id, el]]));
        this.select([el.id]);
        if (el.type === 'note') this.edit({ id: el.id, what: 'text' });
        if (el.type === 'table') this.editCell(0, 0);
        break;
      }
      case 'pen': { const el = this.penEl(d); this.scene.change(new Map([[el.id, el]])); break; }
      case 'erase': if (d.hit.size) this.scene.change(new Map([...d.hit].map((id) => [id, null]))); break;
    }
    this.cursor(); this.invalidate(); this.notify();
  }
  private cancel() { this.drag = null; this.guides = []; this.hover = null; if (this.hidden.size) { this.hidden = new Set(); this.stale = true; } this.invalidate(); }
  private dbl(e: MouseEvent) {
    if (e.target !== this.root || this.tool !== 'select' || this.scene.readonly) return;
    const [x, y] = this.at(e), el = this.hit(x, y);
    if (!el) { this.addText(x, y); return; }
    this.openEditor(el, [x, y]);
  }
  openEditor(el: El, at?: Pt) {
    if (el.locked || this.scene.readonly) return;
    if (el.type === 'diagram') this.onCode(el.id);
    else if (el.type === 'table') { this.sel = new Set([el.id]); /* it alone, also when it belongs to a group */ this.editCell(...(at ? this.cellUnder(el, ...at) : this.cell ?? [0, 0])); }
    else if (el.type === 'code') this.edit({ id: el.id, what: 'code' });
    else if (el.type === 'figure') this.edit({ id: el.id, what: 'name' });
    else if (el.type === 'line' || el.type === 'icon') this.edit({ id: el.id, what: 'label' });
    else if (el.type === 'shape' || el.type === 'text' || el.type === 'note') this.edit({ id: el.id, what: 'text' });
  }
  private wheel(e: WheelEvent) {
    if ((e.target as HTMLElement).closest('[data-scroll]')) return;
    e.preventDefault();
    const [, , sx, sy] = this.at(e), u = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? this.H : 1;
    if (e.ctrlKey || e.metaKey) this.zoomAt(this.view.k * Math.exp(-Math.max(-120, Math.min(120, e.deltaY * u)) * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.0022)), sx, sy);
    else this.setView({ k: this.view.k, x: this.view.x + ((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * u) / this.view.k, y: this.view.y + (e.shiftKey && !e.deltaX ? 0 : e.deltaY * u) / this.view.k });
  }
  private context(e: MouseEvent) {
    const [x, y] = this.at(e), el = this.hit(x, y, { locked: true });
    if (el && !this.sel.has(el.id)) this.select([el.id]);
    else if (!el) this.select([]);
    if (el?.type === 'table' && this.table === el && !el.locked) this.pickCell(this.cellUnder(el, x, y));
    this.onMenu(e.clientX, e.clientY);
  }

  // ------------------------------------------------------------ commands
  update(fn: (e: El) => El | null, o: { merge?: string } = {}) {
    const c: Changes = new Map();
    for (const e of this.selected()) { const n = fn(e); if (n && n !== e) c.set(e.id, n); }
    this.scene.change(c, o);
  }
  add(el: El, o: { select?: boolean; edit?: boolean } = {}) {
    this.setTool('select');
    this.scene.change(new Map([[el.id, el]]));
    if (o.select !== false) this.select([el.id]);
    this.show(boxOf(this.scene.get(el.id)!));
    if (o.edit) this.openEditor(this.scene.get(el.id)!);
  }
  /** Moves the view only if the box is not already in it. */
  show(b: Box) {
    const v = this.viewBox(), w = (this.W - this.inset) / this.view.k;
    if (b.x < v.x || b.y < v.y || b.x + b.w > v.x + w || b.y + b.h > v.y + v.h) this.fly(b, { max: this.view.k });
  }
  /** The free place nearest to the middle of the window. */
  spot(w: number, h: number): Pt {
    const [cx, cy] = this.toWorld((this.W - this.inset) / 2, this.H / 2), x0 = cx - w / 2, y0 = cy - h / 2, gap = 32;
    const taken = this.scene.list.filter((e) => e.type !== 'figure' && e.type !== 'line').map(boxOf);
    const free = (x: number, y: number) => { const b = { x: x - gap, y: y - gap, w: w + 2 * gap, h: h + 2 * gap }; return !taken.some((e) => hits(e, b)); };
    const sx = Math.max(60, w / 3), sy = Math.max(60, h / 3), tries: [number, Pt][] = [];
    for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) tries.push([Math.hypot(i * sx, j * sy), [x0 + i * sx, y0 + j * sy]]);
    const p = tries.sort((a, b) => a[0] - b[0]).find(([, t]) => free(t[0], t[1]))?.[1];
    if (p) return [Math.round(p[0]), Math.round(p[1])];
    const all = this.scene.bounds()!;
    return [Math.round(all.x + all.w + 80), Math.round(all.y)];
  }
  remove() { const c: Changes = new Map(); for (const e of this.selected()) if (!e.locked) c.set(e.id, null); this.scene.change(c); }
  duplicate() { const c = this.scene.clone([...this.scene.expand(this.sel, true)].map((i) => this.scene.get(i)!), 24, 24); if (!c.length) return; this.scene.change(new Map(c.map((n) => [n.id, n]))); this.select(c.map((n) => n.id)); }
  paste(list: El[], at?: Pt) {
    list = list.map(this.vet).filter((e) => !!e);
    if (!list.length) return;
    let b: Box | null = null;
    for (const e of list) b = union(b, boxOf(e));
    const v = this.viewBox(), [px, py] = at ?? (hits({ x: this.pointer[0], y: this.pointer[1], w: 1, h: 1 }, v) ? this.pointer : this.toWorld(this.W / 2, this.H / 2));
    const c = this.scene.clone(list, px - b!.x - b!.w / 2, py - b!.y - b!.h / 2);
    this.scene.change(new Map(c.map((n) => [n.id, n])));
    this.setTool('select'); this.select(c.map((n) => n.id));
  }
  group() { if (this.sel.size < 2) return; const g = uid(8); this.update((e) => ({ ...e, group: g })); this.select(this.sel); }
  ungroup() { this.update((e) => { if (!e.group) return null; const n = { ...e }; delete n.group; return n; }); }
  lock(on: boolean) { this.update((e) => { const n = { ...e }; if (on) n.locked = true; else delete n.locked; return n; }); }
  order(to: 'front' | 'back' | 'forward' | 'backward') {
    const s = this.selected().sort((a, b) => a.z - b.z);
    if (!s.length) return;
    const c: Changes = new Map();
    if (to === 'front') { let z = this.scene.topZ(); for (const e of s) c.set(e.id, { ...e, z: z++ }); }
    else if (to === 'back') { let z = this.scene.bottomZ() - s.length; for (const e of s) c.set(e.id, { ...e, z: z++ }); }
    else {
      const l = this.scene.list, up = to === 'forward', edge = up ? s[s.length - 1] : s[0], i = l.indexOf(edge);
      const rest = (up ? l.slice(i + 1) : l.slice(0, i).reverse()).filter((e) => !this.sel.has(e.id));
      const over = rest.findIndex((e) => hits(boxOf(e), boxOf(edge))), hit = rest[over < 0 ? 0 : over];
      if (!hit) return;
      const next = rest[rest.indexOf(hit) + 1]?.z ?? hit.z + (up ? 1 : -1);
      s.forEach((e, j) => c.set(e.id, { ...e, z: hit.z + ((next - hit.z) * (up ? j + 1 : s.length - j)) / (s.length + 1) }));
    }
    this.scene.change(c);
  }
  align(how: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'across' | 'down') {
    // A group lines up as one piece.
    const units = new Map<string, El[]>();
    for (const e of this.selected()) { if (e.type === 'line' && (e.from || e.to)) continue; const k = e.group ?? e.id; if (!units.has(k)) units.set(k, []); units.get(k)!.push(e); }
    const list = [...units.values()].map((els) => ({ els, b: els.reduce<Box | null>((m, e) => union(m, boxOf(e)), null)! }));
    const all = list.reduce<Box | null>((m, u) => union(m, u.b), null);
    if (!all || list.length < 2) return;
    const c: Changes = new Map();
    const put = (u: (typeof list)[0], dx: number, dy: number) => { for (const e of u.els) c.set(e.id, moveEl(e, dx, dy)); };
    if (how === 'across' || how === 'down') {
      const p = how === 'across' ? 'x' : 'y', s = how === 'across' ? 'w' : 'h';
      list.sort((a, b) => a.b[p] - b.b[p]);
      const gap = (all[s] - list.reduce((n, u) => n + u.b[s], 0)) / (list.length - 1);
      let at = all[p];
      for (const u of list) { const d = at - u.b[p]; put(u, p === 'x' ? d : 0, p === 'y' ? d : 0); at += u.b[s] + gap; }
    } else for (const u of list) put(u, how === 'left' ? all.x - u.b.x : how === 'right' ? all.x + all.w - u.b.x - u.b.w : how === 'center' ? all.x + all.w / 2 - u.b.x - u.b.w / 2 : 0, how === 'top' ? all.y - u.b.y : how === 'bottom' ? all.y + all.h - u.b.y - u.b.h : how === 'middle' ? all.y + all.h / 2 - u.b.y - u.b.h / 2 : 0);
    this.scene.change(c);
  }
  figureFromSelection() {
    const b = this.scene.bounds(this.sel);
    if (!b) return;
    const el = { ...this.fresh('figure', 0, 0), ...grow(b, 28) } as El;
    this.add(el);
    this.edit({ id: el.id, what: 'name' });
  }
  /** Turns what is selected about its middle. */
  rotate(by: number | 'upright') {
    const list = this.selected().filter((e) => !e.locked), b = this.scene.bounds(list.map((e) => e.id));
    if (!b || !this.turnable()) return;
    const c = middle(b);
    this.scene.change(new Map(by === 'upright' ? list.filter((e) => e.rot).map((e) => [e.id, turned(e, middle(e), -e.rot!)]) : list.map((e) => [e.id, turned(e, c, by)])), by !== 'upright' && Math.abs(by) <= 15 ? { merge: 'rotate' } : {});
  }
  canRotate() { return this.turnable(); }
  /** Makes the selected text one step larger or smaller. */
  resizeText(dir: 1 | -1) { this.setTextSize((fs) => nextSize(fs, dir)); }
  setTextSize(to: number | ((fs: number) => number)) {
    this.update((e) => {
      const was = fsOf(e), fs = was && !e.locked ? (typeof to === 'number' ? to : to(was)) : 0;
      if (!fs || fs === was) return null;
      if (e.type === 'text') this.style.fs = fs;
      return { ...e, fs } as El;
    }, { merge: 'fs' });
  }
  nudge(dx: number, dy: number) { const c: Changes = new Map(); for (const id of this.scene.expand(this.sel, true)) { const e = this.scene.get(id); if (e && !e.locked) c.set(id, moveEl(e, dx, dy)); } this.scene.change(c, { merge: 'nudge' }); }
  undo() { const s = this.scene.undo(); if (s) { this.sel = new Set(s.filter((i) => this.sel.has(i))); this.notify(); this.invalidate(); } }
  redo() { const s = this.scene.redo(); if (s) { this.notify(); this.invalidate(); } }

  /** Also gets the keys pressed while nothing on the page has the keyboard. */
  key(e: KeyboardEvent) {
    if (e.target !== this.root && e.target !== document.body) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.code === 'Space') { this.space = true; this.cursor(); return stop(); }
    if (k === 'escape') { if (this.drag) this.cancel(); else if (this.tool !== 'select') this.setTool('select'); else if (this.node) { this.node = null; this.invalidate(); this.notify(); } else if (this.cell) this.pickCell(null); else this.select([]); return stop(); }
    if (mod && k === '0') { this.zoomAt(1); return stop(); }
    if (mod && (k === '=' || k === '+')) { this.zoomAt(this.view.k * 1.25); return stop(); }
    if (mod && k === '-') { this.zoomAt(this.view.k / 1.25); return stop(); }
    if (e.shiftKey && e.code === 'Digit1') { this.fitAll(); return stop(); }
    if (e.shiftKey && e.code === 'Digit2') { this.fly(this.scene.bounds(this.sel.size ? this.sel : undefined), { max: 2 }); return stop(); }
    if (mod && k === 'a') { this.setTool('select'); this.sel = new Set([...this.scene.els.values()].filter((x) => !x.locked).map((x) => x.id)); this.invalidate(); this.notify(); return stop(); }
    if (this.scene.readonly) return;
    if (mod) {
      if (k === 'z') { if (e.shiftKey) this.redo(); else this.undo(); return stop(); }
      if (k === 'y') { this.redo(); return stop(); }
      if (k === 'd') { this.duplicate(); return stop(); }
      if (k === 'g') { if (e.shiftKey) this.ungroup(); else this.group(); return stop(); }
      if (e.shiftKey && (k === '>' || e.code === 'Period')) { this.resizeText(1); return stop(); }
      if (e.shiftKey && (k === '<' || e.code === 'Comma')) { this.resizeText(-1); return stop(); }
      if (k === 'l' && e.shiftKey) { this.lock(!this.selected().every((x) => x.locked)); return stop(); }
      return;
    }
    if (e.altKey) return;
    // With a cell picked, the keyboard is for the table: it goes to other cells, empties this one, or starts writing in it.
    const at = this.cell;
    if (at && !this.table!.locked) {
      const go: Record<string, Pt> = { arrowleft: [0, -1], arrowright: [0, 1], arrowup: [-1, 0], arrowdown: [1, 0], tab: [0, e.shiftKey ? -1 : 1] };
      if (go[k]) { this.pickCell([at[0] + go[k][0], at[1] + go[k][1]]); return stop(); }
      if (k === 'delete' || k === 'backspace') { this.reshape((t) => setCell(t, ...at, '')); return stop(); }
      if ([...e.key].length === 1) { this.editCell(...at, e.key); return stop(); }
    }
    if (k === 'delete' || k === 'backspace') { this.remove(); return stop(); }
    if (k === 'enter' && this.sel.size === 1) { this.openEditor(this.selected()[0]); return stop(); }
    if (k === '/') { this.onInsert(); return stop(); }
    if (k === ']') { this.order(e.shiftKey ? 'front' : 'forward'); return stop(); }
    if (k === '}') { this.order('front'); return stop(); }
    if (k === '[') { this.order('backward'); return stop(); }
    if (k === '{') { this.order('back'); return stop(); }
    const step = e.shiftKey ? 20 : 2, arrows: Record<string, Pt> = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
    if (arrows[k] && this.sel.size) { this.nudge(...arrows[k]); return stop(); }
    if (this.sel.size && (e.code === 'Period' || e.code === 'Comma')) { this.rotate((e.code === 'Period' ? 1 : -1) * (e.shiftKey ? 1 : 15)); return stop(); }
    const tools: Record<string, Tool> = { v: 'select', h: 'hand', r: 'rectangle', c: 'ellipse', o: 'ellipse', d: 'diamond', a: 'arrow', l: 'line', p: 'pen', t: 'text', m: 'math', n: 'note', f: 'figure', e: 'eraser', b: 'table' };
    if (tools[k] && !e.shiftKey) { this.setTool(tools[k]); return stop(); }
  }
  /** Turns a flow or architecture diagram into ordinary shapes that can be edited one by one. */
  toShapes(d: DiagramEl): El[] {
    const drawn = drawnOf(d, this.theme);
    if (!drawn) return [];
    const { nodes, edges } = drawn, model = this.model(d), out: El[] = [], ids = new Map<string, string>();
    let z = this.scene.topZ();
    const face: Face = model.style.typeface === 'clean' ? 'sans' : model.style.typeface === 'mono' ? 'mono' : 'hand', ox = d.x + d.w + 60, k = d.k ?? 1;
    for (const n of [...nodes].sort((a, b) => +b.group - +a.group)) {
      const p = model.nodes.get(n.name)!.props, id = uid(), box = { x: ox + n.x * k, y: d.y + n.y * k, w: n.w * k, h: n.h * k };
      ids.set(n.name, id);
      const label = p.label ?? n.name, icon = p.icon && !n.group && d.kind === 'cloud';
      if (icon) out.push({ ...box, id, z: z++, type: 'icon', icon: p.icon, label, face, ...(p.color ? { color: p.color } : {}) });
      else out.push({ ...box, id, z: z++, type: 'shape', shape: (p.shape as ShapeKind) ?? (p.type === 'event' ? 'circle' : p.type === 'gateway' ? 'diamond' : 'rectangle'), color: p.color ?? 'ink', fill: n.group ? 'none' : 'soft', sw: 1.4, dash: n.group ? 'dashed' : 'solid', face, fs: 16, text: n.group ? '' : label });
      if (n.group) out.push(fit({ id: uid(), type: 'text', x: box.x + 14, y: box.y + 9, w: 10, h: 10, z: z++, text: label, face, fs: 16, bold: true, auto: true }));
    }
    edges.forEach((e, i) => {
      const m = model.edges[i], a: Pt = [ox + e.pts[0][0] * k, d.y + e.pts[0][1] * k], b: Pt = [ox + e.pts[e.pts.length - 1][0] * k, d.y + e.pts[e.pts.length - 1][1] * k];
      const get = (id: string) => out.find((o) => o.id === id);
      out.push(routeLine({ id: uid(), type: 'line', x: 0, y: 0, w: 0, h: 0, z: z++, a, b, from: { id: ids.get(e.from)!, fx: 0.5, fy: 0.5 }, to: { id: ids.get(e.to)!, fx: 0.5, fy: 0.5 }, route: (m?.props.connectorStyle as Route) ?? 'elbow', h1: m?.op.startsWith('<') ? 'triangle' : 'none', h2: m?.op.endsWith('>') ? 'triangle' : 'none', color: m?.props.color ?? 'ink', sw: 1.5, dash: m?.op.includes('--') ? 'dashed' : 'solid', ...(m?.label ? { label: m.label, face } : {}) }, get));
    });
    return out;
  }
  model!: (d: DiagramEl) => import('../diagram/parse.ts').Model;
}

function norm(x0: number, y0: number, x1: number, y1: number): Box { return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }; }
/** Whether a point is within `r` of a drawn stroke. */
function nearStroke(p: number[], x: number, y: number, r: number): boolean {
  if (p.length < 6) return true;
  for (let i = 3; i < p.length; i += 3) {
    const ax = p[i - 3], ay = p[i - 2], dx = p[i] - ax, dy = p[i + 1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), u = ax + dx * t - x, v = ay + dy * t - y;
    if (u * u + v * v < r * r) return true;
  }
  return false;
}
/** A cheap version of `outer` for culling thousands of elements per frame. */
function outerFast(e: El): Box { return e.type === 'line' || e.type === 'figure' || e.type === 'icon' ? outer(e) : e.rot ? grow(boxOf(e), 24) : { x: e.x - 24, y: e.y - 24, w: e.w + 48, h: e.h + 48 }; }
export { ink, shiftLine };
