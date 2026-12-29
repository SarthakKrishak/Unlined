// Starts Unlined if it is not running yet, then opens it in its own window.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 18)) { console.error(`Unlined needs Node 22.18 or newer. This is ${process.version}.`); process.exit(1); }
let config = {};
try { config = JSON.parse(readFileSync(process.env.UNLINED_CONFIG ?? path.join(root, 'unlined.config.json'), 'utf8')); } catch { /* defaults */ }
const port = +(process.env.UNLINED_PORT ?? config.port ?? 4747), url = `http://localhost:${port}`;
const up = async () => { try { return (await (await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(800) })).json()).app === 'unlined'; } catch { return false; } };
const run = (cmd) => { const r = spawnSync(cmd, { cwd: root, stdio: 'inherit', shell: true }); if (r.status) process.exit(r.status ?? 1); };

if (!(await up())) {
  if (!existsSync(path.join(root, 'node_modules'))) { console.log('Installing (first run only)…'); run('npm install'); }
  if (!existsSync(path.join(root, 'dist', 'index.html'))) { console.log('Building (first run only)…'); run('npm run build'); }
  const logs = process.env.UNLINED_CACHE ?? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), '.cache'), 'Unlined');
  mkdirSync(logs, { recursive: true });
  const log = openSync(path.join(logs, 'server.log'), 'a');
  spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(root, 'server', 'index.ts')], { cwd: root, detached: true, windowsHide: true, stdio: ['ignore', log, log] }).unref();
  const end = Date.now() + 60_000;
  while (!(await up())) {
    if (Date.now() > end) { console.error(`Unlined did not start. See ${path.join(logs, 'server.log')}`); process.exit(1); }
    await new Promise((ok) => setTimeout(ok, 120));
  }
}
if (!process.argv.includes('--no-open')) {
  const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const browser = process.platform === 'win32' ? pf.flatMap((p) => [path.join(p, 'Google/Chrome/Application/chrome.exe'), path.join(p, 'Microsoft/Edge/Application/msedge.exe')]).find(existsSync) : null;
  if (browser) spawn(browser, [`--app=${url}`], { detached: true, stdio: 'ignore' }).unref();
  else if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
}
console.log(`Unlined is ready at ${url}`);
