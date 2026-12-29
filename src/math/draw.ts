// The same outlines, as a picture in a document or an export, and as strokes on the canvas.
import type { Op } from '../canvas/ops.ts';
import type { Maths } from './tex.ts';

/** The maths typeface is a little smaller than the ones around it. */
export const GROW = 1.13;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const em = (n: number) => `${+((n * GROW) / 1000).toFixed(4)}em`;

/** A picture that sits in a line of text like a word does. */
export function mathSvg(m: Maths, label: string): string {
  const h = m.up + m.down;
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(label)}" viewBox="0 ${-m.up} ${m.w} ${h}" fill="currentColor" style="width:${em(m.w)};height:${em(h)};vertical-align:${em(-m.down)};overflow:visible">` +
    m.shapes.map((s) => (s.sw ? `<path d="${s.d}" fill="none" stroke="${s.c ?? 'currentColor'}" stroke-width="${s.sw}"/>` : `<path d="${s.d}"${s.c ? ` fill="${s.c}"` : ''}/>`)).join('') +
    m.letters.map((t) => `<text x="${t.x}" y="${t.y}" font-family="serif" font-size="${t.fs}"${t.bold ? ' font-weight="700"' : ''}${t.c ? ` fill="${t.c}"` : ''} xml:space="preserve">${esc(t.s)}</text>`).join('') + '</svg>';
}

const paths = new WeakMap<Maths, (Path2D | undefined)[]>();
/** The size of a formula on the canvas. */
export function mathSize(m: Maths, fs: number) { const k = (fs * GROW) / 1000; return { w: Math.ceil(m.w * k), h: Math.ceil((m.up + m.down) * k) }; }
/** Drawn with its upper left corner at x, y. Equal formulas share their outlines, whatever their size and colour. */
export function mathOps(m: Maths, fs: number, x: number, y: number, color: string): Op[] {
  const z = (fs * GROW) / 1000, dy = y + m.up * z;
  let p = paths.get(m);
  if (!p) paths.set(m, (p = typeof Path2D === 'undefined' ? [] : m.shapes.map((s) => new Path2D(s.d))));
  return [
    ...m.shapes.map((s, i): Op => ({ k: 0, d: s.d, p: p[i], z, dx: x, dy, ...(s.sw ? { stroke: s.c ?? color, sw: s.sw } : { fill: s.c ?? color, over: true }) })),
    ...m.letters.map((t): Op => ({ k: 1, s: t.s, x: x + t.x * z, y: dy + t.y * z, w: t.w * z, fs: t.fs * z, font: `${t.bold ? 700 : 400} ${+(t.fs * z).toFixed(2)}px serif`, color: t.c ?? color, a: 'left', base: true })),
  ];
}
