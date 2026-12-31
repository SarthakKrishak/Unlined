// Serves the website build the way Vercel does, with the headers from vercel.json.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', woff: 'font/woff', webmanifest: 'application/manifest+json' };
/** `front` lets a test make the front page slow (ms), put a mark in it to tell a new answer from a saved copy, or take away
 *  the files of this build, as a release does. With `before` it acts as the version before this one, whose files have
 *  other addresses. They are gone once that is turned off. */
export function serve(dir, port, root, front = {}) {
  const rules = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8')).headers.map((h) => [new RegExp(`^${h.source}$`), h.headers]);
  const s = http.createServer((q, r) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); const old = p.startsWith('/build/0/'); if (old) p = p.replace('/build/0/', '/build/'); if (p.startsWith('/build/') && old !== !!front.before) p = '/gone';
    const f = path.join(dir, p.endsWith('/') ? `${p}index.html` : p);
    if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile() || (front.replaced && p.startsWith('/build/'))) { r.writeHead(404, { 'content-type': 'text/plain' }); return r.end('Not found'); }
    const h = { 'content-type': MIME[path.extname(f).slice(1)] ?? 'application/octet-stream', 'cache-control': 'public, max-age=0, must-revalidate' };
    for (const [re, l] of rules) if (re.test(p)) for (const x of l) h[x.key.toLowerCase()] = x.value;
    if (front.before && /\.(html|js|css|json)$/.test(f)) { const t = readFileSync(f, 'utf8'), b = JSON.parse(readFileSync(path.join(dir, 'version.json'), 'utf8')).build; r.writeHead(200, { ...h, 'cache-control': 'no-store' }); return r.end(t.replaceAll('/build/', '/build/0/').replaceAll('"build/', '"build/0/').replaceAll('`build/', '`build/0/').replaceAll(b, 'previous')); }
    if (p === '/' && (front.wait || front.mark)) return setTimeout(() => { r.writeHead(200, h); r.end(readFileSync(f, 'utf8').replace('</head>', `<meta name="test" content="${front.mark ?? ''}"></head>`)); }, front.wait ?? 0);
    r.writeHead(200, h); createReadStream(f).pipe(r);
  });
  return new Promise((ok) => s.listen(port, '127.0.0.1', () => ok({ stop: () => new Promise((d) => { s.closeAllConnections(); s.close(d); }) })));
}
