import { eq, idOf, ok, saved, sleep, suite, textOf } from './harness.mjs';
export default (web) => suite('Document', async ({ app, open, check }) => {
  const p = await open();
  const target = await app.api('POST', '/pages', { title: 'Payments service', folder: '' });
  await p.keyboard.press('Control+Alt+n');
  await p.waitForSelector('.ProseMirror');
  const id = await idOf(p), data = () => app.api('GET', `/pages/${id}`);
  const types = async () => (await data()).doc.map((b) => b.type);

  await check('opening an empty page does not count as an edit', async () => { await sleep(500); eq((await data()).rev, 0); eq((await data()).doc.length, 0); });
  await check('typing a title renames the file', async () => { await p.locator('.doctitle').fill('Checkout plan'); await p.keyboard.press('Enter'); await sleep(400); eq((await app.files()), ['Checkout plan.unlined', 'Payments service.unlined']); });
  await check('markdown shortcuts while typing', async () => {
    await p.locator('.ProseMirror').click();
    await p.keyboard.type('# Overview\nHello **bold** and `code` here\n- one\ntwo\n\n[ ] do it\n\n```js\nconst a = 1;');
    await p.keyboard.press('Control+Enter'); await p.keyboard.type('after');
    await saved(p);
    const d = await data();
    eq(d.doc.map((b) => b.type), ['heading', 'paragraph', 'bulletList', 'taskList', 'codeBlock', 'paragraph']);
    ok(d.doc[1].content.some((c) => c.marks?.[0].type === 'bold')); ok(d.doc[4].content[0].text === 'const a = 1;');
  });
  await check('slash menu inserts a table', async () => { await p.keyboard.press('Enter'); await p.keyboard.type('/tab'); await p.waitForSelector('.typeahead'); await p.keyboard.press('Enter'); await p.keyboard.type('cell'); await saved(p); ok((await types()).includes('table')); });
  await check('plus menu links to another page, and that page lists it', async () => {
    await p.locator('.ProseMirror > p').last().click(); await p.keyboard.press('End'); await p.keyboard.type(' see +paym'); await p.waitForSelector('.typeahead'); await p.keyboard.press('Enter'); await p.keyboard.type('done'); await saved(p);
    eq((await app.api('GET', `/pages/${target.id}/backlinks`)).map((x) => x.id), [id]);
    await p.locator('.pagelink').click(); await p.waitForFunction((t) => window.unlined.page()?.session.id === t, target.id); await p.waitForSelector('.backlinks a'); await p.locator('.backlinks a').click(); await p.waitForFunction((t) => window.unlined.page()?.session.id === t, id);
  });
  await check('the link follows a rename', async () => { await app.api('POST', `/pages/${target.id}/meta`, { title: 'Billing service' }); await p.waitForFunction(() => document.querySelector('.pagelink')?.textContent === 'Billing service'); });
  await check('pasted markdown becomes blocks', async () => {
    await p.locator('.doc-scroll').click({ position: { x: 200, y: 700 } }); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter');
    await p.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', '## Pasted\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n1. x\n2. y\n\n> quote\n\n```sql\nselect 1\n```'); document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
    await saved(p); const t = (await types()).slice(-5); ok(t.includes('table') && t.includes('orderedList') && t.includes('blockquote') && t.includes('codeBlock'), t.join());
  });
  await check('pasted image is stored as a file', async () => {
    await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 40, 30); const b = await new Promise((r) => c.toBlob(r)); const d = new DataTransfer(); d.items.add(new File([b], 'pic.png', { type: 'image/png' })); document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
    await p.waitForSelector('.pic img'); await saved(p); const src = (await data()).doc.find((b) => b.type === 'image').attrs.src; ok(/^\/assets\/.+\.png$/.test(src)); if (!web) eq((await fetch(app.url + src)).status, 200); await p.waitForFunction(() => document.querySelector('.pic img').naturalWidth > 0);
  });
  await check('undo and redo', async () => {
    await p.keyboard.press('Control+End'); await sleep(500); const before = JSON.stringify((await data()).doc); await p.keyboard.type('zzz'); await saved(p); ok(JSON.stringify((await data()).doc) !== before);
    await p.keyboard.press('Control+z'); await saved(p); eq(JSON.stringify((await data()).doc).includes('zzz'), false); await p.keyboard.press('Control+y'); await saved(p); ok(JSON.stringify((await data()).doc).includes('zzz'));
  });
  await check('moving a block with Alt+Up', async () => { await p.locator('.ProseMirror > p').first().click(); const a = await types(); await p.keyboard.press('Alt+ArrowUp'); await saved(p); const b = await types(); eq([b[0], b[1]], [a[1], a[0]]); });
  await check('the last keystroke survives leaving the page at once', async () => {
    await p.locator('.ProseMirror > p').first().click(); await p.keyboard.press('End'); await p.keyboard.type(' LASTWORD'); await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.home'); await sleep(500);
    ok(JSON.stringify((await data()).doc).includes('LASTWORD')); await p.evaluate((i) => { location.hash = `#/p/${i}`; }, id); await p.waitForSelector('.ProseMirror'); ok((await p.locator('.ProseMirror').textContent()).includes('LASTWORD'));
  });
  await check('a reload shows exactly the same document', async () => { await saved(p); const a = await p.evaluate(() => JSON.stringify(window.unlined.page().session.blocks())); await p.reload(); await p.waitForSelector('.ProseMirror'); eq(await p.evaluate(() => JSON.stringify(window.unlined.page().session.blocks())), a); });
  await check('colour and size of selected words, from the bar and the keyboard', async () => {
    const first = p.locator('.ProseMirror > p').first(), words = () => p.evaluate(() => [...document.querySelectorAll('.ProseMirror [data-c], .ProseMirror [data-fs]')].map((s) => [s.textContent, s.dataset.c ?? null, s.dataset.fs ?? null])), bar = p.locator('.docbar');
    await first.click(); await sleep(260); /* for 200 ms after it gets the keyboard, ProseMirror undoes a jump to the very start, which some browsers do by themselves */ await p.keyboard.press('Home'); await p.keyboard.type('Tinted '); await p.keyboard.press('Home'); for (let i = 0; i < 6; i++) await p.keyboard.press('Shift+ArrowRight');
    await bar.getByRole('button', { name: 'Text colour' }).click(); await p.locator('.swatches').getByRole('button', { name: 'green', exact: true }).click(); eq(await words(), [['Tinted', 'green', null]]); eq(await p.evaluate(() => getComputedStyle(document.querySelector('[data-c=green]')).color), 'rgb(121, 198, 138)');
    await p.keyboard.press('Control+Shift+Period'); await p.keyboard.press('Control+Shift+Period'); await p.keyboard.press('Control+Shift+Comma'); const [[, c, up]] = await words(); eq(c, 'green'); ok(Number(up) >= 18, `larger: ${up}`); eq(await p.evaluate(() => getComputedStyle(document.querySelector('[data-fs]')).fontSize), `${up}px`);
    await p.keyboard.press('Control+Shift+Comma'); await saved(p); const d = await data(); ok(JSON.stringify(d.doc).includes('"textStyle"'), 'kept in the page');
    await bar.getByRole('button', { name: 'Text size' }).click(); await p.getByRole('menuitem', { name: '24', exact: true }).click(); eq(await words(), [['Tinted', 'green', '24']]); await saved(p);
  });
  await check('what is typed next takes the chosen colour, and white takes it away', async () => {
    await p.locator('.ProseMirror > p').last().click(); await p.keyboard.press('End'); await p.locator('.docbar').getByRole('button', { name: 'Text colour' }).click(); await p.locator('.swatches').getByRole('button', { name: 'red', exact: true }).click(); await p.keyboard.type(' crimson'); eq(await p.locator('.ProseMirror [data-c=red]').textContent(), ' crimson');
    for (let i = 0; i < 8; i++) await p.keyboard.press('Shift+ArrowLeft'); await p.waitForSelector('.bubble'); await p.locator('.bubble').getByRole('button', { name: 'Text colour' }).click(); await p.locator('.swatches').getByRole('button', { name: 'white', exact: true }).click(); eq(await p.locator('.ProseMirror [data-c=red]').count(), 0); ok((await p.locator('.ProseMirror').textContent()).includes(' crimson')); await saved(p);
  });
  await check('outline lists headings and jumps', async () => { await p.getByRole('button', { name: 'Outline' }).click(); eq(await p.locator('.outline button').allTextContents(), ['Overview', 'Pasted']); await p.locator('.outline button').last().click(); });
  await check('export to Markdown and back keeps the content', async () => {
    await p.keyboard.press('Control+Shift+E'); await p.getByText('Document', { exact: true }).last().click(); await p.getByText('Markdown', { exact: true }).click();
    const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export', exact: true }).last().click()]);
    const md = (await import('node:fs')).readFileSync(await dl.path(), 'utf8');
    for (const s of ['# Checkout plan', '**bold**', '- [ ] do it', '```sql', '| A', '![', '> quote']) ok(md.includes(s), `missing ${s} in:\n${md.slice(0, 900)}`);
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.home');
    await p.locator('.home input[type=file]').setInputFiles({ name: 'Round trip.md', mimeType: 'text/markdown', buffer: Buffer.from(md) });
    await p.getByRole('link', { name: 'Round trip' }).waitFor(); const row = (await app.api('GET', '/library')).pages.find((x) => x.title === 'Round trip'), back = await app.api('GET', `/pages/${row.id}`);
    const all = back.doc.map(textOf).join(' '); for (const s of ['Overview', 'select 1', 'do it', 'LASTWORD', 'quote', 'Tinted', 'crimson']) ok(all.includes(s), `lost ${s}`); ok(back.doc.filter((b) => b.type === 'table').length === 2, 'tables');
  });
}, { web });
