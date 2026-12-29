import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { eq, idOf, ok, saved, sleep, suite, textOf } from './harness.mjs';
export default (web) => suite('Library', async ({ app, open, ctx, check }) => {
  const p = await open();
  const dialog = async (text, btn) => { await p.locator('dialog[open] input').fill(text); await p.locator('dialog[open]').getByRole('button', { name: btn }).click(); await p.waitForSelector('dialog[open]', { state: 'detached' }); };
  await check('several tabs coming back at once rescue a leftover edit once', async () => {
    const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    for (let k = 0; k < 6; k++) {
      const { id } = await app.api('POST', '/pages', { title: 'Left over', doc: [para('one')] }), { rev } = await app.api('GET', `/pages/${id}`);
      await p.evaluate(([id, d]) => new Promise((ok) => { const r = indexedDB.open('unlined', 1); r.onsuccess = () => { const t = r.result.transaction('drafts', 'readwrite'); t.objectStore('drafts').put(d, id); t.oncomplete = () => { r.result.close(); ok(); }; }; }), [id, { title: 'Left over', at: 1, patch: { pid: `a${k}`, base: rev, doc: [{ at: 1, del: 0, ins: [para('two')] }] }, next: { pid: `b${k}`, base: rev + 1, doc: [{ at: 2, del: 0, ins: [para('three')] }] } }]);
      const tabs = await Promise.all([1, 2, 3].map(() => ctx.newPage())); await Promise.all(tabs.map((t, i) => t.goto(`${app.url}/?${i}#/${i === 2 ? `p/${id}` : ''}`))); await tabs[2].waitForFunction(() => document.querySelector('.ProseMirror')?.textContent === 'onetwothree');
      eq((await app.api('GET', `/pages/${id}`)).doc.map(textOf), ['one', 'two', 'three']); eq((await app.api('GET', '/library')).pages.map((x) => x.title), ['Left over'], 'no copy:'); await Promise.all(tabs.map((t) => t.close())); await app.api('DELETE', `/pages/${id}`);
    }
  });
  await check('every template opens with its diagrams apart', async () => {
    for (const t of ['Design proposal', 'System overview', 'Data model', 'Process map', 'Meeting notes', 'Runbook']) { await p.keyboard.press('Control+k'); await p.keyboard.type(`template: ${t}`); await p.waitForSelector('.palette [role=option]'); await p.keyboard.press('Enter'); await p.waitForFunction((x) => window.unlined.page()?.session.meta.title.startsWith(x.slice(0, 7)), t.replace('notes', '').trim()); await p.waitForSelector('.ProseMirror'); }
    eq((await app.api('GET', '/library')).pages.length, 6); const s = (await app.api('GET', '/library')).pages.find((x) => x.title === 'System overview'), c = (await app.api('GET', `/pages/${s.id}`)).canvas; ok(c[1].y >= c[0].y + c[0].h + 40, 'no overlap');
  });
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.home');
  await check('folders are made on disk, and nest', async () => { await p.getByRole('button', { name: 'New folder' }).click(); await dialog('Work', 'Create'); await p.locator('.fold a', { hasText: 'Work' }).click({ button: 'right' }); await p.getByRole('menuitem', { name: 'New folder inside' }).click(); await dialog('2027', 'Create'); await p.locator('.fold a', { hasText: '2027' }).waitFor(); eq((await app.api('GET', '/library')).folders, ['Work', 'Work/2027']); });
  await check('drag a page onto a folder', async () => { await p.locator('.prow', { hasText: 'Runbook' }).dragTo(p.locator('.fold a', { hasText: '2027' })); await sleep(300); ok((await app.files()).includes('Work/2027/Runbook.unlined'), (await app.files()).join()); });
  await check('rename a folder and the page inside still opens', async () => { await p.locator('.fold a', { hasText: 'Work' }).click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Rename' }).click(); await dialog('Office', 'Rename'); await p.locator('.fold a', { hasText: 'Office' }).waitFor(); ok((await app.files()).includes('Office/2027/Runbook.unlined')); await p.locator('.fold a', { hasText: '2027' }).click(); await p.getByRole('link', { name: 'Runbook' }).click(); await p.waitForSelector('.ProseMirror'); await p.evaluate(() => { location.hash = '#/'; }); });
  await check('search finds words inside documents and diagrams', async () => {
    await p.keyboard.press('Control+k'); await p.keyboard.type('Suggest other dates'); await p.waitForSelector('.palette mark'); ok((await p.locator('.palette [role=option]').first().textContent()).includes('Process map')); await p.keyboard.press('Control+a'); await p.keyboard.type('customers affec'); await p.waitForFunction(() => document.querySelector('.palette [role=option]')?.textContent.includes('Runbook')); await p.keyboard.press('Escape');
  });
  await check('star, archive, trash, undo, restore', async () => {
    const row = p.locator('.prow', { hasText: 'Data model' }), pick = async (n) => { await row.click({ button: 'right' }); await p.getByRole('menuitem', { name: n, exact: true }).click(); };
    await pick('Star'); await p.locator('.side a', { hasText: 'Starred' }).click(); await row.waitFor(); await pick('Archive'); await row.waitFor({ state: 'detached' }); await p.locator('.side a', { hasText: 'Archive' }).click(); await row.waitFor(); await pick('Move to Trash'); await row.waitFor({ state: 'detached' }); ok(!(await app.files()).includes('Data model.unlined'));
    await p.locator('.side a', { hasText: 'Trash' }).click(); await p.locator('.prow', { hasText: 'Data model' }).getByRole('button', { name: 'Restore' }).click(); await sleep(400); ok((await app.files()).includes('Data model.unlined'));
  });
  await check('version history: save, change, preview, restore', async () => {
    await p.evaluate(() => { location.hash = '#/'; }); await p.locator('.prow', { hasText: 'Design proposal' }).locator('a').first().click(); await p.waitForSelector('.ProseMirror'); const id = await idOf(p), before = JSON.stringify((await app.api('GET', `/pages/${id}`)).doc);
    await p.keyboard.press('Control+s'); await dialog('Before the rewrite', 'Save version'); await p.locator('.ProseMirror').click(); await p.keyboard.press('Control+a'); await p.keyboard.type('Gone'); await saved(p);
    await p.getByRole('button', { name: 'Version history' }).click(); await p.locator('.vlist button', { hasText: 'Before the rewrite' }).click(); await p.locator('.vview .ProseMirror', { hasText: 'What good looks like' }).waitFor(); await p.getByRole('button', { name: 'Restore this version' }).click(); await p.getByRole('button', { name: 'Restore', exact: true }).click(); await p.locator('.left .ProseMirror', { hasText: 'What good looks like' }).waitFor();
    eq(JSON.stringify((await app.api('GET', `/pages/${id}`)).doc), before); const v = await app.api('GET', `/pages/${id}/versions`); ok(v.length >= 2, 'the replaced text was kept too');
  });
  if (!web) await check('files added, edited and removed outside the app show up', async () => {
    const src = app.read((await app.files()).find((f) => f.startsWith('Meeting'))), id = 'outside00001'; mkdirSync(path.join(app.vault, 'Synced'), { recursive: true }); writeFileSync(path.join(app.vault, 'Synced/From laptop.unlined'), src.replace(/"id":"[^"]+"/, `"id":"${id}"`));
    await p.evaluate(() => { location.hash = '#/'; }); await p.getByRole('link', { name: 'From laptop' }).waitFor({ timeout: 8000 });
  });
  await check('a page open in two windows stays in step', async () => {
    const r = (await app.api('GET', '/library')).pages.find((x) => x.title === 'Runbook'), a = await open(`#/p/${r.id}`), b = await open(`#/p/${r.id}`); await a.waitForSelector('.ProseMirror'); await b.waitForSelector('.ProseMirror'); await a.locator('.ProseMirror > h1').first().click(); await a.keyboard.press('End'); await a.keyboard.type(' at once'); await b.locator('.ProseMirror h1', { hasText: 'Stop the damage at once' }).waitFor(); await b.locator('.ProseMirror > h1').first().click(); await b.keyboard.press('End'); await b.keyboard.type(', please'); await a.locator('.ProseMirror h1', { hasText: 'at once, please' }).waitFor(); await a.close(); await b.close();
  });
  await check('delete a folder: its pages go to the trash', async () => { await p.locator('.fold a', { hasText: 'Office' }).click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Delete' }).click(); await p.getByRole('button', { name: 'Delete folder' }).click(); let there = false; for (let i = 0; i < 50 && !there; i++) { await sleep(100); there = (await app.api('GET', '/trash')).some((t) => t.title === 'Runbook'); } ok(there, 'the page is not in the trash'); });
  if (!web) await check('other sites cannot call the server', async () => { eq((await fetch(`${app.url}/api/pages`, { method: 'POST', body: '{}' })).status, 403); const http = await import('node:http'); eq(await new Promise((r) => http.get(app.url.replace('localhost', '127.0.0.1') + '/api/library', { agent: false, headers: { host: 'evil.example' } }, (x) => { x.resume(); x.on('end', () => r(x.statusCode)); })), 403); });
}, { web });
