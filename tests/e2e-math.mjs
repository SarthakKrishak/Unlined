// Equations: written, changed, coloured, copied, exported and found again, in documents and on the canvas.
import { readFileSync } from 'node:fs';
import { eq, idOf, ok, saved, sleep, suite } from './harness.mjs';
export default (web) => suite('Equations', async ({ app, open, check }) => {
  const p = await open(), box = p.locator('.mathbox textarea'), writing = () => p.waitForSelector('.mathbox textarea'), closed = () => p.waitForSelector('.mathbox', { state: 'detached' });
  await p.keyboard.press('Control+Alt+n'); await p.waitForSelector('.ProseMirror');
  const id = await idOf(p), page = async () => { await saved(p); return app.api('GET', `/pages/${id}`); }, doc = async () => (await page()).doc, last = async (n = 1) => (await doc()).slice(-n);
  /** The formulas in some blocks, in order. */
  const maths = (v) => (v.type === 'inlineMath' || v.type === 'blockMath' ? [v.attrs.latex] : (Array.isArray(v) ? v : v.content ?? []).flatMap(maths)), kinds = (l) => l.map((b) => b.type);
  const end = async () => { await p.locator('.ProseMirror').focus(); await sleep(260); await p.keyboard.press('Control+End'); }, line = async () => { await end(); await p.keyboard.press('Enter'); };
  /** Every formula has a picture with a size, and none says that something is wrong. */
  const drawn = (n) => p.waitForFunction((n) => { const l = [...document.querySelectorAll('.ProseMirror .math')]; return l.length === n && l.every((m) => m.querySelector('svg')?.getBoundingClientRect().width > 4 && !m.matches('.bad')); }, n).catch(async () => { throw new Error(`not drawn: ${JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('.ProseMirror .math')].map((m) => [m.className, m.querySelector('svg')?.getBoundingClientRect().width ?? m.textContent])))}`); });
  const paste = (kinds) => p.evaluate((kinds) => { const d = new DataTransfer(); for (const k in kinds) d.setData(k, kinds[k]); document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, kinds);

  await check('what is typed before the box is there is not lost', async () => {
    let held = 0; await p.route(/MathBox-/, async (r) => { held++; await sleep(700); await r.continue(); });
    await p.locator('.ProseMirror').click(); await p.keyboard.type('$$'); await p.keyboard.press('Enter'); await p.keyboard.type('a^2+b'); ok(web || (held && !(await box.count())), 'the box was not there yet'); /* on the website it can come from the service worker */ await writing(); await p.keyboard.type('^2=c^2'); eq(await box.inputValue(), 'a^2+b^2=c^2');
    await p.keyboard.press('Enter'); await closed(); await p.keyboard.type('Pythagoras'); const l = await doc(); eq(kinds(l), ['blockMath', 'paragraph']); eq(maths(l), ['a^2+b^2=c^2']); await drawn(1);
  });
  await check('$…$ in a sentence becomes a formula, money does not', async () => {
    await line(); await p.keyboard.type('It costs $5 or $6, and $HOME/$USER is a path. Euler: $e^{i\\pi}+1=0$'); await drawn(2);
    await p.keyboard.type(' holds.'); const [l] = await last(); eq(l.content.map((c) => c.text ?? c.attrs.latex), ['It costs $5 or $6, and $HOME/$USER is a path. Euler: ', 'e^{i\\pi}+1=0', ' holds.']);
    await line(); await p.keyboard.type('$x^2$'); await drawn(3); await p.keyboard.press('Backspace'); eq((await last())[0].content[0].text, '$x^2$', 'Backspace gives the letters back'); for (let i = 0; i < 5; i++) await p.keyboard.press('Backspace');
  });
  await check('people can write without knowing LaTeX', async () => {
    await end(); await p.keyboard.press('Control+Alt+m'); await writing(); await p.keyboard.type('x = (-b +- sqrt(b^2-4ac))/2a >= x^10'); eq(await box.inputValue(), 'x = (-b \\pm \\sqrt{b^2-4ac})/2a \\ge x^{10}'); await box.press('Control+a'); await p.keyboard.press('Delete');
    await p.locator('.mathbox').getByRole('button', { name: 'Fraction', exact: true }).click(); await p.keyboard.type('a+1'); await p.keyboard.press('Tab'); await p.keyboard.type('b'); eq(await box.inputValue(), '\\frac{a+1}{b}');
    await p.keyboard.type('+\\alp'); await p.keyboard.press('Tab'); eq(await box.inputValue(), '\\frac{a+1}{b+\\alpha}'); await p.keyboard.press('Control+z'); eq(await box.inputValue(), '\\frac{a+1}{b+\\alp}'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('Tab'); await p.keyboard.press('Escape'); await closed();
    const [v] = maths(await last(2)); ok(v.startsWith('\\frac{a+1}{b'), v);
  });
  await check('one step back takes a whole equation away, and one forward brings it back', async () => {
    await line(); await p.keyboard.type('Before '); await sleep(600); await p.keyboard.press('Control+Alt+m'); await writing(); for (const w of ['\\sin', ' x', ' + 1']) { await p.keyboard.type(w); await sleep(620); } await p.keyboard.press('Enter'); await closed();
    eq(maths(await last()), ['\\sin x + 1']); await p.keyboard.press('Control+z'); eq((await last())[0].content.map((c) => c.type), ['text']); await p.keyboard.press('Control+y'); eq(maths(await last()), ['\\sin x + 1']);
  });
  await check('a click opens it, what is wrong is said in plain words, and an empty one goes away', async () => {
    const n = await p.locator('.ProseMirror .math').count(), m = p.locator('.ProseMirror .math').last(); await m.click(); await writing(); eq(await box.inputValue(), '\\sin x + 1'); await box.press('Control+End'); await p.keyboard.type(' + \\frac{1}{'); await p.waitForSelector('.mathbox p.bad');
    const say = await p.locator('.mathbox p.bad').textContent(); ok(!/TeX|parse|undefined|macro/i.test(say) && say.length > 10, say); ok(await m.locator('svg').count(), 'the last good picture stays'); await p.keyboard.press('Escape'); await closed(); eq(maths(await last()), ['\\sin x + 1 + \\frac{1}{'], 'what was typed is kept');
    await m.click(); await writing(); await box.press('Control+a'); await p.keyboard.press('Delete'); await p.keyboard.press('Enter'); await closed(); eq(await p.locator('.ProseMirror .math').count(), n - 1); eq((await last())[0].content.map((c) => c.type), ['text']);
  });
  await check('selected words become an equation, which moves to a line of its own and back', async () => {
    await end(); await p.keyboard.type('y=mx+c'); for (let i = 0; i < 6; i++) await p.keyboard.press('Shift+ArrowLeft'); await p.waitForSelector('.bubble'); await p.locator('.bubble').getByRole('button', { name: 'Make it an equation' }).click(); await writing(); eq(await box.inputValue(), 'y=mx+c');
    await p.getByRole('button', { name: 'Own line' }).click(); eq(kinds(await last(2)), ['paragraph', 'blockMath']); await p.getByRole('button', { name: 'In the text' }).click(); eq(kinds(await last(2)).at(-1), 'paragraph'); await p.keyboard.press('Enter'); await closed(); eq(maths(await last()), ['y=mx+c']);
  });
  await check('slash menu, in a list as well', async () => {
    await line(); await p.keyboard.type('- one '); await p.keyboard.type('/equation in'); await p.waitForSelector('.typeahead'); await p.keyboard.press('Enter'); await writing(); await p.keyboard.type('\\pi r^2'); await p.keyboard.press('Enter'); await closed(); await p.keyboard.press('Enter'); await p.keyboard.type('/formula'); await p.waitForSelector('.typeahead'); await p.keyboard.press('Enter'); await writing(); await p.keyboard.type('\\int_0^1 x dx'); await p.keyboard.press('Enter'); await closed();
    const l = await doc(), list = l.find((b) => b.type === 'bulletList'); eq(maths(list), ['\\pi r^2', '\\int_0^1 x dx']); eq(list.content.map((i) => kinds(i.content)), [['paragraph'], ['paragraph']], 'no empty lines'); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  });
  await check('colour and size', async () => {
    const m = p.locator('.ProseMirror p .math').first(); await m.click(); await writing(); await p.keyboard.press('Escape'); await closed(); await p.keyboard.press('Shift+ArrowLeft'); const w = (await m.locator('svg').boundingBox()).width;
    await p.locator('.docbar').getByRole('button', { name: 'Text colour' }).click(); await p.locator('.swatches').getByRole('button', { name: 'green', exact: true }).click(); eq(await m.locator('svg').evaluate((s) => getComputedStyle(s).fill), 'rgb(121, 198, 138)');
    await p.locator('.docbar').getByRole('button', { name: 'Text size' }).click(); await p.getByRole('menuitem', { name: '32', exact: true }).click(); ok((await m.locator('svg').boundingBox()).width > w * 1.6, 'larger');
  });
  await check('pasted Markdown, and formulas from other sites', async () => {
    const n = maths(await doc()).length; await line(); await paste({ 'text/plain': 'Area \\(\\pi r^2\\) and $a_1$ for $5.\n\n$$\n\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}\n$$\n\nThe end' });
    let l = maths(await doc()); eq(l.slice(n), ['\\pi r^2', 'a_1', '\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}']); await line();
    await paste({ 'text/html': '<p>From a site <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>q</mi></mrow><annotation encoding="application/x-tex">q^3</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">q3</span></span> and <img class="mwe-math-fallback-image-inline" alt="{\\displaystyle z^{4}}" src="https://example.com/x.svg"></p>', 'text/plain': 'x' });
    l = maths(await doc()); eq(l.slice(-2), ['q^3', 'z^{4}']); ok(!JSON.stringify(await doc()).includes('example.com'), 'no picture is fetched from there'); await drawn(l.length);
  });
  await check('copy and paste within the page keeps equations', async () => {
    const n = maths(await doc()).length; await line(); await p.keyboard.type('Copy $k^5$ me'); await p.keyboard.press('Shift+Home'); await p.keyboard.press('Control+c'); await p.keyboard.press('End'); await p.keyboard.press('Control+v'); eq(maths(await doc()).slice(n), ['k^5', 'k^5']);
    ok((await p.evaluate(() => navigator.clipboard.readText())).includes('$k^5$'), 'other programs get the source');
  });
  await check('a reload shows the same, and nothing is changed by looking', async () => {
    const a = await page(), n = maths(a.doc).length; await p.reload(); await p.waitForSelector('.ProseMirror'); await drawn(n); await sleep(400); const b = await page(); eq(b.doc, a.doc); eq(b.rev, a.rev); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/math-doc.png` });
  });
  await check('search finds a page by its formula', async () => { await app.api('POST', `/pages/${id}/meta`, { title: 'Formula sheet' }); await p.keyboard.press('Control+k'); await p.locator('.palette input').fill('aligned'); await p.locator('.palette').getByText('Formula sheet').first().waitFor(); await p.keyboard.press('Escape'); });
  await check('Markdown goes out and comes back with every formula', async () => {
    const want = maths(await doc()); await p.keyboard.press('Control+Shift+E'); await p.getByText('Document', { exact: true }).last().click(); await p.getByText('Markdown', { exact: true }).click();
    const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export', exact: true }).last().click()]), md = readFileSync(await dl.path(), 'utf8'); ok(md.includes('$$a^2+b^2=c^2$$') && md.includes('$e^{i\\pi}+1=0$') && /costs \\?\$5 or \\?\$6/.test(md), md.slice(0, 600));
    await p.waitForSelector('dialog[open]', { state: 'detached' }); await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.home'); await p.locator('.home input[type=file]').setInputFiles({ name: 'Came back.md', mimeType: 'text/markdown', buffer: Buffer.from(md) }); await p.getByRole('link', { name: 'Came back' }).waitFor();
    const row = (await app.api('GET', '/library')).pages.find((x) => x.title === 'Came back'); eq(maths((await app.api('GET', `/pages/${row.id}`)).doc), want); await p.evaluate((i) => { location.hash = `#/p/${i}`; }, id); await p.waitForSelector('.ProseMirror');
  });
  await check('an exported web page has the formulas as pictures', async () => {
    const n = maths(await doc()).length; await p.keyboard.press('Control+Shift+E'); await p.getByText('Document', { exact: true }).last().click(); await p.getByText('HTML', { exact: true }).click();
    const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export', exact: true }).last().click()]), html = readFileSync(await dl.path(), 'utf8'); eq((html.match(/data-type="(inline|block)-math"[^>]*><svg/g) ?? []).length, n); await p.waitForSelector('dialog[open]', { state: 'detached' });
  });
  await check('an old version shows them, and they cannot be changed there', async () => {
    await app.api('POST', `/pages/${id}/versions`, { name: 'Kept' }); await p.getByRole('button', { name: 'History' }).first().click(); await p.locator('.vlist button').first().click(); const m = p.locator('.vview .math').first(); await m.locator('svg').waitFor(); await m.click(); await sleep(200); eq(await box.count(), 0); await p.keyboard.press('Escape'); await p.waitForSelector('dialog[open]', { state: 'detached' });
  });

  // ------------------------------------------------------------ canvas
  await p.keyboard.press('Escape'); await p.keyboard.press('Alt+3'); await p.waitForSelector('.stage');
  const els = async () => (await page()).canvas, top = async () => (await els()).at(-1), b = await p.locator('.stage').boundingBox(), at = (x, y) => [b.x + x, b.y + y], bar = p.locator('.propbar'), button = (name) => bar.getByRole('button', { name, exact: true });
  const drag = async (a, c) => { await p.mouse.move(...at(...a)); await p.mouse.down(); await p.mouse.move(...at(...c), { steps: 5 }); await p.mouse.up(); };
  const spot = (i, fx, fy) => p.evaluate(([i, fx, fy]) => { const { engine } = window.unlined.page(), e = engine.scene.get(i); return engine.toScreen(e.x + e.w * fx, e.y + e.h * fy); }, [i, fx, fy]);
  /** How much of an item is drawn: parts of its box that are not paper, out of 1. */
  const ink = (i) => p.evaluate(async (i) => { await new Promise((r) => setTimeout(r, 120)); const { engine } = window.unlined.page(), e = engine.scene.get(i), [x, y] = engine.toScreen(e.x, e.y), k = engine.view.k; let most = 0; for (const c of document.querySelectorAll('.stage canvas')) { const s = c.width / c.clientWidth, d = c.getContext('2d').getImageData(x * s, y * s, e.w * k * s, e.h * k * s).data; let n = 0; for (let j = 0; j < d.length; j += 4) if (d[j + 3] > 100 && d[j] + d[j + 1] + d[j + 2] > 300) n++; most = Math.max(most, n / (d.length / 4)); } return most; }, i);

  await check('M puts a formula on the canvas, and one step back takes it away', async () => {
    await p.locator('.stage').focus(); await p.keyboard.press('m'); await p.mouse.click(...at(300, 200)); await p.keyboard.type('E = mc^2 + sum_(i=0)^n 1/i'); await writing(); await p.keyboard.press('Enter'); await closed();
    const e = await top(); eq([e.type, e.tex, e.text], ['text', true, 'E = mc^2 + \\sum_{i=0}^n 1/i']); ok(e.w > 120 && e.h > 40, `${e.w} by ${e.h}`); ok(await ink(e.id) > 0.03, 'it is drawn'); await p.keyboard.press('Control+z'); eq((await els()).length, 0); await p.keyboard.press('Control+y'); eq((await top()).text, e.text); eq([(await top()).w, (await top()).h], [e.w, e.h]);
  });
  await check('its corner makes it larger, colour and the size keys work, and a double click opens it', async () => {
    const e = await top(); await p.mouse.click(...at(...await spot(e.id, 0.5, 0.5))); await p.waitForSelector('.propbar'); const c = await spot(e.id, 1, 1); await drag(c, [c[0] + e.w / 2, c[1] + e.h / 2]); const g = await top(); ok(Math.abs(g.fs / e.fs - 1.5) < 0.08 && Math.abs(g.w / e.w - 1.5) < 0.08, `${e.fs} to ${g.fs}`);
    await button('Text colour').click(); await p.getByRole('button', { name: 'blue', exact: true }).click(); eq((await top()).tc, 'blue'); await p.locator('.stage').focus(); await p.keyboard.press('Control+Shift+Period'); ok((await top()).fs > g.fs, 'larger by a key'); await p.mouse.dblclick(...at(...await spot(e.id, 0.5, 0.5))); await writing(); eq(await box.inputValue(), e.text); await p.keyboard.press('Escape'); await closed(); await p.keyboard.press('Escape');
  });
  await check('text in a shape and on a note turns into a formula and back', async () => {
    await p.keyboard.press('r'); await drag([700, 80], [950, 180]); await p.keyboard.press('Enter'); await p.waitForSelector('.inline'); await p.keyboard.type('\\frac{\\frac{a}{b}}{\\frac{c}{d}}'); await p.keyboard.press('Escape'); await button('Show as an equation').click(); let s = await top(); eq([s.tex, s.text], [true, '\\frac{\\frac{a}{b}}{\\frac{c}{d}}']); ok(await ink(s.id) > 0.005, 'drawn');
    await button('Show as plain text').click(); s = await top(); eq([s.tex ?? null, s.text], [null, '\\frac{\\frac{a}{b}}{\\frac{c}{d}}']); await p.keyboard.press('Control+z'); eq((await top()).tex, true); await p.keyboard.press('Escape');
    await p.keyboard.press('n'); await p.mouse.click(...at(820, 420)); await p.waitForSelector('.inline'); await p.keyboard.type('\\ce{2H2 + O2 -> 2H2O}'); await p.keyboard.press('Escape'); await button('Show as an equation').click(); eq((await top()).tex, true); await p.keyboard.press('Escape');
  });
  await check('pasted $$…$$ becomes a formula, and copies stay formulas', async () => {
    await p.evaluate(() => navigator.clipboard.writeText('$$\\nabla \\cdot B = 0$$')); await p.keyboard.press('Control+v'); await sleep(150); let e = await top(); eq([e.type, e.tex], ['text', true]); ok(e.text.includes('\\nabla \\cdot B = 0')); await p.keyboard.press('Control+c'); await p.keyboard.press('Control+v'); await sleep(150); eq((await top()).tex, true); ok((await top()).id !== e.id); await p.keyboard.press('Delete'); await p.keyboard.press('Escape');
  });
  await check('pictures of the canvas have the formulas in them', async () => {
    const r = []; for (const k of ['PNG', 'SVG']) { await p.keyboard.press('Control+Shift+E'); await p.getByText('Whole canvas', { exact: true }).click(); await p.getByText(k, { exact: true }).click(); const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export', exact: true }).last().click()]); r.push(readFileSync(await dl.path())); await p.waitForSelector('dialog[open]', { state: 'detached' }); }
    ok(r[0].length > 8000, 'png'); const s = r[1].toString(); ok((s.match(/<path/g) ?? []).length >= 8 && !/\\(sum|frac|ce)/.test(s.replace(/<title>.*?<\/title>/g, '')), `outlines, not source: ${(s.match(/<path/g) ?? []).length}`); eq(await p.evaluate((x) => new DOMParser().parseFromString(x, 'image/svg+xml').querySelector('parsererror')?.textContent ?? null, s), null);
  });
  await check('the canvas looks the same after a reload, and looking changes nothing', async () => {
    const a = await page(); await p.reload(); await p.waitForSelector('.stage'); await sleep(700); const c = await page(); eq(c.canvas, a.canvas); eq(c.rev, a.rev); for (const e of c.canvas) ok(await ink(e.id) > 0.002, `${e.type} is drawn`); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/math-canvas.png` });
  });
  if (web) await check('new formulas can be written without a connection', async () => {
    await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(async () => { for (const k of await caches.keys()) if ((await (await caches.open(k)).keys()).some((r) => /tex-worker/.test(r.url))) return true; return false; }, null, { timeout: 15000 });
    await app.offline(); try { await p.reload(); await p.waitForSelector('.stage'); await p.locator('.stage').focus(); await p.keyboard.press('m'); await p.mouse.click(...at(200, 600)); await writing(); await p.keyboard.type('\\oint_C f(z) dz'); await sleep(900); await p.keyboard.press('Enter'); await closed(); const e = await top(); eq(e.text, '\\oint_C f(z) dz'); ok(e.w > 50 && await ink(e.id) > 0.02, 'drawn'); } finally { await app.online(); }
  });
}, { web, allowNetwork: web });
