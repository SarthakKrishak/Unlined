// Compression with what the browser has built in, and a small reader and writer for .zip files.
const through = (data: BlobPart, s: ReadableWritablePair<any, any>) => new Response(new Blob([data]).stream().pipeThrough(s));
export const gzip = async (s: string) => new Uint8Array(await through(s, new CompressionStream('gzip')).arrayBuffer());
export const gunzip = (b: Uint8Array<ArrayBuffer>) => through(b, new DecompressionStream('gzip')).text();

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

const LIMIT = 0xffffffff;
export class ZipWriter {
  private parts: Blob[] = []; private dir: Uint8Array<ArrayBuffer>[] = []; private size = 0; private n = 0;
  async add(name: string, data: Uint8Array<ArrayBuffer>, at: number, squeeze = true) {
    const path = new TextEncoder().encode(name), body = squeeze ? new Uint8Array(await through(data, new CompressionStream('deflate-raw')).arrayBuffer()) : data, d = new Date(Math.max(at, 315619200000));
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), day = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    // The part both headers share. Bit 11 says the name is UTF-8.
    const common = (v: DataView, o: number) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 4, squeeze ? 8 : 0, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, day, true); v.setUint32(o + 10, crc32(data), true); v.setUint32(o + 14, body.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, path.length, true); };
    const local = new Uint8Array(30 + path.length), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); common(lv, 4); local.set(path, 30);
    const entry = new Uint8Array(46 + path.length), ev = new DataView(entry.buffer);
    ev.setUint32(0, 0x02014b50, true); ev.setUint16(4, 20, true); common(ev, 6); ev.setUint32(42, this.size, true); entry.set(path, 46);
    if (this.size + body.length > LIMIT - 1e8 || this.n >= 65000) throw new Error('This is too much for one backup file. Keep a copy in a folder instead');
    this.parts.push(new Blob([local, body])); this.dir.push(entry); this.size += local.length + body.length; this.n++;
  }
  finish(): Blob {
    const len = this.dir.reduce((s, d) => s + d.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, this.n, true); v.setUint16(10, this.n, true); v.setUint32(12, len, true); v.setUint32(16, this.size, true);
    return new Blob([...this.parts, ...this.dir, end], { type: 'application/zip' });
  }
}
export interface ZipEntry { name: string; read(): Promise<Blob> }
export async function readZip(file: Blob): Promise<ZipEntry[]> {
  const bad = () => new Error('This is not a backup file, or it is damaged');
  const tail = file.slice(Math.max(0, file.size - 65557)), t = new DataView(await tail.arrayBuffer());
  let e = t.byteLength - 22;
  while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw bad();
  const n = t.getUint16(e + 10, true), at = t.getUint32(e + 16, true), v = new DataView(await file.slice(at, at + t.getUint32(e + 12, true)).arrayBuffer()), out: ZipEntry[] = [];
  for (let i = 0, p = 0; i < n; i++) {
    if (p + 46 > v.byteLength || v.getUint32(p, true) !== 0x02014b50) throw bad();
    const how = v.getUint16(p + 10, true), sum = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), len = v.getUint16(p + 28, true), start = v.getUint32(p + 42, true), name = new TextDecoder().decode(new Uint8Array(v.buffer, p + 46, len));
    p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (name.endsWith('/')) continue;
    out.push({ name, async read() {
      const h = new DataView(await file.slice(start, start + 30).arrayBuffer()), from = start + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = file.slice(from, from + size);
      const data = how === 0 ? raw : how === 8 ? await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob() : null;
      if (!data || crc32(new Uint8Array(await data.arrayBuffer())) !== sum) throw new Error(`${name} is damaged in this backup`);
      return data;
    } });
  }
  return out;
}
