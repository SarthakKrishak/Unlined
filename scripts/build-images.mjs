// Draws the app icons and the picture shown when a link to the site is shared, from the real app.
// npm run images   (after npm run build:web)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { openBrowser } from '../tests/browser.mjs';
import { root, saved, sleep, startSite } from '../tests/harness.mjs';
const out = (f) => path.join(root, 'public', f), svg = readFileSync(out('icon.svg'), 'utf8'), b64 = (b, m) => `data:${m};base64,${Buffer.from(b).toString('base64')}`;
const app = await startSite(), browser = await openBrowser();
const shot = async (w, h, body, file, clear) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); await p.setContent(`<style>*{margin:0;box-sizing:border-box}body{width:${w}px;height:${h}px;overflow:hidden}</style>${body}`); await p.evaluate(() => document.fonts.ready); await sleep(150); await p.screenshot({ path: out(file), omitBackground: clear }); await p.close(); };
const icon = (size, art, bg = 'transparent') => `<div style="width:${size}px;height:${size}px;display:grid;place-items:center;background:${bg}"><div style="width:${art}px;height:${art}px">${svg}</div></div>`;
await shot(192, 192, icon(192, 192), 'icon-192.png', true); await shot(512, 512, icon(512, 512), 'icon-512.png', true);
await shot(180, 180, icon(180, 128, '#FCFDFC'), 'icon-180.png'); await shot(512, 512, icon(512, 300, '#FCFDFC'), 'icon-mask.png');

const ctx = await browser.newContext({ viewport: { width: 1180, height: 760 }, deviceScaleFactor: 2 }); await app.use(ctx);
const t = (s) => [{ type: 'text', text: s }], para = (s) => ({ type: 'paragraph', content: t(s) }), h = (s) => ({ type: 'heading', attrs: { level: 2 }, content: t(s) }), box = (s, checked) => ({ type: 'taskItem', attrs: { checked }, content: [para(s)] });
const code = 'title How an order is paid\nShop [icon: shopping-cart] > API [icon: server]\nAPI > Orders [icon: database, color: teal]\nAPI > Queue [icon: layers, color: orange]\nQueue > Mailer [icon: mail]\nQueue > Billing [icon: credit-card, color: violet]';
const r = await app.api('POST', '/pages', { title: 'Checkout service', doc: [para('How an order moves from the basket to a receipt, and what happens when a payment fails.'), h('Before launch'), { type: 'taskList', content: [box('Retry failed payments for 24 hours', true), box('Email the receipt from the queue', true), box('Load test at 500 orders a minute', false)] }, h('Decisions'), para('Billing reads from the queue, so a slow bank never blocks the shop.')], canvas: [{ id: 'diagram0001', type: 'diagram', kind: 'cloud', code, x: 0, y: 0, w: 640, h: 420, z: 1 }] });
const p = await ctx.newPage(); await p.goto(`${app.url}/#/p/${r.id}`); await p.waitForSelector('.ProseMirror'); await sleep(1500); await p.evaluate(() => window.unlined.page().engine.fitAll()); await sleep(1200); await saved(p).catch(() => {});
const pic = await p.screenshot();
const font = readFileSync(path.join(root, 'node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2'));
await shot(1200, 630, `<style>@font-face{font-family:I;src:url(${b64(font, 'font/woff2')});font-weight:400 700}body{background:#F2F5F4;font-family:I;color:#17211E;position:relative}</style>
<div style="position:absolute;left:64px;top:56px;display:flex;align-items:center;gap:14px;font-size:38px;font-weight:650"><div style="width:44px;height:44px">${svg}</div>Unlined</div>
<div style="position:absolute;left:64px;top:122px;font-size:27px;line-height:1.35;color:#4A5753">Documents, a canvas and diagrams from code. No page limit, no account.</div>
<img src="${b64(pic, 'image/png')}" style="position:absolute;left:64px;top:196px;width:1072px;border-radius:12px 12px 0 0;box-shadow:0 0 0 1px #CBD5D1,0 18px 50px #17211e2e">`, 'og.png');
await browser.close(); await app.stop();
