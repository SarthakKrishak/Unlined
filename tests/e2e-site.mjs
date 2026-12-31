// What only the website can get wrong: pages in the browser, closed tabs, no connection, updates, copies.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { chromePath } from './browser.mjs';
import { eq, freePort, idOf, ok, root, saved, sleep, suite, textOf } from './harness.mjs';
import { serve } from './static.mjs';

const wordsIn = (page) => page.doc.map(textOf).join(' ').split(/\s+/).filter(Boolean);
/** A folder picker that answers at once with a private folder, since a test cannot use the real one. */
const picker = (p) => p.evaluate(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('My pages', { create: true }); });
const tree = (p) => p.evaluate(async () => { const out = {}, go = async (d, at) => { for await (const h of d.values()) if (h.kind === 'directory') { out[`${at}${h.name}/`] = null; await go(h, `${at}${h.name}/`); } else out[at + h.name] = await (await h.getFile()).text(); }; await go(await (await navigator.storage.getDirectory()).getDirectoryHandle('My pages'), ''); return out; });
const files = async (p) => Object.keys(await tree(p)).filter((f) => f.endsWith('.unlined')).sort();
const until = async (what, fn, ms = 8000) => { const t = Date.now(); let last; while (Date.now() - t < ms) { try { if (await fn()) return; } catch (e) { last = e; } await sleep(120); } throw new Error(`${what} did not happen${last ? `: ${last.message}` : ''}`); };

const typing = () => suite('Closed tabs', async ({ app, open, check }) => {
  let p = await open(); await p.keyboard.press('Control+Alt+n'); await p.waitForSelector('.ProseMirror');
  const id = await idOf(p), words = []; let n = 0;
  const type = async (q, k) => { for (let i = 0; i < k; i++) { const w = `w${++n}`; words.push(w); await q.keyboard.type(`${w} `); } }, stored = async () => wordsIn(await app.api('GET', `/pages/${id}`));

  await check('tab closed 15 times right after typing: every word is there, in order', async () => {
    for (let i = 0; i < 15; i++) {
      await p.locator('.ProseMirror').click(); await p.keyboard.press('Control+End'); await type(p, 3 + (i % 4)); await sleep([0, 5, 20, 60, 180, 350, 380][i % 7]); await p.close();
      p = await open(`#/p/${id}`); await p.waitForSelector('.ProseMirror');
    }
    await sleep(600); eq(await stored(), words); eq((await app.files()).length, 1, 'no stray copies:');
  });
  await check('reloaded in the middle of typing', async () => { for (let i = 0; i < 6; i++) { await p.locator('.ProseMirror').click(); await p.keyboard.press('Control+End'); await type(p, 4); await sleep(i * 70); await p.reload(); await p.waitForSelector('.ProseMirror'); } await sleep(600); eq(await stored(), words); });
  await check('two tabs edit the same page at the same moment: nothing is dropped', async () => {
    const q = await open(`#/p/${id}`); await q.waitForSelector('.ProseMirror');
    await Promise.all([p, q].map((t) => t.evaluate((side) => { const e = document.querySelector('.ProseMirror').editor; for (let i = 0; i < 5; i++) setTimeout(() => e.commands.insertContentAt(e.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: `${side}${i}` }] }), i * 230); }, t === p ? 'LEFT' : 'RIGHT')));
    await sleep(3500); const all = JSON.stringify(await Promise.all((await app.api('GET', '/library')).pages.map((x) => app.api('GET', `/pages/${x.id}`)))); for (let i = 0; i < 5; i++) { ok(all.includes(`"LEFT${i}"`), `LEFT${i}`); ok(all.includes(`"RIGHT${i}"`), `RIGHT${i}`); } await q.close();
  });
}, { web: true });

const copies = () => suite('Offline, updates, copies', async ({ app, open, ctx, check }) => {
  const outside = []; ctx.on('request', (r) => { if (!/^(blob:|data:)/.test(r.url()) && !r.url().startsWith(app.url)) outside.push(r.url()); });
  const p = await open(); await p.keyboard.press('Control+Alt+n'); await p.waitForSelector('.ProseMirror'); await p.locator('.ProseMirror').click(); await p.keyboard.type('The first page'); await saved(p);
  const id = await idOf(p);
  await check('opens and saves with no connection', async () => {
    await p.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated'); await until('the offline copy', () => p.evaluate(async () => { for (const k of await caches.keys()) if (await (await caches.open(k)).match('/')) return true; }));
    await app.offline(); try { const q = await open(); await q.keyboard.press('Control+Alt+n'); await q.waitForSelector('.ProseMirror'); await q.locator('.doctitle').fill('On a train'); await q.keyboard.press('Enter'); await q.keyboard.type('written offline'); await saved(q); await q.reload(); await q.locator('.ProseMirror', { hasText: 'written offline' }).waitFor(); await q.close(); } finally { await app.online(); }
  });
  await check('a new version is announced in open tabs, and updating keeps the last words', async () => {
    const f = path.join(root, 'dist-web/version.json'), was = readFileSync(f, 'utf8'); await p.locator('.ProseMirror').click(); await p.keyboard.press('Control+End');
    await p.route('**/version.json', (r) => r.fulfill({ contentType: 'application/json', body: '{"build":"newer"}' })); const q = await ctx.newPage(); await q.route('**/version.json', (r) => r.fulfill({ contentType: 'application/json', body: '{"build":"newer"}' })); await q.goto(`${app.url}/#/p/${id}`); await q.getByText('A new version of Unlined is ready').waitFor();
    await q.locator('.ProseMirror').click(); await q.keyboard.press('Control+End'); await q.keyboard.type(' LASTWORDS'); await q.getByRole('button', { name: 'Update now' }).click(); await q.waitForLoadState('load'); await q.locator('.ProseMirror', { hasText: 'LASTWORDS' }).waitFor(); await q.close(); await p.unroute('**/version.json'); eq(readFileSync(f, 'utf8'), was);
  });
  const settings = async (t) => { await t.locator('.side').getByRole('button', { name: 'Settings' }).click(); await t.waitForSelector('dialog[open]'); }, shut = (t) => t.keyboard.press('Escape');
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.home');
  await check('pages are copied to a folder, and follow renames, moves and the trash', async () => {
    await picker(p); await settings(p); await p.locator('dialog[open]').getByRole('button', { name: 'Choose a folder' }).click(); await p.getByText('is up to date').waitFor(); await shut(p);
    const lib = async () => (await app.api('GET', '/library')).pages, first = (await lib()).find((x) => x.id === id); ok((await files(p)).includes('On a train.unlined'), (await files(p)).join());
    await app.api('POST', `/pages/${id}/meta`, { title: 'Plan: v2?', folder: 'Work/2027' }); await until('the move', async () => (await files(p)).includes('Work/2027/Plan v2.unlined')); ok(!(await files(p)).includes(`${first.title}.unlined`), 'the old file went away');
    const t = await app.api('POST', '/pages', { title: 'Short lived' }); await until('the new file', async () => (await files(p)).includes('Short lived.unlined')); await app.api('DELETE', `/pages/${t.id}`); await until('the trash', async () => (await files(p)).includes('_trash/Short lived.unlined')); ok(!(await files(p)).includes('Short lived.unlined'));
    await app.api('POST', '/trash/purge', { ids: [t.id] }); await until('the purge', async () => !(await files(p)).some((f) => f.includes('Short lived')));
  });
  await check('a file someone else changed in the folder is left alone', async () => {
    await p.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('My pages'), w = await (await d.getFileHandle('On a train.unlined')).createWritable(); await w.write('mine now'); await w.close(); });
    const t = (await app.api('GET', '/library')).pages.find((x) => x.title === 'On a train'); await app.api('POST', `/pages/${t.id}/meta`, { favorite: true }); await until('a second file', async () => (await files(p)).includes('On a train (2).unlined')); eq((await tree(p))['On a train.unlined'], 'mine now');
    await p.evaluate(async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle('My pages')).removeEntry('On a train.unlined'));
  });
  let zip = '', before = [];
  await check('a backup holds everything', async () => {
    await p.locator('.prow a', { hasText: 'On a train' }).first().click(); await p.waitForSelector('.ProseMirror'); await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 30; c.getContext('2d').fillRect(0, 0, 30, 30); const b = await new Promise((r) => c.toBlob(r)), d = new DataTransfer(); d.items.add(new File([b], 'dot.png', { type: 'image/png' })); document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }); await p.waitForSelector('.pic img'); await saved(p);
    before = (await Promise.all((await app.api('GET', '/library')).pages.map(async (x) => [x.id, x.folder, x.title, JSON.stringify((await app.api('GET', `/pages/${x.id}`)).doc)]))).sort();
    await settings(p); const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Download backup' }).click()]); zip = await d.path(); await shut(p); ok(/^Unlined backup \d{4}-\d\d-\d\d\.zip$/.test(d.suggestedFilename()), d.suggestedFilename());
    const list = process.platform === 'win32' ? spawnSync('C:/Windows/System32/tar.exe', ['-tf', zip], { encoding: 'utf8' }).stdout : ''; if (process.platform === 'win32') { ok(list.includes('Work/2027/Plan v2.unlined'), list); ok(/_assets\/[a-f0-9]{24}\.png/.test(list), list); }
  });
  await check('restoring in another browser brings back every page and image, and twice changes nothing', async () => {
    const c2 = await ctx.browser().newContext(), q = await c2.newPage(); q.setDefaultTimeout(8000); await q.goto(app.url); await q.waitForSelector('.home'); const all = () => q.evaluate(async () => (await Promise.all((await window.unlined.api('GET', '/library')).pages.map(async (x) => [x.id, x.folder, x.title, JSON.stringify((await window.unlined.api('GET', `/pages/${x.id}`)).doc)]))).sort());
    const put = async () => { await settings(q); await q.locator('dialog[open] input[type=file]').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: readFileSync(zip) }); }; await put(); await q.getByText('restored').waitFor(); await shut(q); eq(await all(), before);
    await q.evaluate(() => { location.hash = `#/p/${[...document.querySelectorAll('.prow a')].find((a) => a.textContent === 'On a train').getAttribute('href').slice(4)}`; }); await q.waitForFunction(() => document.querySelector('.pic img')?.naturalWidth === 30); await q.evaluate(() => { location.hash = '#/'; }); await q.waitForSelector('.home'); await put(); await q.getByText('already here').waitFor(); eq(await all(), before); await c2.close();
  });
  await check('browser data wiped: choosing the folder again brings every page back', async () => {
    await until('the copy', async () => Object.values(await tree(p)).some((t) => t?.includes('"type":"image"'))); await sleep(2500); await p.goto('about:blank'); for (const x of ctx.pages()) if (x !== p) await x.goto('about:blank');
    await p.goto(`${app.url}/theme.js`); await p.evaluate(() => new Promise((r, no) => { const q = indexedDB.deleteDatabase('unlined-pages'); q.onsuccess = r; q.onerror = no; })); await app.use(ctx); eq((await app.files()).length, 0); await p.goto(`${app.url}/#/`); await p.waitForSelector('.home'); await picker(p); await settings(p); await p.locator('dialog[open]').getByRole('button', { name: 'Choose a folder' }).click(); await p.getByText('is up to date').waitFor(); await shut(p);
    eq((await Promise.all((await app.api('GET', '/library')).pages.map(async (x) => [x.id, x.folder, x.title, JSON.stringify((await app.api('GET', `/pages/${x.id}`)).doc)]))).sort(), before); await sleep(2000); ok(!(await files(p)).some((f) => /\(\d\)/.test(f) && !f.includes('train')), (await files(p)).join());
  });
  await check('nothing is ever sent to another site', async () => eq(outside, []));
}, { web: true, allowNetwork: true });

const slow = () => suite('Slow connection', async ({ app, browser, check }) => {
  // The offline worker would answer for files that a test holds back, so a visitor without one is used first.
  const visitor = async (o = { serviceWorkers: 'block' }) => { const c = await browser.newContext(o), p = await c.newPage(), held = []; let open = false; p.setDefaultTimeout(8000); return { c, p, hold: () => p.route(/\/build\/(PageView|markdown|picture|engine)-/, (r) => { if (open) return r.continue(); held.push(r); }), release: async () => { open = true; await Promise.all(held.splice(0).map((r) => r.continue())); }, drop: async () => { await Promise.all(held.splice(0).map((r) => r.abort())); } }; };
  await check('the page list needs only a small part of the app', async () => {
    const page = readFileSync(path.join(root, 'dist-web/index.html'), 'utf8'), l = [...page.matchAll(/(?:src|href)="(\/build\/[^"]+)"/g)].map((m) => m[1]), size = l.reduce((n, f) => n + gzipSync(readFileSync(path.join(root, 'dist-web', f))).length, 0) / 1024;
    ok(l.length > 5, 'files found'); ok(size < 160, `${size.toFixed(0)} KB before the list shows`);
  });
  await check('the list works while the editor is still on its way, and a page opens when it arrives', async () => {
    const v = await visitor(); await v.hold(); await v.p.goto(app.url); await v.p.waitForSelector('.cards'); await v.p.keyboard.press('Control+k'); await v.p.waitForSelector('dialog[open]'); await v.p.keyboard.press('Escape');
    await v.p.getByRole('button', { name: 'New page' }).first().click(); await v.p.getByText('Opening the editor').waitFor(); eq(await v.p.locator('.ProseMirror').count(), 0);
    await v.release(); await v.p.waitForSelector('.ProseMirror'); await v.p.keyboard.type('Named at once'); await v.p.keyboard.press('Enter'); await v.p.keyboard.type('and written'); await saved(v.p); await v.p.locator('.crumbs input').waitFor(); await v.c.close();
  });
  await check('a connection lost while the editor loads is explained, and trying again opens the page', async () => {
    const v = await visitor(); await v.hold(); await v.p.goto(app.url); await v.p.waitForSelector('.cards'); await v.p.getByRole('button', { name: 'New page' }).first().click(); await v.p.getByText('Opening the editor').waitFor();
    await v.drop(); await v.p.getByText('The editor did not load').waitFor(); eq(await v.p.getByText('A new version').count(), 0, 'no false news of an update:'); await v.release(); await v.p.getByRole('button', { name: 'Try again' }).click(); await v.p.waitForSelector('.ProseMirror'); await v.c.close();
  });
  await check('a visit that begins during a release ends up in the new version by itself', async () => {
    const build = (p) => p.evaluate(() => [...document.scripts].some((s) => s.src.includes('/build/0/')) ? 'previous' : 'new'), how = [];
    const visit = async (ms) => {
      const port = await freePort(), front = { before: true }, site = await serve(path.join(root, 'dist-web'), port, root, front), v = await visitor(), s = await v.c.newCDPSession(v.p); await s.send('Network.enable'); await s.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 600000, uploadThroughput: 300000 }); let loads = 0; v.p.on('domcontentloaded', () => { loads++; });
      await v.p.goto(`http://localhost:${port}`, { waitUntil: 'commit' }); await sleep(ms); front.before = false; await v.p.waitForSelector('.home', { timeout: 15000 }); await v.p.getByRole('button', { name: 'New page' }).first().click(); await v.p.waitForSelector('.ProseMirror', { timeout: 15000 }); await v.p.locator('.ProseMirror').click(); await v.p.keyboard.type('Here'); await saved(v.p);
      how.push(`${ms}: ${await build(v.p)}, ${loads}`); ok(loads <= 3, `loaded ${loads} times`); await v.c.close(); await site.stop();
    };
    const all = [0, 80, 160, 260, 400, 600, 900, 1300]; while (all.length) await Promise.all(all.splice(0, 4).map(visit));
    ok(how.filter((x) => x.includes('new')).length >= 5, how.join('; '));
  });
  await check('a part that stays missing does not make the page load for ever', async () => {
    const v = await visitor(); let loads = 0; v.p.on('domcontentloaded', () => { loads++; }); await v.p.route(/\/build\/index-.*\.js/, (r) => r.fulfill({ status: 404, body: 'gone' })); await v.p.goto(app.url).catch(() => {}); await sleep(3000); const n = loads; ok(n >= 2 && n <= 4, `${n} loads`); await sleep(1500); eq(loads, n, 'and then it stops:'); await v.c.close();
  });
  await check('a template chosen before the editor is here still lays out its diagrams', async () => {
    const v = await visitor(); await v.hold(); await v.p.goto(app.url); await v.p.waitForSelector('.cards'); await v.p.locator('.cards button').nth(1).click(); await sleep(300); await v.release(); await v.p.waitForSelector('.stage'); await v.p.waitForFunction(() => window.unlined.page()?.engine.scene.els.size);
    const l = await v.p.evaluate(() => window.unlined.page().engine.scene.list.map((e) => [e.y, e.h])); for (let i = 1; i < l.length; i++) ok(l[i][0] >= l[i - 1][0] + l[i - 1][1], 'no overlap'); await v.c.close();
  });
  await check('edits left by a crash are brought back before the editor is here', async () => {
    const v = await visitor(); await v.p.goto(app.url); await v.p.waitForSelector('.cards'); const make = (title, ahead) => v.p.evaluate(async ([title, ahead]) => {
      const r = await window.unlined.api('POST', '/pages', { title, doc: [{ type: 'paragraph', content: [{ type: 'text', text: 'stored' }] }] }), d = await window.unlined.api('GET', `/pages/${r.id}`);
      await new Promise((done, no) => { const q = indexedDB.open('unlined', 1); q.onerror = no; q.onupgradeneeded = () => { q.result.createObjectStore('drafts'); q.result.createObjectStore('layouts'); }; q.onsuccess = () => { const t = q.result.transaction('drafts', 'readwrite'); t.objectStore('drafts').put({ patch: { pid: `draft-${title}`, base: d.rev + ahead, doc: [{ at: 1, del: 0, ins: [{ type: 'paragraph', content: [{ type: 'text', text: 'left behind' }] }] }] }, title, at: Date.now() }, r.id); t.oncomplete = done; }; }); return r.id;
    }, [title, ahead]);
    const id = await make('Crashed', 0); await make('Moved on', 5);
    await v.hold(); await v.p.reload(); await v.p.getByText('no longer fit this page').first().waitFor(); await sleep(400); eq(await v.p.getByText('were recovered').count(), 1, 'said once:'); eq((await v.p.evaluate(() => window.unlined.api('GET', '/library'))).pages.map((x) => x.title).sort(), ['Crashed', 'Moved on', 'Moved on (recovered edits)']); eq((await v.p.evaluate((x) => window.unlined.api('GET', `/pages/${x}`), id)).doc.map(textOf), ['stored', 'left behind']); await v.c.close();
  });
  await check('a slow server: the saved copy opens soon, and a reload waits for the newest', async () => {
    const v = await visitor({}); await v.p.goto(app.url); await v.p.evaluate(async () => { await navigator.serviceWorker.ready; }); await until('the offline copy', () => v.p.evaluate(async () => { for (const k of await caches.keys()) if (await (await caches.open(k)).match('/')) return true; }));
    app.front.wait = 2500; app.front.mark = 'new'; const mark = (p) => p.evaluate(() => document.querySelector('meta[name=test]')?.content ?? 'saved'); try {
      const q = await v.c.newPage(), t = Date.now(); await q.goto(app.url); await q.waitForSelector('.home'); const ms = Date.now() - t; eq(await mark(q), 'saved'); ok(ms < 2300, `${ms} ms`); await q.reload(); await q.waitForSelector('.home'); eq(await mark(q), 'new');
    } finally { app.front.wait = 0; app.front.mark = ''; } await v.c.close();
  });
}, { web: true });

/** The whole browser is ended by force while typing, over and over, on a real profile on disk. */
const crash = () => suite('Browser killed', async ({ app, check }) => {
  await check('browser ended by force 8 times while typing: everything shown as saved is there', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'unlined-profile-')); let kid, id = '', n = 0, sure = 0, typed = [];
    const end = async () => { if (!kid) return; const gone = new Promise((r) => kid.once('exit', r)); if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(kid.pid), '/T', '/F']); else kid.kill('SIGKILL'); await gone; kid = null; };
    const start = async () => {
      const port = await freePort(); kid = spawn(chromePath(), ['--headless=new', `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' }); let b;
      for (let i = 0; ; i++) try { b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); break; } catch (e) { if (i > 80) throw e; await sleep(100); }
      const p = await b.contexts()[0].newPage(); p.setDefaultTimeout(8000); await p.goto(`${app.url}/${id ? `#/p/${id}` : ''}`); await p.waitForSelector('.app'); return p;
    };
    try {
      let p = await start(); await p.keyboard.press('Control+Alt+n'); await p.waitForSelector('.ProseMirror'); id = await idOf(p);
      for (let i = 0; i < 8; i++) {
        await p.locator('.ProseMirror').click(); await p.keyboard.press('Control+End'); for (let k = 0; k < 6 + i; k++) { typed.push(`w${++n}`); await p.keyboard.type(`w${n} `); } await saved(p); sure = n;
        for (let k = 0; k < i % 4; k++) { typed.push(`w${++n}`); await p.keyboard.type(`w${n} `); } await sleep((i * 90) % 400); await end(); p = await start(); await p.waitForSelector('.ProseMirror'); await sleep(300);
        const got = wordsIn(await p.evaluate((x) => window.unlined.api('GET', `/pages/${x}`), id)); ok(got.length >= sure, `round ${i}: ${got.length} of ${sure} saved words`); eq(got, typed.slice(0, got.length), `round ${i}:`); typed = got; n = got.length;
      }
    } finally { await end(); for (let i = 0; i < 20; i++) try { rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(200); } }
  });
}, { web: true });
export default async () => (await Promise.all([typing(), copies(), slow(), crash()])).reduce((a, b) => a + b, 0);
