import { beforeAll, expect, test } from 'vitest';
import type { El, LineEl } from '../shared/types.ts';
import { fsOf, routeLine } from '../src/canvas/picture.ts';
import { hatch, insideShape } from '../src/canvas/shapes.ts';
import { nextSize, setMeter } from '../src/canvas/text.ts';
import { boxOf, middle, sized, turn, turned } from '../src/canvas/turn.ts';

beforeAll(() => setMeter({ font: '', measureText: (s: string) => ({ width: s.length * 8 }) }));
const box = (id: string, o: object = {}) => ({ id, type: 'shape', shape: 'rectangle', x: 100, y: 100, w: 200, h: 100, z: 1, color: 'ink', fill: 'none', sw: 1, dash: 'solid', ...o }) as El & { rot?: number };
const line = (o: object) => ({ id: 'l', type: 'line', x: 0, y: 0, w: 0, h: 0, z: 2, a: [0, 0], b: [0, 0], route: 'straight', h1: 'none', h2: 'triangle', color: 'ink', sw: 1, dash: 'solid', ...o }) as LineEl;
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 5));

test('turning there and back changes nothing', () => {
  const a = box('a'), l = line({ a: [10, 20], b: [90, 40], bend: [50, 80] }), c: [number, number] = [37, -12];
  const b = turned(turned(a, c, 73), c, -73); close([b.x, b.y, b.w, b.h], [100, 100, 200, 100]); expect('rot' in b).toBe(false);
  const m = turned(turned(l, c, 130), c, -130) as LineEl; close([...m.a, ...m.b, ...m.bend!], [10, 20, 90, 40, 50, 80]);
  let e = a; for (let i = 0; i < 24; i++) e = turned(e, middle(e), 15) as typeof a; close([e.x, e.y], [100, 100]); expect(e.rot).toBeUndefined();
});
test('the box around a turned item is the one that is seen', () => {
  const b = boxOf(box('a', { rot: 90 })); close([b.x, b.y, b.w, b.h], [150, 50, 100, 200]);
  expect(boxOf(box('a', { rot: 45 })).w).toBeCloseTo(300 / Math.SQRT2);
});
test('a turned text that grows keeps its first letter where it is', () => {
  const a = box('a', { rot: 30 }), b = sized(a, 320, 140), at = (e: typeof a) => turn([e.x, e.y], middle(e), e.rot!);
  close(at(b), at(a));
});
test('straight lines are straight, whatever they run across', () => {
  const things = new Map([['a', box('a')]]), l = routeLine(line({ a: [50, 50], b: [350, 250], h2: 'none' }), (id) => things.get(id));
  expect([l.a, l.b, l.path?.length ?? 2]).toEqual([[50, 50], [350, 250], 2]);
});
test('arrows end at the outline of a turned shape', () => {
  for (const rot of [0, 20, 45, 90, 135, 200, 300]) for (const from of [[-200, 150], [200, -300], [600, 500], [700, 100]]) {
    const e = box('a', { rot }), l = routeLine(line({ a: from, b: [200, 150], to: { id: 'a', fx: 0.5, fy: 0.5 } }), () => e), [x, y] = turn(l.b, middle(e), -rot);
    const out = Math.max(Math.abs(x - 200) - 100, Math.abs(y - 150) - 50);
    expect(out, `${rot}° from ${from}`).toBeGreaterThan(-1); expect(out, `${rot}° from ${from}`).toBeLessThan(10);
  }
});
test('hatching stays light even on a huge shape', () => {
  for (const kind of ['hatch', 'cross', 'dots'] as const) { const small = hatch(kind, 160, 80), big = hatch(kind, 20000, 12000); expect(small.lines.length).toBeGreaterThan(20); expect(big.lines.length).toBeLessThan(400_000); }
});
test('points are inside a circle or a diamond, not only inside its box', () => {
  const b = { x: 0, y: 0, w: 100, h: 100 };
  expect([insideShape('ellipse', b, 5, 5), insideShape('ellipse', b, 50, 5), insideShape('diamond', b, 10, 10), insideShape('diamond', b, 50, 50), insideShape('rectangle', b, 5, 5)]).toEqual([false, true, false, true, true]);
});
test('text sizes go up and down in steps and stop at the ends', () => {
  expect([nextSize(20, 1), nextSize(20, -1), nextSize(21, 1), nextSize(21, -1), nextSize(200, 1), nextSize(8, -1)]).toEqual([24, 18, 24, 20, 200, 8]);
  expect([fsOf(box('a')), fsOf(line({})), fsOf(line({ label: 'yes' }))]).toEqual([16, 0, 14]);
});
