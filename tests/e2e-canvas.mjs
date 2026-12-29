import { eq, idOf, ok, saved, sleep, suite } from './harness.mjs';
export default (web) => suite('Canvas', async ({ app, open, check }) => {
  const p = await open();
  await p.keyboard.press('Control+Alt+n'); await p.waitForSelector('.stage'); await p.keyboard.press('Alt+3');
  const id = await idOf(p), els = async () => { await saved(p); return (await app.api('GET', `/pages/${id}`)).canvas; };
  const box = await p.locator('.stage').boundingBox(), at = (x, y) => [box.x + x, box.y + y];
  const drag = async (a, b, o = {}) => { await p.mouse.move(...at(...a)); if (o.key) await p.keyboard.down(o.key); await p.mouse.down(); await p.mouse.move(...at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), { steps: 4 }); await p.mouse.move(...at(...b), { steps: 4 }); await p.mouse.up(); if (o.key) await p.keyboard.up(o.key); };
  const screen = (e) => p.evaluate(([x, y]) => window.unlined.page().engine.toScreen(x, y), [e.x + e.w / 2, e.y + e.h / 2]);
  const focus = () => p.locator('.stage').focus();
  await focus();

  await check('draw two shapes and join them with an arrow', async () => {
    await p.keyboard.press('r'); await drag([100, 120], [260, 220]); await p.keyboard.press('o'); await drag([480, 300], [640, 400]);
    await p.keyboard.press('a'); await drag([180, 170], [560, 350]);
    const l = await els(); eq(l.map((e) => e.type).sort(), ['line', 'shape', 'shape']); const line = l.find((e) => e.type === 'line'); ok(line.from && line.to, 'both ends attached');
  });
  await check('the arrow follows a moved shape', async () => { const a = (await els()).find((e) => e.type === 'line'); await p.keyboard.press('v'); await drag([560, 350], [660, 420]); const b = (await els()).find((e) => e.type === 'line'); ok(b.b[0] > a.b[0] + 40, 'end moved'); });
  await check('undo and redo', async () => { const a = JSON.stringify(await els()); await p.keyboard.press('Control+z'); ok(JSON.stringify(await els()) !== a); await p.keyboard.press('Control+Shift+z'); eq(JSON.stringify(await els()), a); });
  await check('text inside a shape', async () => { await p.mouse.dblclick(...at(180, 170)); await p.waitForSelector('.inline'); await p.keyboard.type('Order placed'); await p.keyboard.press('Escape'); eq((await els()).find((e) => e.type === 'shape' && e.shape === 'rectangle').text, 'Order placed'); });
  await check('free text, note and pen', async () => {
    await p.mouse.click(...at(900, 80)); await p.keyboard.press('t'); await p.mouse.click(...at(120, 420)); await p.waitForSelector('.inline'); await p.keyboard.type('A caption'); await p.keyboard.press('Escape');
    await p.keyboard.press('n'); await p.mouse.click(...at(900, 200)); await p.waitForSelector('.inline'); await p.keyboard.type('Remember'); await p.keyboard.press('Escape');
    await p.keyboard.press('p'); await drag([200, 560], [420, 600]); await p.keyboard.press('v');
    const l = await els(); ok(l.find((e) => e.type === 'text')?.text === 'A caption'); ok(l.find((e) => e.type === 'note')?.text === 'Remember'); ok(l.find((e) => e.type === 'draw')?.pts.length > 5);
  });
  await check('copy and paste, duplicate, group', async () => {
    const n = (await els()).length; await p.mouse.click(...at(180, 130)); await p.keyboard.press('Control+c'); await p.mouse.move(...at(300, 480)); await p.keyboard.press('Control+v'); await p.keyboard.press('Control+d'); eq((await els()).length, n + 2);
    await p.keyboard.press('Control+a'); await p.keyboard.press('Control+g'); const l = await els(); eq(new Set(l.map((e) => e.group)).size, 1); await p.keyboard.press('Control+z'); await p.keyboard.press('Escape');
  });
  await check('style from the bar', async () => { await p.mouse.click(...at(180, 130)); await p.getByRole('button', { name: 'Colour', exact: true }).click(); await p.getByRole('button', { name: 'violet' }).click(); eq((await els()).find((e) => e.text === 'Order placed').color, 'violet'); });
  await check('a diagram from code, edited, with a mistake shown', async () => {
    await focus(); await p.keyboard.press('/'); await p.keyboard.type('flow'); await p.keyboard.press('Enter'); await p.waitForSelector('.cm-content'); await p.locator('.cm-content').click(); await p.keyboard.press('Control+a'); await p.keyboard.type('Start > Middle: go\nMiddle > End');
    await p.waitForFunction(() => { const e = [...window.unlined.page().engine.scene.els.values()].find((x) => x.type === 'diagram'); return e?.code.includes('Middle > End'); });
    await p.waitForFunction(() => { const e = [...window.unlined.page().engine.scene.els.values()].find((x) => x.type === 'diagram'); return e.h > 250 && e.w < 300; });
    await p.keyboard.type('\nbad [shape: '); await p.waitForSelector('.cm-lintRange', { state: 'attached' }); for (let i = 0; i < 13; i++) await p.keyboard.press('Backspace'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForSelector('.codepanel', { state: 'detached' });
  });
  await check('drag a step inside a diagram and it stays put', async () => {
    const d = (await els()).find((e) => e.type === 'diagram'); await focus(); await p.evaluate((i) => window.unlined.page().engine.goTo(i), d.id); await sleep(500);
    const n = await p.evaluate(async (i) => { const { engine } = window.unlined.page(), e = engine.scene.get(i); for (let y = 10; y < e.h; y += 8) for (let x = 10; x < e.w; x += 8) if (engine.nodeAt(e, e.x + x, e.y + y) === 'Middle') return engine.toScreen(e.x + x + 20, e.y + y + 12); }, d.id); ok(n, 'found the step');
    await p.mouse.click(...at(...n)); await drag(n, [n[0] + 10, n[1] + 120]); const m = (await els()).find((e) => e.type === 'diagram').moved; ok(m?.Middle && m.Middle[1] > 40, JSON.stringify(m));
  });
  await check('figure from the selection, shown in the document', async () => {
    await p.keyboard.press('Shift+1'); await sleep(450); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); const s = await screen((await els()).find((e) => e.text === 'Order placed')); await p.mouse.click(...at(s[0], s[1] - 8)); await p.mouse.click(...at(...s), { button: 'right' }); await p.getByRole('menuitem', { name: 'Put in a figure' }).click(); await sleep(150); if (await p.locator('.inline').count()) { await p.keyboard.press('Control+a'); await p.keyboard.type('Orders'); await p.keyboard.press('Enter'); }
    const f = (await els()).find((e) => e.type === 'figure'); ok(f, 'figure made');
    await p.keyboard.press('Alt+2'); await p.waitForSelector('.ProseMirror'); await p.locator('.ProseMirror').click(); await p.keyboard.type(`/${f.name.toLowerCase().slice(0, 5)}`); await p.waitForSelector('.typeahead'); await p.keyboard.press('Enter'); await p.waitForSelector('.embed canvas'); await sleep(300);
    ok(await p.evaluate(() => { const c = document.querySelector('.embed canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; }), 'embed is drawn');
  });
  await check('export PNG and SVG', async () => {
    const r = [];
    for (const k of ['PNG', 'SVG']) { await p.keyboard.press('Control+Shift+E'); await p.getByText('Whole canvas', { exact: true }).click(); await p.getByText(k, { exact: true }).click(); const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export', exact: true }).last().click()]); const b = (await import('node:fs')).readFileSync(await dl.path()); r.push(b); await p.waitForSelector('dialog[open]', { state: 'detached' }); }
    ok(r[0].subarray(1, 4).toString() === 'PNG' && r[0].length > 8000, 'png'); const s = r[1].toString(); ok(s.startsWith('<svg') && s.includes('Order placed') && s.includes('@font-face'), 'svg'); eq(await p.evaluate((x) => new DOMParser().parseFromString(x, 'image/svg+xml').querySelector('parsererror')?.textContent ?? null, s), null);
  });
  await check('present walks through the figures', async () => { await p.getByRole('button', { name: 'Present' }).click(); await p.waitForSelector('.present'); await sleep(700); ok((await p.locator('.present-bar').textContent()).includes('1 of 1')); await p.keyboard.press('Escape'); await p.waitForSelector('.present', { state: 'detached' }); });
  await check('a reload shows exactly the same canvas', async () => { const a = JSON.stringify(await els()); await p.reload(); await p.waitForSelector('.stage'); await sleep(500); eq(JSON.stringify(await els()), a); });
  await check('eraser and delete', async () => { await focus(); await p.keyboard.press('Escape'); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); eq((await els()).length, 0); await p.keyboard.press('Control+z'); ok((await els()).length > 5); });
}, { web });
