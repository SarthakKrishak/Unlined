// Colours, sizes, fills, lines and turning, the way somebody does it by hand.
import { readFileSync } from 'node:fs';
import { eq, idOf, ok, saved, sleep, suite } from './harness.mjs';
export default (web) => suite('Drawing', async ({ app, open, check }) => {
  const p = await open();
  await p.keyboard.press('Control+Alt+n'); await p.waitForSelector('.stage'); await p.keyboard.press('Alt+3');
  const id = await idOf(p), els = async () => { await saved(p); return (await app.api('GET', `/pages/${id}`)).canvas; }, last = async () => (await els()).at(-1);
  const box = await p.locator('.stage').boundingBox(), at = (x, y) => [box.x + x, box.y + y];
  const drag = async (a, b, key) => { await p.mouse.move(...at(...a)); if (key) await p.keyboard.down(key); await p.mouse.down(); await p.mouse.move(...at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), { steps: 4 }); await p.mouse.move(...at(...b), { steps: 4 }); await p.mouse.up(); if (key) await p.keyboard.up(key); };
  const bar = p.locator('.propbar'), button = (name) => bar.getByRole('button', { name, exact: true });
  const clear = async () => { await p.locator('.stage').focus(); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); eq((await els()).length, 0); };
  /** Where a point of an item is on the screen, given as parts of its width and height. */
  const spot = (i, fx, fy) => p.evaluate(([i, fx, fy]) => { const { engine } = window.unlined.page(), e = engine.scene.get(i), a = ((e.rot ?? 0) * Math.PI) / 180, x = e.w * (fx - 0.5), y = e.h * (fy - 0.5); return engine.toScreen(e.x + e.w / 2 + x * Math.cos(a) - y * Math.sin(a), e.y + e.h / 2 + x * Math.sin(a) + y * Math.cos(a)); }, [i, fx, fy]);
  /** How many pixels near a point are clearly not paper. */
  const inked = (x, y, r) => p.evaluate(([x, y, r]) => { let n = 0; for (const c of document.querySelectorAll('.stage canvas')) { const k = c.width / c.clientWidth, d = c.getContext('2d').getImageData((x - r) * k, (y - r) * k, 2 * r * k, 2 * r * k).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40 && d[i] + d[i + 1] + d[i + 2] > 300) n++; } return n; }, [x, y, r]);

  await check('shortcuts work right after opening, without a click', async () => { ok(await p.evaluate(() => document.activeElement === document.body || document.activeElement.classList.contains('stage')), 'nothing else has the keyboard'); await p.keyboard.press('r'); eq(await p.evaluate(() => window.unlined.page().engine.tool), 'rectangle'); });
  await check('C draws a circle, and shapes start as a plain outline', async () => {
    await p.keyboard.press('c'); await p.mouse.click(...at(300, 200)); const c = await last(); eq([c.shape, c.fill, c.color, c.w === c.h], ['ellipse', 'none', 'ink', true]);
    await p.keyboard.press('Escape'); await p.keyboard.press('r'); await drag([500, 150], [700, 300]); eq((await last()).fill, 'none'); await p.keyboard.press('Escape'); await sleep(80); eq(await inked(600, 250, 4), 0, 'the inside is empty');
  });
  await check('an outline can be taken by its inside, and what lies in it is taken first', async () => {
    await p.mouse.click(...at(560, 250)); eq(await p.evaluate(() => window.unlined.page().engine.selected().map((e) => e.shape)), ['rectangle']); await p.keyboard.press('Escape');
    await p.keyboard.press('d'); await drag([560, 190], [640, 260]); await p.keyboard.press('Escape'); await p.mouse.click(...at(600, 225)); eq(await p.evaluate(() => window.unlined.page().engine.selected().map((e) => e.shape)), ['diamond']); await clear();
  });
  await check('a line over a rectangle goes exactly where it is drawn', async () => {
    await p.keyboard.press('r'); await drag([300, 150], [600, 350]);
    for (const [a, b] of [[[250, 120], [650, 380]], [[340, 200], [560, 300]], [[300, 250], [450, 150]]]) { await p.keyboard.press('Escape'); await p.keyboard.press('l'); await drag(a, b); const l = await last(), want = await p.evaluate(([a, b]) => [window.unlined.page().engine.toWorld(...a), window.unlined.page().engine.toWorld(...b)], [a, b]); eq([l.a, l.b, l.route, l.from ?? null, l.to ?? null, l.path?.length > 2], [...want, 'straight', null, null, false]); }
    // Neither moving the rectangle nor dragging an end over it makes the line do anything else.
    const before = (await els()).filter((e) => e.type === 'line'); await p.keyboard.press('Escape'); await drag([303, 330], [313, 340]); eq((await els()).filter((e) => e.type === 'line'), before); await p.keyboard.press('Control+z');
    await p.mouse.click(...at(620, 360)); await drag([650, 380], [500, 330]); const l = (await els()).find((e) => e.id === before[0].id); eq([l.to ?? null, l.route], [null, 'straight']); await clear();
  });
  await check('an arrow joins two shapes, and stays free within one', async () => {
    await p.keyboard.press('r'); await drag([300, 150], [500, 300]); await p.keyboard.press('Escape'); await p.keyboard.press('r'); await drag([700, 350], [900, 500]); await p.keyboard.press('Escape');
    await p.keyboard.press('a'); await drag([330, 180], [470, 270]); let l = await last(); eq([l.from ?? null, l.to ?? null, l.route], [null, null, 'straight']); await p.keyboard.press('Control+z');
    await p.keyboard.press('a'); await drag([400, 220], [800, 420]); l = await last(); ok(l.from && l.to, 'attached to both'); eq(l.route, 'elbow'); await clear();
  });
  await check('a pen stroke stays whole where it crosses itself, while drawing and after', async () => {
    const eight = (t) => at(500 + 150 * Math.sin(t * 6.283), 300 + 70 * Math.sin(t * 12.566)); /** Paper in the middle of the crossing, and next to it. */ const gaps = async () => [await inked(500, 300, 3), await inked(500, 240, 3)];
    await p.keyboard.press('p'); await p.evaluate(() => { window.unlined.page().engine.style.penSw = 8; }); await p.mouse.move(...eight(0.1)); await p.mouse.down(); for (let i = 1; i <= 100; i++) await p.mouse.move(...eight(0.1 + i / 100)); await sleep(80); const during = await gaps(); await p.mouse.up(); await sleep(120); const after = await gaps();
    ok(during[0] >= 34 && after[0] >= 34, `the crossing is filled: ${during[0]}, then ${after[0]} of 36`); eq([during[1], after[1]], [0, 0], 'and nothing is painted beside it'); await p.evaluate(() => { window.unlined.page().engine.style.penSw = 3; }); await p.keyboard.press('Escape'); await clear();
  });
  await check('writing shows one frame only', async () => {
    await p.mouse.dblclick(...at(400, 250)); await p.waitForSelector('.inline.text'); await p.keyboard.type('Good morning');
    eq(await p.evaluate(() => { const s = getComputedStyle(document.querySelector('.inline')); return [s.outlineStyle, s.borderTopWidth, s.boxShadow]; }), ['none', '0px', 'none']);
    await p.keyboard.press('Escape'); await clear(); await p.mouse.dblclick(...at(400, 250)); await p.keyboard.press('Escape'); eq((await els()).length, 0, 'empty text leaves nothing');
  });
  await check('colour and size while writing', async () => {
    await p.mouse.dblclick(...at(400, 250)); await p.waitForSelector('.inline'); await p.keyboard.type('Good'); await button('Text colour').click(); await p.getByRole('button', { name: 'red', exact: true }).click(); await p.keyboard.type(' morning');
    await p.keyboard.press('Control+Shift+Period'); await p.keyboard.press('Control+Shift+Period'); await p.keyboard.press('Control+Shift+Comma'); await p.keyboard.type('!');
    eq(await p.evaluate(() => { const s = getComputedStyle(document.querySelector('.inline')); return [s.color, s.fontSize]; }), ['rgb(238, 132, 116)', '24px']); await p.keyboard.press('Escape'); const t = await last(); eq([t.text, t.tc, t.fs], ['Good morning!', 'red', 24]);
  });
  await check('size keys on selected text, and on text in a shape', async () => {
    await p.keyboard.press('Control+Shift+Period'); eq((await last()).fs, 28); await p.keyboard.press('Control+Shift+Comma'); await p.keyboard.press('Control+Shift+Comma'); eq((await last()).fs, 20); await p.keyboard.press('Control+z'); eq((await last()).fs, 24);
    await p.keyboard.press('Escape'); await p.keyboard.press('r'); await drag([600, 200], [800, 300]); await p.keyboard.press('Enter'); await p.waitForSelector('.inline'); await p.keyboard.type('Box'); await button('Text colour').click(); await p.getByRole('button', { name: 'blue', exact: true }).click(); await p.keyboard.type('es'); await p.keyboard.press('Escape'); await p.keyboard.press('Control+Shift+Period');
    const s = await last(); eq([s.text, s.tc, s.color, s.fs], ['Boxes', 'blue', 'ink', 18]); await button('Text colour').click(); await p.getByRole('button', { name: 'white', exact: true }).click(); eq((await last()).tc ?? null, null); await clear();
  });
  await check('text is white on dark and black on light by default', async () => {
    await p.keyboard.press('t'); await p.locator('.dock').getByRole('button', { name: 'Text colour' }).click(); await p.getByRole('button', { name: 'white', exact: true }).click(); await p.mouse.click(...at(400, 250)); await p.waitForSelector('.inline'); await p.keyboard.type('Plain');
    eq(await p.evaluate(() => getComputedStyle(document.querySelector('.inline')).color), 'rgb(255, 255, 255)'); await p.evaluate(() => { document.documentElement.dataset.was = document.documentElement.dataset.theme; }); await p.keyboard.press('Escape');
    const q = await p.context().newPage(); await q.emulateMedia({ colorScheme: 'light' }); await q.goto(`${app.url}/#/p/${id}`); await q.waitForSelector('.stage'); await q.evaluate(() => { const s = JSON.parse(localStorage.getItem('unlined') ?? '{"state":{}}'); window.was = localStorage.getItem('unlined'); s.state.theme = 'light'; localStorage.setItem('unlined', JSON.stringify(s)); }); await q.reload(); await q.waitForSelector('.stage'); await q.locator('.stage').focus(); await q.keyboard.press('r'); await q.mouse.click(...at(400, 420)); await q.keyboard.press('Enter'); await q.waitForSelector('.inline');
    eq(await q.evaluate(() => getComputedStyle(document.querySelector('.inline')).color), 'rgb(10, 10, 10)'); await q.keyboard.press('Escape'); await saved(q); await q.evaluate(() => { const s = JSON.parse(localStorage.getItem('unlined')); s.state.theme = 'dark'; localStorage.setItem('unlined', JSON.stringify(s)); }); await q.close(); await sleep(200); await clear();
  });
  await check('hatched, cross-hatched and dotted fills', async () => {
    for (const [name, fill] of [['Hatched', 'hatch'], ['Cross-hatched', 'cross'], ['Dotted', 'dots'], ['Soft', 'soft'], ['Solid', 'solid'], ['No fill', 'none']]) {
      if (fill === 'hatch') { await p.keyboard.press('r'); await drag([400, 150], [700, 350]); }
      await button('Fill').click(); await p.getByRole('menuitem', { name, exact: true }).click(); eq((await last()).fill, fill); await sleep(60); const n = await inked(550, 250, 30); if (['hatch', 'cross', 'dots', 'solid'].includes(fill)) ok(n > 20, `${fill} is drawn (${n})`); if (fill === 'none') eq(n, 0);
    }
    await clear();
  });
  let turnedId = '';
  await check('turning with the round handle, by hand and in steps', async () => {
    await p.keyboard.press('r'); await drag([500, 250], [700, 350]); const r = await last(); turnedId = r.id; await p.keyboard.press('Enter'); await p.waitForSelector('.inline'); await p.keyboard.type('Turned'); await p.keyboard.press('Escape');
    await drag([600, 223], [720, 300]); eq((await last()).rot, 90, 'a quarter turn'); await p.keyboard.press('Control+z'); eq((await last()).rot ?? null, null, 'undone in one step');
    await drag([600, 223], [660, 235], 'Shift'); const t = await last(); eq(t.rot % 15, 0); ok(t.rot > 0); eq([t.x, t.y, t.w, t.h], [r.x, r.y, r.w, r.h]); await p.keyboard.press('Control+z');
    await p.keyboard.press('Period'); await p.keyboard.press('Period'); eq((await last()).rot, 30); await p.keyboard.press('Shift+Comma'); eq((await last()).rot, 29); await p.keyboard.press('Period'); await p.keyboard.press('Shift+Period'); eq((await last()).rot, 45);
  });
  await check('a turned shape is taken, resized and written in where it is seen', async () => {
    await p.keyboard.press('Escape'); await p.mouse.click(...at(692, 258)); eq(await p.evaluate(() => window.unlined.page().engine.sel.size), 0, 'its old corner is empty');
    const was = await last(), opposite = await spot(turnedId, 0, 0.5), c = await spot(turnedId, 0.8, 0.5); await p.mouse.click(...at(...c)); eq(await p.evaluate(() => window.unlined.page().engine.sel.size), 1);
    const e = await spot(turnedId, 1, 0.5); await drag([e[0] + 2, e[1] + 2], [e[0] + 44, e[1] + 44]); const now = await last(); ok(Math.abs(now.w - was.w - 59) < 6 && Math.abs(now.h - was.h) < 0.01, `${was.w} × ${was.h} became ${now.w} × ${now.h}`); const o = await spot(turnedId, 0, 0.5); ok(Math.hypot(o[0] - opposite[0], o[1] - opposite[1]) < 1, 'the other side stays put');
    await p.mouse.dblclick(...at(...(await spot(turnedId, 0.5, 0.5)))); await p.waitForSelector('.inline'); ok((await p.locator('.inline').evaluate((x) => getComputedStyle(x).transform)).startsWith('matrix(0.707'), 'the field is turned as well'); await p.keyboard.press('End'); await p.keyboard.type(' box'); await p.keyboard.press('Escape'); eq((await last()).text, 'Turned box');
  });
  await check('an arrow ends at the edge of a turned shape', async () => {
    await p.keyboard.press('Escape'); await p.keyboard.press('a'); const m = await spot(turnedId, 0.5, 0.5); await drag([200, m[1]], m); const l = await last(); eq(l.to?.id, turnedId);
    const d = await p.evaluate(([i, b]) => { const e = window.unlined.page().engine.scene.get(i), a = (-(e.rot ?? 0) * Math.PI) / 180, x = b[0] - e.x - e.w / 2, y = b[1] - e.y - e.h / 2, u = Math.abs(x * Math.cos(a) - y * Math.sin(a)) - e.w / 2, v = Math.abs(x * Math.sin(a) + y * Math.cos(a)) - e.h / 2; return Math.max(u, v); }, [turnedId, l.b]); ok(d > -2 && d < 10, `${d} from the edge`);
  });
  await check('several things turn together, lines too', async () => {
    await p.keyboard.press('Escape'); await p.keyboard.press('Control+a'); const a = await els(); await button('Turn').click(); await p.getByRole('menuitem', { name: 'Quarter turn' }).click(); const b = await els(); eq(b.find((e) => e.id === turnedId).rot, 135); await button('Turn').click(); await p.getByRole('menuitem', { name: 'Set straight' }).click(); eq((await els()).find((e) => e.id === turnedId).rot ?? null, null); await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z'); eq((await els()).map((e) => e.rot ?? 0), a.map((e) => e.rot ?? 0));
  });
  await check('turned and hatched things look the same after a reload and in a file', async () => {
    await p.keyboard.press('Escape'); await p.mouse.click(...at(...(await spot(turnedId, 0.8, 0.5)))); await button('Fill').click(); await p.getByRole('menuitem', { name: 'Hatched', exact: true }).click(); const a = await els(); await p.reload(); await p.waitForSelector('.stage'); await sleep(400); eq(await els(), a);
    await p.keyboard.press('Control+Shift+E'); await p.getByText('Whole canvas', { exact: true }).click(); await p.getByText('SVG', { exact: true }).click(); const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export', exact: true }).last().click()]); const s = readFileSync(await dl.path(), 'utf8');
    ok(s.includes('rotate(45') && s.includes('clip-path') && s.includes('Turned box'), 'turned, hatched and with its text'); eq(await p.evaluate((x) => new DOMParser().parseFromString(x, 'image/svg+xml').querySelector('parsererror')?.textContent ?? null, s), null);
  });
}, { web });
