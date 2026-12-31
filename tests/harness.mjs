// Starts a private copy of the app, and a browser to drive it: either the local server on a throwaway
// folder, or the website build with its pages in a throwaway browser profile.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';
import { serve } from './static.mjs';
const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const root = here;
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Some numbers belong to other services, and browsers refuse to open them. */
const REFUSED = [1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080];
export const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(REFUSED.includes(port) ? freePort() : port)); }); });

export async function startApp() {
  const root = path.resolve(process.env.APP ?? here); // another version of the server and its build, to compare with
  if (!existsSync(path.join(root, 'dist/index.html'))) throw new Error('Run npm run build first');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'unlined-test-')), port = await freePort(), url = `http://localhost:${port}`;
  const env = { ...process.env, UNLINED_VAULT: path.join(dir, 'vault'), UNLINED_CACHE: path.join(dir, 'cache'), UNLINED_CONFIG: path.join(dir, 'config.json'), UNLINED_PORT: String(port) };
  let kid = null, err = '';
  const app = {
    url, dir, vault: env.UNLINED_VAULT, errors: () => err,
    async start(o = {}) {
      kid = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], { cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'] });
      kid.stderr.on('data', (d) => { err += d; });
      const t = Date.now(), me = kid; let last = '', code = 'still running'; me.once('exit', (c, s) => { code = `ended with ${c ?? s}`; });
      while (Date.now() - t < 15000) { try { const r = await fetch(`${url}/api/ping`, { signal: AbortSignal.timeout(1000) }), j = await r.json(); if (j.ready || (o.broken && j.error)) return; last = JSON.stringify(j); } catch (e) { last = String(e.cause?.code ?? e.message); } await sleep(40); }
      throw new Error(`Server did not start in ${Date.now() - t} ms on ${url}; process ${code}; last answer ${last}; output: ${err}`);
    },
    /** Ends the process at once, with no chance to tidy up. */
    async kill() { const k = kid; kid = null; if (k) { const gone = new Promise((ok) => k.once('exit', ok)); k.kill('SIGKILL'); await gone; } },
    async stop() { await app.kill(); for (let i = 0; i < 10; i++) { try { rmSync(dir, { recursive: true, force: true }); return; } catch { await sleep(100); } } },
    api: async (method, p, body) => { const r = await fetch(`${url}/api${p}`, { method, headers: { 'x-client': 'test', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(`${p}: ${j.error}`); return j; },
    files: () => readdirSync(env.UNLINED_VAULT, { recursive: true }).map(String).filter((f) => f.endsWith('.unlined') && !f.startsWith('.unlined')).map((f) => f.replaceAll('\\', '/')).sort(),
    read: (f) => readFileSync(path.join(env.UNLINED_VAULT, f), 'utf8'),
  };
  process.once('exit', () => kid?.kill('SIGKILL')); // a test that crashes must not leave its server running
  await app.start();
  return app;
}
/** The website. There is no server to ask, so questions about pages go through a tab of their own. */
export async function startSite() {
  const dir = path.resolve(process.env.SITE ?? path.join(root, 'dist-web')); // another build, to compare with
  if (!existsSync(path.join(dir, 'index.html'))) throw new Error('Run npm run build:web first');
  const port = await freePort(), url = `http://localhost:${port}`;
  const front = {};
  let site = await serve(dir, port, root, front), tab = null;
  const app = {
    url, web: true, port, front,
    async use(ctx) { tab = await ctx.newPage(); await tab.goto(`${url}/#/trash`); await tab.waitForSelector('.home'); return tab; },
    api: (method, p, body) => tab.evaluate(([m, p, b]) => window.unlined.api(m, p, b), [method, p, body]),
    files: async () => (await app.api('GET', '/library')).pages.map((p) => `${p.folder ? `${p.folder}/` : ''}${p.title}.unlined`).sort(),
    offline: async () => { await site.stop(); }, online: async () => { site = await serve(dir, port, root, front); },
    stop: async () => { await site.stop(); },
  };
  return app;
}
export const textOf = (b) => (b.text ?? '') + (b.content ?? []).map(textOf).join('') ;
/** ONLY=words runs just the checks with those words in their name. It suits checks that do not build on earlier ones.
 *  SLOW=6 runs the pages as on a computer that is six times slower. */
const SLOW = Number(process.env.SLOW) || 1;
export async function suite(name, run, o = {}) {
  const app = await (o.web ? startSite() : startApp()), browser = await openBrowser(), ctx = await browser.newContext({ viewport: { width: 1400, height: 880 }, permissions: ['clipboard-read', 'clipboard-write'] });
  let pass = 0; const fails = [], problems = [];
  const open = async (hash = '') => {
    const p = await ctx.newPage();
    p.setDefaultTimeout(6000 * SLOW);
    if (SLOW > 1) await (await ctx.newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    p.on('pageerror', (e) => problems.push(`page error: ${e.stack?.slice(0, 500)}`));
    p.on('console', (m) => { if (m.type() === 'error' && !o.expected?.test(m.text()) && !(o.allowNetwork && /Failed to load resource|ERR_|EventSource/.test(m.text()))) problems.push(`console: ${m.text().slice(0, 300)}`); });
    await p.goto(`${app.url}/${hash}`);
    await p.waitForSelector('.app');
    return p;
  };
  const check = async (what, fn) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(what)) return; try { await fn(); pass++; console.log(`  ok    ${what}`); } catch (e) { fails.push(what); console.log(`  FAIL  ${what}\n        ${String(e.message ?? e).split('\n').slice(0, 6).join('\n        ')}`); if (process.env.SHOTS) for (const [i, p] of ctx.pages().entries()) await p.screenshot({ path: path.join(process.env.SHOTS, `fail-${name}-${fails.length}-${i}.png`) }).catch(() => {}); } };
  if (o.web) { name += ' (website)'; await app.use(ctx); }
  try { console.log(name); await run({ app, browser, ctx, open, check }); } catch (e) { fails.push('suite stopped early'); console.log(e); }
  if (problems.length) { fails.push('errors in the browser'); console.log([...new Set(problems)].slice(0, 6).join('\n')); }
  await browser.close(); await app.stop();
  console.log(`${name}: ${pass} passed, ${fails.length} failed`);
  return fails.length;
}
export const saved = async (p) => { await p.waitForFunction(() => { const s = window.unlined.page()?.session; return s && s.state === 'saved' && !s.pending(); }); };
export const idOf = (p) => p.evaluate(() => window.unlined.page().session.id);
/** Long values are shown from shortly before the first difference. */
export function eq(a, b, note = '') {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x === y) return;
  let i = 0;
  while (x && y && x[i] === y[i]) i++;
  const cut = (s) => (s && s.length > 300 ? `${i > 60 ? '…' : ''}${s.slice(Math.max(0, i - 60), i + 240)}` : s);
  throw new Error(`${note} expected ${cut(y)} but got ${cut(x)}`);
}
export function ok(v, note) { if (!v) throw new Error(note ?? 'was not true'); }
