// Connector geometry: right-angled routing, curves, arrow heads.
import type { Head, Route } from '../../shared/types.ts';
import { grow, ptsBox, type Box, type Pt } from './shapes.ts';

export type Dir = [number, number];
const DIRS: Dir[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** The side of a box a point belongs to, as an outward direction. */
export function sideOf(b: Box, p: Pt): Dir {
  const u = (p[0] - b.x) / (b.w || 1), v = (p[1] - b.y) / (b.h || 1);
  const d = [1 - u, u, 1 - v, v];
  return DIRS[d.indexOf(Math.min(...d))];
}
/** The best facing sides for two boxes. */
export function facing(a: Box, b: Box): [Pt, Dir, Pt, Dir] {
  const ac: Pt = [a.x + a.w / 2, a.y + a.h / 2], bc: Pt = [b.x + b.w / 2, b.y + b.h / 2];
  const gx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w)), gy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  if (gx >= gy) {
    const s = bc[0] >= ac[0] ? 1 : -1;
    return [[ac[0] + (s * a.w) / 2, ac[1]], [s, 0], [bc[0] - (s * b.w) / 2, bc[1]], [-s, 0]];
  }
  const s = bc[1] >= ac[1] ? 1 : -1;
  return [[ac[0], ac[1] + (s * a.h) / 2], [0, s], [bc[0], bc[1] - (s * b.h) / 2], [0, -s]];
}

function crosses(p: Pt, q: Pt, b: Box): boolean {
  const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
  return x0 < b.x + b.w && x1 > b.x && y0 < b.y + b.h && y1 > b.y;
}
export function tidy(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const n = out.length;
    if (n && Math.abs(out[n - 1][0] - p[0]) < 0.01 && Math.abs(out[n - 1][1] - p[1]) < 0.01) continue;
    if (n > 1) {
      const a = out[n - 2], b = out[n - 1];
      if ((Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - p[0]) < 0.01) || (Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - p[1]) < 0.01)) { out[n - 1] = p; continue; }
    }
    out.push(p);
  }
  return out;
}

/** Tries a handful of simple right-angled paths and keeps the shortest one that avoids both boxes. */
export function elbow(a: Pt, da: Dir | null, b: Pt, db: Dir | null, boxes: Box[] = [], stub = 22): Pt[] {
  if (!da) da = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? [Math.sign(b[0] - a[0]) || 1, 0] : [0, Math.sign(b[1] - a[1]) || 1];
  if (!db) db = da[0] ? [-da[0], 0] : [0, -da[1]];
  const gap = Math.abs(da[0] ? b[0] - a[0] : b[1] - a[1]);
  const facingEach = da[0] === -db[0] && da[1] === -db[1] && (da[0] ? (b[0] - a[0]) * da[0] > 0 : (b[1] - a[1]) * da[1] > 0);
  const s = facingEach ? Math.min(stub, gap / 2) : stub;
  const p: Pt = [a[0] + da[0] * s, a[1] + da[1] * s], q: Pt = [b[0] + db[0] * s, b[1] + db[1] * s];
  const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
  const tries: Pt[][] = [
    [[q[0], p[1]]], [[p[0], q[1]]],
    [[mx, p[1]], [mx, q[1]]], [[p[0], my], [q[0], my]],
  ];
  if (boxes.length) {
    const all = grow(boxes.reduce((m, c) => { const x = Math.min(m.x, c.x), y = Math.min(m.y, c.y); return { x, y, w: Math.max(m.x + m.w, c.x + c.w) - x, h: Math.max(m.y + m.h, c.y + c.h) - y }; }), stub);
    for (const x of [all.x, all.x + all.w]) tries.push([[x, p[1]], [x, q[1]]]);
    for (const y of [all.y, all.y + all.h]) tries.push([[p[0], y], [q[0], y]]);
  }
  let best: Pt[] = [], score = Infinity;
  for (const mid of tries) {
    const raw: Pt[] = [a, p, ...mid, q, b];
    let len = 0, bad = 0;
    for (let i = 1; i < raw.length; i++) {
      len += Math.abs(raw[i][0] - raw[i - 1][0]) + Math.abs(raw[i][1] - raw[i - 1][1]);
      if (i > 1 && i < raw.length - 1) for (const box of boxes) if (crosses(raw[i - 1], raw[i], grow(box, -1))) bad++;
      if (i > 1) { // turning straight back on itself
        const u = [raw[i - 1][0] - raw[i - 2][0], raw[i - 1][1] - raw[i - 2][1]], v = [raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]];
        if (u[0] * v[0] + u[1] * v[1] < -0.01) bad++;
      }
    }
    const t = tidy(raw);
    const total = len + (t.length - 2) * 14 + bad * 5000;
    if (total < score) { score = total; best = t; }
  }
  return best;
}

export function roundPath(pts: Pt[], r = 8): string {
  if (pts.length < 2) return '';
  const f = (n: number) => Math.round(n * 100) / 100;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const k = Math.min(r, l1 / 2, l2 / 2);
    if (k < 0.5) { d += `L${f(b[0])} ${f(b[1])}`; continue; }
    d += `L${f(b[0] - ((b[0] - a[0]) / l1) * k)} ${f(b[1] - ((b[1] - a[1]) / l1) * k)}Q${f(b[0])} ${f(b[1])} ${f(b[0] + ((c[0] - b[0]) / l2) * k)} ${f(b[1] + ((c[1] - b[1]) / l2) * k)}`;
  }
  const e = pts[pts.length - 1];
  return d + `L${f(e[0])} ${f(e[1])}`;
}
/** Samples a gentle curve between two points, optionally through a chosen middle point. */
export function arcPts(a: Pt, b: Pt, through?: Pt): Pt[] {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const via: Pt = through ?? [mx - (b[1] - a[1]) * 0.16, my + (b[0] - a[0]) * 0.16];
  const c: Pt = [via[0] * 2 - mx, via[1] * 2 - my];
  const out: Pt[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return out;
}
export const linePath = (pts: Pt[], route: Route) => (route === 'elbow' ? roundPath(pts, 9) : 'M' + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L'));

export function pointAlong(pts: Pt[], t = 0.5): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  let left = total * t;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (left <= l && l) return [pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * left) / l, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * left) / l];
    left -= l;
  }
  return pts[pts.length - 1] ?? [0, 0];
}

export interface HeadDraw { d: string; filled: boolean }
/** An arrow head at `tip`, pointing away from `from`. */
export function headPath(kind: Head, tip: Pt, from: Pt, sw: number): HeadDraw | null {
  if (kind === 'none') return null;
  const s = 5 + sw * 2.4;
  const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const at = (f: number, side: number): string => `${(tip[0] + Math.cos(a) * f - Math.sin(a) * side).toFixed(1)} ${(tip[1] + Math.sin(a) * f + Math.cos(a) * side).toFixed(1)}`;
  switch (kind) {
    case 'arrow': return { d: `M${at(-s, s * 0.62)}L${at(0, 0)}L${at(-s, -s * 0.62)}`, filled: false };
    case 'triangle': return { d: `M${at(-s, s * 0.52)}L${at(0, 0)}L${at(-s, -s * 0.52)}Z`, filled: true };
    case 'bar': return { d: `M${at(0, s * 0.7)}L${at(0, -s * 0.7)}`, filled: false };
    case 'dot': { const r = s * 0.42; const c = at(-r, 0).split(' ').map(Number); return { d: `M${c[0] - r} ${c[1]}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`, filled: true }; }
  }
}
/** Where the line should stop so it does not poke through a filled head. */
export function trimmed(pts: Pt[], h1: Head, h2: Head, sw: number): Pt[] {
  const s = 5 + sw * 2.4;
  const cut = (tip: Pt, from: Pt, k: Head): Pt => {
    if (k !== 'triangle' && k !== 'dot') return tip;
    const l = Math.hypot(tip[0] - from[0], tip[1] - from[1]);
    const n = Math.min(s * 0.8, l * 0.9);
    return l ? [tip[0] - ((tip[0] - from[0]) / l) * n, tip[1] - ((tip[1] - from[1]) / l) * n] : tip;
  };
  if (pts.length < 2) return pts;
  const out = pts.slice();
  out[0] = cut(pts[0], pts[1], h1);
  out[out.length - 1] = cut(pts[pts.length - 1], pts[pts.length - 2], h2);
  return out;
}
export function distToLine(pts: Pt[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], dx = pts[i][0] - ax, dy = pts[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y));
  }
  return best;
}
export { ptsBox };
