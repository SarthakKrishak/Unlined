// Pulls the plug at bad moments and checks that nothing typed is missing.
import { eq, idOf, ok, saved, sleep, suite, textOf } from './harness.mjs';
export default () => suite('Safety', async ({ app, open, ctx, check }) => {
  let p = await open();
  await p.keyboard.press('Control+Alt+n'); await p.waitForSelector('.ProseMirror'); await p.locator('.ProseMirror').click();
  const id = await idOf(p), words = []; let n = 0;
  const type = async (k) => { for (let i = 0; i < k; i++) { const w = `w${++n}`; words.push(w); await p.keyboard.type(`${w}${n % 12 ? ' ' : '\n'}`); } };
  const disk = async () => (await app.api('GET', `/pages/${id}`)).doc.map(textOf).join(' ').split(/\s+/).filter(Boolean);
  const shown = () => p.evaluate(() => [...document.querySelectorAll('.ProseMirror > *')].map((x) => x.textContent).join(' ').split(/\s+/).filter(Boolean));
  await check('server killed 12 times while typing: every word is there, in order', async () => {
    for (let i = 0; i < 12; i++) { await type(6 + (i % 5) * 3); await sleep((i * 137) % 700); await app.kill(); await type(5); await sleep((i * 53) % 300); await app.start(); await type(3); }
    await p.waitForFunction(() => { const s = window.unlined.page().session; return s.state === 'saved' && !s.pending(); }, null, { timeout: 20000 }); eq(await shown(), words, 'on screen:'); eq(await disk(), words, 'on disk:');
  });
  await check('after the last kill, the file on disk alone holds everything', async () => { await type(4); await saved(p); await app.kill(); await app.start(); eq(await disk(), words); await p.waitForFunction(() => window.unlined.page().session.state === 'saved'); });
  await check('typed with the server down, window closed, opened later: recovered', async () => {
    await app.kill(); await type(8); await sleep(900); await p.close({ runBeforeUnload: false }); await app.start(); p = await open(); await sleep(1200); eq(await disk(), words); await p.evaluate((i) => { location.hash = `#/p/${i}`; }, id); await p.waitForSelector('.ProseMirror');
  });
  await check('window closed right after typing: nothing missing', async () => { await p.locator('.ProseMirror').click(); await p.keyboard.press('Control+End'); await type(3); await p.close(); await sleep(700); p = await open(`#/p/${id}`); await p.waitForSelector('.ProseMirror'); await sleep(500); eq(await disk(), words); });
  await check('two windows edit apart while offline: both versions kept', async () => {
    const q = await open(`#/p/${id}`); await q.waitForSelector('.ProseMirror'); await app.kill();
    await p.locator('.ProseMirror').click(); await p.keyboard.press('Control+End'); await p.keyboard.type(' LEFT'); await q.locator('.ProseMirror').click(); await q.keyboard.press('Control+End'); await q.keyboard.type(' RIGHT'); await sleep(700); await app.start(); await sleep(9000);
    const lib = (await app.api('GET', '/library')).pages, all = (await Promise.all(lib.map((x) => app.api('GET', `/pages/${x.id}`)))).map((d) => JSON.stringify(d.doc)); ok(all.some((d) => d.includes('LEFT')), 'left'); ok(all.some((d) => d.includes('RIGHT')), 'right'); await q.close();
  });
  const all = async () => (await Promise.all((await app.api('GET', '/library')).pages.map((x) => app.api('GET', `/pages/${x.id}`)))).map((d) => d.doc.map(textOf).join('|'));
  const fresh = async () => { const q = await open(); await q.keyboard.press('Control+Alt+n'); await q.waitForSelector('.ProseMirror'); await q.locator('.ProseMirror').click(); return [q, await idOf(q)]; };
  const outside = async (i, text) => { const d = await app.api('GET', `/pages/${i}`); await app.api('POST', `/pages/${i}/patch`, { pid: `${text}${i}`, base: d.rev, doc: [{ at: d.doc.length, del: 0, ins: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }] }); };
  const titles = async () => (await app.api('GET', '/library')).pages.map((x) => `${x.title}#${x.id.slice(0, 4)}`).sort().join(', ');
  await check('stored, but the answer is lost: typing goes on in the same page', async () => {
    const [q, i] = await fresh(), before = await titles(); await q.keyboard.type('ONE '); await saved(q); let lose = 2;
    await q.route('**/patch', async (r) => { if (lose-- > 0) { await r.fetch().catch(() => {}); /* the server may be gone by then */ return r.abort(); } return r.continue(); });
    await q.keyboard.type('TWO '); await sleep(420); await q.keyboard.type('THREE '); await sleep(700); await q.keyboard.type('FOUR'); await saved(q); eq((await app.api('GET', `/pages/${i}`)).doc.map(textOf), ['ONE TWO THREE FOUR']); eq(await titles(), before, 'no copy was needed:');
    lose = 1; await q.keyboard.type(' FIVE '); await sleep(420); await q.keyboard.type('SIX'); await app.kill(); await sleep(500); await q.close({ runBeforeUnload: false }); await app.start(); const again = await open(`#/p/${i}`); await again.waitForSelector('.ProseMirror'); await sleep(500); eq((await app.api('GET', `/pages/${i}`)).doc.map(textOf), ['ONE TWO THREE FOUR FIVE SIX']); eq(await titles(), before, 'still no copy:'); await again.close();
  });
  await check('typed with the server down while more tabs are open: saved once, by the tab it was typed in', async () => {
    const [q, i] = await fresh(), others = [await open(), await open()], before = await titles(); await q.keyboard.type('up '); await saved(q);
    for (let k = 0; k < 3; k++) { await app.kill(); await q.keyboard.type(`down${k} `); await sleep(500); await q.keyboard.type(`more${k} `); await app.start(); await q.waitForFunction(() => { const s = window.unlined.page().session; return s.state === 'saved' && !s.pending(); }, null, { timeout: 20000 }); await sleep(300); }
    eq((await app.api('GET', `/pages/${i}`)).doc.map(textOf).join('').trim(), 'up down0 more0 down1 more1 down2 more2'); eq(await titles(), before, 'no copy:'); for (const x of [q, ...others]) await x.close();
  });
  await check('typing while a change from elsewhere is loading: both are kept', async () => {
    // Slow answers, so that there is always something typed during each step of putting it right.
    for (const wait of [60, 200]) {
      const [q, i] = await fresh(), words = []; await q.keyboard.type(`start${wait} `); await saved(q); await q.route('**/api/pages**', async (r) => { const x = await r.fetch(); await sleep(wait); await r.fulfill({ response: x }).catch(() => {}); });
      const t = Date.now(); let n = 0, told = false; while (Date.now() - t < 1500) { const w = `x${wait}n${n++}e`; words.push(w); await q.keyboard.type(`${w} `); if (n === 4 && !told) { told = true; await sleep(500 + wait * 2); await outside(i, `theirs${wait}`); } }
      await saved(q); const got = (await all()).join(' '); eq(words.filter((w) => !got.includes(w)), [], 'missing:'); ok(got.includes(`theirs${wait}`), 'theirs'); await q.close();
    }
  });
  await check('a file locked by another program is retried, not lost', async () => {
    const { spawn } = await import('node:child_process'); if (process.platform !== 'win32') return;
    const file = `${app.vault}/${app.files().find((f) => JSON.parse(app.read(f)).meta.id === id)}`.replaceAll('/', '\\');
    const lock = spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${file}','Open','Read','None'); Write-Output ok; Start-Sleep 4; $f.Close()`]); await new Promise((r) => lock.stdout.once('data', r));
    await p.locator('.ProseMirror').click(); await p.keyboard.press('Control+End'); await p.keyboard.type(' WHILELOCKED'); await saved(p); await new Promise((r) => lock.once('exit', r)); await app.kill(); await app.start(); ok((await disk()).join(' ').includes('WHILELOCKED'));
  });
  await check('a page opened while the server is down appears once it is back', async () => {
    const q = await open(); await app.kill(); await q.evaluate((i) => { location.hash = `#/p/${i}`; }, id); await q.getByText('could not be opened').waitFor(); await app.start(); await q.locator('.ProseMirror', { hasText: 'w1' }).waitFor({ timeout: 10000 }); await q.close();
  });
  await check('a pages folder that cannot be opened is explained, and comes back', async () => {
    const { renameSync, writeFileSync, rmSync } = await import('node:fs'); await app.kill(); const away = `${app.vault}-away`; for (let i = 0; ; i++) try { renameSync(app.vault, away); break; } catch (e) { if (i > 20) throw e; await sleep(100); }
    writeFileSync(app.vault, 'not a folder'); await app.start({ broken: true }); const q = await open(); await q.locator('.waiting h2', { hasText: 'can’t be opened' }).waitFor(); await q.close();
    await app.kill(); rmSync(app.vault); renameSync(away, app.vault); await app.start(); ok((await disk()).length > 100);
  });
  void ctx;
}, { allowNetwork: true });
