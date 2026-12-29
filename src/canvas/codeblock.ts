// Code blocks on the canvas, coloured with the same highlighter the document uses.
import type { CodeEl } from '../../shared/types.ts';
import { tokensOf, tokenColor } from '../lib/highlight.ts';
import { ink, mix, PAPER, QUIET, TEXT, type Theme } from './colors.ts';
import type { Op } from './ops.ts';
import { rectPath } from './shapes.ts';
import { fontOf, widthOf } from './text.ts';

const FS = 14, ROW = 21, PAD = 16;
const clean = (s: string) => s.replace(/\t/g, '  ');
export function codeSize(el: CodeEl): { w: number; h: number } {
  const rows = clean(el.code || ' ').split('\n');
  const font = fontOf('mono', FS);
  let w = 120;
  for (const r of rows) w = Math.max(w, widthOf(r, font));
  return { w: Math.ceil(w + PAD * 2), h: rows.length * ROW + PAD * 2 };
}
export function codeOps(el: CodeEl, theme: Theme): Op[] {
  const c = ink('ink', theme), font = fontOf('mono', FS);
  const ops: Op[] = [{ k: 0, d: rectPath(0, 0, el.w, el.h, 8), fill: theme === 'light' ? c.soft : mix(PAPER.dark, '#ffffff', 0.05), stroke: QUIET[theme], sw: 0.8 }];
  if (!el.code) return ops.concat({ k: 1, s: 'Double-click to add code', x: PAD, y: PAD + ROW / 2, w: 160, fs: FS, font, color: QUIET[theme], a: 'left' });
  let x = PAD, row = 0;
  for (const [text, cls] of tokensOf(clean(el.code), el.lang)) {
    const parts = text.split('\n');
    parts.forEach((s, i) => {
      if (i) { row++; x = PAD; }
      if (!s) return;
      const w = widthOf(s, font), y = PAD + ROW * (row + 0.5);
      if (s.trim()) ops.push({ k: 1, s, x, y, w, fs: FS, font, color: tokenColor(cls, theme) ?? TEXT[theme], a: 'left', b: { x, y: y - ROW / 2, w, h: ROW } });
      x += w;
    });
  }
  return ops;
}
export { PAPER };
