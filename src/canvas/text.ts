import type { Face } from '../../shared/types.ts';

export const FAMILY: Record<Face, string> = {
  hand: `"Patrick Hand", "Segoe Print", cursive`,
  sans: `"Instrument Sans Variable", "Segoe UI", system-ui, sans-serif`,
  mono: `"JetBrains Mono Variable", Consolas, monospace`,
};
export const LINE = 1.32;
const SIZES = [8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80, 96, 128, 160, 200];
/** One step larger or smaller, for the keyboard. */
export const nextSize = (fs: number, dir: 1 | -1) => (dir > 0 ? SIZES.find((s) => s > fs) : SIZES.findLast((s) => s < fs)) ?? fs;
export const fontOf = (face: Face = 'sans', size = 16, bold = false) => `${bold ? 650 : 450} ${size}px ${FAMILY[face]}`;

type Meter = { font: string; measureText(s: string): { width: number } };
let ctx: Meter | null = null;
/** Tests run without a browser, so they supply an approximate meter. */
export function setMeter(m: Meter) { ctx = m; widths.clear(); }
let widths = new Map<string, Map<string, number>>();
let count = 0;
export function forgetWidths() { widths = new Map(); count = 0; }

export function widthOf(s: string, font: string): number {
  if (!s) return 0;
  let m = widths.get(font);
  if (!m) widths.set(font, (m = new Map()));
  let w = m.get(s);
  if (w === undefined) {
    ctx ??= document.createElement('canvas').getContext('2d')!;
    ctx.font = font;
    w = ctx.measureText(s).width;
    if (++count > 60_000) { forgetWidths(); widths.set(font, (m = new Map())); }
    m.set(s, w);
  }
  return w;
}

/** Breaks text to fit a width. Words longer than the line are split. */
export function wrapText(text: string, font: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (max === Infinity || widthOf(para, font) <= max) { out.push(para); continue; }
    let line = '';
    for (const word of para.split(/(?<=\s)/)) {
      if (widthOf((line + word).trimEnd(), font) <= max) { line += word; continue; }
      if (line) { out.push(line.trimEnd()); line = ''; }
      if (widthOf(word.trimEnd(), font) <= max) { line = word; continue; }
      let bit = '';
      for (const ch of word) {
        if (bit && widthOf(bit + ch, font) > max) { out.push(bit); bit = ''; }
        bit += ch;
      }
      line = bit;
    }
    out.push(line.trimEnd());
  }
  return out;
}
export function sizeText(text: string, face: Face | undefined, fs: number, max = Infinity, bold = false) {
  const font = fontOf(face, fs, bold);
  const lines = wrapText(text, font, max);
  let w = 0;
  for (const l of lines) w = Math.max(w, widthOf(l, font));
  return { lines, w: Math.ceil(w), h: Math.ceil(lines.length * fs * LINE), font };
}
