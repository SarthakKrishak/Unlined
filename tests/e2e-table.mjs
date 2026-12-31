// Tables on the canvas, used by hand, and the typeface new items get.
import { eq, idOf, ok, saved, sleep, suite } from './harness.mjs';
export default (web) => suite('Tables', async ({ app, open, check }) => {
  const p = await open();
  await p.keyboard.press('Control+Alt+n'); await p.waitForSelector('.stage'); await p.keyboard.press('Alt+3');
  const id = await idOf(p), els = async () => { await saved(p); return (await app.api('GET', `/pages/${id}`)).canvas; }, table = async () => (await els()).findLast((e) => e.type === 'table');
  const box = await p.locator('.stage').boundingBox(), at = (x, y) => [box.x + x, box.y + y];
  /** The middle of a cell in the window, or a place on its right or lower edge. */
  const cell = (r, c, fx = 0.5, fy = 0.5) => p.evaluate(([r, c, fx, fy]) => {
    const { engine } = window.unlined.page(), t = engine.scene.list.findLast((e) => e.type === 'table'), rows = t.rows, sum = (l) => l.reduce((a, b) => a + b, 0), b = document.querySelector('.stage').getBoundingClientRect(), [x, y] = engine.toScreen(t.x + sum(t.cols.slice(0, c)) + t.cols[c] * fx, t.y + sum(rows.slice(0, r)) + rows[r] * fy); return [b.x + x, b.y + y];
  }, [r, c, fx, fy]);
  const type = (s) => p.keyboard.type(s), key = (k) => p.keyboard.press(k), focus = () => p.locator('.stage').focus(), drag = async (a, b) => { await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 3 }); await p.mouse.move(...b, { steps: 3 }); await p.mouse.up(); };
  const menu = async (name) => { await p.getByRole('button', { name: 'Rows and columns' }).click(); await p.getByRole('menuitem').filter({ hasText: name }).click(); };
  await focus();

  await check('a click places a table, and writing starts in its first heading', async () => {
    await key('b'); await p.mouse.click(...at(420, 260)); await p.waitForSelector('.inline.cell'); await type('Service'); await key('Tab'); await type('Owner'); await key('Tab'); await type('Status'); await key('Escape');
    const t = await table(); eq(t.cells[0], ['Service', 'Owner', 'Status']); eq([t.cells.length, t.head, t.face], [4, true, 'hand']);
  });
  await check('a double-click on a cell writes in it, Enter goes down and Shift+Enter makes a line', async () => {
    await p.mouse.dblclick(...(await cell(1, 0))); await p.waitForSelector('.inline.cell'); await type('Login'); await key('Enter'); await type('Search'); await key('Enter'); await type('Mail'); await key('Shift+Enter'); await type('and SMS'); await key('Enter'); await sleep(100);
    const t = await table(); eq(t.cells.map((r) => r[0]), ['Service', 'Login', 'Search', 'Mail\nand SMS']); ok(t.h > 170, `the last row grew: ${t.h}`); eq(await p.locator('.inline').count(), 0, 'after the last row it is done:');
  });
  await check('a click on another cell goes on there, and Tab after the last cell adds a row', async () => {
    await p.mouse.dblclick(...(await cell(1, 1))); await p.waitForSelector('.inline.cell'); await type('Asha'); await p.mouse.click(...(await cell(2, 1))); await sleep(80); await type('Ben'); await p.mouse.click(...(await cell(3, 2, 0.5, 0.4))); await sleep(80); await type('Late'); await key('Tab'); await type('New'); await key('Escape');
    const t = await table(); eq([t.cells[1][1], t.cells[2][1], t.cells[3][2], t.cells[4]], ['Asha', 'Ben', 'Late', ['New', '', '']]);
  });
  await check('with a cell picked, keys belong to the table', async () => {
    await p.mouse.click(...at(900, 600)); await p.mouse.click(...(await cell(1, 2))); await sleep(450); await p.mouse.click(...(await cell(1, 2))); await sleep(50);
    await type('ready'); await key('Enter'); await key('Escape'); eq((await table()).cells[1][2], 'ready'); await key('ArrowUp'); await key('Delete'); eq((await table()).cells[1][2], ''); eq((await els()).length, 1, 'the table is still there:');
    await key('Control+z'); eq((await table()).cells[1][2], 'ready'); const was = await table(); await key('ArrowLeft'); await key('ArrowLeft'); const now = await table(); eq([now.x, now.y], [was.x, was.y]); await key('Escape'); await key('ArrowRight'); ok((await table()).x > was.x, 'without one they move the table'); await key('Control+z');
  });
  await check('rows and columns from the menu, and back with undo', async () => {
    const a = await table(); await p.mouse.click(...at(900, 600)); await p.mouse.click(...(await cell(1, 1)), { button: 'right' }); await p.getByRole('menuitem', { name: 'Row above', exact: true }).click(); let t = await table(); eq([t.cells.length, t.cells[1], t.cells[2][1]], [a.cells.length + 1, ['', '', ''], 'Asha']);
    await menu('Column to the right'); t = await table(); eq([t.cols.length, t.cells[0]], [4, ['Service', 'Owner', 'Column 4', 'Status']]); await menu('Delete column'); await menu('Delete row'); eq((await table()).cells, a.cells);
    await menu('First column is a header'); eq((await table()).side, true); await menu('First column is a header'); for (let i = 0; i < 6; i++) await key('Control+z'); eq(await table(), a);
  });
  await check('drag the line between two columns or rows', async () => {
    const a = await table(); await p.mouse.click(...at(900, 600)); await p.mouse.click(...(await cell(2, 0))); const from = await cell(2, 0, 1); await p.mouse.move(...from); eq(await p.evaluate(() => document.querySelector('.stage').style.cursor), 'col-resize'); await drag(from, [from[0] + 60, from[1]]);
    let t = await table(); eq([t.cols[0], t.cols[1], t.w, t.x], [a.cols[0] + 60, a.cols[1], a.w + 60, a.x]); const low = await cell(1, 1, 0.5, 1); await drag(low, [low[0], low[1] + 30]); t = await table(); eq([t.rows[1] >= a.rows[1] + 29, Math.round(t.h - a.h)], [true, 30]);
    await key('Control+z'); await key('Control+z'); eq(await table(), a);
  });
  await check('the plus signs beside a table add a column and a row', async () => {
    const a = await table(), s = await p.evaluate(() => { const { engine } = window.unlined.page(), t = engine.table, b = document.querySelector('.stage').getBoundingClientRect(), [x1, y1] = engine.toScreen(t.x + t.w, t.y + t.h), [mx, my] = engine.toScreen(t.x + t.w / 2, t.y + t.h / 2); return { col: [b.x + x1 + 24, b.y + my], row: [b.x + mx, b.y + y1 + 24] }; });
    await p.mouse.click(...s.row); eq((await table()).cells.length, a.cells.length + 1); await key('Control+z'); await p.mouse.click(...s.col); eq((await table()).cols.length, 4); await key('Control+z'); eq(await table(), a);
  });
  await check('looks, colour, typeface and size from the bar', async () => {
    const pick = async (menu, name) => { await p.getByRole('button', { name: menu, exact: true }).click(); await p.getByRole('menuitem', { name, exact: true }).click(); };
    await pick('Table style', 'Bold header'); await p.getByRole('button', { name: 'Colour', exact: true }).click(); await p.getByRole('button', { name: 'blue', exact: true }).click(); await pick('Typeface', 'Sans'); await pick('Text size', '20'); await pick('Text alignment', 'Center');
    const t = await table(); eq([t.look, t.color, t.face, t.fs, t.align], ['bold', 'blue', 'sans', 20, 'center']); await pick('Table style', 'Lines only'); eq((await table()).look, 'lines'); for (let i = 0; i < 6; i++) await key('Control+z');
  });
  await check('resize it by a corner, and an arrow holds on to it', async () => {
    const a = await table(), c = await p.evaluate(() => { const { engine } = window.unlined.page(), t = engine.table, b = document.querySelector('.stage').getBoundingClientRect(), [x, y] = engine.toScreen(t.x + t.w, t.y + t.h); return [b.x + x + 3, b.y + y + 3]; });
    await drag(c, [c[0] + 90, c[1] + 50]); let t = await table(); ok(Math.abs(t.w - a.w - 90) < 4 && Math.abs(t.h - a.h - 50) < 4, `${t.w - a.w} by ${t.h - a.h}`); eq(t.cells, a.cells); await drag([c[0] + 90, c[1] + 50], [c[0] - 900, c[1] - 900]); t = await table(); ok(t.cols.every((w) => w >= 40) && t.h > 100, 'it stops while everything still fits'); eq([t.x, t.y], [a.x, a.y]); await key('Control+z'); await key('Control+z');
    await key('a'); await drag(at(900, 560), await cell(2, 2, 0.9)); const l = (await els()).find((e) => e.type === 'line'); eq(l.to?.id, a.id); eq(l.face, 'sans', 'the typeface chosen last:'); await key('Control+z');
  });
  await check('a drag makes as many cells as fit', async () => { await key('b'); await drag(at(60, 480), at(60 + 520, 480 + 120)); await key('Escape'); const t = await table(); eq([t.cols.length, t.cells.length], [4, 3]); await key('Escape'); await key('Delete'); eq((await els()).length, 1); });
  await check('cells from a spreadsheet become a table, or fill one', async () => {
    const paste = (text, html) => p.evaluate(([text, html]) => { const d = new DataTransfer(); d.setData('text/plain', text); if (html) d.setData('text/html', html); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, [text, html]);
    await focus(); await key('Escape'); await key('Escape'); await paste('City\tPeople\nPune\t7\nOslo\t1', '<table><tr><td>City</td></tr></table>'); let l = await els(); eq(l.length, 2); eq(l.findLast((e) => e.type === 'table').cells, [['City', 'People'], ['Pune', '7'], ['Oslo', '1']]);
    await sleep(500); await p.mouse.click(...(await cell(2, 1))); await sleep(450); await paste('2\tx\n3\ty', '<table>'); eq((await table()).cells, [['City', 'People', 'Column 3'], ['Pune', '7', ''], ['Oslo', '2', 'x'], ['', '3', 'y']]);
    const copy = (what) => p.evaluate((what) => { const d = new DataTransfer(); document.activeElement.dispatchEvent(new ClipboardEvent(what, { clipboardData: d, bubbles: true, cancelable: true })); return d.getData('text/plain'); }, what);
    eq(await copy('copy'), '2', 'a picked cell alone:'); eq(await copy('cut'), '2'); eq((await table()).cells[2], ['Oslo', '', 'x']); await key('Control+z'); eq((await table()).cells[2], ['Oslo', '2', 'x']);
    await key('Escape'); eq(await copy('copy'), 'City\tPeople\tColumn 3\nPune\t7\t\nOslo\t2\tx\n\t3\ty');
    await key('Delete'); eq((await els()).length, 1);
  });
  await check('from the insert menu, in the document, in exports, in search, and the same after a reload', async () => {
    await key('/'); await p.waitForSelector('.insert'); await type('table'); eq(await p.locator('.insert [aria-selected=true] span').textContent(), 'Table'); await key('Enter'); await p.waitForSelector('.inline.cell'); await type('Zebra'); await key('Escape'); await key('Escape'); eq((await table()).cells[0][0], 'Zebra'); await key('Escape');
    await key('Alt+2'); await p.waitForSelector('.ProseMirror'); await p.locator('.ProseMirror').click(); await type('/zebra'); await p.waitForSelector('.typeahead'); await key('Enter'); await p.waitForSelector('.embed canvas'); await sleep(300); eq(await p.locator('.embed-head a').textContent(), 'Zebra, Column 2, Column 3');
    await saved(p); ok((await app.api('GET', '/search?q=zebra')).some((h) => h.id === id), 'found by its words'); const before = JSON.stringify(await els()); await p.reload(); await p.waitForSelector('.stage'); await sleep(600); eq(JSON.stringify(await els()), before);
    const out = {}; for (const k of ['Markdown', 'SVG']) { await key('Control+Shift+E'); await p.locator('dialog[open]').getByText(k === 'SVG' ? 'Whole canvas' : 'Document', { exact: true }).click(); await p.getByText(k, { exact: true }).click(); const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export', exact: true }).last().click()]); const c = []; for await (const b of await dl.createReadStream()) c.push(b); out[k] = Buffer.concat(c).toString(); }
    ok(/\|\s*Zebra\s*\|\s*Column 2\s*\|/.test(out.Markdown), out.Markdown); ok(out.SVG.includes('Zebra') && out.SVG.includes('Patrick Hand') && !out.SVG.includes('NaN'), 'svg');
  });
  await check('new shapes, texts and icons are written by hand, and every page starts that way', async () => {
    await key('Alt+3'); await focus(); await key('Control+a'); await key('Delete'); await key('r'); await drag(at(100, 100), at(260, 200)); await key('Escape'); await key('t'); await p.mouse.click(...at(400, 150)); await p.waitForSelector('.inline'); await type('Hello'); await key('Escape'); await key('/'); await p.waitForSelector('.insert'); await type('ai agent'); await key('Enter'); await sleep(100);
    eq((await els()).map((e) => e.face), ['hand', 'hand', 'hand']); await p.getByRole('button', { name: 'Typeface', exact: true }).click(); await p.getByRole('menuitem', { name: 'Sans', exact: true }).click(); eq((await els()).at(-1).face, 'sans');
    await p.reload(); await p.waitForSelector('.stage'); await sleep(400); eq((await els()).map((e) => e.face), ['hand', 'hand', 'sans'], 'what was chosen stays:'); await focus(); await key('r'); await drag(at(100, 300), at(260, 400)); eq((await els()).at(-1).face, 'hand');
  });
}, { web });
