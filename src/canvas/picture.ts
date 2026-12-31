// Element -> drawing operations, in coordinates local to the element so moving one costs nothing.
import type { Anchor, DeviceKind, El, LineEl, NoteEl, ShapeEl, TextEl } from '../../shared/types.ts';
import { drawnOf, errorOf } from '../diagram/store.ts';
import { mathOps, mathSize } from '../math/draw.ts';
import { ensureMaths, mathsNow, mathsOf, type Maths, type Side } from '../math/store.ts';
import { ink, onLook, PAPER, QUIET, TEXT, type Theme } from './colors.ts';
import { codeOps, codeSize } from './codeblock.ts';
import type { Op } from './ops.ts';
import { arcPts, elbow, headPath, linePath, pointAlong, sideOf, tidy, trimmed, type Dir } from './route.ts';
import { edgePoint, ellipsePath, hatch, ptsBox, rectPath, shapePath, textInset, type Box, type Pt } from './shapes.ts';
import { forgetTables, gridOf, tableOps } from './table.ts';
import { fontOf, LINE, sizeText } from './text.ts';
import { boxOf, middle, sized, turn } from './turn.ts';
import { getStroke } from 'perfect-freehand';

const cache: Record<Theme, WeakMap<El, Op[]>> = { light: new WeakMap(), dark: new WeakMap() };
export function forgetPictures() { cache.light = new WeakMap(); cache.dark = new WeakMap(); forgetTables(); }
onLook(forgetPictures);
/** After a pure move the drawing is identical, so hand it to the new object. */
export function carryPicture(from: El, to: El) {
  if (from.type === 'line') return;
  for (const t of ['light', 'dark'] as const) { const p = cache[t].get(from); if (p) cache[t].set(to, p); }
}
export function pictureOf(el: El, theme: Theme): Op[] {
  if (el.type === 'diagram') return diagramOps(el, theme);
  let p = cache[theme].get(el);
  if (!p) { waiting = false; p = build(el, theme); if (!waiting) cache[theme].set(el, p); }
  return p;
}

const DASH = { solid: undefined, dashed: [8, 6], dotted: [1.5, 5] } as const;
/** The size of an item's text, or 0 if it has none that can be sized. */
export const fsOf = (e: El): number => (e.type === 'text' ? e.fs ?? 20 : e.type === 'note' ? e.fs ?? 18 : e.type === 'shape' ? e.fs ?? 16 : e.type === 'table' ? e.fs ?? 16 : e.type === 'line' && e.label ? e.fs ?? 14 : 0);

export function labelBox(el: Extract<El, { type: 'shape' | 'note' }>): { w: number; pad: number; cy: number } {
  if (el.type === 'note') return { w: el.w - 28, pad: 14, cy: el.h / 2 };
  const [ix] = textInset(el.shape);
  return { w: Math.max(12, el.w * ix - (ix === 1 ? 20 : 4)), pad: 10, cy: el.shape === 'triangle' ? el.h * 0.68 : el.shape === 'cylinder' ? el.h * 0.56 : el.shape === 'document' ? el.h * 0.46 : el.h / 2 };
}

/** Text that is shown as a formula. */
type Formula = (TextEl | ShapeEl | NoteEl) & { tex: true };
export const isFormula = (e: El): e is Formula => (e.type === 'text' || e.type === 'shape' || e.type === 'note') && !!e.tex;
const side = (e: Formula): Side => e.align ?? (e.type === 'shape' ? 'center' : 'left');
/** Whether the formula can be drawn now. This does not start any work. */
export const formulaReady = (e: Formula) => !e.text?.trim() || !!mathsNow(e.text, true, side(e));
export const ensureFormula = (e: Formula) => (e.text?.trim() ? ensureMaths(e.text, true, side(e)) : null);
/** What was last drawn for an item, shown while the next letters are worked out or do not make sense yet. */
const drawn = new Map<string, Maths>();
let waiting = false; // set when a picture is not the final one, so that it is not remembered
function mathsFor(e: Formula): Maths | null {
  if (!e.text?.trim()) return null;
  const a = mathsOf(e.text, true, side(e));
  if (a && 'w' in a) { if (drawn.get(e.id) !== a) { drawn.delete(e.id); drawn.set(e.id, a); if (drawn.size > 500) drawn.delete(drawn.keys().next().value!); } return a; }
  waiting = true;
  return drawn.get(e.id) ?? null;
}
/** The size of a formula, made to fit across `max`. */
function mathFit(m: Maths, fs: number, max: number) { const s = mathSize(m, fs), k = s.w > max ? max / s.w : 1; return { w: s.w * k, h: s.h * k, fs: fs * k }; }
/** A formula with its middle at cy. x is its left edge, middle or right edge. */
function formula(e: Formula, x: number, cy: number, color: string, theme: Theme, max: number): Op[] {
  const fs = fsOf(e), a = side(e), m = mathsFor(e), from = (w: number) => (a === 'left' ? x : a === 'center' ? x - w / 2 : x - w);
  if (m) { const s = mathFit(m, fs, max); return mathOps(m, s.fs, from(s.w), cy - s.h / 2, color); }
  if (!e.text?.trim()) { if (e.type !== 'text') return []; const w = fs * 0.9, h = fs * 1.1; return [{ k: 0, d: rectPath(from(w), cy - h / 2, w, h, 3), stroke: QUIET[theme], sw: 1.2, dash: [4, 4] }]; }
  const t = sizeText(e.text, 'mono', fs * 0.8, Infinity), k = Math.min(1, (e.type === 'text' ? e.w : max) / t.w);
  return lines(e.text, x, cy, fs * 0.8 * k, 'mono', false, QUIET[theme], a, Infinity);
}
function lines(text: string, x: number, cy: number, fs: number, face: any, bold: boolean | undefined, color: string, a: 'left' | 'center' | 'right', max: number): Op[] {
  const t = sizeText(text, face, fs, max, bold);
  return t.lines.map((s, i) => ({ k: 1, s, x, y: cy + (i - (t.lines.length - 1) / 2) * fs * LINE, w: t.w, fs, font: t.font, color, a }) as Op);
}

function build(el: El, theme: Theme): Op[] {
  switch (el.type) {
    case 'shape': {
      const c = ink(el.color, theme), d = shapePath(el.shape, 0, 0, el.w, el.h, el.round ?? true);
      const ops: Op[] = [], lined = el.fill === 'hatch' || el.fill === 'cross' || el.fill === 'dots';
      if (lined) ops.push({ k: 4, d, color: c.line, ...hatch(el.fill as 'hatch', el.w, el.h) });
      ops.push({ k: 0, d, fill: el.fill === 'none' || lined ? undefined : el.fill === 'solid' ? c.solid : c.soft, stroke: el.sw ? c.line : undefined, sw: el.sw, dash: DASH[el.dash] as number[] | undefined });
      if (el.text) {
        const b = labelBox(el), a = el.align ?? 'center';
        const x = a === 'left' ? (el.w - b.w) / 2 : a === 'right' ? (el.w + b.w) / 2 : el.w / 2;
        const color = el.tc ? ink(el.tc, theme).line : el.fill === 'solid' ? c.onSolid : TEXT[theme];
        ops.push(...(isFormula(el) ? formula(el, x, b.cy, color, theme, b.w) : lines(el.text, x, b.cy, fsOf(el), el.face, el.bold, color, a, b.w)));
      }
      return ops;
    }
    case 'note': {
      const c = ink(el.color, theme), f = Math.min(18, el.w / 4, el.h / 4);
      const d = `M0 4q0 -4 4 -4H${el.w - 4}q4 0 4 4V${el.h - f}L${el.w - f} ${el.h}H4q-4 0 -4 -4Z`;
      const ops: Op[] = [{ k: 0, d, fill: '#000', o: 0.09, dx: 2, dy: 4 }, { k: 0, d, fill: theme === 'light' ? c.soft : c.soft, stroke: c.line, sw: 0.8 }, { k: 0, d: `M${el.w} ${el.h - f}h${-f}v${f}Z`, fill: c.line, o: 0.35 }];
      if (el.text) {
        const b = labelBox(el), a = el.align ?? 'left', x = a === 'center' ? el.w / 2 : a === 'right' ? el.w - b.pad : b.pad, color = el.tc ? ink(el.tc, theme).line : TEXT[theme];
        if (isFormula(el)) { const m = mathsFor(el); ops.push(...formula(el, x, b.pad + (m ? mathFit(m, fsOf(el), b.w).h : fsOf(el)) / 2, color, theme, b.w)); }
        else ops.push(...lines(el.text, x, b.pad + sizeText(el.text, el.face ?? 'hand', fsOf(el), b.w, el.bold).h / 2, fsOf(el), el.face ?? 'hand', el.bold, color, a, b.w));
      }
      return ops;
    }
    case 'text': {
      const a = el.align ?? 'left', x = a === 'left' ? 0 : a === 'center' ? el.w / 2 : el.w;
      if (isFormula(el)) return formula(el, x, el.h / 2, el.tc ? ink(el.tc, theme).line : TEXT[theme], theme, Infinity);
      return lines(el.text, x, el.h / 2, fsOf(el), el.face, el.bold, el.tc ? ink(el.tc, theme).line : TEXT[theme], a, el.auto === false ? el.w : Infinity);
    }
    case 'draw': {
      const pts: number[][] = [];
      for (let i = 0; i < el.pts.length; i += 3) pts.push([el.pts[i], el.pts[i + 1], el.pts[i + 2]]);
      return [{ k: 0, d: strokePath(pts, el.sw), fill: ink(el.color, theme).line, over: true }];
    }
    case 'line': return lineOps(el, theme);
    case 'figure': {
      const c = ink(el.color, theme);
      return [{ k: 0, d: rectPath(0, 0, el.w, el.h, 6), fill: PAPER[theme], stroke: c.line, sw: 1.2, o: 0.9 }, { k: 1, s: el.name, x: 1, y: -12, w: sizeText(el.name, 'sans', 13, Infinity, true).w, fs: 13, font: fontOf('sans', 13, true), color: c.line, a: 'left' }];
    }
    case 'icon': {
      const c = ink(el.color, theme), s = el.label ? Math.min(el.w, el.h - 22) : Math.min(el.w, el.h);
      const ops: Op[] = [{ k: 3, icon: el.icon, x: (el.w - s) / 2, y: 0, s, color: el.color ? c.line : TEXT[theme], ...(el.color && el.color !== 'ink' ? { tint: c.solid } : {}), theme }];
      if (el.label) ops.push(...lines(el.label, el.w / 2, el.h - 9, 14, el.face ?? 'sans', false, TEXT[theme], 'center', Infinity));
      return ops;
    }
    case 'image': return [{ k: 2, src: el.src, x: 0, y: 0, w: el.w, h: el.h }];
    case 'code': return codeOps(el, theme);
    case 'table': return tableOps(el, theme);
    case 'device': return deviceOps(el.device, el.w, el.h, theme);
    case 'diagram': return [];
  }
}

const scaled = new WeakMap<object, Op[]>();
const last = new Map<string, Op[]>(); // the previous drawing, shown while an edited diagram is laid out again
function diagramOps(el: Extract<El, { type: 'diagram' }>, theme: Theme): Op[] {
  const d = drawnOf(el, theme);
  if (d) { last.set(el.id + theme, d.ops); return d.ops; }
  const prev = errorOf(el) ? undefined : last.get(el.id + theme);
  if (prev) return prev;
  let p = scaled.get(el);
  if (!p) {
    const k = el.k ?? 1, w = el.w / k, h = el.h / k, err = errorOf(el);
    p = [{ k: 0, d: rectPath(4, 4, w - 8, h - 8, 8), stroke: QUIET[theme], sw: 1, dash: [5, 5], o: 0.5 }, { k: 1, s: err ? 'This diagram could not be laid out' : 'Drawing…', x: w / 2, y: h / 2, w: 60, fs: 14, font: fontOf('sans', 14), color: QUIET[theme], a: 'center' }];
    if (!err) return p; // short-lived, so not worth remembering
    scaled.set(el, p);
  }
  return p;
}

export function strokePath(pts: number[][], sw: number): string {
  const s = getStroke(pts, { size: sw * 2.2, thinning: 0.45, smoothing: 0.55, streamline: 0.4, simulatePressure: pts.every((p) => p[2] === 0.5) });
  if (s.length < 3) { const [x, y] = pts[0] ?? [0, 0]; return ellipsePath(x, y, sw, sw); }
  const f = (n: number) => n.toFixed(1);
  let d = `M${f(s[0][0])} ${f(s[0][1])}`;
  for (let i = 1; i < s.length - 1; i++) d += `Q${f(s[i][0])} ${f(s[i][1])} ${f((s[i][0] + s[i + 1][0]) / 2)} ${f((s[i][1] + s[i + 1][1]) / 2)}`;
  return d + 'Z';
}

// ---------------------------------------------------------------- connectors

/** The path a connector follows, in canvas coordinates. */
export function linePts(el: LineEl): Pt[] {
  if (el.route === 'arc') return arcPts(el.a, el.b, el.bend);
  if (el.route === 'straight') return [el.a, el.b];
  return el.path ?? elbow(el.a, null, el.b, null);
}
/** Recomputes a connector after either end moved. */
export function routeLine(el: LineEl, get: (id: string) => El | undefined): LineEl {
  const A = el.from && get(el.from.id), B = el.to && get(el.to.id);
  const from = A ? el.from : undefined, to = B ? el.to : undefined;
  let a = el.a, b = el.b, da: Dir | null = null, db: Dir | null = null;
  const spot = (e: El, an: Anchor): Pt => turn([e.x + e.w * an.fx, e.y + e.h * an.fy], middle(e), e.rot ?? 0);
  const loose = (an: typeof el.from) => !an || (Math.abs(an.fx - 0.5) < 0.2 && Math.abs(an.fy - 0.5) < 0.2);
  const kind = (e: El | undefined) => (e?.type === 'shape' ? e.shape : undefined);
  const aim = (e: El | undefined, p: Pt): Pt => (e ? middle(e) : p);
  const rim = (e: El, to: Pt, gap: number): Pt => (e.rot ? turn(edgePoint(kind(e), e, turn(to, middle(e), -e.rot), gap), middle(e), e.rot) : edgePoint(kind(e), e, to, gap));
  if (A && !loose(from)) a = spot(A, from!);
  if (B && !loose(to)) b = spot(B, to!);
  if (el.route === 'elbow') {
    const boxA: Box = A ? boxOf(A) : { x: a[0], y: a[1], w: 0, h: 0 }, boxB: Box = B ? boxOf(B) : { x: b[0], y: b[1], w: 0, h: 0 };
    const side = (box: Box, o: Box): [Pt, Dir] => {
      const dx = o.x + o.w / 2 - (box.x + box.w / 2), dy = o.y + o.h / 2 - (box.y + box.h / 2);
      const gx = Math.max(o.x - (box.x + box.w), box.x - (o.x + o.w)), gy = Math.max(o.y - (box.y + box.h), box.y - (o.y + o.h));
      return gx >= gy ? [[box.x + (dx >= 0 ? box.w : 0), box.y + box.h / 2], [dx >= 0 ? 1 : -1, 0]] : [[box.x + box.w / 2, box.y + (dy >= 0 ? box.h : 0)], [0, dy >= 0 ? 1 : -1]];
    };
    if (A && loose(from)) [a, da] = side(boxA, boxB); else if (A) da = away(A, from!);
    if (B && loose(to)) [b, db] = side(boxB, boxA); else if (B) db = away(B, to!);
    // A turned item does not fill its box, so the way leads from the box and a last bit goes on to the item itself.
    const p = A?.rot ? leave(boxA, a, da!) : a, q = B?.rot ? leave(boxB, b, db!) : b;
    if (A?.rot && loose(from)) a = rim(A, a, 0);
    if (B?.rot && loose(to)) b = rim(B, b, 0);
    const way = elbow(p, da, q, db, [A && boxA, B && boxB].filter((x) => !!x)), path = p === a && q === b ? way : tidy([a, ...way, b]);
    return withBox({ ...el, from, to, a, b, path });
  }
  if (A && loose(from)) a = rim(A, el.bend && el.route === 'arc' ? el.bend : B && loose(to) ? aim(B, b) : b, 2);
  if (B && loose(to)) b = rim(B, el.bend && el.route === 'arc' ? el.bend : A && loose(from) ? aim(A, a) : a, 2);
  return withBox({ ...el, from, to, a, b, path: undefined });
}
/** The direction a connector takes from the spot it is pinned to. */
function away(e: El, an: Anchor): Dir {
  const d = sideOf({ x: 0, y: 0, w: 1, h: 1 }, [an.fx, an.fy]);
  if (!e.rot) return d;
  const v = turn(d, [0, 0], e.rot);
  return Math.abs(v[0]) >= Math.abs(v[1]) ? [Math.sign(v[0]), 0] : [0, Math.sign(v[1])];
}
const leave = (b: Box, p: Pt, d: Dir): Pt => (d[0] ? [d[0] > 0 ? b.x + b.w : b.x, p[1]] : [p[0], d[1] > 0 ? b.y + b.h : b.y]);
function withBox(el: LineEl): LineEl {
  const b = ptsBox(linePts(el));
  if (!el.path) delete el.path;
  if (!el.from) delete el.from;
  if (!el.to) delete el.to;
  return { ...el, x: b.x, y: b.y, w: b.w, h: b.h };
}
export function lineLabelBox(el: LineEl): Box | null {
  if (!el.label) return null;
  const [x, y] = pointAlong(linePts(el)), t = sizeText(el.label, el.face ?? 'sans', el.fs ?? 14, 220);
  return { x: x - t.w / 2 - 5, y: y - t.h / 2 - 2, w: t.w + 10, h: t.h + 4 };
}
function lineOps(el: LineEl, theme: Theme): Op[] {
  const c = ink(el.color, theme);
  const pts = linePts(el).map(([x, y]) => [x - el.x, y - el.y] as Pt);
  const ops: Op[] = [{ k: 0, d: linePath(trimmed(pts, el.h1, el.h2, el.sw), el.route), stroke: c.line, sw: el.sw, dash: DASH[el.dash] as number[] | undefined }];
  const n = pts.length;
  for (const h of [headPath(el.h2, pts[n - 1], pts[n - 2], el.sw), headPath(el.h1, pts[0], pts[1], el.sw)]) if (h) ops.push(h.filled ? { k: 0, d: h.d, fill: c.line } : { k: 0, d: h.d, stroke: c.line, sw: el.sw });
  const lb = lineLabelBox(el);
  if (lb) {
    ops.push({ k: 0, d: rectPath(lb.x - el.x, lb.y - el.y, lb.w, lb.h, 4), fill: PAPER[theme], o: 0.94 });
    ops.push(...lines(el.label!, lb.x - el.x + lb.w / 2, lb.y - el.y + lb.h / 2, el.fs ?? 14, el.face ?? 'sans', false, c.text, 'center', 220));
  }
  return ops;
}

// ---------------------------------------------------------------- device frames

export const DEVICE_SIZE: Record<DeviceKind, [number, number]> = { phone: [300, 620], tablet: [600, 800], browser: [900, 600], laptop: [960, 600] };
function deviceOps(kind: DeviceKind, w: number, h: number, theme: Theme): Op[] {
  const c = ink('ink', theme), paper = PAPER[theme], line = c.line;
  const frame = (x: number, y: number, fw: number, fh: number, r: number, bezel: number): Op[] => [{ k: 0, d: rectPath(x, y, fw, fh, r), fill: c.soft, stroke: line, sw: 1.5 }, { k: 0, d: rectPath(x + bezel, y + bezel, fw - 2 * bezel, fh - 2 * bezel, Math.max(2, r - bezel)), fill: paper, stroke: line, sw: 0.8 }];
  switch (kind) {
    case 'phone': return [...frame(0, 0, w, h, w * 0.13, w * 0.035), { k: 0, d: rectPath(w * 0.36, w * 0.07, w * 0.28, w * 0.07, w * 0.035), fill: line }, { k: 0, d: rectPath(w * 0.34, h - w * 0.075, w * 0.32, w * 0.014, 3), fill: line }];
    case 'tablet': return [...frame(0, 0, w, h, w * 0.05, w * 0.035), { k: 0, d: ellipsePath(w / 2, w * 0.018, w * 0.005, w * 0.005), fill: line }];
    case 'browser': return [{ k: 0, d: rectPath(0, 0, w, h, 10), fill: paper, stroke: line, sw: 1.5 }, { k: 0, d: `M0 38V10q0 -10 10 -10H${w - 10}q10 0 10 10V38Z`, fill: c.soft, stroke: line, sw: 1 },
      ...[18, 36, 54].map((x) => ({ k: 0, d: ellipsePath(x, 19, 5, 5), stroke: line, sw: 1.2 }) as Op), { k: 0, d: rectPath(80, 9, Math.max(20, w - 130), 20, 10), fill: paper, stroke: line, sw: 0.8 }];
    case 'laptop': return [...frame(w * 0.08, 0, w * 0.84, h * 0.92, 14, 12), { k: 0, d: `M0 ${h * 0.92}H${w}l${-w * 0.03} ${h * 0.08}H${w * 0.03}Z`, fill: c.soft, stroke: line, sw: 1.5 }, { k: 0, d: rectPath(w * 0.43, h * 0.92, w * 0.14, h * 0.022, 4), fill: line, o: 0.5 }];
  }
}

// ---------------------------------------------------------------- sizes that follow content

/** Adjusts boxes that depend on their text, so nothing is ever cut off. */
export function fit(el: El): El {
  if (isFormula(el)) {
    const fs = fsOf(el), m = mathsFor(el);
    if (el.type === 'text') {
      if (!m && (el.text.trim() || el.w > 10)) return el; // its size follows as soon as it is drawn
      const s = m ? mathSize(m, fs) : { w: Math.ceil(fs * 0.9), h: Math.ceil(fs * 1.4) };
      return s.w === el.w && s.h === el.h ? el : sized(el, s.w, s.h, el.align === 'center' ? 0.5 : el.align === 'right' ? 1 : 0);
    }
    const b = labelBox(el), h = m ? mathFit(m, fs, b.w).h : 0, need = !m ? 0 : el.type === 'note' ? h + 28 : (h + 12) / textInset(el.shape)[1];
    return need > el.h ? sized(el, el.w, Math.ceil(need)) : el;
  }
  if (el.type === 'text') {
    const t = sizeText(el.text || ' ', el.face, fsOf(el), el.auto === false ? el.w : Infinity, el.bold);
    const w = el.auto === false ? el.w : Math.max(8, t.w);
    if (w === el.w && t.h === el.h) return el;
    return sized(el, w, t.h, el.auto === false ? 0 : el.align === 'center' ? 0.5 : el.align === 'right' ? 1 : 0);
  }
  if ((el.type === 'shape' || el.type === 'note') && el.text) {
    const b = labelBox(el);
    const t = sizeText(el.text, el.face ?? (el.type === 'note' ? 'hand' : 'sans'), fsOf(el), b.w, el.bold);
    const need = el.type === 'note' ? t.h + 28 : (t.h + 12) / textInset(el.shape)[1];
    return need > el.h ? sized(el, el.w, Math.ceil(need)) : el;
  }
  if (el.type === 'table') { const g = gridOf(el); return g.w === el.w && g.h === el.h ? el : sized(el, g.w, g.h); }
  if (el.type === 'code') { const s = codeSize(el); return s.w !== el.w || s.h !== el.h ? sized(el, s.w, s.h) : el; }
  if (el.type === 'diagram') {
    const d = drawnOf(el, 'light'), k = el.k ?? 1;
    if (d && (Math.abs(d.w * k - el.w) > 0.5 || Math.abs(d.h * k - el.h) > 0.5)) return { ...el, w: d.w * k, h: d.h * k };
  }
  return el;
}
