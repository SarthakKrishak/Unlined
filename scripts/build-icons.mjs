// Packs icon outlines into small JSON files the app loads on demand.
// Outlines: Lucide (ISC) and Simple Icons (CC0). Cloud service tiles are drawn by the app from these.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const out = new URL('../public/icons/', import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const n = (v) => +(+v).toFixed(3);
/** Paths are joined into one string, so each has to start with an absolute move. */
function absolute(d) {
  const num = '[+-]?(?:\\d*\\.\\d+|\\d+\\.?)', m = new RegExp(`^\\s*m\\s*(${num})[\\s,]*(${num})\\s*,?\\s*`).exec(d);
  if (!m) return d;
  const rest = d.slice(m[0].length);
  return `M${m[1]} ${m[2]}${/^[+-.\d]/.test(rest) ? 'l' : ''}${rest}`;
}
function toPath([tag, a]) {
  switch (tag) {
    case 'path': return absolute(a.d);
    case 'line': return `M${a.x1} ${a.y1}L${a.x2} ${a.y2}`;
    case 'polyline': return 'M' + a.points.trim().replace(/\s+/g, ' ');
    case 'polygon': return 'M' + a.points.trim().replace(/\s+/g, ' ') + 'Z';
    case 'circle': case 'ellipse': {
      const rx = +(a.rx ?? a.r), ry = +(a.ry ?? a.r), cx = +a.cx, cy = +a.cy;
      return `M${n(cx - rx)} ${cy}a${rx} ${ry} 0 1 0 ${n(rx * 2)} 0a${rx} ${ry} 0 1 0 ${n(-rx * 2)} 0Z`;
    }
    case 'rect': {
      const x = +(a.x ?? 0), y = +(a.y ?? 0), w = +a.width, h = +a.height, r = Math.min(+(a.rx ?? a.ry ?? 0), w / 2, h / 2);
      if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
      return `M${n(x + r)} ${y}h${n(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${n(2 * r - w)}a${r} ${r} 0 0 1 ${-r} ${-r}v${n(2 * r - h)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
    }
    default: throw new Error('Unhandled ' + tag);
  }
}
const nodes = JSON.parse(readFileSync(req.resolve('lucide-static/icon-nodes.json'), 'utf8'));
const tags = JSON.parse(readFileSync(req.resolve('lucide-static/tags.json'), 'utf8'));
const line = {};
for (const [name, parts] of Object.entries(nodes)) line[name] = [parts.map(toPath).join(''), (tags[name] ?? []).slice(0, 6).join(' ')];
writeFileSync(new URL('line.json', out), JSON.stringify(line));

const simple = await import('simple-icons');
const shards = {}, index = {};
for (const i of Object.values(simple)) {
  if (!i?.slug || !i.path) continue;
  const k = /^[a-z]/.test(i.slug) ? i.slug[0] : '0';
  (shards[k] ??= {})[i.slug] = i.path;
  index[i.slug] = [i.title, i.hex];
}
for (const [k, v] of Object.entries(shards)) writeFileSync(new URL(`brand-${k}.json`, out), JSON.stringify(v));
writeFileSync(new URL('brands.json', out), JSON.stringify(index));
console.log(`${Object.keys(line).length} line icons, ${Object.keys(index).length} logos`);
