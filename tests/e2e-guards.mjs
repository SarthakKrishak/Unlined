// Damaged, foreign and half-finished things: they may fail themselves, but must not take anything else with them.
import { eq, idOf, ok, saved, sleep, suite, textOf } from './harness.mjs';
export default (web) => suite('Guards', async ({ app, open, check }) => {
  const p = await open(), page = async (canvas = [], doc = []) => (await app.api('POST', '/pages', { title: `Page ${Math.random().toString(36).slice(2, 7)}`, folder: '', doc, canvas })).id;
  const show = async (id, hash = '') => { await p.evaluate((h) => { location.hash = h; }, `#/p/${id}${hash}`); await p.waitForFunction((i) => window.unlined.page()?.session.id === i, id); await p.waitForSelector('.stage'); await p.keyboard.press('Alt+3'); await sleep(250); await p.locator('.stage').focus(); };
  const shape = (id, o = {}) => ({ id, type: 'shape', shape: 'rectangle', x: 0, y: 0, w: 200, h: 120, z: 1, color: 'red', fill: 'solid', sw: 1.5, dash: 'solid', ...o });
  const els = async (id) => { await saved(p); return (await app.api('GET', `/pages/${id}`)).canvas; };
  const paste = (own, plain = '') => p.evaluate(([own, plain]) => { const d = new DataTransfer(); d.setData('application/x-unlined', own); if (plain) d.setData('text/plain', plain); (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, [own, plain]);

  await check('an address that is not well formed opens the page list', async () => {
    await p.evaluate(() => { location.hash = '#/f/%E0%A4%A'; }); await sleep(300); ok(await p.locator('.sidebar, aside').first().isVisible(), 'the app is still there');
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.home');
  });
  await check('a damaged item on the canvas does not hide the others', async () => {
    const id = await page([{ id: 'bad', type: 'draw', x: 300, y: 0, w: 200, h: 100, z: 2, color: 'blue', sw: 3, pts: null }, shape('good')]); await show(id); await sleep(500);
    const drawn = await p.evaluate(() => { const c = document.querySelectorAll('.stage canvas'), e = window.unlined.page().engine, [x, y] = e.toScreen(30, 30); return [...c].some((c) => { const k = c.width / e.size().w, d = c.getContext('2d').getImageData(x * k, y * k, 1, 1).data; return d[3] > 200 && d[0] > d[2] + 40; }); });
    ok(drawn, 'the red box is on the screen');
    await p.mouse.click(...(await p.evaluate(() => { const e = window.unlined.page().engine, r = document.querySelector('.stage').getBoundingClientRect(), [x, y] = e.toScreen(400, 50); return [r.x + x, r.y + y]; }))); await p.keyboard.press('Delete'); eq((await els(id)).map((e) => e.id), ['good'], 'the damaged one can be deleted:');
  });
  await check('text that only claims to be from a canvas is pasted as text', async () => { const id = await page(); await show(id); await paste('{"els":[{', 'just words'); await sleep(200); const l = await els(id); eq(l.map((e) => [e.type, e.text]), [['text', 'just words']]); });
  await check('of foreign items only the harmless parts are pasted', async () => {
    const id = await page(); await show(id);
    await paste(JSON.stringify({ page: 'x', els: [shape('a', { color: '"><script>', link: 'javascript:alert(1)' }), { id: 'b', type: 'image', src: 'javascript:alert(1)', x: 0, y: 0, w: 9, h: 9, z: 1 }, { id: 'c', type: 'surprise', x: 0, y: 0, w: 9, h: 9, z: 1 }, null, 7] })); await sleep(200);
    const l = await els(id); eq(l.map((e) => e.type), ['shape']); ok(!JSON.stringify(l).includes('script'), 'no code came along');
  });
  await check('your own items come back whole after cutting them, however long', async () => {
    const long = 'word '.repeat(9000), id = await page([shape('a', { text: 'x', link: '#/p/another' }), { id: 't', type: 'text', x: 0, y: 300, w: 100, h: 20, z: 2, text: long, face: 'sans', fs: 16 }, { id: 'i', type: 'image', src: '/assets/0123456789abcdef01234567.png', x: 400, y: 0, w: 90, h: 90, z: 3 }]);
    await show(id); await p.keyboard.press('Control+a'); await p.keyboard.press('Control+x'); await sleep(150); eq((await els(id)).length, 0); await p.keyboard.press('Control+v'); await sleep(300);
    const l = (await els(id)).sort((a, b) => a.z - b.z); eq(l.map((e) => e.type), ['shape', 'text', 'image']); eq(l[1].text.length, long.length); eq(l[0].link, '#/p/another'); eq(l[2].src, '/assets/0123456789abcdef01234567.png');
  });
  await check('letting go of Space in another window does not leave the hand on', async () => {
    const id = await page([shape('a')]); await show(id); const b = await p.locator('.stage').boundingBox(); await p.mouse.move(b.x + 30, b.y + 30); await p.keyboard.down('Space'); await p.evaluate(() => window.dispatchEvent(new Event('blur')));
    const view = () => p.evaluate(() => ({ ...window.unlined.page().engine.view })), v = await view(); await p.mouse.down(); await p.mouse.move(b.x + 130, b.y + 90, { steps: 4 }); await p.mouse.up(); eq(await view(), v, 'the view stayed:'); await p.keyboard.up('Space');
  });
  await check('icons for AI and system design: found by typing, inserted, drawn, exported and still there after a reload', async () => {
    const id = await page(); await show(id);
    for (const [q, name] of [['agent', 'ai-agent'], ['load balancer', 'load-balancer'], ['vector db', 'vector-database'], ['openai', 'openai'], ['mcp server', 'mcp-server']]) {
      await p.locator('.stage').focus(); await p.keyboard.press('/'); await p.waitForSelector('.insert'); await p.keyboard.type(q); await p.waitForFunction(() => !!document.querySelector('.insert [aria-selected=true]')); await sleep(name === 'openai' ? 500 : 120); await p.keyboard.press('Enter'); await p.waitForSelector('.insert', { state: 'detached' }); await p.keyboard.press('Escape');
      ok((await els(id)).some((e) => e.type === 'icon' && e.icon === name), `${q} puts in ${name}`);
    }
    const l = await els(id); eq(l.find((e) => e.icon === 'ai-agent').label, 'AI agent'); eq(l.length, 5); await p.reload(); await p.waitForSelector('.stage'); await sleep(700);
    const coloured = await p.evaluate(() => { const e = window.unlined.page().engine, a = [...e.scene.els.values()].find((x) => x.icon === 'ai-agent'), [x, y] = e.toScreen(a.x + 14, a.y + 6); return [...document.querySelectorAll('.stage canvas')].some((c) => { const k = c.width / e.size().w, d = c.getContext('2d').getImageData(x * k, y * k, 1, 1).data; return d[3] > 200 && d[2] > d[0] + 40; }); });
    ok(coloured, 'the tile is drawn in its colour');
  });
  await check('one unreadable file does not stop the others from being imported', async () => {
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.home'); const before = (await app.api('GET', '/library')).pages.length, good = (t) => ({ name: `${t}.md`, mimeType: 'text/markdown', buffer: Buffer.from(`# ${t}\n\nhello`) });
    await p.locator('input[type=file][multiple]').first().setInputFiles([good('Alpha one'), { name: 'broken.unlined', mimeType: 'application/json', buffer: Buffer.from('{"doc":') }, { name: 'only a canvas.unlined', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ doc: null, canvas: [{ id: 'one', type: 'note', x: 0, y: 0, w: 160, h: 90, z: 1, color: 'yellow', text: 'kept' }] })) }, good('Omega two')]); await sleep(1200);
    const l = (await app.api('GET', '/library')).pages; eq(l.length, before + 3); ok(l.some((x) => x.title === 'Omega two'), 'the file after the broken one');
    eq((await app.api('GET', `/pages/${l.find((x) => x.title === 'only a canvas').id}`)).canvas.map((e) => e.text), ['kept'], 'a file without a document:'); await p.locator('.toast.bad', { hasText: 'broken.unlined' }).waitFor();
  });
  if (!web) await check('the page may only run its own code', async () => { const r = await fetch(`${app.url}/`), c = r.headers.get('content-security-policy') ?? ''; ok(c.includes("script-src 'self'") && c.includes("frame-ancestors 'none'"), c); });
  if (!web) await check('a conflict that takes several tries to settle makes one copy, not one for each try', async () => {
    const id = await page([], [{ type: 'paragraph', content: [{ type: 'text', text: 'start' }] }]), q = await open(`#/p/${id}`); await q.waitForFunction(() => window.unlined.page()); await q.keyboard.press('Alt+1'); await q.waitForSelector('.ProseMirror');
    let block = true, tries = 0; await q.route(`**/api/pages/${id}`, (r) => { if (block) { tries++; return r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not now"}' }); } return r.continue(); });
    const d = await app.api('GET', `/pages/${id}`); await app.api('POST', `/pages/${id}/patch`, { pid: 'theirs', base: d.rev, doc: [{ at: d.doc.length, del: 0, ins: [{ type: 'paragraph', content: [{ type: 'text', text: 'THEIRS' }] }] }] });
    await q.locator('.ProseMirror').click(); await q.keyboard.press('Control+End'); await q.keyboard.type(' MINE'); await sleep(4000); ok(tries > 2, `it was tried ${tries} times`); await q.keyboard.type(' LATER'); block = false; await saved(q); await sleep(500);
    const l = (await app.api('GET', '/library')).pages, title = l.find((x) => x.id === id).title, copies = l.filter((x) => x.title.startsWith(`${title} (my edits)`)); eq(copies.length, 1, 'copies:');
    eq((await app.api('GET', `/pages/${copies[0].id}`)).doc.map(textOf).join('|'), 'start MINE LATER'); ok((await app.api('GET', `/pages/${id}`)).doc.map(textOf).join('|').includes('THEIRS')); await q.close();
  });
}, { web, allowNetwork: true, expected: /could not be drawn|broken\.unlined|SyntaxError/ });
