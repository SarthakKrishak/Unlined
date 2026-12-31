import { beforeAll, expect, test } from 'vitest';
import type { El, TableEl } from '../shared/types.ts';
import { extractText } from '../shared/content.ts';
import { opsToSvg, type TextOp } from '../src/canvas/ops.ts';
import { fit, pictureOf } from '../src/canvas/picture.ts';
import { Scene } from '../src/canvas/scene.ts';
import { addCol, addRow, cellAt, cellsIn, dropCol, dropRow, fromSheet, gridOf, leastOf, newTable, putCells, setCell, setCol, stretch, tableFor, tableOf, tableOps, toSheet } from '../src/canvas/table.ts';
import { setMeter } from '../src/canvas/text.ts';
import { clean, cleanOwn } from '../src/embed/clean.ts';

beforeAll(() => setMeter({ font: '', measureText(s) { return { width: s.length * 8 }; } }));
const m = { id: 't', x: 10, y: 20, z: 1, color: 'ink', look: 'clean', face: 'hand', fs: 16 } as const;
const even = (t: TableEl) => t.cells.every((r) => r.length === t.cols.length) && t.rows.length === t.cells.length;
const words = (t: TableEl) => tableOps(t, 'light').filter((o): o is TextOp => o.k === 1);

test('a new table has headings and room for words', () => {
  const t = newTable(m);
  expect(t.cells).toHaveLength(4); expect(t.cells[0]).toEqual(['Column 1', 'Column 2', 'Column 3']); expect(t.cells[1]).toEqual(['', '', '']);
  expect(even(t)).toBe(true); expect([t.w, t.h]).toEqual([gridOf(t).w, gridOf(t).h]); expect(fit(t)).toBe(t);
});
test('a larger box drawn by hand makes more cells, and they fill it', () => {
  const small = tableFor(m, 60, 20), big = tableFor(m, 780, 400);
  expect([small.cols.length, small.cells.length]).toEqual([1, 2]); expect([big.cols.length, big.cells.length]).toEqual([6, 10]); expect([big.w, big.h]).toEqual([780, 400]);
});
test('rows grow with their words and shrink again, and the table with them', () => {
  const s = new Scene(), t = newTable(m); s.load([t]);
  const now = () => s.get('t') as TableEl;
  s.change(new Map([['t', setCell(t, 2, 1, 'many words '.repeat(12))]]));
  expect(now().h).toBeGreaterThan(t.h + 60); expect(gridOf(now()).ys[2]).toBe(gridOf(t).ys[2]); expect(now().cells[1]).toBe(t.cells[1]);
  s.change(new Map([['t', setCell(now(), 2, 1, '')]])); expect(now().h).toBe(t.h);
  s.undo(); s.undo(); expect(now()).toBe(t);
});
test('rows and columns come and go without touching the other cells', () => {
  let t = setCell(newTable(m, 2, 2), 1, 1, 'x');
  t = addRow(t, 1); expect(t.cells.map((r) => r[1])).toEqual(['Column 2', '', 'x']); t = addCol(t, 1); expect(t.cells[2]).toEqual(['', '', 'x']); expect(t.cells[0]).toEqual(['Column 1', 'Column 3', 'Column 2']); expect(even(t)).toBe(true);
  t = dropRow(dropCol(t, 0), 1); expect(t.cells[1]).toEqual(['', 'x']); expect(even(t)).toBe(true);
  const one = dropRow(dropCol(newTable(m, 1, 1), 0), 0); expect([one.cells.length, one.cols.length]).toEqual([1, 1]);
});
test('a point leads to its cell, also at the edges', () => {
  const t = newTable(m), { xs, ys } = gridOf(t);
  expect(cellAt(t, xs[1] + 1, ys[2] + 1)).toEqual([2, 1]); expect(cellAt(t, -5, -5)).toEqual([0, 0]); expect(cellAt(t, 9e5, 9e5)).toEqual([3, 2]);
});
test('making it larger or smaller keeps every word in sight', () => {
  const t = tableOf(m, [['Name', 'About'], ['a', 'long words here to wrap']]), [w, h] = leastOf(t);
  const big = fit({ ...t, ...stretch(t, 2, 2) }), tiny = fit({ ...t, ...stretch(t, 0.01, 0.01) }) as TableEl;
  expect([big.w, big.h]).toEqual([t.w * 2, t.h * 2]); expect(tiny.w).toBe(w); expect(tiny.h).toBeGreaterThanOrEqual(h); expect(tiny.cols.every((c) => c >= 40)).toBe(true);
  expect(setCol(t, 0, -50).cols[0]).toBe(40);
});
test('every look is drawn, with the cell being written in left out', () => {
  for (const look of ['clean', 'bold', 'lines'] as const) for (const theme of ['light', 'dark'] as const) for (const head of [true, false]) for (const [r, c] of [[1, 1], [3, 2]]) {
    const t = { ...setCell(newTable(m, r, c), r - 1, c - 1, 'last'), look, head, side: c > 1 }, svg = opsToSvg(tableOps(t, theme), new Map());
    expect(svg).toContain('last'); expect(svg).not.toMatch(/NaN|undefined|null/);
    expect(opsToSvg(tableOps(t, theme, [r - 1, c - 1]), new Map())).not.toContain('last');
  }
  expect(words(newTable(m))[0].font).toContain('Patrick Hand');
});
test('cells go to a spreadsheet and come back', () => {
  const cells = [['a', 'say "hi"', ''], ['two\nlines', 'tab\there', '"'], ['', '', 'end']];
  expect(fromSheet(toSheet(cells))).toEqual(cells); expect(fromSheet('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']]); expect(fromSheet('"loose\tx')).toEqual([['"loose', 'x']]);
});
test('only real tables are taken for one', () => {
  expect(cellsIn('a\tb\nc\td', '<table><tr>')).toEqual([['a', 'b'], ['c', 'd']]); expect(cellsIn('\tif (x) {\n\t\ty();')).toBeNull(); expect(cellsIn('a | b\nc | d')).toBeNull(); expect(cellsIn('Title\n---')).toBeNull();
  expect(cellsIn('| A | B \\| C |\n|---|:-:|\n| 1 | |')).toEqual([['A', 'B | C'], ['1', '']]);
});
test('pasted cells make the room they need', () => {
  const t = putCells(newTable(m, 2, 2), 1, 1, [['1', '2'], ['3', '4']]);
  expect(t.cells).toEqual([['Column 1', 'Column 2', 'Column 3'], ['', '1', '2'], ['', '3', '4']]); expect(even(t)).toBe(true);
});
test('the words can be searched for', () => { expect(extractText([], [setCell(newTable(m), 1, 0, 'Berlin')]).text).toContain('Berlin'); });
test('a table from somewhere else is put right or refused', () => {
  const b = { id: 't', type: 'table', x: 0, y: 0, w: 1, h: 1, z: 1 };
  for (const cells of [undefined, [], [[]], 'x', [null]]) expect(clean({ ...b, cells })).toBeNull();
  const t = clean({ ...b, cells: [['a', 'b'], ['c'], null, [{}, 7]], cols: ['x', -5], rows: null, look: 'url(x)', color: 'url(x)' }) as TableEl;
  expect(t.cells).toEqual([['a', 'b'], ['c', ''], ['', ''], ['', '']]); expect(even(t)).toBe(true); expect([t.look, t.color, t.head]).toEqual(['clean', 'ink', true]); expect(() => pictureOf(fit(t), 'dark')).not.toThrow();
  const mine = { ...setCell(newTable(m, 3, 3), 1, 1, 'word '.repeat(5000)), look: 'bold', side: true, align: 'right', tc: 'red', rot: 12, face: 'mono' } as El;
  expect(cleanOwn(JSON.parse(JSON.stringify(mine)))).toEqual(mine); expect(clean({ ...b, cells: Array.from({ length: 2000 }, () => Array(200).fill('x')) })).toBeNull();
});
