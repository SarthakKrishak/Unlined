// Items from other people's computers are rebuilt field by field before they are used, so that nothing
// unexpected reaches the drawing code. Pictures may only be data or https, and links only web or mail.
// Items pasted into someone's own page go through the same, but may also use what is stored there, at any length.
import type { Entry } from '../../sdk/unlined-sdk.js';
import type { Anchor, El } from '../../shared/types.ts';
import { canTurn } from '../canvas/turn.ts';
import { ASSET_NAME } from '../../shared/page.ts';

const FAR = 1e7, num = (v: unknown, d = 0, lo = -FAR, hi = FAR) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const pt = (v: unknown): [number, number] | undefined => (Array.isArray(v) && v.length === 2 ? [num(v[0]), num(v[1])] : undefined);
const strictId = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) && v !== '__proto__' ? v : undefined);
const color = (v: unknown, d: string) => (typeof v === 'string' && /^(#[0-9a-f]{3,8}|[a-z][a-z -]{1,30})$/i.test(v) && !(v.toLowerCase() in Object.prototype) ? v : d);
const strictIcon = (v: unknown) => (typeof v === 'string' && /^[\w .:+-]{1,80}$/.test(v) && !(v in Object.prototype) ? v : undefined);
export const goodLink = (v: unknown): v is string => typeof v === 'string' && v.length < 4000 && /^(https?:\/\/|mailto:)/i.test(v);
export const goodPicture = (v: unknown): v is string => typeof v === 'string' && (/^data:image\/(png|jpeg|gif|webp|avif|svg\+xml)[;,]/i.test(v) ? v.length < 8e6 : v.length < 4000 && /^https:\/\//i.test(v));

const SHAPES = ['rectangle', 'ellipse', 'circle', 'oval', 'diamond', 'cylinder', 'document', 'hexagon', 'parallelogram', 'star', 'trapezoid', 'triangle', 'cloud'] as const;
const FILLS = ['none', 'soft', 'solid', 'hatch', 'cross', 'dots'] as const;
const FACES = ['hand', 'sans', 'mono'] as const, DASHES = ['solid', 'dashed', 'dotted'] as const, HEADS = ['none', 'arrow', 'triangle', 'dot', 'bar'] as const;

const ownPicture = (v: unknown): v is string => typeof v === 'string' && ((v.startsWith('/assets/') && ASSET_NAME.test(v.slice(8))) || /^(data:image\/|https?:\/\/)/i.test(v));
/** Anything but code. What a link may open is decided once more when it is clicked. */
const ownLink = (v: unknown): v is string => typeof v === 'string' && !/^[\s\0-\x1f]*(javascript|vbscript|data|blob|file):/i.test(v);
const ownName = (v: unknown) => (typeof v === 'string' && v && v.length <= 200 && !(v in Object.prototype) ? v : undefined);

/** An item from somebody else. */
export const clean = (e: unknown): El | null => rebuilt(e, false);
/** An item pasted into a page that belongs to whoever pastes it. */
export const cleanOwn = (e: unknown): El | null => rebuilt(e, true);
function rebuilt(e: any, own: boolean): El | null {
  const id = own ? ownName : strictId, icon = own ? ownName : strictIcon;
  if (!e || typeof e !== 'object' || !id(e.id)) return null;
  const cap = (n: number) => (own ? Infinity : n);
  const o: any = { id: e.id, type: e.type, x: num(e.x), y: num(e.y), w: num(e.w, 0, 0), h: num(e.h, 0, 0), z: num(e.z) };
  const keep = (k: string, v: unknown) => { if (v !== undefined) o[k] = v; }, flag = (k: string) => { if (typeof e[k] === 'boolean') o[k] = e[k]; };
  keep('group', id(e.group)); if (e.locked === true) o.locked = true;
  if (e.opacity !== undefined) o.opacity = num(e.opacity, 1, 0, 1);
  if (goodLink(e.link) || (own && ownLink(e.link))) o.link = e.link;
  if (e.rot !== undefined && canTurn(o)) { const r = num(e.rot, 0, -360, 360); if (r) o.rot = r; }
  const words = () => {
    keep('text', str(e.text, cap(20_000))); if (FACES.includes(e.face)) o.face = e.face; if (e.fs !== undefined) o.fs = num(e.fs, 16, 2, 2000);
    if (['left', 'center', 'right'].includes(e.align)) o.align = e.align; flag('bold'); if (e.tex === true) o.tex = true; if (e.tc !== undefined) o.tc = color(e.tc, 'ink');
  };
  switch (e.type) {
    case 'shape': o.shape = pick(e.shape, SHAPES, 'rectangle'); o.color = color(e.color, 'ink'); o.fill = pick(e.fill, FILLS, 'soft'); o.sw = num(e.sw, 1.5, 0, 100); o.dash = pick(e.dash, DASHES, 'solid'); flag('round'); words(); break;
    case 'text': words(); o.text ??= ''; flag('auto'); break;
    case 'note': o.color = color(e.color, 'yellow'); words(); break;
    case 'draw': {
      if (!Array.isArray(e.pts) || e.pts.length < 3 || e.pts.length > cap(300_000)) return null;
      o.pts = e.pts.slice(0, e.pts.length - (e.pts.length % 3)).map((v: unknown) => num(v)); o.color = color(e.color, 'ink'); o.sw = num(e.sw, 3, 0.1, 200); break;
    }
    case 'line': {
      const a = pt(e.a), b = pt(e.b); if (!a || !b) return null;
      o.a = a; o.b = b; keep('bend', pt(e.bend));
      for (const k of ['from', 'to'] as const) if (e[k] && id(e[k].id)) o[k] = { id: e[k].id, fx: num(e[k].fx, 0.5, -10, 10), fy: num(e[k].fy, 0.5, -10, 10) } satisfies Anchor;
      if (Array.isArray(e.path) && e.path.length < cap(200)) { const p = e.path.map(pt); if (p.length > 1 && p.every(Boolean)) o.path = p; }
      o.route = pick(e.route, ['elbow', 'straight', 'arc'], 'straight'); o.h1 = pick(e.h1, HEADS, 'none'); o.h2 = pick(e.h2, HEADS, 'none'); o.color = color(e.color, 'ink'); o.sw = num(e.sw, 1.5, 0.1, 100); o.dash = pick(e.dash, DASHES, 'solid');
      keep('label', str(e.label, cap(2000))); if (FACES.includes(e.face)) o.face = e.face; if (e.fs !== undefined) o.fs = num(e.fs, 14, 2, 2000); break;
    }
    case 'figure': o.name = str(e.name, cap(300)) ?? 'Figure'; if (e.color !== undefined) o.color = color(e.color, 'ink'); break;
    case 'diagram': {
      o.kind = pick(e.kind, ['flow', 'cloud', 'erd', 'sequence', 'bpmn'], 'flow'); o.code = str(e.code, cap(200_000)) ?? ''; keep('name', str(e.name, cap(300))); if (e.k !== undefined) o.k = num(e.k, 1, 0.01, 100);
      if (e.moved && typeof e.moved === 'object') { const l = Object.entries(e.moved).slice(0, cap(5000)).map(([k, v]) => [k, pt(v)] as const).filter(([k, v]) => v && k !== '__proto__'); if (l.length) o.moved = Object.fromEntries(l); } break;
    }
    case 'icon': o.icon = icon(e.icon) ?? 'box'; if (e.color !== undefined) o.color = color(e.color, 'ink'); keep('label', str(e.label, cap(2000))); if (FACES.includes(e.face)) o.face = e.face; break;
    case 'table': {
      if (!Array.isArray(e.cells) || !Array.isArray(e.cells[0])) return null;
      const n = Math.min(e.cells[0].length, cap(200)), rows = e.cells.slice(0, cap(2000)) as unknown[];
      if (!n || rows.length * n > cap(20_000)) return null;
      o.cells = rows.map((r) => Array.from({ length: n }, (_, c) => str(Array.isArray(r) ? r[c] : '', cap(5000)) ?? ''));
      o.cols = Array.from({ length: n }, (_, c) => num(e.cols?.[c], 150, 10, 5000)); o.rows = rows.map((_, r) => num(e.rows?.[r], 40, 0, 5000));
      o.look = pick(e.look, ['clean', 'bold', 'lines'], 'clean'); o.color = color(e.color, 'ink'); o.head = e.head !== false; if (e.side === true) o.side = true;
      if (FACES.includes(e.face)) o.face = e.face; if (e.fs !== undefined) o.fs = num(e.fs, 16, 2, 2000); if (['left', 'center', 'right'].includes(e.align)) o.align = e.align; if (e.tc !== undefined) o.tc = color(e.tc, 'ink'); break;
    }
    case 'image': if (!goodPicture(e.src) && !(own && ownPicture(e.src))) return null; o.src = e.src; keep('alt', str(e.alt, cap(1000))); break;
    case 'code': o.code = str(e.code, cap(200_000)) ?? ''; o.lang = str(e.lang, 40) ?? 'typescript'; break;
    case 'device': o.device = pick(e.device, ['phone', 'tablet', 'browser', 'laptop'], 'phone'); break;
    default: return null;
  }
  return o as El;
}
/** The entries of a message or of saved content that can be used. */
export function cleanEntries(list: unknown): Entry[] {
  const out: Entry[] = [];
  if (Array.isArray(list)) for (const x of list) {
    if (!Array.isArray(x) || !strictId(x[0]) || !Array.isArray(x[1]) || !Number.isSafeInteger(x[1][0]) || x[1][0] < 0 || x[1][0] > 1e14 || typeof x[1][1] !== 'string' || x[1][1].length > 40) continue;
    if (x[2] === null) { out.push([x[0], [x[1][0], x[1][1]], null]); continue; }
    const el = clean(x[2]);
    if (el && el.id === x[0]) out.push([x[0], [x[1][0], x[1][1]], el]);
  }
  return out;
}
