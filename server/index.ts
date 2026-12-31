// A small HTTP server that only this computer can reach.
import { spawn } from 'node:child_process';
import { createReadStream, promises as fs, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, IMAGE_EXT } from '../shared/page.ts';
import { findRoute } from '../shared/routes.ts';
import { Vault } from './vault.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..');
const DIST = path.join(APP, 'dist');
const CONFIG = process.env.UNLINED_CONFIG ?? path.join(APP, 'unlined.config.json');
const CACHE = process.env.UNLINED_CACHE ?? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), '.cache'), 'Unlined');

const config: { vault?: string; port?: number } = (() => { try { return JSON.parse(readFileSync(CONFIG, 'utf8')); } catch { return {}; } })();
const PORT = +(process.env.UNLINED_PORT ?? config.port ?? 4747);
const FOLDER = process.env.UNLINED_VAULT ?? config.vault ?? path.join(os.homedir(), 'Documents', 'Unlined');
let vault: Vault;
// A big folder takes a while to read the first time. The server answers at once and says how far it has got.
const start = { ready: false, done: 0, total: 0, error: '' };
let began!: () => void;
const opened = new Promise<void>((ok) => { began = ok; });
async function openVault() {
  try {
    vault = await Vault.open(FOLDER, CACHE, (done, total) => { start.done = done; start.total = total; });
    unsubscribe = vault.on(broadcast);
    start.ready = true;
    console.log(`Pages are stored in ${vault.root}`);
  } catch (e: any) {
    start.error = `The pages folder ${FOLDER} could not be opened: ${e?.message ?? e}`;
    console.error(start.error);
  }
  began();
}
async function whenReady() {
  await opened;
  if (!start.ready) throw new HttpError(503, start.error);
}

const streams = new Set<http.ServerResponse>();
const broadcast = (e: unknown) => { const s = `data: ${JSON.stringify(e)}\n\n`; for (const r of streams) r.write(s); };
let unsubscribe = () => {};
setInterval(() => { for (const r of streams) r.write(': ping\n\n'); }, 25_000).unref();

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  woff2: 'font/woff2', woff: 'font/woff', webmanifest: 'application/manifest+json', map: 'application/json',
};

function body(req: http.IncomingMessage, max = 128 * 1024 * 1024): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const parts: Buffer[] = [];
    let n = 0;
    req.on('data', (c: Buffer) => { n += c.length; if (n > max) { fail(new HttpError(413, 'That is too large')); req.destroy(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', fail);
  });
}
async function json(req: http.IncomingMessage): Promise<any> {
  const b = await body(req);
  if (!b.length) return {};
  try { return JSON.parse(b.toString('utf8')); } catch { throw new HttpError(400, 'Bad request'); }
}
function send(res: http.ServerResponse, data: unknown, status = 200) {
  const s = typeof data === 'string' ? data : JSON.stringify(data ?? { ok: true });
  res.writeHead(status, { 'content-type': MIME.json, 'cache-control': 'no-store' });
  res.end(s);
}

type Handler = (c: { req: http.IncomingMessage; res: http.ServerResponse; p: string[]; q: URLSearchParams }) => Promise<unknown> | unknown;
const routes: [string, RegExp, Handler][] = [];
const on = (method: string, pattern: string, h: Handler) =>
  routes.push([method, new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`), h]);

on('POST', '/api/assets', async ({ req }) => {
  const ext = IMAGE_EXT[String(req.headers['content-type'] ?? '').split(';')[0]];
  if (!ext) throw new HttpError(415, 'Only PNG, JPEG, GIF, WebP, AVIF and SVG images can be added');
  return { src: `/assets/${await vault.saveAsset(await body(req), ext)}` };
});
on('POST', '/api/reveal', async ({ req }) => {
  const b = await json(req);
  const target = b.id ? vault.filePath(String(b.id)) : vault.root;
  if (process.platform === 'win32') spawn('explorer.exe', b.id ? ['/select,', target] : [target], { detached: true, stdio: 'ignore' }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', process.platform === 'darwin' && b.id ? ['-R', target] : [b.id ? path.dirname(target) : target], { detached: true, stdio: 'ignore' }).unref();
});
on('POST', '/api/vault', async ({ req }) => {
  const next = String((await json(req)).path ?? '').trim();
  if (!path.isAbsolute(next)) throw new HttpError(400, 'Enter a full folder path, such as D:\\Notes');
  await opened;
  let other: Vault;
  try { other = await Vault.open(next, CACHE); } catch (e: any) { throw new HttpError(400, `That folder could not be opened: ${e?.message ?? e}`); }
  unsubscribe();
  if (start.ready) await vault.close();
  vault = other;
  start.ready = true; start.error = '';
  unsubscribe = vault.on(broadcast);
  config.vault = vault.root;
  writeFileSync(CONFIG, JSON.stringify(config, null, 2));
  broadcast({ t: 'reset' });
});
on('GET', '/api/events', ({ req, res }) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  res.write('retry: 1000\n\n');
  streams.add(res);
  req.on('close', () => streams.delete(res));
  return res;
});
on('POST', '/api/quit', () => { setTimeout(stop, 150); });
on('GET', '/api/ping', () => ({ app: 'unlined', pid: process.pid, ...start }));
/** These work before the pages folder is open. */
const EARLY = ['/api/ping', '/api/quit', '/api/vault', '/api/events'];

/** What the app's own page may do, the same as on the website. Text or a picture that gets into a page cannot run code or send anything away. */
const PAGE_ONLY = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'strict-origin-when-cross-origin',
};
async function staticFile(res: http.ServerResponse, file: string, cache: string, extra: Record<string, string> = {}) {
  const s = await fs.stat(file).catch(() => null);
  if (!s?.isFile()) return false;
  res.writeHead(200, {
    'content-type': MIME[path.extname(file).slice(1)] ?? 'application/octet-stream', 'content-length': s.size,
    'cache-control': cache, 'x-content-type-options': 'nosniff', ...(file.endsWith('.html') ? PAGE_ONLY : {}), ...extra,
  });
  createReadStream(file).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    // Other websites must not be able to talk to this server, even through a trick DNS name.
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) throw new HttpError(403, 'Forbidden');
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && !req.headers['x-client']) throw new HttpError(403, 'Forbidden');
      for (const [m, re, h] of routes) {
        const hit = m === req.method && re.exec(pathname);
        if (!hit) continue;
        if (!EARLY.includes(pathname)) await whenReady();
        const out = await h({ req, res, p: hit.slice(1), q: url.searchParams });
        if (out !== res) send(res, out);
        return;
      }
      const run = findRoute(req.method ?? '', pathname.slice(4));
      if (run) {
        await whenReady();
        return send(res, await run(vault, req.method === 'POST' ? await json(req) : {}, url.searchParams, String(req.headers['x-client'] ?? '')));
      }
      throw new HttpError(404, 'Not found');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed');
    if (pathname.startsWith('/assets/')) {
      await whenReady();
      const ok = await staticFile(res, vault.assetPath(pathname.slice(8)), 'public, max-age=31536000, immutable', { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
      if (!ok) throw new HttpError(404, 'Not found');
      return;
    }
    const file = path.join(DIST, path.normalize(pathname));
    if (file.startsWith(DIST + path.sep) && pathname !== '/' && await staticFile(res, file, pathname.startsWith('/build/') ? 'public, max-age=31536000, immutable' : 'no-cache')) return;
    if (await staticFile(res, path.join(DIST, 'index.html'), 'no-cache')) return;
    res.writeHead(503, { 'content-type': MIME.html });
    res.end('<p style="font-family:system-ui;padding:3rem">Unlined is not built yet. Run <code>npm run build</code>, then reload.</p>');
  } catch (e: any) {
    const status = e instanceof HttpError ? e.status : e?.code === 'ENOSPC' ? 507 : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, { error: status === 507 ? 'The disk is full' : e?.message ?? 'Something went wrong' }, status);
    else res.end();
  }
});
server.keepAliveTimeout = 60_000;
server.on('error', (e: any) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Unlined may already be running.` : e);
  process.exit(1);
});
// The folder is opened only once the port is ours, so a second copy never touches the files.
server.listen(PORT, '127.0.0.1', () => { console.log(`Unlined is running at http://localhost:${PORT}`); void openVault(); });

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  for (const r of streams) r.end();
  server.close();
  if (start.ready) await vault.close();
  process.exit(0);
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) process.on(s, stop);
