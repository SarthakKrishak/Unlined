import type { ShapeKind } from '../../shared/types.ts';

export type Pt = [number, number];
export interface Box { x: number; y: number; w: number; h: number }
const r2 = (n: number) => Math.round(n * 100) / 100;

export function rectPath(x: number, y: number, w: number, h: number, r = 0): string {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  [x, y, w, h, r] = [r2(x), r2(y), r2(w), r2(h), r2(r)];
  if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
  const a = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
  return `M${x + r} ${y}h${r2(w - 2 * r)}${a(r, r)}v${r2(h - 2 * r)}${a(-r, r)}h${r2(2 * r - w)}${a(-r, -r)}v${r2(2 * r - h)}${a(r, -r)}Z`;
}
export const ellipsePath = (cx: number, cy: number, rx: number, ry: number) =>
  `M${r2(cx - rx)} ${r2(cy)}a${r2(rx)} ${r2(ry)} 0 1 0 ${r2(rx * 2)} 0a${r2(rx)} ${r2(ry)} 0 1 0 ${r2(-rx * 2)} 0Z`;
export const polyPath = (pts: Pt[], close = true) => 'M' + pts.map((p) => `${r2(p[0])} ${r2(p[1])}`).join('L') + (close ? 'Z' : '');

export function shapePath(kind: ShapeKind, x: number, y: number, w: number, h: number, round = true): string {
  const q = Math.min(w, h);
  switch (kind) {
    case 'ellipse': return ellipsePath(x + w / 2, y + h / 2, w / 2, h / 2);
    case 'circle': return ellipsePath(x + w / 2, y + h / 2, q / 2, q / 2);
    case 'oval': return rectPath(x, y, w, h, h / 2);
    case 'diamond': return polyPath([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]]);
    case 'triangle': return polyPath([[x + w / 2, y], [x + w, y + h], [x, y + h]]);
    case 'parallelogram': { const s = Math.min(w * 0.22, h * 0.5); return polyPath([[x + s, y], [x + w, y], [x + w - s, y + h], [x, y + h]]); }
    case 'trapezoid': { const s = Math.min(w * 0.18, h * 0.6); return polyPath([[x + s, y], [x + w - s, y], [x + w, y + h], [x, y + h]]); }
    case 'hexagon': { const s = Math.min(w * 0.2, h * 0.5); return polyPath([[x + s, y], [x + w - s, y], [x + w, y + h / 2], [x + w - s, y + h], [x + s, y + h], [x, y + h / 2]]); }
    case 'star': {
      const pts: Pt[] = [];
      for (let i = 0; i < 10; i++) {
        const t = -Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? 0.2 : 0.5;
        pts.push([x + w / 2 + Math.cos(t) * w * k, y + h / 2 + Math.sin(t) * h * k]);
      }
      return polyPath(pts);
    }
    case 'cylinder': {
      const e = Math.min(h * 0.16, w * 0.22, 22);
      return `M${r2(x)} ${r2(y + e)}a${r2(w / 2)} ${r2(e)} 0 0 1 ${r2(w)} 0v${r2(h - 2 * e)}a${r2(w / 2)} ${r2(e)} 0 0 1 ${r2(-w)} 0Z` +
        `M${r2(x)} ${r2(y + e)}a${r2(w / 2)} ${r2(e)} 0 0 0 ${r2(w)} 0`;
    }
    case 'document': {
      const c = Math.min(h * 0.14, 18);
      return `M${r2(x)} ${r2(y)}h${r2(w)}v${r2(h - c)}q${r2(-w / 4)} ${r2(-c * 1.4)} ${r2(-w / 2)} 0t${r2(-w / 2)} 0Z`;
    }
    case 'cloud': {
      const p = (u: number, v: number) => `${r2(x + u * w)} ${r2(y + v * h)}`;
      return `M${p(0.24, 0.94)}C${p(0.06, 0.94)} ${p(0, 0.8)} ${p(0, 0.66)}C${p(0, 0.5)} ${p(0.08, 0.4)} ${p(0.19, 0.38)}` +
        `C${p(0.2, 0.17)} ${p(0.34, 0.05)} ${p(0.5, 0.05)}C${p(0.65, 0.05)} ${p(0.76, 0.15)} ${p(0.8, 0.32)}` +
        `C${p(0.93, 0.34)} ${p(1, 0.48)} ${p(1, 0.63)}C${p(1, 0.8)} ${p(0.91, 0.94)} ${p(0.76, 0.94)}Z`;
    }
    default: return rectPath(x, y, w, h, round ? Math.min(8, q * 0.2) : 0);
  }
}

/** The lines or dots that fill a box in a hatched shape. They are clipped to the outline when drawn. */
export function hatch(kind: 'hatch' | 'cross' | 'dots', w: number, h: number): { lines: string; sw: number; gap: number; dash?: number[] } {
  let d = '';
  if (kind === 'dots') { // one dashed line per row costs far less than a circle per dot
    const gap = Math.max(11, h / 400);
    for (let y = gap / 2, odd = false; y < h; y += gap, odd = !odd) d += `M${r2(odd ? gap : gap / 2)} ${r2(y)}H${r2(w)}`;
    return { lines: d, sw: 2.6, gap, dash: [0.01, gap] };
  }
  const gap = Math.max(9, (w + h) / 600), step = gap * Math.SQRT2;
  for (let t = step / 2; t < w + h; t += step) {
    const x0 = Math.max(0, t - h), x1 = Math.min(t, w);
    d += `M${r2(x0)} ${r2(t - x0)}L${r2(x1)} ${r2(t - x1)}`;
    if (kind === 'cross') d += `M${r2(w - x0)} ${r2(t - x0)}L${r2(w - x1)} ${r2(t - x1)}`;
  }
  return { lines: d, sw: 1.2, gap };
}

/** How much of a shape's box its text may use, so words stay inside slanted sides. */
export function textInset(kind: ShapeKind): [number, number] {
  switch (kind) {
    case 'diamond': return [0.5, 0.5];
    case 'triangle': return [0.5, 0.45];
    case 'star': return [0.46, 0.4];
    case 'ellipse': case 'circle': case 'cloud': return [0.72, 0.7];
    case 'hexagon': case 'trapezoid': case 'parallelogram': return [0.68, 0.9];
    case 'cylinder': return [0.9, 0.66];
    case 'document': return [0.92, 0.78];
    default: return [1, 1];
  }
}

/** Where a ray from the centre towards `to` leaves the shape. */
export function edgePoint(kind: ShapeKind | undefined, b: Box, to: Pt, gap = 0): Pt {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const dx = to[0] - cx, dy = to[1] - cy;
  const len = Math.hypot(dx, dy) || 1;
  const hw = b.w / 2 || 1, hh = b.h / 2 || 1;
  let t: number;
  if (kind === 'ellipse') t = 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2 || 1);
  else if (kind === 'circle') t = Math.min(hw, hh) / len;
  else if (kind === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh || 1);
  else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  if (!isFinite(t)) t = 0;
  t += gap / len;
  return [cx + dx * t, cy + dy * t];
}
/** Whether a point is within the outline itself, not just the box around it. */
export function insideShape(kind: ShapeKind, b: Box, px: number, py: number): boolean {
  const x = px - b.x, y = py - b.y, { w, h } = b, u = Math.abs(x / w - 0.5), v = Math.abs(y / h - 0.5), q = Math.min(w, h);
  if (x < 0 || y < 0 || x > w || y > h) return false;
  switch (kind) {
    case 'ellipse': case 'cloud': return u * u + v * v <= 0.25;
    case 'circle': return Math.hypot(x - w / 2, y - h / 2) <= q / 2;
    case 'oval': { const r = q / 2, cx = Math.max(r, Math.min(w - r, x)), cy = Math.max(r, Math.min(h - r, y)); return Math.hypot(x - cx, y - cy) <= r; }
    case 'diamond': return u + v <= 0.5;
    case 'triangle': return u <= y / h / 2;
    case 'star': return u + v <= 0.36;
    case 'parallelogram': { const s = Math.min(w * 0.22, h * 0.5); return x >= s * (1 - y / h) && x <= w - s * (y / h); }
    case 'trapezoid': { const s = Math.min(w * 0.18, h * 0.6) * (1 - y / h); return x >= s && x <= w - s; }
    case 'hexagon': { const s = Math.min(w * 0.2, h * 0.5) * v * 2; return x >= s && x <= w - s; }
    default: return true;
  }
}
/** Pushes the end of a line inwards until it touches the outline. */
export function touch(kind: ShapeKind, b: Box, end: Pt, before: Pt): Pt {
  const len = Math.hypot(end[0] - before[0], end[1] - before[1]);
  if (!len) return end;
  const dx = (end[0] - before[0]) / len, dy = (end[1] - before[1]) / len, far = Math.max(b.w, b.h);
  for (let t = 0; t <= far; t += 0.75) if (insideShape(kind, b, end[0] + dx * (t + 0.5), end[1] + dy * (t + 0.5))) return [end[0] + dx * t, end[1] + dy * t];
  return end;
}
export const union = (a: Box | null, b: Box): Box => {
  if (!a) return { x: b.x, y: b.y, w: b.w, h: b.h };
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
export const hits = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const inside = (o: Box, i: Box) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
export const grow = (b: Box, n: number): Box => ({ x: b.x - n, y: b.y - n, w: b.w + 2 * n, h: b.h + 2 * n });
export function ptsBox(pts: Pt[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
