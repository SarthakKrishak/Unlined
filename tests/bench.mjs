// Measures the things that make an editor feel slow, on pages far bigger than usual.
// npm run bench            the local app: documents, canvas, library, one after another so they stay fair
// npm run bench web        the same on the website build; add doc, canvas, draw or library to run just that part
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { openBrowser } from './browser.mjs';
import { ZipWriter } from '../src/web/zip.ts';
import { saved, sleep, startApp, startSite } from './harness.mjs';
const web = process.argv.includes('web'), want = process.argv.slice(2).filter((x) => x !== 'web'), on = (n) => !want.length || want.includes(n);
const pct = (l, p) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : NaN; };
const show = (l) => `median ${pct(l, 0.5).toFixed(1)} ms, 95th ${pct(l, 0.95).toFixed(1)} ms, worst ${Math.max(...l).toFixed(1)} ms`;
const W = 'system request latency queue worker cache database token retry window shard index stream batch commit replica leader follower snapshot journal cursor payload handler schema'.split(' ');
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, word = () => W[Math.floor(rnd() * W.length)], text = (n) => Array.from({ length: n }, word).join(' ');
const id = (n) => `x${n.toString(36).padStart(9, '0')}`;
const doc = (n) => Array.from({ length: n }, (_, i) => i % 25 === 0 ? { type: 'heading', attrs: { level: 1 + (i % 3) }, content: [{ type: 'text', text: text(4) }] } : i % 13 === 0 ? { type: 'codeBlock', attrs: { language: 'typescript' }, content: [{ type: 'text', text: `const ${word()} = await ${word()}(${i});\nif (!${word()}) return null; // ${text(5)}` }] } : i % 9 === 0 ? { type: 'bulletList', content: [1, 2, 3].map(() => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: text(9) }] }] })) } : { type: 'paragraph', content: [{ type: 'text', text: text(20 + (i % 40)) }] });
const canvas = (n) => { const out = []; for (let i = 0; i < n; i++) { const x = (i % 125) * 230, y = Math.floor(i / 125) * 170, b = { id: id(i), x, y, z: i }; if (i % 3 === 2) out.push({ ...b, type: 'line', w: 90, h: 0, a: [x - 70, y + 45], b: [x + 20, y + 45], route: 'straight', h1: 'none', h2: 'triangle', color: 'ink', sw: 1.5, dash: 'solid', from: { id: id(i - 1), fx: 1, fy: 0.5 } }); else if (i % 7 === 0) out.push({ ...b, type: 'icon', icon: ['database', 'server', 'aws-lambda', 'cloud'][i % 4], w: 72, h: 94, label: word() }); else out.push({ ...b, type: 'shape', shape: ['rectangle', 'ellipse', 'diamond', 'cylinder'][i % 4], w: 160, h: 90, color: ['teal', 'blue', 'orange', 'violet'][i % 4], fill: 'soft', sw: 1.5, dash: 'solid', text: text(2) }); } return out; };

const app = await (web ? startSite() : startApp()), browser = await openBrowser({ args: ['--enable-gpu-rasterization'] }), ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = async (hash = '') => { const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => console.log('ERROR', e.message)); await p.goto(`${app.url}/${hash}`); await p.waitForSelector('.app'); return p; };
if (web) { await app.use(ctx); console.log('Website build'); }
/** Time from a key going down to the next painted frame, as the browser itself measures it. */
const typing = async (p, sel, n) => {
  await p.evaluate((s) => { window.__k = []; document.querySelector(s).addEventListener('keydown', () => { const t = performance.now(); requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => window.__k.push(performance.now() - t); c.port2.postMessage(0); }); }, true); }, sel);
  for (let i = 0; i < n; i++) { await p.keyboard.type('abcde fghij '[i % 12]); await sleep(18); }
  await sleep(200); return p.evaluate(() => window.__k);
};
const frames = (p, ms) => p.evaluate((d) => new Promise((ok) => { const out = []; let last = performance.now(); const end = last + d; const f = (t) => { const n = performance.now(); out.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else ok(out.slice(1)); }; requestAnimationFrame(f); }), ms);
const opening = async (p, pid, sel) => { const t = Date.now(); await p.evaluate((i) => { location.hash = `#/p/${i}`; }, pid); await p.waitForFunction(([i, s]) => window.unlined.page()?.session.id === i && document.querySelector(s), [pid, sel], { polling: 'raf' }); await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); return Date.now() - t; };

if (on('doc')) for (const n of [2000, 10_000]) {
  const r = await app.api('POST', '/pages', { title: `Document ${n}`, doc: doc(n) }), p = await page(); await p.evaluate(() => localStorage.setItem('unlined', JSON.stringify({ state: { mode: 'doc' }, version: 0 }))); await p.reload(); await p.waitForSelector('.app');
  console.log(`\nDocument with ${n.toLocaleString()} blocks (${(JSON.stringify(doc(n)).length / 1e6).toFixed(1)} MB)`);
  console.log(`  open           ${await opening(p, r.id, '.ProseMirror > *')} ms`);
  await p.locator('.ProseMirror > p').first().click(); console.log(`  type at top    ${show(await typing(p, '.ProseMirror', 120))}`);
  await p.keyboard.press('Control+End'); await sleep(500); console.log(`  type at end    ${show(await typing(p, '.ProseMirror', 120))}`);
  await saved(p); const f = frames(p, 2500); for (let i = 0; i < 40; i++) { await p.mouse.wheel(0, i < 20 ? -1500 : 900); await sleep(45); } console.log(`  scroll frames  ${show(await f)}`);
  await p.close();
}
if (on('canvas')) {
  const n = 12_000, r = await app.api('POST', '/pages', { title: 'Big canvas', canvas: canvas(n) }), p = await page(); await p.evaluate(() => localStorage.setItem('unlined', JSON.stringify({ state: { mode: 'canvas' }, version: 0 }))); await p.reload(); await p.waitForSelector('.app');
  console.log(`\nCanvas with ${n.toLocaleString()} items`);
  console.log(`  open           ${await opening(p, r.id, '.stage canvas')} ms`); await p.waitForFunction(() => window.unlined.page().engine.isSettled());
  const box = await p.locator('.stage').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2; await p.mouse.move(cx, cy);
  const work = async (name, go, ms = 2000) => { await p.evaluate(() => { window.unlined.page().engine.lastFrames.length = 0; }); const f = frames(p, ms); await go(); const l = await f, cost = await p.evaluate(() => window.unlined.page().engine.lastFrames); console.log(`  ${name.padEnd(14)} ${show(l)}  (our own work: ${show(cost)})`); };
  await work('pan, all shown', async () => { for (let i = 0; i < 60; i++) { await p.mouse.wheel(i % 40 < 20 ? 60 : -60, 40); await sleep(16); } });
  await work('zoom in, out', async () => { await p.keyboard.down('Control'); for (let i = 0; i < 60; i++) { await p.mouse.wheel(0, i < 30 ? -120 : 100); await sleep(16); } await p.keyboard.up('Control'); });
  await p.evaluate(() => window.unlined.page().engine.setView({ x: 5000, y: 5000, k: 0.8 })); await sleep(600);
  await work('pan, close up', async () => { for (let i = 0; i < 60; i++) { await p.mouse.wheel(70, 50); await sleep(16); } });
  const at = await p.evaluate(() => { const { engine } = window.unlined.page(), v = engine.size(); const e = engine.scene.list.find((x) => { const [a, b] = engine.toScreen(x.x + 80, x.y + 45); return x.type === 'shape' && a > 300 && a < v.w - 300 && b > 200 && b < v.h - 200; }); return engine.toScreen(e.x + 80, e.y + 45); });
  await work('drag a shape', async () => { await p.mouse.move(box.x + at[0], box.y + at[1]); await p.mouse.down(); for (let i = 0; i < 60; i++) { await p.mouse.move(box.x + at[0] + i * 4, box.y + at[1] + i * 2); await sleep(16); } await p.mouse.up(); });
  await p.keyboard.press('Control+a'); await work('drag all', async () => { await p.mouse.move(box.x + at[0] + 236, box.y + at[1] + 118); await p.mouse.down(); for (let i = 0; i < 60; i++) { await p.mouse.move(box.x + at[0] + 236 + i * 3, box.y + at[1] + 118); await sleep(16); } await p.mouse.up(); });
  const t = Date.now(); await saved(p); console.log(`  save all moved ${Date.now() - t} ms`); await p.close();
}
if (on('draw')) {
  // What people make by hand: long pen strokes, big shaded areas, much text, and most of it on top of each other.
  const list = [], n = { strokes: 1500, areas: 40, boxes: 600, texts: 400 }; let z = 0;
  for (let i = 0; i < n.areas; i++) list.push({ id: id(z), z: z++, type: 'shape', shape: ['rectangle', 'ellipse', 'diamond', 'cloud'][i % 4], x: (i % 8) * 900, y: Math.floor(i / 8) * 900, w: 2200, h: 1700, color: ['teal', 'blue', 'orange', 'ink'][i % 4], fill: ['hatch', 'cross', 'dots'][i % 3], sw: 1.5, dash: 'solid', rot: (i * 17) % 360 });
  for (let i = 0; i < n.boxes; i++) list.push({ id: id(z), z: z++, type: 'shape', shape: 'rectangle', x: (i % 30) * 260, y: Math.floor(i / 30) * 260, w: 160, h: 90, color: 'ink', fill: ['none', 'hatch', 'dots', 'cross'][i % 4], sw: 1.5, dash: 'solid', text: text(3), rot: (i * 7) % 90 });
  for (let i = 0; i < n.texts; i++) list.push({ id: id(z), z: z++, type: 'text', x: (i % 20) * 390, y: Math.floor(i / 20) * 270 + 120, w: 300, h: 120, text: text(24), face: 'sans', fs: 20, tc: ['red', 'blue', 'green'][i % 3], rot: i % 2 ? 12 : undefined });
  for (let i = 0; i < n.strokes; i++) { const pts = []; let a = i, x = 0, y = 0; for (let k = 0; k < 350; k++) { a += (rnd() - 0.5) * 0.7; x += Math.cos(a) * 3; y += Math.sin(a) * 3; pts.push(+x.toFixed(1), +y.toFixed(1), 0.5); } const xs = pts.filter((_, k) => k % 3 === 0), ys = pts.filter((_, k) => k % 3 === 1), x0 = Math.min(...xs), y0 = Math.min(...ys); list.push({ id: id(z), z: z++, type: 'draw', x: (i % 50) * 150, y: Math.floor(i / 50) * 170, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0, color: ['ink', 'red', 'blue'][i % 3], sw: 3, pts: pts.map((v, k) => (k % 3 === 0 ? v - x0 : k % 3 === 1 ? v - y0 : v)) }); }
  const r = await app.api('POST', '/pages', { title: 'Drawn by hand', canvas: list }), p = await page(); await p.evaluate(() => localStorage.setItem('unlined', JSON.stringify({ state: { mode: 'canvas' }, version: 0 }))); await p.reload(); await p.waitForSelector('.app');
  console.log(`\nDrawing with ${n.strokes.toLocaleString()} pen strokes, ${n.areas} big shaded areas, ${n.boxes} boxes and ${n.texts} texts (${(JSON.stringify(list).length / 1e6).toFixed(1)} MB)`);
  console.log(`  open           ${await opening(p, r.id, '.stage canvas')} ms`); await p.waitForFunction(() => window.unlined.page().engine.isSettled());
  const box = await p.locator('.stage').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2; await p.mouse.move(cx, cy);
  const work = async (name, go, ms = 1800) => { await p.evaluate(() => { window.unlined.page().engine.lastFrames.length = 0; }); const f = frames(p, ms); await go(); const l = await f, cost = await p.evaluate(() => window.unlined.page().engine.lastFrames); console.log(`  ${name.padEnd(14)} ${show(l)}  (our own work: ${show(cost)})`); };
  await work('pan, all shown', async () => { for (let i = 0; i < 60; i++) { await p.mouse.wheel(i % 40 < 20 ? 60 : -60, 40); await sleep(16); } });
  await work('zoom in, out', async () => { await p.keyboard.down('Control'); for (let i = 0; i < 60; i++) { await p.mouse.wheel(0, i < 30 ? -120 : 100); await sleep(16); } await p.keyboard.up('Control'); });
  await p.evaluate(() => window.unlined.page().engine.setView({ x: 1500, y: 1200, k: 1 })); await sleep(600);
  await work('pan, close up', async () => { for (let i = 0; i < 60; i++) { await p.mouse.wheel(50, 30); await sleep(16); } });
  await p.keyboard.press('p'); await work('one long stroke', async () => { await p.mouse.move(cx, cy); await p.mouse.down(); for (let i = 0; i < 1600; i++) await p.mouse.move(cx + Math.cos(i / 40) * (100 + i / 8), cy + Math.sin(i / 40) * (100 + i / 8)); await p.mouse.up(); }, 3500);
  await p.keyboard.press('v'); await p.keyboard.press('Escape'); await p.keyboard.press('t'); await p.mouse.click(cx, cy); await p.waitForSelector('.inline'); console.log(`  type a text    ${show(await typing(p, '.inline', 100))}`); await p.keyboard.press('Escape');
  const big = await p.evaluate(() => { const { engine } = window.unlined.page(), e = engine.scene.list.find((x) => x.w === 2200 && x.x === 1800); engine.select([e.id]); engine.setView({ x: e.x - 700, y: e.y - 700, k: 0.28 }); return null; }); void big; await sleep(500);
  const grip = () => p.evaluate(() => { const { engine } = window.unlined.page(), v = engine.size(); for (let y = 0; y < v.h; y += 5) for (let x = 0; x < v.w; x += 5) { const h = engine.handleAt(...engine.toWorld(x, y), 5 / engine.view.k); if (h?.h === 'turn') return [x, y]; } return null; });
  const spin = (g) => async () => { if (!g) return console.log('  (no turn handle in sight)'); await p.mouse.move(box.x + g[0] + 2, box.y + g[1] + 2); await p.mouse.down(); for (let i = 0; i < 60; i++) { await p.mouse.move(box.x + g[0] + i * 4, box.y + g[1] + i * 2); await sleep(16); } await p.mouse.up(); };
  await work('turn a big one', spin(await grip())); await p.keyboard.press('Control+a'); await p.evaluate(() => { const { engine } = window.unlined.page(); engine.fitAll(0); const v = engine.view, s = engine.size(), k = v.k * 0.7; engine.setView({ x: v.x - (s.w / k - s.w / v.k) / 2, y: v.y - (s.h / k - s.h / v.k) / 2, k }); }); await sleep(500); await work('turn all', spin(await grip())); await p.keyboard.press('Control+z'); await sleep(900);
  const corner = await p.evaluate(() => { const { engine } = window.unlined.page(), b = engine.scene.bounds(engine.sel); return engine.toScreen(b.x + b.w + 3 / engine.view.k, b.y + b.h + 3 / engine.view.k); });
  await work('resize all', async () => { await p.mouse.move(box.x + corner[0], box.y + corner[1]); await p.mouse.down(); for (let i = 0; i < 60; i++) { await p.mouse.move(box.x + corner[0] - i * 3, box.y + corner[1] - i * 2); await sleep(16); } await p.mouse.up(); });
  const t = Date.now(); await saved(p); console.log(`  save all moved ${Date.now() - t} ms`); await p.close();
}
if (web && on('library')) {
  const n = 5000, z = new ZipWriter(), enc = new TextEncoder(), p = await page('#/');
  for (let i = 0; i < n; i++) { const now = 1.79e12 + i * 1000; await z.add(`Area ${i % 20}/Page ${i}.unlined`, enc.encode(JSON.stringify({ format: 'unlined/1', meta: { id: `bench${String(i).padStart(7, '0')}`, title: `Page ${i}`, created: now, updated: now }, rev: 1, doc: [{ type: 'paragraph', content: [{ type: 'text', text: `${text(120)} needle${i}` }] }], canvas: [] })), now); }
  const buffer = Buffer.from(await z.finish().arrayBuffer()); await p.evaluate(() => localStorage.setItem('unlined', JSON.stringify({ state: { mode: 'doc' }, version: 0 })));
  await p.locator('.side').getByRole('button', { name: 'Settings' }).click(); const s = Date.now(); await p.locator('dialog[open] input[type=file]').setInputFiles({ name: 'big.zip', mimeType: 'application/zip', buffer }); await p.getByText('5,000 pages restored').waitFor({ timeout: 60000 }); console.log(`\nLibrary with ${n.toLocaleString()} pages\n  restore backup ${Date.now() - s} ms`);
  const s2 = Date.now(); await p.reload(); await p.waitForSelector('.prow'); console.log(`  open the app   ${Date.now() - s2} ms`);
  const l = []; for (let i = 0; i < 40; i++) { const r = await p.evaluate(async (q) => { const t = performance.now(), h = await window.unlined.api('GET', `/search?q=${q}`); return [performance.now() - t, h.length]; }, `needle${i * 97}`); l.push(r[0]); if (!r[1]) console.log('  MISSING', i * 97); } console.log(`  first search   ${l[0].toFixed(0)} ms (reads every page once)\n  full search    ${show(l.slice(1))}`);
  const f = frames(p, 1500); await p.mouse.move(800, 500); for (let i = 0; i < 40; i++) { await p.mouse.wheel(0, 1800); await sleep(25); } console.log(`  scroll list    ${show(await f)}`); console.log(`  open a page    ${await opening(p, 'bench0004000', '.ProseMirror')} ms`); await p.close();
}
if (!web && on('library')) {
  const n = 5000; await app.kill(); const t = Date.now();
  for (let i = 0; i < n; i++) { const dir = path.join(app.vault, `Area ${i % 20}`); if (i < 20) mkdirSync(dir, { recursive: true }); const now = 1.79e12 + i * 1000; writeFileSync(path.join(dir, `Page ${i}.unlined`), JSON.stringify({ format: 'unlined/1', meta: { id: `bench${String(i).padStart(7, '0')}`, title: `Page ${i}`, created: now, updated: now }, rev: 1, doc: [{ type: 'paragraph', content: [{ type: 'text', text: `${text(120)} needle${i}` }] }], canvas: [] })); }
  void t; const s = Date.now(); await app.start(); for (;;) { if ((await app.api('GET', '/library')).pages.length >= n) break; await sleep(50); } console.log(`\nLibrary with ${n.toLocaleString()} pages\n  first index    ${Date.now() - s} ms`);
  await sleep(1500); await app.kill(); const s2 = Date.now(); await app.start(); for (;;) { if ((await app.api('GET', '/library')).pages.length >= n) break; await sleep(20); } console.log(`  later starts   ${Date.now() - s2} ms`);
  const l = []; for (let i = 0; i < 40; i++) { const q = performance.now(), h = await app.api('GET', `/search?q=needle${i * 97}`); l.push(performance.now() - q); if (!h.length) console.log('  MISSING', i * 97); } console.log(`  full search    ${show(l)}`);
  const p = await page('#/'); await p.evaluate(() => localStorage.setItem('unlined', JSON.stringify({ state: { mode: 'doc' }, version: 0 }))); await p.reload(); await p.waitForSelector('.prow'); const f = frames(p, 1500); await p.mouse.move(800, 500); for (let i = 0; i < 40; i++) { await p.mouse.wheel(0, 1800); await sleep(25); } console.log(`  scroll list    ${show(await f)}`); console.log(`  open a page    ${await opening(p, 'bench0004000', '.ProseMirror')} ms`); await p.close();
}
await browser.close(); await app.stop();
