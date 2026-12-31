import { expect, test } from 'vitest';
import type { El } from '../shared/types.ts';
import { opsToSvg } from '../src/canvas/ops.ts';
import { clean, cleanOwn } from '../src/embed/clean.ts';
import { CLIP, itemsIn } from '../src/lib/clip.ts';
import { decoded, folderIn } from '../src/lib/route.ts';

const b = { x: 1, y: 2, w: 30, h: 40, z: 5, group: 'g1', locked: true, opacity: 0.5, link: '#/p/abc?at=x' }, t = { text: 'words '.repeat(9000), face: 'mono', fs: 18, align: 'right', bold: true, tc: 'red', tex: true };
/** One of each type with everything it can have. */
const all = [
  { ...b, ...t, id: 'a', type: 'shape', shape: 'star', color: 'violet', fill: 'hatch', sw: 3, dash: 'dotted', round: true, rot: 30 }, { ...b, ...t, id: 'b', type: 'text', auto: false, rot: -12 }, { ...b, ...t, id: 'c', type: 'note', color: 'pink', rot: 5 },
  { ...b, id: 'd', type: 'draw', pts: [1, 2, 0.5, 3, 4, 0.6], color: 'blue', sw: 6 },
  { ...b, id: 'e', type: 'line', a: [1, 2], b: [3, 4], bend: [5, 6], from: { id: 'a', fx: 0.1, fy: 1 }, to: { id: 'b', fx: 0, fy: 0.5 }, path: Array.from({ length: 900 }, (_, i) => [i, i]), route: 'elbow', h1: 'dot', h2: 'bar', color: 'ink', sw: 5, dash: 'dashed', label: 'yes', face: 'hand', fs: 20 },
  { ...b, id: 'f', type: 'figure', name: 'Name', color: 'green' }, { ...b, id: 'g', type: 'diagram', kind: 'cloud', code: 'A > B\n'.repeat(60_000), name: 'N', moved: { 'A node': [3, -4] }, k: 1.4 },
  { ...b, id: 'h', type: 'icon', icon: 'aws-ec2', color: 'red', label: 'EC2', rot: 90 }, { ...b, id: 'i', type: 'image', src: '/assets/0123456789abcdef01234567.png', alt: 'cat', rot: 7 }, { ...b, id: 'j', type: 'code', code: 'x = 1', lang: 'python' }, { ...b, id: 'k', type: 'device', device: 'tablet' },
] as unknown as El[];

test.each(all.map((e) => [e.type, e] as const))('cutting and pasting your own %s keeps all of it', (_t, e) => { expect(cleanOwn(JSON.parse(JSON.stringify(e)))).toEqual(e); });
test('your own links stay as typed, but code is not a link', () => {
  for (const link of ['example.com/a', '/assets/x.pdf', '#/p/1', 'mailto:a@b.c']) expect(cleanOwn({ ...all[0], link })).toMatchObject({ link });
  for (const link of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x']) expect(cleanOwn({ ...all[0], link })).not.toHaveProperty('link');
});
test('things from other people stay as limited as they were', () => {
  expect(clean(all[8])).toBeNull(); expect(clean(all[0])).not.toHaveProperty('link'); expect((clean(all[1]) as { text: string }).text).toHaveLength(20_000); expect(clean({ ...all[0], id: 'a b' })).toBeNull();
});
test('the clipboard may say anything', () => {
  const from = (s: string) => itemsIn({ getData: (k: string) => (k === CLIP ? s : '') } as DataTransfer);
  for (const s of ['', '{', 'null', '7', '{"els":7}', '{"els":[]}', '{"els":[null,3,{"x":1}]}']) expect(from(s), s).toBeNull();
  expect(from('{"page":"p","els":[{"id":"a","type":"note"},null]}')).toEqual({ page: 'p', els: [{ id: 'a', type: 'note' }] });
});
test('addresses may be cut short', () => { expect(decoded('%E0%A4%A')).toBe('%E0%A4%A'); expect(decoded('a%20b')).toBe('a b'); expect(folderIn('#/f/Work%2FPlans')).toBe('Work/Plans'); expect(folderIn('#/f/%')).toBe('%'); expect(folderIn('#/p/x')).toBeNull(); });
test('nothing in an item can become part of an exported picture’s code', () => {
  const x = '"/><script>alert(1)</script>' as any, theme = 'light' as const;
  const svg = opsToSvg([{ k: 0, d: x, fill: x, stroke: x, sw: x, o: x, dx: x, dy: x, z: x }, { k: 1, s: x, x, y: x, w: 1, fs: x, font: x, color: x, a: 'left', up: true }, { k: 2, src: x, x, y: x, w: x, h: x }, { k: 4, d: x, lines: x, color: x, sw: x, gap: 1 }] as any, new Map());
  expect(svg).not.toContain('<script'); expect(svg.match(/"\/>/g)!.length).toBeLessThan(6); void theme;
});
