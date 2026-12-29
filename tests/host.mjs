// Another app on another site, for tests of the embedded board: a page to put it on, and a server that
// passes messages between the people in a room, which is all a board needs.
import { createHash } from 'node:crypto';
import http from 'node:http';
export function startHost(port) {
  const rooms = new Map(), net = { drop: () => false }, all = new Set();
  const s = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/pic.png' || u.pathname === '/closed.png') { r.writeHead(200, { 'content-type': 'image/png', ...(u.pathname === '/pic.png' ? { 'access-control-allow-origin': '*' } : {}) }); return r.end(net.picture); }
    const strict = u.searchParams.has('isolated') ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : {};
    r.writeHead(u.pathname === '/' ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', ...strict });
    r.end('<!doctype html><title>A meeting</title><link rel="icon" href="data:,"><style>body{margin:0;display:flex;height:100vh}#a,#b{flex:1;min-width:0;height:100%}#b:empty{display:none}</style><div id="a"></div><div id="b"></div>');
  });
  s.on('upgrade', (q, sock) => {
    const room = q.url;
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
    if (!rooms.has(room)) rooms.set(room, new Set());
    rooms.get(room).add(sock); all.add(sock);
    let buf = Buffer.alloc(0);
    sock.on('error', () => {}); sock.on('close', () => { rooms.get(room).delete(sock); all.delete(sock); });
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) return;
        let n = buf[1] & 127, at = 2;
        if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); at = 10; }
        if (buf.length < at + 4 + n) return;
        const mask = buf.subarray(at, at + 4), body = Buffer.from(buf.subarray(at + 4, at + 4 + n)), op = buf[0] & 15;
        for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
        buf = buf.subarray(at + 4 + n);
        if (op === 8) return sock.end();
        if (op !== 1) continue;
        const text = body.toString();
        net.sent = (net.sent ?? 0) + 1; net.longest = Math.max(net.longest ?? 0, n);
        if (net.drop(text)) continue;
        const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : (() => { const h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); return h; })();
        for (const o of rooms.get(room)) if (o !== sock) o.write(Buffer.concat([head, body]));
      }
    });
  });
  return new Promise((ok) => s.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${port}`, net, cut: () => { for (const x of all) x.destroy(); }, stop: () => new Promise((d) => { for (const x of all) x.destroy(); s.closeAllConnections(); s.close(d); }) })));
}
