// LaTeX -> plain outlines. This runs in a worker (see store.ts) and knows nothing about the page.
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import { HandlerType, ConfigurationType } from '@mathjax/src/js/input/tex/HandlerTypes.js';
import { Configuration } from '@mathjax/src/js/input/tex/Configuration.js';
import { CommandMap } from '@mathjax/src/js/input/tex/TokenMap.js';
import { TeX } from '@mathjax/src/js/input/tex.js';
import { mathjax } from '@mathjax/src/js/mathjax.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import '@mathjax/src/js/input/tex/base/BaseConfiguration.js';
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js';
import '@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import '@mathjax/src/js/input/tex/braket/BraketConfiguration.js';
import '@mathjax/src/js/input/tex/cancel/CancelConfiguration.js';
import '@mathjax/src/js/input/tex/cases/CasesConfiguration.js';
import '@mathjax/src/js/input/tex/color/ColorConfiguration.js';
import '@mathjax/src/js/input/tex/enclose/EncloseConfiguration.js';
import '@mathjax/src/js/input/tex/gensymb/GensymbConfiguration.js';
import '@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js';
import '@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js';
import '@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js';
import '@mathjax/src/js/input/tex/units/UnitsConfiguration.js';
import '@mathjax/src/js/input/tex/upgreek/UpgreekConfiguration.js';

/** All sizes are thousandths of the letter size. Down is positive, and 0 is the line the letters stand on. */
export interface Outline { d: string; /** A colour set in the formula itself. Without one it takes the colour of the text around it. */ c?: string; /** Drawn as a line this wide, instead of filled. */ sw?: number }
/** Letters the maths typeface does not have, such as other alphabets inside \text{}. */
export interface Letters { s: string; x: number; y: number; w: number; fs: number; bold?: boolean; c?: string }
export interface Maths { w: number; up: number; down: number; shapes: Outline[]; letters: Letters[] }
export type Answer = Maths | { error: string };
export type Side = 'left' | 'center' | 'right';

const LONGEST = 10_000;

// ---------------------------------------------------------------- what people type -> what MathJax reads

const HIGH: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', 'ⁿ': 'n' };
const LOW: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-' };
/** Takes off the marks that say "this is maths" elsewhere. */
export function bare(src: string): string {
  const s = src.trim(), m = /^\$\$([\s\S]+)\$\$$/.exec(s) ?? /^\\\[([\s\S]+)\\\]$/.exec(s) ?? /^\\\(([\s\S]+)\\\)$/.exec(s) ?? /^\$([^$]+)\$$/.exec(s);
  return m ? m[1].trim() : s;
}
/** Splits at line breaks, typed or written as \\, that are not inside braces or a \begin … \end. */
export function rowsOf(src: string): string[] {
  const rows: string[] = [];
  let depth = 0, from = 0;
  for (const m of src.matchAll(/\\begin\b|\\end\b|\\left\b|\\right\b|\\\\(?:\[[^\]]*\])?|\\[^]|[{}]|\n/g)) {
    const t = m[0];
    if (t === '{' || t === '\\begin' || t === '\\left') depth++;
    else if (t === '}' || t === '\\end' || t === '\\right') depth--;
    else if ((t === '\n' || t.startsWith('\\\\')) && depth <= 0) { rows.push(src.slice(from, m.index)); from = m.index + t.length; }
  }
  rows.push(src.slice(from));
  return rows.map((r) => r.trim()).filter(Boolean);
}
export function prepare(src: string, side: Side): string {
  let s = bare(src);
  s = s.replace(/[⁰¹²³⁴-⁹⁺⁻ⁿ]+/g, (r) => `^{${[...r].map((c) => HIGH[c] ?? c).join('')}}`).replace(/[₀-₉₊₋]+/g, (r) => `_{${[...r].map((c) => LOW[c] ?? c).join('')}}`);
  s = s.replace(/(\d\s?)%/g, '$1\\%'); // "20%" means percent. Elsewhere % starts a remark, as in LaTeX.
  const rows = rowsOf(s);
  if (rows.length < 2) return s;
  if (rows.some((r) => /(^|[^\\])&/.test(r.replace(/\\begin[\s\S]*?\\end/g, '')))) return `\\begin{aligned}${rows.join('\\\\')}\\end{aligned}`;
  return side === 'center' ? `\\begin{gathered}${rows.join('\\\\')}\\end{gathered}` : `\\begin{aligned}${rows.map((r) => (side === 'left' ? `&${r}` : `${r}&`)).join('\\\\')}\\end{aligned}`;
}

// ---------------------------------------------------------------- MathJax

// Numbers and names of equations belong to a whole paper. Here each equation stands alone.
new CommandMap('alone', {
  tag(parser: any) { const star = parser.GetStar(), t = parser.GetArgument('\\tag'); parser.string = `\\qquad\\text{${star ? t : `(${t})`}}${parser.string.slice(parser.i)}`; parser.i = 0; },
  label(parser: any) { parser.GetArgument('\\label'); }, notag() {}, nonumber() {},
} as any);
Configuration.create('alone', { [ConfigurationType.HANDLER]: { [HandlerType.MACRO]: ['alone'] }, [ConfigurationType.PRIORITY]: -50 } as any);

const measured = new Map<string, number>();
let ctx: { font: string; measureText(s: string): { width: number } } | null | undefined;
function widthOf(s: string, bold: boolean): number {
  const k = +bold + s;
  let w = measured.get(k);
  if (w === undefined) {
    if (ctx === undefined) ctx = typeof OffscreenCanvas === 'undefined' ? null : (new OffscreenCanvas(1, 1).getContext('2d') as any);
    if (ctx) { ctx.font = lettersFont(100, bold); w = ctx.measureText(s).width * 10; } else w = [...s].length * 550;
    if (measured.size > 5000) measured.clear();
    measured.set(k, w);
  }
  return w;
}
export const lettersFont = (size: number, bold?: boolean) => `${bold ? 700 : 400} ${size}px serif`;

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
adaptor.nodeSize = (n: any) => [widthOf(adaptor.textContent(n), adaptor.getAttribute(n, 'font-weight') === 'bold') / 1000, 1] as any;
const PACKAGES = ['base', 'ams', 'boldsymbol', 'braket', 'cancel', 'cases', 'color', 'enclose', 'gensymb', 'mathtools', 'mhchem', 'newcommand', 'units', 'upgreek', 'alone'];
const machine = () => mathjax.document('', {
  InputJax: new TeX({ packages: PACKAGES, maxMacros: 1000, formatError: (_: unknown, e: Error) => { throw e; } } as any),
  OutputJax: new SVG({ fontCache: 'none', linebreaks: { inline: false } } as any),
});
let shared: ReturnType<typeof machine> | null = null;
/** What one equation defines must not change another, so those that define something get a machine of their own. */
const DEFINES = /\\(newcommand|renewcommand|providecommand|def|let|DeclareMathOperator|newenvironment|renewenvironment|definecolor|DeclarePairedDelimiter\w*|newtagform|renewtagform|mathtoolsset|usetagform|DeclarePairedDelimiters\w*)\b/;

export function convert(src: string, display: boolean, side: Side = 'center'): Answer {
  if (src.length > LONGEST) return { error: 'This equation is too long to draw' };
  const doc = DEFINES.test(src) ? machine() : (shared ??= machine());
  try {
    const box = doc.convert(prepare(src, side), { display, em: 16, ex: 16 * 0.442, containerWidth: 1e6 }) as any;
    const svg = box.children.find((c: any) => c.kind === 'svg');
    const [, y, w, h] = String(svg.attributes.viewBox).split(' ').map(Number);
    const out: Maths = { w, up: -y, down: h + y, shapes: [], letters: [] };
    for (const c of svg.children) walk(c, ONE, { sw: 0 }, out);
    return out;
  } catch (e) {
    shared = null; // it stopped halfway, so start afresh
    return { error: say(e) };
  }
}
/** MathJax's own words, made plainer where that helps. */
function say(e: any): string {
  const m = String(e?.message ?? (Array.isArray(e) ? e[1] : e)), cs = /(\\[a-zA-Z]+|\\.)/.exec(m)?.[1];
  if (/^Undefined control sequence/.test(m)) return `There is no command ${cs}`;
  if (/^Missing close brace|Missing or unrecognized|^Extra open brace/.test(m)) return 'A closing } is missing';
  if (/^Extra close brace/.test(m)) return 'There is one } too many';
  if (/^Missing argument for/.test(m)) return `${cs} needs something after it`;
  if (/^Missing (open brace for (sub|super)script|superscript or subscript)/.test(m)) return 'Something is missing after ^ or _';
  if (/^Double exponent/.test(m)) return 'Two powers in a row. Put braces around the first part: {x^2}^3';
  if (/^Double subscripts?/.test(m)) return 'Two indexes in a row. Put braces around the first part: {x_1}_2';
  if (/^Misplaced &/.test(m)) return 'An & only works in a table, or with several lines';
  if (/^Extra \\left|^Missing \\right/.test(m)) return 'A \\left has no \\right';
  if (/^Extra \\right|^Missing \\left/.test(m)) return 'A \\right has no \\left';
  if (/maximum (macro|template) substitution|maximum allowed/i.test(m)) return 'This equation goes round in circles';
  return m.length < 160 ? m : 'This cannot be drawn yet';
}

// ---------------------------------------------------------------- MathJax's picture -> outlines

type Matrix = [number, number, number, number, number, number];
interface Pen { fill?: string; stroke?: string; sw: number }
interface Clip { x0: number; y0: number; x1: number; y1: number }
const ONE: Matrix = [1, 0, 0, 1, 0, 0];
const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
const numbers = (s: unknown) => (String(s ?? '').match(NUMBER) ?? []).map(Number);

function moved(m: Matrix, t: string | undefined): Matrix {
  if (t) for (const [, kind, args] of t.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const [a = 0, b, c = 0] = numbers(args);
    if (kind === 'translate') m = times(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (kind === 'scale') m = times(m, [a, 0, 0, b ?? a, 0, 0]);
    else if (kind === 'rotate') { const r = (a * Math.PI) / 180, k = Math.cos(r), s = Math.sin(r), x = b ?? 0; m = times(m, [k, s, -s, k, x - k * x + s * c, c - s * x - k * c]); }
  }
  return m;
}
/** Colours come from what somebody typed, maybe on another computer, so only plain ones get through. */
const colour = (v: unknown): string | undefined => (typeof v === 'string' && v !== 'currentColor' && v !== 'inherit' && /^(#[0-9a-f]{3,8}|[a-z]{3,30}|rgba?\([\d., %]{3,40}\))$/i.test(v) ? v : undefined);

function walk(n: any, m: Matrix, pen: Pen, out: Maths, clip?: Clip) {
  const a = n.attributes;
  if (!a) return;
  if (a.transform) m = moved(m, a.transform);
  const style = String(a.style ?? ''), own = (k: string) => a[k] ?? new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;]+)`).exec(style)?.[1].trim();
  const fill = own('fill'), stroke = own('stroke'), sw = own('stroke-width');
  if (a['data-frame'] !== undefined || a['data-line'] !== undefined) pen = { ...pen, fill: 'none', sw: 70 }; // the lines of a table
  if (fill !== undefined || stroke !== undefined || sw !== undefined) pen = { fill: fill === undefined ? pen.fill : fill === 'none' ? 'none' : colour(fill), stroke: stroke === undefined ? pen.stroke : stroke === 'none' ? 'none' : colour(stroke), sw: sw === undefined ? pen.sw : (numbers(sw)[0] ?? 0) };
  const num = (k: string) => numbers(a[k])[0] ?? 0;
  const add = (d: string, filled = true) => {
    if (!d) return;
    if (filled && pen.fill !== 'none') put(out, { d: bend(d, m, clip), ...(pen.fill ? { c: pen.fill } : {}) });
    if (pen.sw && pen.stroke !== 'none') put(out, { d: bend(d, m, clip), ...(pen.stroke ? { c: pen.stroke } : {}), sw: r1(pen.sw * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))) });
  };
  switch (n.kind) {
    case 'path': add(String(a.d ?? '')); return;
    case 'rect': { const x = num('x'), y = num('y'), w = num('width'), h = num('height'), r = Math.min(num('rx'), w / 2, h / 2); if (w > 0 && h > 0) add(r ? `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`); return; }
    case 'line': add(`M${num('x1')} ${num('y1')}L${num('x2')} ${num('y2')}`, false); return;
    case 'polygon': case 'polyline': { const p = numbers(a.points); let d = ''; for (let i = 0; i + 1 < p.length; i += 2) d += `${i ? 'L' : 'M'}${p[i]} ${p[i + 1]}`; add(n.kind === 'polygon' ? `${d}Z` : d); return; }
    case 'ellipse': case 'circle': {
      const x = num('cx'), y = num('cy'), rx = num(n.kind === 'circle' ? 'r' : 'rx'), ry = num(n.kind === 'circle' ? 'r' : 'ry'), u = rx * 0.5523, v = ry * 0.5523;
      add(`M${x - rx} ${y}C${x - rx} ${y - v} ${x - u} ${y - ry} ${x} ${y - ry}C${x + u} ${y - ry} ${x + rx} ${y - v} ${x + rx} ${y}C${x + rx} ${y + v} ${x + u} ${y + ry} ${x} ${y + ry}C${x - u} ${y + ry} ${x - rx} ${y + v} ${x - rx} ${y}Z`);
      return;
    }
    case 'text': {
      const s = adaptor.textContent(n), bold = a['font-weight'] === 'bold', fs = (num('font-size') || 1000) * Math.hypot(m[0], m[1]);
      if (s.trim()) out.letters.push({ s, x: r1(m[4]), y: r1(m[5]), w: r1((widthOf(s, bold) * fs) / 1000), fs: r1(fs), ...(bold ? { bold } : {}), ...(pen.fill && pen.fill !== 'none' ? { c: pen.fill } : {}) });
      return;
    }
    case 'svg': { // a part that stretches, such as the middle of a tall bracket
      const [vx, vy, vw, vh] = numbers(a.viewBox), w = num('width'), h = num('height');
      if (vw && vh) {
        m = times(m, [w / vw, 0, 0, h / vh, num('x') - (vx * w) / vw, num('y') - (vy * h) / vh]);
        const p = point(m, vx, vy), q = point(m, vx + vw, vy + vh);
        clip = { x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]) };
      }
    }
  }
  for (const c of n.children ?? []) walk(c, m, pen, out, clip);
}
/** Neighbours that look the same become one outline, so that most equations are a single one. */
function put(out: Maths, o: Outline) {
  const last = out.shapes[out.shapes.length - 1];
  if (last && last.c === o.c && last.sw === o.sw) last.d += o.d; else out.shapes.push(o);
}
const r1 = (n: number) => Math.round(n * 10) / 10;
const point = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const TAKES: Record<string, number> = { M: 2, L: 2, T: 2, H: 1, V: 1, Q: 4, S: 4, C: 6, A: 7, Z: 0 };
/** Moves an outline to where it belongs. Stretched parts are straight bars, so holding their points inside the clip cuts them exactly. */
function bend(d: string, m: Matrix, clip?: Clip): string {
  let out = '', x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, was = '';
  const xy = (px: number, py: number) => { let [u, v] = point(m, px, py); if (clip) { u = Math.max(clip.x0, Math.min(clip.x1, u)); v = Math.max(clip.y0, Math.min(clip.y1, v)); } return `${r1(u)} ${r1(v)}`; };
  for (const [, op, rest] of d.matchAll(/([a-z])([^a-df-z]*)/gi)) {
    const up = op.toUpperCase(), rel = op !== up, take = TAKES[up], a = numbers(rest);
    if (take === undefined) continue;
    if (!take) { out += 'Z'; x = sx; y = sy; was = up; continue; }
    for (let i = 0; i + take <= a.length; i += take) {
      const p = a.slice(i, i + take);
      if (rel) for (let k = up === 'A' ? 5 : 0; k < take; k++) p[k] += up === 'V' ? y : up === 'H' || (k + +(up === 'A')) % 2 === 0 ? x : y;
      const nx = up === 'V' ? x : up === 'H' ? p[0] : p[take - 2], ny = up === 'H' ? y : up === 'V' ? p[0] : p[take - 1];
      if (up === 'M' && !i) { out += `M${xy(nx, ny)}`; sx = nx; sy = ny; }
      else if (up === 'M' || up === 'L' || up === 'H' || up === 'V') out += `L${xy(nx, ny)}`;
      else if (up === 'A') { const r = ((p[0] * Math.abs(ny - y)) / 2 / (p[1] || 1)) * (4 / 3) * (p[4] ? 1 : -1) * Math.sign(ny - y); out += `C${xy(x + r, y)} ${xy(nx + r, ny)} ${xy(nx, ny)}`; } // only the bow of a long division, which is half an oval
      else if (up === 'Q') { cx = p[0]; cy = p[1]; out += `Q${xy(cx, cy)} ${xy(nx, ny)}`; }
      else if (up === 'T') { if (was === 'Q' || was === 'T') { cx = 2 * x - cx; cy = 2 * y - cy; } else { cx = x; cy = y; } out += `Q${xy(cx, cy)} ${xy(nx, ny)}`; }
      else if (up === 'C') { cx = p[2]; cy = p[3]; out += `C${xy(p[0], p[1])} ${xy(cx, cy)} ${xy(nx, ny)}`; }
      else { const [ax, ay] = was === 'C' || was === 'S' ? [2 * x - cx, 2 * y - cy] : [x, y]; cx = p[0]; cy = p[1]; out += `C${xy(ax, ay)} ${xy(cx, cy)} ${xy(nx, ny)}`; }
      x = nx; y = ny; was = up;
    }
  }
  return out;
}
