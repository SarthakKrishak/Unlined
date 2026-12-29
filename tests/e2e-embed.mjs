// The board inside another app, on another site.
import { eq, freePort, ok, sleep, suite } from './harness.mjs';
import { startHost } from './host.mjs';
const until = async (fn, what, ms = 6000) => { const t = Date.now(); let last; while (Date.now() - t < ms) { try { if (await fn()) return; } catch (e) { last = e; } await sleep(40); } throw new Error(`${what} did not happen${last ? ` (${last.message})` : ''}`); };
const plain = (c) => JSON.stringify([[...c.elements].sort((a, b) => (a.id < b.id ? -1 : 1)).map((e) => Object.fromEntries(Object.entries(e).sort())), Object.entries(c.versions).sort(), Object.keys(c.deleted).sort()]);
const rect = (id, o = {}) => ({ id, type: 'shape', shape: 'rectangle', x: 0, y: 0, w: 160, h: 100, z: 1, color: 'blue', fill: 'solid', sw: 1.5, dash: 'solid', ...o });

/** Two halves, which run at the same time. ONLY=words runs just the checks with those words in their name. */
export default (_web, half = 0) => suite(half ? 'embed2' : 'embed', async ({ app, ctx, check: run, browser }) => {
  let n = 0;
  const check = async (what, fn) => { if (n++ % 2 === half && (!process.env.ONLY || new RegExp(process.env.ONLY).test(what))) await run(what, fn); };
  const host = await startHost(await freePort()), pages = [], bad = [];
  host.net.picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64');
  /** A person in a meeting: their own tab of the other app. */
  const person = async (name, o = {}, c = ctx) => {
    const p = await c.newPage(); pages.push(p); p.setDefaultTimeout(6000);
    p.on('pageerror', (e) => bad.push(`${name}: ${e.stack?.slice(0, 400)}`)); p.on('console', (m) => { if (m.type() === 'error' && !/WebSocket connection/.test(m.text())) bad.push(`${name}: ${m.text().slice(0, 300)}`); });
    if (o.late) await p.route(/\/build\/sequence-/, async (r) => { await sleep(o.late); await r.continue(); }); // diagrams are drawn late, as on a slow computer
    await p.goto(`${host.url}/${o.query ?? ''}`);
    await p.evaluate(async ([site, name, room, opts]) => {
      const U = window.U = await import(`${site}/sdk/v1/unlined-sdk.js`);
      window.saves = []; window.errors = []; window.site = site;
      window.dial = () => { const s = new WebSocket(`${location.origin.replace('http', 'ws')}/${room}`); window.sock = s; return U.webSocketChannel(s); };
      window.board = await U.createBoard({ container: '#a', server: site, user: { id: `id-${name}`, name }, ...(room ? { channel: window.dial() } : {}), save: (c) => { window.saves.push(c); }, onError: (e) => window.errors.push(e.message), ...opts });
    }, [app.url, name, o.room ?? '', o.board ?? {}]);
    p.frame_ = p.frames().find((f) => f.url().includes('/embed/'));
    p.get = () => p.evaluate(() => window.board.getContent());
    p.tool = (n) => p.frame_.getByRole('button', { name: n }).click();
    p.drag = async (x0, y0, x1, y1, up = true) => { await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 3 }); await p.mouse.move(x1, y1, { steps: 3 }); if (up) await p.mouse.up(); };
    return p;
  };
  const same = (list, what = 'the boards becoming the same') => until(async () => new Set((await Promise.all(list.map((p) => p.get()))).map(plain)).size === 1, what);
  const done = async (...l) => { for (const p of l) await p.close(); };
  /** How many pixels of the board have a colour like this one. */
  const paint = (p, [r, g, b]) => p.frame_.evaluate(([r, g, b]) => { let n = 0; for (const c of document.querySelectorAll('.stage > canvas')) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - r) + Math.abs(d[i + 1] - g) + Math.abs(d[i + 2] - b) < 40) n++; } return n; }, [r, g, b]);

  await check('works on another site, and hands over what is drawn', async () => {
    const p = await person('Asha');
    await p.tool('Rectangle (R)'); await p.drag(200, 200, 400, 320); await p.tool('Pen (P)'); await p.drag(500, 300, 700, 400);
    await until(async () => (await p.get()).elements.length === 2, 'two items');
    eq((await p.get()).elements.map((e) => e.type), ['shape', 'draw']);
    await until(() => p.evaluate(() => window.saves.length > 0 && window.saves.at(-1).elements.length === 2), 'saving');
    ok(await p.evaluate(() => window.saves.length <= 2), 'saved too often');
    eq(await p.evaluate(() => window.errors), []);
    await done(p);
  });
  await check('three people see each other draw, and somebody who comes late sees it all', async () => {
    const l = await Promise.all(['Asha', 'Ben', 'Chen'].map((n) => person(n, { room: 'r1' })));
    await until(async () => (await Promise.all(l.map((p) => p.evaluate(() => window.board.people().map((x) => x.name).sort().join())))).every((s) => s === 'Asha,Ben,Chen'), 'everybody being listed');
    await Promise.all(l.map(async (p, i) => { await p.tool('Rectangle (R)'); await p.drag(100 + i * 300, 150, 300 + i * 300, 300); }));
    await until(async () => (await l[0].get()).elements.length === 3, 'three items'); await same(l);
    const d = await person('Dee', { room: 'r1' }); await same([...l, d]);
    eq((await d.get()).elements.length, 3); eq(await d.evaluate(() => window.saves.length), 0, 'only those who changed something save');
    await l[1].evaluate(() => window.board.destroy());
    await until(async () => (await l[0].evaluate(() => window.board.people().length)) === 3, 'leaving'); eq(await l[1].evaluate(() => document.querySelectorAll('iframe').length), 0);
    await d.close({ runBeforeUnload: false }); await Promise.all([l[0], l[2]].map((p) => p.evaluate(() => window.board.personLeft('id-Dee')))); eq(await l[2].evaluate(() => window.board.people().map((x) => x.name).sort()), ['Asha', 'Chen']);
    await l[2].evaluate(() => { document.querySelector('#a').remove(); return window.board.destroy(); }); await until(async () => (await l[0].evaluate(() => window.board.people().length)) === 1, 'leaving after the element was removed first', 8000);
    await done(...l);
  });
  await check('strokes, new shapes and moves are seen while they happen', async () => {
    const [a, b] = await Promise.all([person('Asha', { room: 'r2' }), person('Ben', { room: 'r2' })]); await until(() => a.evaluate(() => window.board.people().length === 2), 'meeting');
    await a.evaluate(() => window.board.setContent({ elements: [{ id: 'box', type: 'shape', shape: 'rectangle', x: 0, y: 0, w: 160, h: 100, z: 1, color: '#ff0000', fill: 'solid', sw: 1, dash: 'solid' }, { id: 'to', type: 'text', x: 400, y: 0, w: 10, h: 10, z: 2, text: 'Hello' }, { id: 'l', type: 'line', x: 0, y: 0, w: 1, h: 1, z: 3, a: [160, 50], b: [400, 10], from: { id: 'box', fx: 0.5, fy: 0.5 }, to: { id: 'to', fx: 0.5, fy: 0.5 }, route: 'straight', h1: 'none', h2: 'arrow', color: '#00ff00', sw: 3, dash: 'solid' }] }));
    await same([a, b]);
    const red = [255, 0, 0]; await until(async () => (await paint(a, red)) > 5000 && (await paint(b, red)) > 5000, 'the box'); const where = () => b.frame_.evaluate(() => { let x0 = 1e9; for (const c of document.querySelectorAll('.stage > canvas')) { const { width: w, height: h } = c, d = c.getContext('2d').getImageData(0, 0, w, h).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] < 20 && d[i + 2] < 20 && d[i + 3] > 200) x0 = Math.min(x0, (i / 4) % w); } return x0; });
    const x0 = await where(), at = await a.frame_.evaluate(() => { const c = document.querySelectorAll('.stage > canvas'); for (const k of c) { const { width: w, height: h } = k, d = k.getContext('2d').getImageData(0, 0, w, h).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] < 20 && d[i + 2] < 20 && d[i + 3] > 200) return [((i / 4) % w) / devicePixelRatio, Math.floor(i / 4 / w) / devicePixelRatio]; } });
    await a.drag(at[0] + 30, at[1] + 30, at[0] + 30, at[1] + 230, false); await sleep(60); await a.mouse.move(at[0] + 130, at[1] + 230, { steps: 4 });
    await until(async () => Math.abs((await where()) - (x0 + 100)) < 8, 'the move being seen'); eq((await b.get()).elements.find((e) => e.id === 'box').x, 0, 'not moved yet');
    const n = await paint(b, red); ok(n < 160 * 100 * 1.2, `the box is only in one place (${n})`);
    await a.mouse.up(); await until(async () => Math.abs((await b.get()).elements.find((e) => e.id === 'box').x - 100) < 8, 'the move'); await same([a, b]); await until(async () => Math.abs((await where()) - (x0 + 100)) < 8, 'the box staying there');
    const line = (await b.get()).elements.find((e) => e.id === 'l'); ok(line.a[1] > 100, 'the connector followed');
    await a.evaluate(() => window.board.clear()); await same([a, b]);
    await a.tool('Pen (P)'); await a.drag(300, 500, 600, 560, false);
    await until(async () => (await b.frame_.evaluate(() => { const c = document.querySelectorAll('.stage > canvas'); let n = 0; for (const k of c) { const d = k.getContext('2d').getImageData(0, 0, k.width, k.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++; } return n; })) > 600, 'the stroke being seen'); eq((await b.get()).elements.length, 0);
    await a.mouse.up(); await until(async () => (await b.get()).elements.length === 1, 'the stroke'); await same([a, b]);
    await done(a, b);
  });
  await check('work goes on without a connection, and is put together when it returns', async () => {
    const [a, b] = await Promise.all([person('Asha', { room: 'r3' }), person('Ben', { room: 'r3' })]); await until(() => a.evaluate(() => window.board.people().length === 2), 'meeting');
    await a.tool('Rectangle (R)'); await a.drag(100, 200, 200, 300); await until(async () => (await b.get()).elements.length === 1, 'one item'); await same([a, b]);
    await b.evaluate(() => new Promise((r) => { window.sock.onclose = r; window.sock.close(); }));
    await a.tool('Circle (C)'); await a.drag(300, 200, 400, 300); await b.tool('Diamond (D)'); await b.drag(500, 200, 600, 300); await sleep(300);
    eq((await a.get()).elements.length, 2); eq((await b.get()).elements.length, 2);
    await b.evaluate(() => window.board.connect(window.dial())); await same([a, b]); eq((await a.get()).elements.length, 3);
    host.net.drop = (t) => t.includes('"change"'); await a.tool('Sticky note (N)'); await a.drag(700, 200, 850, 350); await a.keyboard.type('Lost?'); await sleep(200); host.net.drop = () => false;
    ok((await b.get()).elements.length === 3); await b.evaluate(() => window.board.sync()); await same([a, b]); eq((await b.get()).elements.at(-1).text, 'Lost?');
    await done(a, b);
  });
  await check('people who may only watch can look and follow, but change nothing', async () => {
    const [a, v] = await Promise.all([person('Asha', { room: 'r4' }), person('Vic', { room: 'r4', board: { readOnly: true } })]); await until(() => a.evaluate(() => window.board.people().length === 2), 'meeting');
    await a.tool('Rectangle (R)'); await a.drag(500, 200, 700, 300); await until(async () => (await v.get()).elements.length === 1, 'the item'); await same([a, v]);
    eq(await v.frame_.locator('.dock').count(), 0); await v.mouse.click(600, 250); await v.keyboard.press('Delete'); await v.keyboard.press('r'); await v.drag(200, 200, 400, 300); await sleep(200); eq((await v.get()).elements.length, 1);
    await v.evaluate(() => window.board.follow('id-Asha')); await v.frame_.getByText('Following Asha').waitFor();
    await a.mouse.move(700, 400); await a.mouse.wheel(0, 900); await a.mouse.wheel(300, 0); await sleep(600);
    const place = (p) => p.frame_.evaluate(() => { const s = document.querySelector('.stage').style; return [s.getPropertyValue('--gx'), s.getPropertyValue('--gy'), s.getPropertyValue('--grid')].map((x) => Math.round(parseFloat(x))); }); eq(await place(v), await place(a), 'the same view');
    await v.mouse.move(700, 400); await v.mouse.wheel(0, 100); await v.frame_.getByText('Following Asha').waitFor({ state: 'detached' });
    await v.evaluate(() => window.board.setReadOnly(false)); await v.tool('Circle (C)'); await v.drag(200, 500, 300, 600); await until(async () => (await v.get()).elements.length === 2, 'drawing'); await same([a, v]); eq((await a.get()).elements.length, 2);
    await a.frame_.getByRole('button', { name: 'Follow Vic' }).click(); await a.frame_.getByText('Following Vic').waitFor(); await v.frame_.getByRole('button', { name: 'Follow Asha' }).click(); await sleep(1500); const z = await place(a); await sleep(500); eq(await place(a), z, 'two who follow each other stand still');
    await done(a, v);
  });
  await check('undo takes back your own work, not that of others', async () => {
    const [a, b] = await Promise.all([person('Asha', { room: 'r5' }), person('Ben', { room: 'r5' })]); await until(() => a.evaluate(() => window.board.people().length === 2), 'meeting');
    await a.tool('Rectangle (R)'); await a.drag(100, 200, 300, 300); await until(async () => (await b.get()).elements.length === 1, 'one item'); await same([a, b]); await b.tool('Circle (C)'); await b.drag(500, 200, 700, 300); await until(async () => (await a.get()).elements.length === 2, 'two items'); await same([a, b]);
    await a.evaluate(() => window.board.undo()); await same([a, b]); eq((await b.get()).elements.map((e) => e.shape), ['ellipse']); await a.evaluate(() => window.board.undo()); eq((await a.get()).elements.length, 1);
    await a.evaluate(() => window.board.redo()); await same([a, b]); eq((await b.get()).elements.length, 2); await done(a, b);
  });
  await check('diagrams, text and icons arrive looking the same', async () => {
    const [a, b] = await Promise.all([person('Asha', { room: 'r6' }), person('Ben', { room: 'r6' })]); await until(() => a.evaluate(() => window.board.people().length === 2), 'meeting');
    await until(async () => { await a.mouse.click(700, 200); return a.frame_.evaluate(() => document.activeElement.className === 'stage'); }, 'focus'); await a.keyboard.press('/'); await a.keyboard.type('flow'); await a.keyboard.press('Enter');
    await a.frame_.locator('.cm-content').waitFor(); await until(async () => (await b.get()).elements[0]?.type === 'diagram', 'the diagram'); await a.frame_.locator('.cm-content').click(); await a.keyboard.press('Control+A'); await a.keyboard.type('Buyer [icon: user] > Shop > Bank'); await sleep(700); await same([a, b]);
    const d = (await b.get()).elements[0]; eq(d.code, 'Buyer [icon: user] > Shop > Bank'); ok(d.w > 100 && d.h > 40);
    await sleep(6000); eq((await a.get()).versions, (await b.get()).versions); const v = (await a.get()).versions; await sleep(1500); eq((await a.get()).versions, v, 'nobody keeps correcting the other');
    await done(a, b);
  });
  await check('formulas are written on a board, and drawn for everybody', async () => {
    const byHand = { elements: [{ id: 'f', type: 'text', tex: true, text: '\\frac{a}{b}', x: 40, y: 300, w: 1, h: 1, z: 1, fs: 24, face: 'sans', auto: true }] }, [a, b] = await Promise.all([person('Asha', { room: 'r6m', board: { content: byHand } }), person('Ben', { room: 'r6m', board: { content: byHand } })]), of = async (p) => (await p.get()).elements;
    for (const p of [a, b]) await until(async () => (await of(p))[0].h > 40, 'its size'); await until(() => a.evaluate(() => window.board.people().length === 2), 'meeting'); eq((await a.get()).versions.f ?? null, null, 'a size is no change');
    await until(async () => { await a.mouse.click(700, 200); return a.frame_.evaluate(() => document.activeElement.className === 'stage'); }, 'focus'); await a.keyboard.press('m'); await a.mouse.click(640, 260); await a.frame_.locator('.mathbox textarea').waitFor(); await a.keyboard.type('sqrt(x^2+y^2)'); await sleep(500); await a.keyboard.press('Enter');
    await until(async () => (await of(b)).some((e) => e.tex && e.text === '\\sqrt{x^2+y^2}' && e.w > 50), 'the formula'); await same([a, b]); await sleep(1500); await same([a, b]); const v = (await a.get()).versions; await sleep(1500); eq((await a.get()).versions, v, 'nobody keeps correcting the other');
    ok(/<path/.test(await b.evaluate(async () => (await window.board.exportImage({ type: 'svg' })).text())), 'in a picture'); await done(a, b);
  });
  await check('pictures travel with the board, or go to the app if it wants them', async () => {
    const [a, b] = await Promise.all([person('Asha', { room: 'r7' }), person('Ben', { room: 'r7' })]); await until(() => a.evaluate(() => window.board.people().length === 2), 'meeting');
    const drop = (p, w, h) => p.frame_.evaluate(async ([w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); const g = x.createImageData(w, h); for (let i = 0; i < g.data.length; i += 65536) crypto.getRandomValues(g.data.subarray(i, i + 65536)); for (let i = 3; i < g.data.length; i += 4) g.data[i] = 255; x.putImageData(g, 0, 0); x.fillStyle = '#f0f'; x.fillRect(0, 0, w, h / 2); const f = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'photo.png', { type: 'image/png' }), dt = new DataTransfer(); dt.items.add(f); document.querySelector('.stage').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 500, clientY: 400 })); return f.size; }, [w, h]);
    const size = await drop(a, 2400, 1800); ok(size > 2e6, 'a big picture'); await until(async () => (await b.get()).elements.length === 1, 'the picture'); await same([a, b]);
    const pic = (await b.get()).elements[0]; ok(pic.src.startsWith('data:image/webp') && pic.src.length < 2.5e6 && pic.w === 640, `${pic.src.slice(0, 20)} ${pic.src.length} ${pic.w}`); ok(host.net.longest <= 14_000, `a message had ${host.net.longest} bytes`);
    await until(async () => (await paint(b, [255, 0, 255])) > 50_000, 'the picture being drawn'); await done(a, b);
    const c = await person('Cy'); await c.evaluate(async () => { await window.board.destroy(); window.board = await window.U.createBoard({ container: '#a', server: window.site, uploadImage: async (f) => { window.got = [f.name, f.type, f.size > 1000]; return window.answer; }, onError: (e) => window.errors.push(e.message) }); }); c.frame_ = c.frames().find((f) => f.url().includes('/embed/'));
    await c.evaluate(() => { window.answer = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; }); await drop(c, 300, 200); await until(async () => (await c.get()).elements.length === 1, 'the picture from the app'); eq(await c.evaluate(() => window.got), ['photo.png', 'image/png', true]);
    await c.evaluate(() => { window.answer = 'ftp://x/y.png'; }); await drop(c, 300, 200); await until(() => c.evaluate(() => window.errors.length === 1), 'being told'); eq((await c.get()).elements.length, 1); await done(c);
  });
  await check('exports a picture and a file that Unlined can open', async () => {
    const p = await person('Asha'); eq(await p.evaluate(() => window.board.exportImage().catch((e) => e.message)), 'There is nothing on the canvas to export');
    await p.evaluate((h) => window.board.setContent({ elements: [{ id: 'r', type: 'shape', shape: 'rectangle', x: 0, y: 0, w: 200, h: 100, z: 1, color: '#ff0000', fill: 'solid', sw: 1, dash: 'solid', text: 'Hi' }, { id: 'i', type: 'image', src: `${h}/pic.png`, x: 300, y: 0, w: 100, h: 100, z: 2 }] }), host.url.replace('http:', 'http:'));
    eq((await p.get()).elements.map((e) => e.id), ['r'], 'pictures must come over https');
    const png = await p.evaluate(async () => { const b = await window.board.exportImage({ scale: 1 }), i = await createImageBitmap(b), c = new OffscreenCanvas(i.width, i.height), x = c.getContext('2d'); x.drawImage(i, 0, 0); return [b.type, i.width, i.height, [...x.getImageData(30, 30, 1, 1).data], [...x.getImageData(2, 2, 1, 1).data]]; });
    eq([png[0], png[3], png[4]], ['image/png', [255, 0, 0, 255], [10, 10, 10, 255]]); ok(png[1] > 200 && png[1] < 260);
    const svg = await p.evaluate(async () => (await window.board.exportImage({ type: 'svg', theme: 'light', background: false })).text()); ok(svg.startsWith('<svg') && svg.includes('Hi'));
    const file = JSON.parse(await p.evaluate(async () => (await window.board.exportFile('Kick-off')).text())); eq([file.format, file.meta.title, file.canvas.length], ['unlined/1', 'Kick-off', 1]);
    const m = await ctx.newPage(); await m.goto(`${app.url}/`); await m.waitForSelector('.home'); const [ch] = await Promise.all([m.waitForEvent('filechooser'), m.getByRole('button', { name: /Import/ }).first().click()]); await ch.setFiles({ name: 'Kick-off.unlined', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) }); await m.locator('.pname', { hasText: 'Kick-off' }).waitFor();
    await done(p, m);
  });
  await check('saved content comes back, is put together, and can be replaced', async () => {
    const p = await person('Asha'); await p.tool('Rectangle (R)'); await p.drag(200, 200, 400, 320); await until(() => p.evaluate(() => window.saves.length === 1), 'saving'); const kept = await p.evaluate(() => JSON.stringify(window.saves[0]));
    const q = await person('Ben', { board: { content: kept } }); eq(plain(await q.get()), plain(JSON.parse(kept))); await until(async () => (await q.frame_.evaluate(() => { const c = document.querySelectorAll('.stage > canvas')[1] ?? document.querySelector('.stage > canvas'); return [...document.querySelectorAll('.stage > canvas')].some((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 200)); })), 'being drawn');
    await q.evaluate((e) => window.board.addContent({ elements: [e], versions: {}, deleted: {} }), rect('extra')); eq((await q.get()).elements.length, 2); await q.evaluate((e) => window.board.setContent({ elements: [e] }), rect('only', { text: 'x' })); eq((await q.get()).elements.map((e) => e.id), ['only']); eq(Object.keys((await q.get()).deleted).length, 2);
    const both = await q.evaluate((k) => window.U.mergeContent(k, window.board.getContent()), kept); eq(both.elements.map((e) => e.id), ['only']);
    await p.evaluate(() => { document.body.append(document.querySelector('#a')); }); await until(async () => { const f = p.frames().find((x) => x.url().includes('/embed/')); return f && (await f.locator('.dock').count()) === 1 && (await p.get()).elements.length === 1 && (await p.evaluate(() => window.board.zoomToFit().then(() => true))); }, 'the board returning after its place in the page changed');
    eq(plain(await p.get()), plain(JSON.parse(kept))); await p.evaluate(async () => { let n = 0; const b = await window.U.createBoard({ container: '#b', server: window.site, save: async (c) => { if (n++ < 1) throw new Error('offline'); window.second = c; }, onError: (e) => { window.fail = e.message; } }); await b.setContent({ elements: [{ id: 'q', type: 'note', x: 0, y: 0, w: 100, h: 100, z: 1, color: 'yellow', text: 'n' }] }); });
    await until(() => p.evaluate(() => window.second?.elements.length === 1 && /offline/.test(window.fail)), 'a failed save being tried again'); await done(p, q);
  });
  await check('takes the look the app asks for, also in a narrow panel', async () => {
    const p = await person('Asha', { board: { theme: 'light', look: 'sand' } }); const bg = () => p.frame_.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.look, getComputedStyle(document.querySelector('.stage')).backgroundColor]); eq(await bg(), ['light', 'sand', 'rgb(253, 250, 243)']);
    await p.evaluate(() => window.board.setTheme('dark', 'black')); await until(async () => (await bg())[2] === 'rgb(10, 10, 10)', 'the change'); await p.setViewportSize({ width: 340, height: 560 }); await sleep(200);
    const out = await p.frame_.evaluate(() => [...document.querySelectorAll('.dock, .zoom')].map((e) => e.getBoundingClientRect()).filter((r) => r.left < 0 || r.right > innerWidth).length); eq(out, 0, 'tools outside of the panel'); await done(p);
  });
  await check('leaves the visitor’s own Unlined pages, settings and storage alone', async () => {
    const m = await ctx.newPage(); await m.goto(`${app.url}/`); await m.waitForSelector('.home'); await m.evaluate(() => navigator.serviceWorker.ready); const look = () => m.evaluate(async () => [JSON.stringify(Object.entries(localStorage).sort()), (await indexedDB.databases()).map((d) => d.name).sort().join(), await new Promise((r) => { const q = indexedDB.open('unlined'); q.onsuccess = () => { const d = q.result; if (!d.objectStoreNames.contains('layouts')) { d.close(); return r(0); } const n = d.transaction('layouts').objectStore('layouts').count(); n.onsuccess = () => { r(n.result); d.close(); }; }; })]), was = await look();
    // The same site, where a frame shares its storage with the app itself.
    await m.goto(`${app.url}/theme.js`); const q = await m.evaluate(async (site) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;z-index:999'; document.body.append(d); const U = await import(`${site}/sdk/v1/unlined-sdk.js`); const b = await U.createBoard({ container: d, server: site, theme: 'light', look: 'rose' }); await b.setContent({ elements: [{ id: 'd', type: 'diagram', kind: 'flow', code: 'One > Two > Three > Four', x: 0, y: 0, w: 10, h: 10, z: 1 }] }); await new Promise((r) => setTimeout(r, 1200)); return b.getContent().elements[0].w; }, app.url); ok(q > 50, 'the diagram was laid out');
    const f = m.frames().find((x) => x.url().includes('/embed/')); await f.getByRole('button', { name: 'Mini map' }).click(); eq(m.workers().filter((w) => /\/worker-/.test(w.url())).length, 0, 'the page store must not start');
    await m.goto(`${app.url}/`); await m.waitForSelector('.home'); eq(await look(), was); await m.close();
  });
  await check('starts where storage is forbidden, and on isolated pages', async () => {
    const c = await browser.newContext({ viewport: { width: 900, height: 600 } }); await c.addInitScript(() => { if (location.pathname.startsWith('/embed')) for (const k of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(window, k, { get() { throw new DOMException('denied', 'SecurityError'); } }); });
    const p = await person('Asha', {}, c); await p.tool('Rectangle (R)'); await p.drag(200, 200, 400, 320); await until(async () => (await p.get()).elements.length === 1, 'drawing'); await p.evaluate(() => window.board.setContent({ elements: [{ id: 'd', type: 'diagram', kind: 'flow', code: 'A > B', x: 0, y: 0, w: 1, h: 1, z: 1 }] })); await until(async () => (await p.get()).elements[0].w > 50, 'a diagram'); await c.close();
    const q = await person('Iso', { query: '?isolated' }); eq(await q.evaluate(() => window.crossOriginIsolated), true); await q.evaluate(() => window.board.setContent({ elements: [{ id: 'd', type: 'diagram', kind: 'flow', code: 'A > B', x: 0, y: 0, w: 1, h: 1, z: 1 }, { id: 'i', type: 'icon', icon: 'aws-ec2', x: 200, y: 0, w: 70, h: 90, z: 2 }] })); await until(async () => (await q.get()).elements[0].w > 50, 'a diagram on an isolated page'); await done(q);
  });
  await check('works from a plain script tag, over WebRTC, and says what is wrong', async () => {
    const p = await ctx.newPage(); pages.push(p); p.on('pageerror', (e) => bad.push(e.message)); await p.goto(host.url); await p.addScriptTag({ url: `${app.url}/sdk/v1/unlined-sdk.global.js` });
    const r = await p.evaluate(async (site) => {
      const { createBoard, dataChannels } = window.Unlined, x = new RTCPeerConnection(), y = new RTCPeerConnection(); x.onicecandidate = (e) => e.candidate && y.addIceCandidate(e.candidate); y.onicecandidate = (e) => e.candidate && x.addIceCandidate(e.candidate);
      const cx = dataChannels(), cy = dataChannels(); cx.add(x.createDataChannel('whiteboard')); y.ondatachannel = (e) => cy.add(e.channel);
      const [a, b] = await Promise.all([createBoard({ container: '#a', server: site, user: { name: 'A' }, channel: cx }), createBoard({ container: document.querySelector('#b'), server: site, user: { name: 'B' }, channel: cy })]);
      await a.setContent({ elements: Array.from({ length: 1500 }, (_, i) => ({ id: `s${i}`, type: 'shape', shape: 'rectangle', x: (i % 40) * 200, y: Math.floor(i / 40) * 150, w: 160, h: 100, z: i, color: 'blue', fill: 'soft', sw: 1, dash: 'solid', text: `Item ${i}` })) });
      await x.setLocalDescription(); await y.setRemoteDescription(x.localDescription); await y.setLocalDescription(); await x.setRemoteDescription(y.localDescription);
      const t = Date.now(); while (Date.now() - t < 6000 && b.getContent().elements.length < 1500) await new Promise((r) => setTimeout(r, 30));
      const fail = (o) => createBoard({ server: site, ...o }).then(() => 'worked', (e) => e.message);
      return [b.getContent().elements.length, b.people().length, await fail({ container: '#none' }), await fail({ container: '#b', content: { a: 1 } }), await fail({ container: '#b', channel: {} }), (await fail({ container: '#b', server: 'http://127.0.0.1:9', timeout: 400 })).split('. Check')[0], document.querySelectorAll('iframe').length];
    }, app.url);
    eq(r, [1500, 2, 'Unlined: there is no element for the board (container: #none)', 'Unlined: this is not the content of a board', 'Unlined: a channel needs send(text) and subscribe(listener)', 'Unlined: the whiteboard did not load from http://127.0.0.1:9', 2]); await p.close();
  });
  await check('only the board can be put in a frame, never Unlined itself', async () => {
    const h = async (p) => (await fetch(`${app.url}${p}`)).headers.get('content-security-policy') ?? '';
    for (const p of ['/', '/docs/', '/index.html', '/build/', '/theme.js']) if (p !== '/build/') ok((await h(p)).includes("frame-ancestors 'none'"), `${p} can be framed`);
    ok(!(await h('/embed/')).includes('frame-ancestors') && (await h('/embed/')).includes("script-src 'self'")); const m = await fetch(`${app.url}/sdk/v1/unlined-sdk.js`); eq(m.headers.get('access-control-allow-origin'), '*');
    const p = await ctx.newPage(); await p.goto(host.url); await p.evaluate((u) => { const f = document.createElement('iframe'); f.src = u; document.querySelector('#a').append(f); }, `${app.url}/`); await sleep(500); ok(!p.frames().some((f) => f.url().startsWith(app.url)), 'the app opened in a frame');
    await p.evaluate((u) => { document.querySelector('#a').innerHTML = `<iframe src="${u}/embed/#theme=light" style="width:100%;height:100%"></iframe>`; }, app.url); await p.frameLocator('iframe').locator('.dock').waitFor(); await p.close();
  });
  await check('content written by hand gets its sizes, which count as nobody’s change', async () => {
    const byHand = { elements: [{ id: 'd', type: 'diagram', kind: 'sequence', code: 'A > B: hi\nB > A: hello', x: 0, y: 0, w: 1, h: 1, z: 1 }, rect('r', { x: 600, y: 40 }), { id: 'l', type: 'line', x: 0, y: 0, w: 1, h: 1, z: 3, a: [600, 90], b: [1, 1], from: { id: 'r', fx: 0, fy: 0.5 }, to: { id: 'd', fx: 1, fy: 0.5 }, route: 'straight', h1: 'none', h2: 'arrow', color: 'blue', sw: 2, dash: 'solid' }] };
    const [a, b] = await Promise.all([person('Asha', { room: 'r9', board: { content: byHand } }), person('Ben', { room: 'r9', board: { content: byHand } })]), at = (p, id) => p.get().then((c) => c.elements.find((e) => e.id === id));
    for (const p of [a, b]) { await until(async () => (await at(p, 'd')).w > 100, 'the size'); await until(async () => Math.abs((await at(p, 'l')).b[0] - (await at(p, 'd')).w) < 12, 'the connector ending at the edge'); ok(!(await p.get()).versions.d, 'a size is no change'); }
    // Whoever changes it is not overruled by somebody who opens the same content later.
    await a.evaluate(() => window.board.addContent({ elements: [], deleted: {} })); await b.evaluate(() => { const c = window.board.getContent(); c.elements.find((e) => e.id === 'd').x = 300; return window.board.setContent(c); }); await until(async () => (await at(a, 'd')).x === 300, 'the move');
    const c = await person('Chen', { room: 'r9', board: { content: byHand } }); await until(async () => (await at(c, 'd')).x === 300, 'the move for somebody late'); await sleep(1500); for (const p of [a, b, c]) eq((await at(p, 'd')).x, 300, 'where it was moved to:'); await same([a, b, c]); eq(await c.evaluate(() => window.saves.length), 0, 'saves by somebody who only looked:');
    const d = await person('Dana', { late: 1200, board: { content: byHand } }); await until(async () => (await at(d, 'd')).w > 100, 'the size on a slow computer'); await sleep(1300); const v = await d.get(); eq([v.versions.l ?? null, v.versions.d ?? null, await d.evaluate(() => window.saves.length)], [null, null, 0], 'changes by somebody with a slow computer:'); ok(Math.abs(v.elements.find((e) => e.id === 'l').b[0] - v.elements.find((e) => e.id === 'd').w) < 12, 'the connector ends at the edge there too');
  });
  await check('a board that is open during a release goes on working', async () => {
    const p = await person('Asha'); await sleep(5000); app.front.replaced = true; // everything that opens later has been fetched by now
    try {
      const add = (id, kind, code) => p.evaluate(([id, kind, code]) => window.board.addContent({ elements: [{ id, type: 'diagram', kind, code, x: 0, y: 0, w: 1, h: 1, z: 1 }] }), [id, kind, code]), wide = (id) => until(async () => (await p.get()).elements.find((e) => e.id === id)?.w > 50, `laying out ${id}`);
      await add('seq', 'sequence', 'A > B: hi\nB > A: hello'); await wide('seq'); await add('flow', 'flow', 'A > B > C'); await wide('flow'); eq(await p.evaluate(() => window.errors), []);
    } finally { app.front.replaced = false; }
  });
  await check('the guide has a demo that works, and is linked from the settings', async () => {
    const m = await ctx.newPage(); m.setDefaultTimeout(6000); m.on('pageerror', (e) => bad.push(`guide: ${e.message}`)); m.on('console', (x) => { if (x.type() === 'error') bad.push(`guide: ${x.text()}`); });
    await m.goto(`${app.url}/`); await m.waitForSelector('.home'); await m.getByRole('button', { name: /Settings/ }).first().click(); const [g] = await Promise.all([ctx.waitForEvent('page'), m.getByRole('link', { name: 'Read the guide' }).click()]); await g.waitForURL('**/docs/'); await m.close();
    g.setDefaultTimeout(6000); const f = (n) => g.frameLocator(`#${n} iframe`), names = async (n) => (await f(n).getByRole('button', { name: /^Follow/ }).count()); await f('one').locator('.dock').waitFor(); await until(async () => (await names('one')) === 1 && (await names('two')) === 1, 'the two meeting');
    await g.getByRole('button', { name: 'Connected' }).click(); await until(async () => (await names('one')) === 0, 'the connection being cut'); await g.getByRole('button', { name: 'Disconnected' }).click(); await until(async () => (await names('two')) === 1, 'meeting again');
    const [file] = await Promise.all([g.waitForEvent('download'), g.getByRole('button', { name: 'Save as PNG' }).click()]); eq(file.suggestedFilename(), 'whiteboard.png');
    await g.getByRole('tab', { name: 'LiveKit' }).click(); eq(await g.locator('[role=tabpanel]:visible').count(), 1); await g.locator('#t-lk pre').first().hover(); await g.locator('#t-lk .copy').first().click(); ok((await g.evaluate(() => navigator.clipboard.readText())).startsWith("import { RoomEvent } from 'livekit-client';"));
    eq(await g.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].filter((a) => !document.getElementById(a.hash.slice(1))).length), 0, 'dead links'); const tgz = await g.evaluate(() => /unlined\.imaginum\.in(\/sdk\/[\w.-]+\.tgz)/.exec(document.body.textContent)[1]); eq((await fetch(app.url + tgz)).status, 200); await g.close();
  });
  await host.stop();
  if (bad.length) throw new Error(`Errors in the browser:\n${[...new Set(bad)].join('\n')}`);
}, { web: true });
