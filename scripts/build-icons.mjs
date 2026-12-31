// Packs icon outlines into small JSON files the app loads on demand.
// Outlines: Lucide (ISC), Simple Icons (CC0) and, for AI companies that are not among those, Lobe Icons (MIT).
// Cloud service tiles are drawn by the app from these.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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

// Logos of AI companies and tools: name -> [title, colour, outlines]. An outline is a path, or [path, opacity].
const lobe = path.join(path.dirname(req.resolve('@lobehub/icons-static-svg/package.json')), 'icons');
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, ''), known = new Set(Object.values(index).map((b) => plain(b[0])));
/** Already there under another name, which the app knows about. */
const DOUBLE = new Set(['gemini', 'mistral', 'wandb', 'bilibiliindex']);
const NAMED = { ace: 'ACE', aws: 'AWS', microsoft: 'Microsoft', xai: 'xAI', upstage: 'Upstage', phind: 'Phind', stability: 'Stability AI', together: 'Together AI', fal: 'fal.ai', featherless: 'Featherless AI', sakana: 'Sakana AI', bfl: 'Black Forest Labs (FLUX)', lambda: 'Lambda Cloud', xuanyuan: 'Xuanyuan', aistudio: 'Google AI Studio', bedrock: 'Amazon Bedrock', azureai: 'Azure AI', vertexai: 'Vertex AI', leptonai: 'Lepton AI', briaai: 'BRIA AI', pydanticai: 'Pydantic AI', huaweicloud: 'Huawei Cloud', tencentcloud: 'Tencent Cloud', baiducloud: 'Baidu Cloud', codeflicker: 'CodeFlicker', workersai: 'Cloudflare Workers AI', openwebui: 'Open WebUI', roocode: 'Roo Code', inference: 'Inference.net', ionet: 'io.net' };
const ai = {}, left = [];
for (const f of readdirSync(lobe).filter((f) => !/-(color|text|text-cn|brand|brand-color)\.svg$/.test(f))) {
  const slug = f.slice(0, -4), svg = readFileSync(path.join(lobe, f), 'utf8'), title = NAMED[slug] ?? /<title>([^<]*)/.exec(svg)?.[1] ?? slug;
  if (DOUBLE.has(slug) || index[slug] || known.has(plain(title))) continue;
  // Only plain outlines in the usual box can be drawn. A few use masks or colour runs instead.
  if (!/viewBox="0 0 24 24"/.test(svg) || !/<svg[^>]*fill="currentColor"[^>]*>/.test(svg) || /transform=|clip-path|mask|stroke=|<(g|rect|circle|ellipse|defs)\b/.test(svg) || !/^[\x20-\x7e]+$/.test(title)) { left.push(slug); continue; }
  const shapes = [...svg.matchAll(/<path\b[^>]*>/g)].map(([p]) => { const d = / d="([^"]+)"/.exec(p)[1], o = +(/ (?:fill-)?opacity="([^"]+)"/.exec(p)?.[1] ?? 1); return o === 1 ? d : [d, o]; });
  let hex = '000000';
  try { hex = [...readFileSync(path.join(lobe, `${slug}-color.svg`), 'utf8').matchAll(/(?:fill|stop-color)="#([0-9a-f]{6}|[0-9a-f]{3})"/gi)].map((m) => (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toUpperCase()).find((h) => h !== 'FFFFFF') ?? hex; } catch { /* black and white */ }
  ai[slug] = [title.replace('&amp;', '&'), hex, shapes, /<svg[^>]*fill-rule="evenodd"/.test(svg) ? 1 : 0];
}
writeFileSync(new URL('ai.json', out), JSON.stringify(ai));
console.log(`${Object.keys(line).length} line icons, ${Object.keys(index).length} logos, ${Object.keys(ai).length} more for AI (left out: ${left.join(' ')})`);
