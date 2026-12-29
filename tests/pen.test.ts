import { getStroke, getStrokePoints } from 'perfect-freehand';
import { expect, test } from 'vitest';
import type { El } from '../shared/types.ts';
import { opsToSvg, type PathOp } from '../src/canvas/ops.ts';
import { pictureOf } from '../src/canvas/picture.ts';

const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** How often an outline goes around a point. */
function winding(o: number[][], x: number, y: number) {
  let n = 0;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [ax, ay] = o[j], [bx, by] = o[i]; if (ay <= y !== by <= y) { const side = (bx - ax) * (y - ay) - (x - ax) * (by - ay); if (by > ay ? side > 0 : side < 0) n += by > ay ? 1 : -1; } }
  return n;
}
/** How far a point is from an outline. */
function depth(o: number[][], x: number, y: number) {
  let d = Infinity;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [ax, ay] = o[j], [bx, by] = o[i], l = (bx - ax) ** 2 + (by - ay) ** 2 || 1, u = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)); d = Math.min(d, Math.hypot(x - ax - u * (bx - ax), y - ay - u * (by - ay))); }
  return d;
}
/** A scribble by an unsteady hand, which crosses itself all the time. */
function scribble(r: () => number) {
  const out: number[][] = [], sharp = r() < 0.3; let x = 0, y = 0, a = r() * 6.3, turn = 0;
  for (let i = 0, n = 40 + r() * 260; i < n; i++) { turn = turn * 0.9 + (r() - 0.5) * 0.35; a += sharp && r() < 0.06 ? Math.PI * (0.7 + r() * 0.6) : turn; const step = 1 + r() * 11; x += Math.cos(a) * step; y += Math.sin(a) * step; out.push([x, y, 0.5]); }
  return out;
}
test('a pen stroke has no holes where it crosses itself', () => {
  let cut = 0, holes = 0;
  for (let k = 0; k < 400; k++) {
    const pts = scribble(dice(k + 1)), o = { size: [2, 3, 8][k % 3] * 2.2, thinning: 0.45, smoothing: 0.55, streamline: 0.4, simulatePressure: true }, line = getStroke(pts, o);
    for (const { point: [x, y] } of getStrokePoints(pts, o).slice(1, -1)) { const w = winding(line, x, y); if (!w && depth(line, x, y) > 1) holes++; if (w % 2 === 0) cut++; }
  }
  expect(cut).toBeGreaterThan(1000); // so the scribbles do cross themselves
  expect(holes).toBe(0);
  const ops = pictureOf({ id: 'a', type: 'draw', x: 0, y: 0, w: 100, h: 100, z: 1, pts: scribble(dice(1)).flat(), color: 'ink', sw: 3 } as El, 'dark');
  expect((ops[0] as PathOp).over).toBe(true); expect(opsToSvg(ops, new Map())).toContain('fill-rule="nonzero"');
});
