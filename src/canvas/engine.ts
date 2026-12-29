// Draws the scene and turns pointer and keyboard input into changes.
//
// Rendering: the scene is painted into an off-screen buffer slightly larger than the window. Panning
// only copies that buffer. A repaint that takes too long is spread over several frames while the old
// buffer stays on screen, so interaction never waits for a big page. Edits repaint just their area.
import { uid } from '../../shared/content.ts';
import type { Anchor, Dash, DiagramEl, El, Face, FillMode, Head, LineEl, Route, ShapeKind } from '../../shared/types.ts';
import { drawnOf, keyOf, onLaidOut } from '../diagram/store.ts';
import { currentLook, ink, PAPER, PICK, type Theme } from './colors.ts';
import { whenIconsLoad } from './icons.ts';
import { paint, whenArtLoads } from './ops.ts';
import { fit, forgetPictures, linePts, pictureOf, routeLine } from './picture.ts';
import { distToLine, pointAlong } from './route.ts';
import { grow, hits, rectPath, shapePath, union, type Box, type Pt } from './shapes.ts';
import { moveEl, outer, Scene, shiftLine, type Changes } from './scene.ts';
import { sizeText } from './text.ts';

export type Tool = 'select' | 'hand' | 'rectangle' | 'ellipse' | 'diamond' | 'arrow' | 'line' | 'pen' | 'text' | 'note' | 'figure' | 'eraser';
export interface View { x: number; y: number; k: number }
export interface Defaults { color: string; fill: FillMode; sw: number; dash: Dash; face: Face; route: Route; h2: Head; pen: string; penSw: number; note: string }
export type Editing = { id: string; what: 'text' | 'label' | 'name' | 'code' } | null;
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'a' | 'b' | 'bend';

type Drag =
  | { t: 'pan'; sx: number; sy: number; v: View }
  | { t: 'press'; x: number; y: number; sx: number; sy: number; id: string; add: boolean; was: boolean; node: string | null }
  | { t: 'move'; x: number; y: number; ids: Set<string>; dx: number; dy: number; lines: Set<string>; box: Box; copy: boolean; snaps: Box[]; bmp: HTMLCanvasElement | null; bmpAt: Box }
  | { t: 'node'; x: number; y: number; id: string; node: string; base: [number, number] }
  | { t: 'marquee'; x: number; y: number; to: Pt; base: Set<string> }
  | { t: 'resize'; h: Handle; box: Box; ids: Set<string>; from: Map<string, El> }
  | { t: 'end'; h: 'a' | 'b' | 'bend'; id: string }
  | { t: 'create'; x: number; y: number; el: El }
  | { t: 'pen'; id: string; pts: number[]; color: string; sw: number }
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
  theme: Theme = 'light'; look = currentLook();
  style: Defaults = { color: 'ink', fill: 'soft', sw: 1.5, dash: 'solid', face: 'sans', route: 'elbow', h2: 'triangle', pen: 'ink', penSw: 3, note: 'yellow' };
  onMenu: (x: number, y: number) => void = () => {};
  onInsert: () => void = () => {};
  onLink: (href: string) => void = () => {};
  onCode: (id: string) => void = () => {};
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
  private drag: Drag | null = null;
  private pointer: Pt = [0, 0]; private space = false;
  private guides: [Pt, Pt][] = [];
  private hover: string | null = null;
  private touches = new Map<number, Pt>(); private pinch: { d: number; v: View; mid: Pt } | null = null;
  private anim: { from: View; to: View; t0: number; ms: number } | null = null;
  private subs = new Set<() => void>(); private ver = 0;
  private off: (() => void)[] = [];
  private art = new Set<() => void>();
  constructor() { const go = () => { this.repaint(); for (const f of this.art) f(); }; whenArtLoads(go); whenIconsLoad(go); }
  /** Called when an image or icon that was missing becomes available. */
  onArt(fn: () => void) { this.art.add(fn); return () => { this.art.delete(fn); }; }

  // ------------------------------------------------------------ wiring
  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  version = () => this.ver;
  notify() { this.ver++; for (const s of this.subs) s(); }

  mount(root: HTMLElement) {
    this.root = root;
    const mk = () => { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; root.prepend(c); return c; };
    this.live = mk(); this.base = mk();
    this.bctx = this.base.getContext('2d')!; this.lctx = this.live.getContext('2d')!;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(root);
    this.resize();
    const listen = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { root.addEventListener(k, f, o); this.off.push(() => root.removeEventListener(k, f, o)); };
    listen('pointerdown', (e) => this.down(e)); listen('pointermove', (e) => this.move(e)); listen('pointerup', (e) => this.up(e)); listen('pointercancel', (e) => this.up(e));
    // Focus is handled in down(). Left alone, the browser would take it back from a text box that just opened.
    listen('mousedown', (e) => { if (e.target === root) e.preventDefault(); });
    listen('dblclick', (e) => this.dbl(e)); listen('wheel', (e) => this.wheel(e), { passive: false });
    listen('keydown', (e) => this.key(e)); listen('keyup', (e) => { if (e.code === 'Space') { this.space = false; this.cursor(); } });
    listen('contextmenu', (e) => { if (e.target !== root) return; e.preventDefault(); this.context(e); });
    this.off.push(() => ro.disconnect(), this.scene.subscribe((c, b) => this.changed(c, b)), onLaidOut((k) => this.laidOut(k)));
    // Letters of an alphabet that was not here yet change how text breaks into lines.
    const faced = () => { forgetPictures(); this.repaint(); };
    document.fonts.addEventListener('loadingdone', faced); this.off.push(() => document.fonts.removeEventListener('loadingdone', faced));
  }
  unmount() {
    for (const f of this.off) f();
    this.off = []; cancelAnimationFrame(this.raf); this.raf = 0;
    this.base?.remove(); this.live?.remove(); this.root = null; this.buf = this.job = this.spare = null; this.stale = true;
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
    this.scene.change(c, { history: false });
    this.invalidate();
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
  private paintEl(ctx: CanvasRenderingContext2D, e: El, area: Box, k: number, dx = 0, dy = 0, force = false) {
    if (!force && this.hidden.has(e.id)) return;
    const s = k * this.dpr, z = e.type === 'diagram' ? (e.k ?? 1) : 1;
    ctx.setTransform(s * z, 0, 0, s * z, (e.x + dx - area.x) * s, (e.y + dy - area.y) * s);
    ctx.globalAlpha = e.opacity ?? 1;
    let ops = pictureOf(e, this.theme);
    if (this.editing?.id === e.id && this.editing.what === 'text') ops = ops.filter((o) => o.k !== 1);
    paint(ctx, ops, s * z, e.type === 'diagram' || e.type === 'code' ? { x: (area.x - e.x - dx) / z, y: (area.y - e.y - dy) / z, w: area.w / z, h: area.h / z } : undefined);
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
      this.notify();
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
    } else if (d?.t === 'create') this.paintEl(c, d.el, area, k, 0, 0, true);
    else if (d?.t === 'pen') this.paintEl(c, this.penEl(d), area, k, 0, 0, true);

    c.setTransform(k * this.dpr, 0, 0, k * this.dpr, -this.view.x * k * this.dpr, -this.view.y * k * this.dpr);
    const px = 1 / k;
    c.strokeStyle = accent; c.fillStyle = accent; c.lineWidth = 1.5 * px;
    const off = d?.t === 'move' ? [d.dx, d.dy] : [0, 0];
    if (d?.t === 'erase') { c.globalAlpha = 0.35; for (const id of d.hit) { const e = this.scene.get(id); if (e) { c.fillStyle = '#C2412F'; c.fillRect(e.x, e.y, Math.max(e.w, 4), Math.max(e.h, 4)); } } c.globalAlpha = 1; }
    // Where a connector would attach.
    if (this.hover && (d?.t === 'create' || d?.t === 'end' || this.tool === 'arrow' || this.tool === 'line')) {
      const h = this.scene.get(this.hover);
      if (h) {
        c.lineWidth = 2 * px;
        c.stroke(new Path2D(h.type === 'shape' ? shapePath(h.shape, h.x, h.y, h.w, h.h, h.round ?? true) : rectPath(h.x - 3 * px, h.y - 3 * px, h.w + 6 * px, h.h + 6 * px, 4 * px)));
        for (const [fx, fy] of [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]) { c.beginPath(); c.arc(h.x + h.w * fx, h.y + h.h * fy, 3.5 * px, 0, 7); c.fill(); }
      }
    }
    if (this.sel.size && !(d?.t === 'create') && !(d?.t === 'pen')) {
      let box: Box | null = null;
      const many = this.sel.size > 1;
      let drawn = 0;
      for (const id of this.sel) {
        const e = this.scene.get(id);
        if (!e) continue;
        box = union(box, e);
        if (drawn++ > 1200 || !many || !hits(grow(e, 4), area)) continue;
        c.lineWidth = px; c.globalAlpha = 0.65; c.strokeRect(e.x + off[0], e.y + off[1], e.w, e.h); c.globalAlpha = 1;
      }
      const one = !many ? this.scene.get([...this.sel][0]) : undefined;
      if (one?.type === 'line' && (d?.t !== 'move')) {
        for (const h of this.lineHandles(one)) this.knob(c, h.p[0], h.p[1], px, h.h === 'bend');
      } else if (box) {
        const g = 3 * px;
        c.lineWidth = 1.5 * px;
        if (many) c.setLineDash([5 * px, 4 * px]);
        c.strokeRect(box.x - g + off[0], box.y - g + off[1], box.w + 2 * g, box.h + 2 * g);
        c.setLineDash([]);
        if (d?.t !== 'move' && !this.editing) for (const h of this.handles(box, one)) this.knob(c, h.p[0], h.p[1], px);
      }
      if (one?.type === 'diagram' && this.node) {
        const n = drawnOf(one, this.theme)?.nodes.find((x) => x.name === this.node), z = one.k ?? 1;
        if (n) { c.lineWidth = 2 * px; c.strokeRect(one.x + n.x * z - 2 * px + off[0], one.y + n.y * z - 2 * px + off[1], n.w * z + 4 * px, n.h * z + 4 * px); }
      }
    }
    if (d?.t === 'marquee') { const b = norm(d.x, d.y, d.to[0], d.to[1]); c.globalAlpha = 0.1; c.fillRect(b.x, b.y, b.w, b.h); c.globalAlpha = 1; c.lineWidth = px; c.strokeRect(b.x, b.y, b.w, b.h); }
    if (this.guides.length) { c.strokeStyle = '#C74A8A'; c.lineWidth = px; c.beginPath(); for (const [a, b] of this.guides) { c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); }
  }
  private knob(c: CanvasRenderingContext2D, x: number, y: number, px: number, round = false) {
    const accent = c.strokeStyle;
    c.fillStyle = this.theme === 'light' ? '#fff' : PAPER.dark; c.lineWidth = 1.5 * px;
    c.beginPath();
    if (round) c.arc(x, y, 4.5 * px, 0, 7); else c.roundRect(x - 4 * px, y - 4 * px, 8 * px, 8 * px, 2 * px);
    c.fill(); c.stroke();
    c.fillStyle = accent;
  }
  private handles(b: Box, one?: El): { h: Handle; p: Pt }[] {
    if (one?.locked) return [];
    const g = 3 / this.view.k, x0 = b.x - g, y0 = b.y - g, x1 = b.x + b.w + g, y1 = b.y + b.h + g, mx = b.x + b.w / 2, my = b.y + b.h / 2;
    if (one?.type === 'text') return [{ h: 'w', p: [x0, my] }, { h: 'e', p: [x1, my] }];
    if (one?.type === 'code') return [];
    const corners: { h: Handle; p: Pt }[] = [{ h: 'nw', p: [x0, y0] }, { h: 'ne', p: [x1, y0] }, { h: 'se', p: [x1, y1] }, { h: 'sw', p: [x0, y1] }];
    if (!one || one.type === 'diagram' || one.type === 'icon' || one.type === 'image' || one.type === 'draw') return corners;
    const small = 40 / this.view.k;
    return corners.concat(b.w > small ? [{ h: 'n', p: [mx, y0] }, { h: 's', p: [mx, y1] }] : [], b.h > small ? [{ h: 'w', p: [x0, my] }, { h: 'e', p: [x1, my] }] : []);
  }
  private lineHandles(l: LineEl): { h: Handle; p: Pt }[] {
    if (l.locked) return [];
    const out: { h: Handle; p: Pt }[] = [{ h: 'a', p: l.a }, { h: 'b', p: l.b }];
    if (l.route === 'arc') out.push({ h: 'bend', p: l.bend ?? pointAlong(linePts(l)) });
    return out;
  }

  // ------------------------------------------------------------ view
  toWorld(sx: number, sy: number): Pt { return [this.view.x + sx / this.view.k, this.view.y + sy / this.view.k]; }
  toScreen(x: number, y: number): Pt { return [(x - this.view.x) * this.view.k, (y - this.view.y) * this.view.k]; }
  size() { return { w: this.W, h: this.H }; }
  setView(v: View) { this.view = { x: v.x, y: v.y, k: clampK(v.k) }; this.anim = null; this.movedAt = now(); this.invalidate(); setTimeout(() => this.invalidate(), 110); this.notify(); }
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
  goTo(id: string) { const e = this.scene.get(id); if (!e) return; this.select([id]); this.fly(e, { max: 1.4 }); }

  // ------------------------------------------------------------ selection
  select(ids: Iterable<string>) { this.sel = this.scene.expand(ids); this.node = null; this.invalidate(); this.notify(); }
  selected(): El[] { const out: El[] = []; for (const id of this.sel) { const e = this.scene.get(id); if (e) out.push(e); } return out; }
  setTool(t: Tool) { this.tool = t; this.hover = null; if (t !== 'select') { this.sel.clear(); this.node = null; } this.cursor(); this.invalidate(); this.notify(); }
  edit(e: Editing) { this.editing = e; if (e) this.sel = new Set([e.id]); this.repaintEl(e?.id); this.notify(); }
  stopEditing() { const id = this.editing?.id; this.editing = null; this.repaintEl(id); this.notify(); this.root?.focus({ preventScroll: true }); }
  private repaintEl(id?: string) { const e = id && this.scene.get(id); if (e) this.damage(outer(e)); }
  private cursor(h?: string) {
    if (!this.root) return;
    this.root.style.cursor = h ?? (this.drag?.t === 'pan' ? 'grabbing' : this.space || this.tool === 'hand' ? 'grab' : this.tool === 'select' ? 'default' : this.tool === 'text' ? 'text' : 'crosshair');
  }

  hit(x: number, y: number, o: { locked?: boolean; bind?: boolean; skip?: string } = {}): El | null {
    const list = this.scene.list, t = 6 / this.view.k;
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if ((e.locked && !o.locked) || e.id === o.skip) continue;
      if (x < e.x - t || y < e.y - t - (e.type === 'figure' ? 26 : 0) || x > Math.max(e.x + e.w, e.type === 'figure' ? e.x + 200 : 0) + t || y > e.y + e.h + t) {
        if (e.type !== 'line' || !e.label) continue;
      }
      if (e.type === 'line') {
        if (o.bind) continue;
        if (distToLine(linePts(e), x, y) < t + e.sw) return e;
        if (e.label) { const [cx, cy] = pointAlong(linePts(e)), s = sizeText(e.label, e.face ?? 'sans', e.fs ?? 14, 220); if (Math.abs(x - cx) < s.w / 2 + 5 && Math.abs(y - cy) < s.h / 2 + 3) return e; }
        continue;
      }
      if (e.type === 'draw') {
        if (o.bind) continue;
        const pts: Pt[] = [];
        for (let j = 0; j < e.pts.length; j += 3) pts.push([e.x + e.pts[j], e.y + e.pts[j + 1]]);
        if (pts.length < 2 || distToLine(pts, x, y) < t + e.sw) return e;
        continue;
      }
      const inBox = x >= e.x && y >= e.y && x <= e.x + e.w && y <= e.y + e.h;
      if (e.type === 'figure') {
        if (o.bind) continue;
        const name = y < e.y && y > e.y - 24 && x > e.x - t && x < e.x + sizeText(e.name, 'sans', 13, Infinity, true).w + 10;
        const rim = x > e.x - t && x < e.x + e.w + t && y > e.y - t && y < e.y + e.h + t && !(x > e.x + t && x < e.x + e.w - t && y > e.y + t && y < e.y + e.h - t);
        if (name || rim) return e;
        continue;
      }
      if (e.type === 'device' && !o.bind) { if (inBox && (x < e.x + 14 || x > e.x + e.w - 14 || y < e.y + 40 || y > e.y + e.h - 14 || this.sel.has(e.id))) return e; continue; }
      if (e.type === 'shape' && e.fill === 'none' && !e.text && !o.bind && inBox && !this.sel.has(e.id)) {
        if (x > e.x + t && x < e.x + e.w - t && y > e.y + t && y < e.y + e.h - t) continue;
      }
      if (inBox) return e;
    }
    return null;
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
      case 'select': return this.downSelect(e, x, y, sx, sy);
      case 'pen': this.drag = { t: 'pen', id: uid(), pts: [x, y, e.pressure || 0.5], color: this.style.pen, sw: this.style.penSw }; break;
      case 'eraser': this.drag = { t: 'erase', hit: new Set() }; this.erase(x, y); break;
      case 'arrow': case 'line': {
        const from = this.anchorAt(x, y);
        this.drag = { t: 'create', x, y, el: { id: uid(), type: 'line', x, y, w: 0, h: 0, z: this.scene.topZ(), a: [x, y], b: [x, y], route: this.style.route, h1: 'none', h2: this.tool === 'arrow' ? this.style.h2 : 'none', color: 'ink', sw: this.style.sw || 1.5, dash: this.style.dash, ...(from ? { from } : {}) } };
        break;
      }
      case 'text': { this.addText(x, y - 13); return; }
      default: this.drag = { t: 'create', x, y, el: this.fresh(this.tool as 'rectangle', x, y) };
    }
    this.invalidate();
  }
  private fresh(t: Exclude<Tool, 'select' | 'hand' | 'text' | 'pen' | 'eraser' | 'arrow' | 'line'>, x: number, y: number): El {
    const b = { id: uid(), x, y, w: 0, h: 0, z: this.scene.topZ() }, s = this.style;
    if (t === 'note') return { ...b, type: 'note', color: s.note, text: '' };
    if (t === 'figure') { let n = 1; for (const e of this.scene.els.values()) if (e.type === 'figure') n++; return { ...b, type: 'figure', name: `Figure ${n}`, z: this.scene.bottomZ() }; }
    return { ...b, type: 'shape', shape: t as ShapeKind, color: s.color, fill: s.fill, sw: s.sw, dash: s.dash, face: s.face };
  }
  addText(x: number, y: number) {
    const el = fit({ id: uid(), type: 'text', x, y, w: 10, h: 26, z: this.scene.topZ(), text: '', face: this.style.face, fs: 20, auto: true });
    this.setTool('select');
    this.scene.change(new Map([[el.id, el]]));
    this.edit({ id: el.id, what: 'text' });
  }
  private downSelect(e: PointerEvent, x: number, y: number, sx: number, sy: number) {
    const add = e.shiftKey, r = 9 / this.view.k;
    if (this.sel.size && !add) {
      const one = this.sel.size === 1 ? this.scene.get([...this.sel][0]) : undefined;
      const list = one?.type === 'line' ? this.lineHandles(one) : this.handles(this.scene.bounds(this.sel)!, one);
      const h = list.find((k) => Math.abs(k.p[0] - x) <= r && Math.abs(k.p[1] - y) <= r);
      if (h) {
        if (h.h === 'a' || h.h === 'b' || h.h === 'bend') { this.drag = { t: 'end', h: h.h, id: one!.id }; return; }
        const ids = new Set([...this.sel].filter((i) => !this.scene.get(i)?.locked));
        this.drag = { t: 'resize', h: h.h, box: this.scene.bounds(ids)!, ids, from: new Map([...ids].map((i) => [i, this.scene.get(i)!])) };
        return;
      }
    }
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
    this.drag = { t: 'press', x, y, sx, sy, id: el.id, add, was, node: was && this.sel.size === 1 && el.type === 'diagram' && !el.locked ? this.nodeAt(el, x, y) : null };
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
      case 'marquee': {
        d.to = [x, y];
        const b = norm(d.x, d.y, x, y), pick = new Set(d.base);
        for (const el of this.scene.els.values()) {
          if (el.locked || !hits(b, { x: el.x, y: el.y, w: el.w || 1, h: el.h || 1 })) continue;
          if ((el.type === 'figure' || el.type === 'device') && !(b.x <= el.x && b.y <= el.y && b.x + b.w >= el.x + el.w && b.y + b.h >= el.y + el.h)) continue;
          pick.add(el.id);
        }
        this.sel = this.scene.expand(pick);
        this.notify();
        break;
      }
      case 'resize': this.resizeTo(d, x, y, e.shiftKey); break;
      case 'end': {
        const l = this.scene.get(d.id) as LineEl;
        if (d.h === 'bend') { this.scene.change(new Map([[l.id, { ...l, bend: [x, y] }]]), { merge: 'end' }); break; }
        const an = e.ctrlKey ? undefined : this.anchorAt(x, y, l.id);
        this.scene.change(new Map([[l.id, { ...l, [d.h]: [x, y], [d.h === 'a' ? 'from' : 'to']: an } as LineEl]]), { merge: 'end' });
        break;
      }
      case 'create': this.sizeNew(d, x, y, e); break;
      case 'pen': for (const p of e.getCoalescedEvents?.() ?? [e]) { const [wx, wy] = this.at(p); d.pts.push(wx, wy, p.pressure || 0.5); } break;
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
    if (this.tool === 'arrow' || this.tool === 'line') { const h = this.hit(x, y, { bind: true })?.id ?? null; if (h !== this.hover) { this.hover = h; this.invalidate(); } return; }
    if (this.tool !== 'select' || this.space) return;
    if (this.sel.size) {
      const one = this.sel.size === 1 ? this.scene.get([...this.sel][0]) : undefined, b = this.scene.bounds(this.sel), r = 8 / this.view.k;
      const h = b && (one?.type === 'line' ? this.lineHandles(one) : this.handles(b, one)).find((k) => Math.abs(k.p[0] - x) <= r && Math.abs(k.p[1] - y) <= r)?.h;
      if (h) return this.cursor(h.length === 1 && 'ns'.includes(h) ? 'ns-resize' : h === 'e' || h === 'w' ? 'ew-resize' : h === 'nw' || h === 'se' ? 'nwse-resize' : h === 'ne' || h === 'sw' ? 'nesw-resize' : 'grab');
    }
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
    const snaps = this.scene.list.filter((e) => !ids.has(e.id) && e.type !== 'line' && e.type !== 'draw' && hits(e, view)).slice(-300);
    let bmp: HTMLCanvasElement | null = null, bmpAt = view;
    if (ids.size > 120) {
      bmpAt = this.viewBox(0.5);
      const s = this.view.k * this.dpr;
      bmp = document.createElement('canvas');
      bmp.width = Math.ceil(bmpAt.w * s); bmp.height = Math.ceil(bmpAt.h * s);
      const c = bmp.getContext('2d')!;
      c.lineCap = 'round'; c.lineJoin = 'round';
      for (const e of this.scene.list) if (ids.has(e.id) && hits(outerFast(e), bmpAt)) this.paintEl(c, e, bmpAt, this.view.k, 0, 0, true);
    }
    this.drag = { t: 'move', x, y, ids, dx: 0, dy: 0, lines, box, copy, snaps, bmp, bmpAt };
    if (!copy) { this.hidden = new Set([...ids, ...(lines.size <= 300 ? lines : [])]); if (ids.size > 400) this.stale = true; else for (const id of this.hidden) this.repaintEl(id); }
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
      let b: Pt = [x, y];
      const to = e.ctrlKey ? undefined : this.anchorAt(x, y);
      if (e.shiftKey && !to) { const a = Math.round(Math.atan2(y - d.y, x - d.x) / (Math.PI / 12)) * (Math.PI / 12), l = Math.hypot(x - d.x, y - d.y); b = [d.x + Math.cos(a) * l, d.y + Math.sin(a) * l]; }
      d.el = routeLine({ ...d.el, a: [d.x, d.y], b, to: to && to.id !== d.el.from?.id ? to : undefined }, (id) => this.scene.get(id));
      return;
    }
    let w = x - d.x, h = y - d.y;
    if (e.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
    d.el = { ...d.el, ...(e.altKey ? norm(d.x - w, d.y - h, d.x + w, d.y + h) : norm(d.x, d.y, d.x + w, d.y + h)) } as El;
  }
  private resizeTo(d: Extract<Drag, { t: 'resize' }>, x: number, y: number, shift: boolean) {
    const b = d.box, one = d.ids.size === 1 ? [...d.from.values()][0] : null;
    let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
    const h = d.h as string;
    if (h.includes('w')) x0 = Math.min(x, x1 - 8);
    if (h.includes('e')) x1 = Math.max(x, x0 + 8);
    if (h.includes('n')) y0 = Math.min(y, y1 - 8);
    if (h.includes('s')) y1 = Math.max(y, y0 + 8);
    const keep = shift || !one || one.type === 'image' || one.type === 'icon' || one.type === 'diagram' || one.type === 'draw';
    if (keep && h.length === 2 && b.w && b.h) {
      const s = Math.max((x1 - x0) / b.w, (y1 - y0) / b.h);
      if (h.includes('w')) x0 = x1 - b.w * s; else x1 = x0 + b.w * s;
      if (h.includes('n')) y0 = y1 - b.h * s; else y1 = y0 + b.h * s;
    }
    const kx = b.w ? (x1 - x0) / b.w : 1, ky = b.h ? (y1 - y0) / b.h : 1;
    const fx = (v: number) => x0 + (v - b.x) * kx, fy = (v: number) => y0 + (v - b.y) * ky;
    const c: Changes = new Map();
    for (const [id, e] of d.from) {
      let n = { ...e, x: fx(e.x), y: fy(e.y), w: e.w * kx, h: e.h * ky } as El;
      if (n.type === 'line' && e.type === 'line') { n.a = [fx(e.a[0]), fy(e.a[1])]; n.b = [fx(e.b[0]), fy(e.b[1])]; if (e.bend) n.bend = [fx(e.bend[0]), fy(e.bend[1])]; }
      else if (n.type === 'draw' && e.type === 'draw') n = { ...n, pts: e.pts.map((v, i) => (i % 3 === 0 ? v * kx : i % 3 === 1 ? v * ky : v)) };
      else if (n.type === 'text' && e.type === 'text') { if (one) n = { ...n, auto: false, h: e.h, y: e.y }; else n = { ...n, fs: Math.max(6, (e.fs ?? 20) * ky) }; }
      else if (n.type === 'diagram') n.k = +((n.k ?? 1) * kx).toFixed(4);
      c.set(id, n);
    }
    this.scene.change(c, { merge: 'resize' });
  }
  private penEl(d: Extract<Drag, { t: 'pen' }>): El {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < d.pts.length; i += 3) { x0 = Math.min(x0, d.pts[i]); x1 = Math.max(x1, d.pts[i]); y0 = Math.min(y0, d.pts[i + 1]); y1 = Math.max(y1, d.pts[i + 1]); }
    const pts = d.pts.map((v, i) => +(i % 3 === 0 ? v - x0 : i % 3 === 1 ? v - y0 : v).toFixed(i % 3 === 2 ? 2 : 1));
    return { id: d.id, type: 'draw', x: x0, y: y0, w: x1 - x0, h: y1 - y0, z: this.scene.topZ(), pts, color: d.color, sw: d.sw };
  }
  private erase(x: number, y: number) { const d = this.drag; const h = this.hit(x, y); if (d?.t === 'erase' && h) for (const id of this.scene.expand([h.id])) d.hit.add(id); }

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
        this.notify();
        break;
      }
      case 'move': {
        const was = this.hidden;
        this.hidden = new Set();
        if (d.dx || d.dy) {
          if (d.copy) { const c = this.scene.clone([...d.ids].map((i) => this.scene.get(i)!), d.dx, d.dy); this.scene.change(new Map(c.map((n) => [n.id, n]))); this.select(c.map((n) => n.id)); }
          else { const c: Changes = new Map(); for (const id of d.ids) { const n = this.scene.get(id); if (n) c.set(id, moveEl(n, d.dx, d.dy)); } this.scene.change(c); }
        }
        if (was.size > 400) this.stale = true; else for (const id of was) this.repaintEl(id);
        break;
      }
      case 'create': {
        let el = d.el;
        if (el.type === 'line') { if (Math.hypot(el.b[0] - el.a[0], el.b[1] - el.a[1]) < 6 / this.view.k) { this.setTool('select'); break; } }
        else if (el.w < 6 || el.h < 6) { const [w, h] = el.type === 'note' ? [190, 190] : el.type === 'figure' ? [640, 400] : el.type === 'shape' && el.shape === 'diamond' ? [150, 110] : [150, 80]; el = { ...el, x: x - (el.type === 'figure' ? 0 : w / 2), y: y - (el.type === 'figure' ? 0 : h / 2), w, h }; }
        this.setTool('select');
        this.scene.change(new Map([[el.id, el]]));
        this.select([el.id]);
        if (el.type === 'note') this.edit({ id: el.id, what: 'text' });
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
    if (!el) { this.addText(x, y - 13); return; }
    this.openEditor(el);
  }
  openEditor(el: El) {
    if (el.locked || this.scene.readonly) return;
    if (el.type === 'diagram') this.onCode(el.id);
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
    this.show(this.scene.get(el.id)!);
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
    const taken = this.scene.list.filter((e) => e.type !== 'figure' && e.type !== 'line');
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
    if (!list.length) return;
    let b: Box | null = null;
    for (const e of list) b = union(b, e);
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
      const over = rest.findIndex((e) => hits(e, edge)), hit = rest[over < 0 ? 0 : over];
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
    const list = [...units.values()].map((els) => ({ els, b: els.reduce<Box | null>((m, e) => union(m, e), null)! }));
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
  nudge(dx: number, dy: number) { const c: Changes = new Map(); for (const id of this.scene.expand(this.sel, true)) { const e = this.scene.get(id); if (e && !e.locked) c.set(id, moveEl(e, dx, dy)); } this.scene.change(c, { merge: 'nudge' }); }
  undo() { const s = this.scene.undo(); if (s) { this.sel = new Set(s.filter((i) => this.sel.has(i))); this.notify(); this.invalidate(); } }
  redo() { const s = this.scene.redo(); if (s) { this.notify(); this.invalidate(); } }

  private key(e: KeyboardEvent) {
    if (e.target !== this.root) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.code === 'Space') { this.space = true; this.cursor(); return stop(); }
    if (k === 'escape') { if (this.drag) this.cancel(); else if (this.tool !== 'select') this.setTool('select'); else if (this.node) { this.node = null; this.invalidate(); this.notify(); } else this.select([]); return stop(); }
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
      if (k === 'l' && e.shiftKey) { this.lock(!this.selected().every((x) => x.locked)); return stop(); }
      return;
    }
    if (e.altKey) return;
    if (k === 'delete' || k === 'backspace') { this.remove(); return stop(); }
    if (k === 'enter' && this.sel.size === 1) { this.openEditor(this.selected()[0]); return stop(); }
    if (k === '/') { this.onInsert(); return stop(); }
    if (k === ']') { this.order(e.shiftKey ? 'front' : 'forward'); return stop(); }
    if (k === '}') { this.order('front'); return stop(); }
    if (k === '[') { this.order('backward'); return stop(); }
    if (k === '{') { this.order('back'); return stop(); }
    const step = e.shiftKey ? 20 : 2, arrows: Record<string, Pt> = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
    if (arrows[k] && this.sel.size) { this.nudge(...arrows[k]); return stop(); }
    const tools: Record<string, Tool> = { v: 'select', h: 'hand', r: 'rectangle', o: 'ellipse', d: 'diamond', a: 'arrow', l: 'line', p: 'pen', t: 'text', n: 'note', f: 'figure', e: 'eraser' };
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
      if (icon) out.push({ ...box, id, z: z++, type: 'icon', icon: p.icon, label, ...(p.color ? { color: p.color } : {}) });
      else out.push({ ...box, id, z: z++, type: 'shape', shape: (p.shape as ShapeKind) ?? (p.type === 'event' ? 'circle' : p.type === 'gateway' ? 'diamond' : 'rectangle'), color: p.color ?? 'ink', fill: n.group ? 'none' : 'soft', sw: 1.4, dash: n.group ? 'dashed' : 'solid', face, fs: 16, text: n.group ? '' : label });
      if (n.group) out.push(fit({ id: uid(), type: 'text', x: box.x + 14, y: box.y + 9, w: 10, h: 10, z: z++, text: label, face, fs: 16, bold: true, auto: true }));
    }
    edges.forEach((e, i) => {
      const m = model.edges[i], a: Pt = [ox + e.pts[0][0] * k, d.y + e.pts[0][1] * k], b: Pt = [ox + e.pts[e.pts.length - 1][0] * k, d.y + e.pts[e.pts.length - 1][1] * k];
      const get = (id: string) => out.find((o) => o.id === id);
      out.push(routeLine({ id: uid(), type: 'line', x: 0, y: 0, w: 0, h: 0, z: z++, a, b, from: { id: ids.get(e.from)!, fx: 0.5, fy: 0.5 }, to: { id: ids.get(e.to)!, fx: 0.5, fy: 0.5 }, route: (m?.props.connectorStyle as Route) ?? 'elbow', h1: m?.op.startsWith('<') ? 'triangle' : 'none', h2: m?.op.endsWith('>') ? 'triangle' : 'none', color: m?.props.color ?? 'ink', sw: 1.5, dash: m?.op.includes('--') ? 'dashed' : 'solid', ...(m?.label ? { label: m.label } : {}) }, get));
    });
    return out;
  }
  model!: (d: DiagramEl) => import('../diagram/parse.ts').Model;
}

function norm(x0: number, y0: number, x1: number, y1: number): Box { return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }; }
/** A cheap version of `outer` for culling thousands of elements per frame. */
function outerFast(e: El): Box { return e.type === 'line' || e.type === 'figure' || e.type === 'icon' ? outer(e) : { x: e.x - 24, y: e.y - 24, w: e.w + 48, h: e.h + 48 }; }
export { ink, shiftLine };
