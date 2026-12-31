// Tables on the canvas. A row is as high as its fullest cell needs, and never lower than somebody made it.
// Nothing here changes a table: every function gives back a new one and keeps the rows it did not touch.
import type { TableEl, TableLook } from '../../shared/types.ts';
import { ink, mix, PAPER, TEXT, type Theme } from './colors.ts';
import type { Op } from './ops.ts';
import type { Pt } from './shapes.ts';
import { fontOf, LINE, sizeText, widthOf } from './text.ts';

export const PAD_X = 12, PAD_Y = 9;
const COL = 150, ROW = 40, NARROW = 40, WIDE = 340;
/** More cells than this are not taken from the clipboard. */
export const MOST_CELLS = 10_000;
export const LOOKS_OF_TABLES: [TableLook, string][] = [['clean', 'Clean'], ['bold', 'Bold header'], ['lines', 'Lines only']];
export const sizeOf = (t: TableEl) => t.fs ?? 16;

/** Where the columns and rows begin. The last number is where the last one ends. */
export interface Grid { xs: number[]; ys: number[]; w: number; h: number }
let grids = new WeakMap<TableEl, Grid>(), heights = new WeakMap<string[], { of: string; h: number }>();
/** For when letters turn out to have another width, because their typeface has arrived. */
export function forgetTables() { grids = new WeakMap(); heights = new WeakMap(); }
const isHead = (t: TableEl, r: number, c: number) => (t.head && r === 0) || (!!t.side && c === 0);
const colsOf = (t: TableEl) => (t.cells[0] ?? []).map((_, c) => Math.max(NARROW, t.cols[c] ?? COL));

function needs(t: TableEl, r: number, cols: number[]): number {
  const row = t.cells[r], fs = sizeOf(t), of = `${t.face}|${fs}|${t.head && !r}|${!!t.side}|${cols}`, was = heights.get(row);
  if (was?.of === of) return was.h;
  let h = fs * LINE;
  row.forEach((s, c) => { if (s) h = Math.max(h, sizeText(s, t.face, fs, cols[c] - 2 * PAD_X, isHead(t, r, c)).h); });
  h = Math.ceil(h + 2 * PAD_Y);
  heights.set(row, { of, h });
  return h;
}
export function gridOf(t: TableEl): Grid {
  let g = grids.get(t);
  if (g) return g;
  const cols = colsOf(t), xs = [0], ys = [0];
  for (const w of cols) xs.push(xs[xs.length - 1] + w);
  t.cells.forEach((_, r) => ys.push(ys[ys.length - 1] + Math.max(t.rows[r] ?? 0, needs(t, r, cols))));
  g = { xs, ys, w: xs[xs.length - 1], h: ys[ys.length - 1] };
  grids.set(t, g);
  return g;
}
/** The smallest a table can be made without cutting off what is in it. */
export function leastOf(t: TableEl): [number, number] { const cols = colsOf(t); return [cols.length * NARROW, t.cells.reduce((n, _, r) => n + needs(t, r, cols), 0)]; }
/** The cell at a point inside the table. Just outside of it, the nearest one. */
export function cellAt(t: TableEl, x: number, y: number): [number, number] {
  const { xs, ys } = gridOf(t), find = (l: number[], v: number) => { let i = 0; while (i < l.length - 2 && v >= l[i + 1]) i++; return i; };
  return [find(ys, y), find(xs, x)];
}

// ---------------------------------------------------------------- drawing

const r2 = (n: number) => Math.round(n * 100) / 100;
/** A box with some of its corners rounded: top left, top right, bottom right, bottom left. */
function plate(x0: number, y0: number, x1: number, y1: number, r: number, on: [boolean, boolean, boolean, boolean]): string {
  [x0, y0, x1, y1] = [r2(x0), r2(y0), r2(x1), r2(y1)];
  const [a, b, c, d] = on.map((v) => (v ? r2(Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2)) : 0)), arc = (q: number, x: number, y: number) => (q ? `A${q} ${q} 0 0 1 ${r2(x)} ${r2(y)}` : '');
  return `M${r2(x0 + a)} ${y0}H${r2(x1 - b)}${arc(b, x1, y0 + b)}V${r2(y1 - c)}${arc(c, x1 - c, y1)}H${r2(x0 + d)}${arc(d, x0, y1 - d)}V${r2(y0 + a)}${arc(a, x0 + a, y0)}Z`;
}
/** `skip` is the cell that is being written in, whose words are shown by the text box over it. */
export function tableOps(t: TableEl, theme: Theme, skip?: readonly [number, number]): Op[] {
  const { xs, ys, w, h } = gridOf(t), rows = t.cells.length, cols = xs.length - 1, c = ink(t.color, theme), fs = sizeOf(t), ops: Op[] = [];
  if (!rows || !cols) return ops;
  const plain = t.look === 'lines', bold = t.look === 'bold', r = plain ? 3 : 10, faint = mix(PAPER[theme], c.line, theme === 'light' ? 0.16 : 0.22), edge = plain ? c.line : mix(PAPER[theme], c.line, theme === 'light' ? 0.34 : 0.42);
  const across = (from: number, to: number) => { let d = ''; for (let i = from; i < to; i++) d += `M0 ${r2(ys[i])}H${r2(w)}`; return d; }, down = (from: number, to: number, y: number) => { let d = ''; for (let i = from; i < to; i++) d += `M${r2(xs[i])} ${r2(y)}V${r2(h)}`; return d; };
  if (!plain) {
    ops.push({ k: 0, d: plate(0, 0, w, h, r, [true, true, true, true]), fill: PAPER[theme] });
    if (bold) for (let i = t.head ? 2 : 1; i < rows; i += 2) ops.push({ k: 0, d: plate(0, ys[i], w, ys[i + 1], r, [false, false, i === rows - 1, i === rows - 1]), fill: c.soft, o: 0.6 });
    if (t.side) ops.push({ k: 0, d: plate(0, 0, xs[1], h, r, [true, cols === 1, cols === 1, true]), fill: c.soft });
    if (t.head) ops.push({ k: 0, d: plate(0, 0, w, ys[1], r, [true, true, rows === 1, rows === 1]), fill: bold ? c.solid : c.soft });
  }
  const top = t.head ? 1 : 0, rules = bold ? '' : across(1 + (plain ? 0 : top), rows), posts = down(1, cols, plain ? 0 : ys[top]);
  if (rules || posts) ops.push({ k: 0, d: rules + posts, stroke: plain ? c.line : faint, sw: plain ? 1.2 : 1 });
  if (t.head && rows > 1 && !bold) ops.push({ k: 0, d: `M0 ${r2(ys[1])}H${r2(w)}`, stroke: plain ? c.line : edge, sw: plain ? 2 : 1.4 });
  ops.push({ k: 0, d: plate(0, 0, w, h, r, [true, true, true, true]), stroke: edge, sw: plain ? 1.5 : 1.2 });

  const a = t.align ?? 'left', own = t.tc ? ink(t.tc, theme).line : null;
  t.cells.forEach((row, i) => row.forEach((s, j) => {
    if (!s || (skip && skip[0] === i && skip[1] === j)) return;
    const strong = isHead(t, i, j), z = sizeText(s, t.face, fs, xs[j + 1] - xs[j] - 2 * PAD_X, strong), x = a === 'left' ? xs[j] + PAD_X : a === 'right' ? xs[j + 1] - PAD_X : (xs[j] + xs[j + 1]) / 2, mid = (ys[i] + ys[i + 1]) / 2;
    const color = bold && t.head && !i ? c.onSolid : own ?? (strong ? c.text : TEXT[theme]);
    z.lines.forEach((l, n) => { if (l) { const y = mid + (n - (z.lines.length - 1) / 2) * fs * LINE; ops.push({ k: 1, s: l, x, y, w: z.w, fs, font: z.font, color, a, b: { x: xs[j], y: y - fs, w: xs[j + 1] - xs[j], h: 2 * fs } }); } });
  }));
  return ops;
}

// ---------------------------------------------------------------- making and changing

const name = (n: number) => `Column ${n + 1}`;
const blank = (rows: number, cols: number) => Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => (r ? '' : name(c))));
/** Everything about a table except what it says and how large it is. */
export type Manner = Pick<TableEl, 'id' | 'x' | 'y' | 'z' | 'color' | 'look' | 'face' | 'fs'>;
const finish = (t: TableEl): TableEl => { const g = gridOf(t); return g.w === t.w && g.h === t.h ? t : { ...t, w: g.w, h: g.h }; };
export const newTable = (m: Manner, rows = 4, cols = 3): TableEl => finish({ ...m, type: 'table', w: 0, h: 0, head: true, cells: blank(rows, cols), cols: Array(cols).fill(COL), rows: Array(rows).fill(ROW) });
/** A table that fills a box drawn by hand: the larger the box, the more cells. */
export function tableFor(m: Manner, w: number, h: number): TableEl {
  const cols = Math.max(1, Math.min(20, Math.round(w / 130))), rows = Math.max(2, Math.min(60, Math.round(h / ROW)));
  return finish({ ...newTable(m, rows, cols), cols: Array(cols).fill(Math.max(NARROW, w / cols)), rows: Array(rows).fill(h / rows) });
}
/** What a table holds, with columns as wide as their words want to be. */
export function tableOf(m: Manner, cells: string[][]): TableEl {
  const n = Math.max(1, ...cells.map((r) => r.length)), even = cells.map((r) => Array.from({ length: n }, (_, c) => r[c] ?? '')), fs = m.fs ?? 16, font = fontOf(m.face, fs, true);
  const cols = even[0].map((_, c) => { let w = 0; for (const r of even) for (const l of r[c].split('\n')) w = Math.max(w, widthOf(l, font)); return Math.min(WIDE, Math.max(80, Math.ceil(w) + 2 * PAD_X + 4)); });
  return finish({ ...m, type: 'table', w: 0, h: 0, head: true, cells: even, cols, rows: even.map(() => ROW) });
}
const put = <T,>(l: T[], at: number, v: T) => [...l.slice(0, at), v, ...l.slice(at)], cut = <T,>(l: T[], at: number) => l.filter((_, i) => i !== at);
export const addRow = (t: TableEl, at: number): TableEl => ({ ...t, cells: put(t.cells, at, t.cells[0].map(() => '')), rows: put(t.rows, at, ROW) });
export const addCol = (t: TableEl, at: number): TableEl => ({ ...t, cells: t.cells.map((r, i) => put(r, at, i || !t.head ? '' : name(r.length))), cols: put(t.cols, at, t.cols[Math.max(0, at - 1)] ?? COL) });
export const dropRow = (t: TableEl, at: number): TableEl => (t.cells.length < 2 ? t : { ...t, cells: cut(t.cells, at), rows: cut(t.rows, at) });
export const dropCol = (t: TableEl, at: number): TableEl => (t.cols.length < 2 ? t : { ...t, cells: t.cells.map((r) => cut(r, at)), cols: cut(t.cols, at) });
export const setCell = (t: TableEl, r: number, c: number, s: string): TableEl => (t.cells[r]?.[c] === undefined || t.cells[r][c] === s ? t : { ...t, cells: t.cells.map((l, i) => (i === r ? l.map((v, j) => (j === c ? s : v)) : l)) });
/** Writes several cells from one on, and makes room for them if needed. */
export function putCells(t: TableEl, r: number, c: number, from: string[][]): TableEl {
  let n = t;
  while (n.cells.length < r + from.length) n = addRow(n, n.cells.length);
  const wide = c + Math.max(...from.map((l) => l.length));
  while (n.cols.length < wide) n = addCol(n, n.cols.length);
  return { ...n, cells: n.cells.map((l, i) => (from[i - r] ? l.map((v, j) => from[i - r][j - c] ?? v) : l)) };
}
/** Another width for one column. The columns after it move along. */
export const setCol = (t: TableEl, at: number, w: number): TableEl => ({ ...t, cols: t.cols.map((v, i) => (i === at ? Math.max(NARROW, Math.round(w)) : v)) });
export const setRow = (t: TableEl, at: number, h: number): TableEl => ({ ...t, rows: t.rows.map((v, i) => (i === at ? Math.max(0, Math.round(h)) : v)) });
/** The whole table made larger or smaller. */
export function stretch(t: TableEl, kx: number, ky: number): Pick<TableEl, 'cols' | 'rows'> { const { xs, ys } = gridOf(t); return { cols: xs.slice(1).map((x, i) => Math.max(NARROW, (x - xs[i]) * kx)), rows: ys.slice(1).map((y, i) => (y - ys[i]) * ky) }; }

// ---------------------------------------------------------------- the clipboard

/** The way spreadsheets write cells: a tab between them, and quotes around one that holds a tab or a new line. */
export const toSheet = (cells: string[][]) => cells.map((r) => r.map((s) => (/[\t\n"]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s)).join('\t')).join('\n');
export function fromSheet(text: string): string[][] {
  const out: string[][] = [[]], s = text.replace(/\r\n?/g, '\n').replace(/\n$/, ''), quoted = /"((?:[^"]|"")*)"(?=[\t\n]|$)/y;
  for (let i = 0; ;) {
    quoted.lastIndex = i;
    const q = quoted.exec(s);
    let end = i;
    if (q) end += q[0].length; else while (end < s.length && s[end] !== '\t' && s[end] !== '\n') end++;
    out[out.length - 1].push(q ? q[1].replaceAll('""', '"') : s.slice(i, end));
    if (end >= s.length) return out;
    if (s[end] === '\n') out.push([]);
    i = end + 1;
  }
}
/** The cells in copied text, or null if it is no table. Text with tabs is only one if it comes from a spreadsheet or a web page, as code has tabs too. */
export function cellsIn(text: string, html = ''): string[][] | null {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length > 1 && /^\s*\|?(\s*:?-+:?\s*\|)+\s*(:?-+:?)?\s*$/.test(lines[1]) && lines.every((l) => l.includes('|'))) {
    const row = (l: string) => l.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((s) => s.trim().replaceAll('\\|', '|').replace(/<br\s*\/?>/gi, '\n'));
    return [row(lines[0]), ...lines.slice(2).map(row)];
  }
  if (!/<table[\s>]/i.test(html) || !text.includes('\t')) return null;
  return fromSheet(text);
}
