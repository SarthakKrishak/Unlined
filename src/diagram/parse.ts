// Reads diagram code into a model. The reader is forgiving: a line it cannot understand becomes a
// message next to that line and the rest of the diagram still draws.
import type { DiagramKind, ShapeKind } from '../../shared/types.ts';
import { isColor } from '../canvas/colors.ts';

export type Props = Record<string, string>;
export interface Problem { from: number; to: number; message: string; severity: 'error' | 'warning' }
export interface Node { name: string; props: Props; parent: string | null; group: boolean; fields?: Field[]; at: number; implied?: boolean }
export interface Field { name: string; type: string; meta: string }
export interface Edge { from: string; to: string; fromField?: string; toField?: string; op: string; label: string; props: Props }
export type Step =
  | { t: 'msg'; from: string; to: string; op: string; label: string; props: Props }
  | { t: 'open'; kind: string; props: Props }
  | { t: 'close' }
  | { t: 'on'; name: string }
  | { t: 'off'; name: string };
export interface LegendItem { label: string; connection?: string; color?: string; icon?: string; shape?: string }
export interface Style { colorMode: string; styleMode: string; typeface: string; textSize: string; wrap: string; connectorStyle: string }
export interface Model {
  kind: DiagramKind; title: string; direction: 'right' | 'left' | 'up' | 'down'; style: Style;
  autoNumber: 'on' | 'nested' | 'off'; notation: string; layout: string;
  nodes: Map<string, Node>; edges: Edge[]; steps: Step[]; order: string[];
  legend: { position: string; items: LegendItem[] } | null;
  problems: Problem[];
}

export const SHAPES: ShapeKind[] = ['rectangle', 'circle', 'cylinder', 'diamond', 'document', 'ellipse', 'hexagon', 'oval', 'parallelogram', 'star', 'trapezoid', 'triangle', 'cloud'];
export const SETTINGS: Record<string, string[]> = {
  direction: ['right', 'down', 'left', 'up'], colorMode: ['pastel', 'bold', 'outline'], styleMode: ['shadow', 'plain', 'watercolor'],
  typeface: ['rough', 'clean', 'mono'], textSize: ['small', 'medium', 'large'], wrap: ['on', 'off'], connectorStyle: ['elbow', 'straight', 'arc'],
  autoNumber: ['on', 'nested', 'off'], notation: ['chen', 'crows-foot'], layout: ['sequential', 'compact'],
};
const SETTING_KEYS: Record<DiagramKind, string[]> = {
  flow: ['direction', 'colorMode', 'styleMode', 'typeface', 'textSize', 'wrap', 'connectorStyle', 'layout'],
  cloud: ['direction', 'colorMode', 'styleMode', 'typeface', 'textSize', 'wrap', 'connectorStyle', 'layout'],
  bpmn: ['direction', 'colorMode', 'styleMode', 'typeface', 'textSize', 'wrap', 'connectorStyle', 'layout'],
  erd: ['direction', 'colorMode', 'styleMode', 'typeface', 'textSize', 'notation'],
  sequence: ['colorMode', 'styleMode', 'typeface', 'textSize', 'autoNumber'],
};
export const settingsFor = (k: DiagramKind) => SETTING_KEYS[k];
const PROP_KEYS = new Set(['icon', 'color', 'label', 'link', 'colorMode', 'styleMode', 'typeface', 'textSize', 'wrap', 'shape', 'type', 'connectorStyle', 'position', 'connection']);
export const BLOCKS = ['loop', 'alt', 'else', 'opt', 'par', 'and', 'break'];
const OPS = ['<-->', '<--', '-->', '<>', '--', '>', '<', '-'];

interface Tok { s: string; from: number; to: number }

/** Splits on a character that is outside quotes and brackets. */
function split(t: Tok, sep: string): Tok[] {
  const out: Tok[] = [];
  let q = false, depth = 0, start = 0;
  for (let i = 0; i <= t.s.length; i++) {
    const c = t.s[i];
    if (c === '"' && t.s[i - 1] !== '\\') q = !q;
    else if (!q && (c === '[' || c === '(')) depth++;
    else if (!q && (c === ']' || c === ')')) depth = Math.max(0, depth - 1);
    if (i === t.s.length || (c === sep && !q && !depth)) { out.push(cut(t, start, i)); start = i + 1; }
  }
  return out;
}
function cut(t: Tok, a: number, b: number): Tok {
  while (a < b && /\s/.test(t.s[a])) a++;
  while (b > a && /\s/.test(t.s[b - 1])) b--;
  return { s: t.s.slice(a, b), from: t.from + a, to: t.from + b };
}
const unquote = (s: string) => (s.length > 1 && s[0] === '"' && s.endsWith('"') ? s.slice(1, -1).replace(/\\"/g, '"') : s).replace(/\\n/g, '\n');

/** Pulls a trailing [ ... ] off a token. */
function takeProps(t: Tok, problems: Problem[], known = PROP_KEYS): { rest: Tok; props: Props } {
  let q = false, open = -1, close = -1;
  for (let i = 0; i < t.s.length; i++) {
    if (t.s[i] === '"' && t.s[i - 1] !== '\\') q = !q;
    else if (!q && t.s[i] === '[' && open < 0) open = i;
    else if (!q && t.s[i] === ']') close = i;
  }
  if (open < 0) return { rest: t, props: {} };
  if (close < open) { problems.push({ from: t.from + open, to: t.to, message: 'This [ is never closed', severity: 'error' }); close = t.s.length; }
  const props: Props = {};
  for (const part of split({ s: t.s.slice(open + 1, close), from: t.from + open + 1, to: t.from + close }, ',')) {
    if (!part.s) continue;
    const k = part.s.indexOf(':');
    if (k < 0) { problems.push({ from: part.from, to: part.to, message: 'Properties look like "name: value"', severity: 'error' }); continue; }
    const key = part.s.slice(0, k).trim();
    const val = unquote(part.s.slice(k + 1).trim());
    if (!known.has(key)) problems.push({ from: part.from, to: part.from + key.length, message: `"${key}" is not a property`, severity: 'warning' });
    else if (key === 'color' && !isColor(val)) problems.push({ from: part.from, to: part.to, message: `"${val}" is not a colour name or a hex code`, severity: 'warning' });
    else if (key === 'shape' && !SHAPES.includes(val as ShapeKind)) problems.push({ from: part.from, to: part.to, message: `"${val}" is not a shape`, severity: 'warning' });
    else if (SETTINGS[key] && !SETTINGS[key].includes(val)) problems.push({ from: part.from, to: part.to, message: `Use one of: ${SETTINGS[key].join(', ')}`, severity: 'warning' });
    props[key] = val;
  }
  return { rest: cut(t, 0, open), props };
}

/** Finds connection operators that stand between names, ignoring hyphens inside words. */
function splitOps(t: Tok): { parts: Tok[]; ops: string[] } {
  const parts: Tok[] = [], ops: string[] = [];
  let q = false, depth = 0, start = 0;
  for (let i = 0; i < t.s.length; i++) {
    const c = t.s[i];
    if (c === '"' && t.s[i - 1] !== '\\') { q = !q; continue; }
    if (q) continue;
    if (c === '[') depth++; else if (c === ']') depth--;
    if (depth || (c !== '<' && c !== '>' && c !== '-')) continue;
    const op = OPS.find((o) => t.s.startsWith(o, i))!;
    const plain = op === '-' || op === '--';
    if (plain && !(/\s/.test(t.s[i - 1] ?? ' ') && /\s/.test(t.s[i + op.length] ?? ' '))) { i += op.length - 1; continue; }
    parts.push(cut(t, start, i)); ops.push(op);
    start = i + op.length; i = start - 1;
  }
  parts.push(cut(t, start, t.s.length));
  return { parts, ops };
}

/** Index of the first colon that starts a label. */
function labelAt(s: string): number {
  let q = false, depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '"' && s[i - 1] !== '\\') q = !q;
    else if (!q && s[i] === '[') depth++;
    else if (!q && s[i] === ']') depth--;
    else if (!q && !depth && s[i] === ':') return i;
  }
  return -1;
}

/** Splits source into statements at newlines, semicolons and braces, dropping comments. */
function statements(src: string): (Tok & { end: 'line' | '{' | '}' })[] {
  const out: (Tok & { end: 'line' | '{' | '}' })[] = [];
  let q = false, depth = 0, start = 0, words = 0; // words: braces opened inside a label, which are only text
  const push = (i: number, end: 'line' | '{' | '}') => {
    words = 0;
    const t = cut({ s: src.slice(start, i), from: start, to: i }, 0, i - start);
    if (t.s || end !== 'line') out.push({ ...t, end });
    start = i + 1;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\n') { push(i, 'line'); q = false; depth = 0; continue; }
    if (c === '"' && src[i - 1] !== '\\') { q = !q; continue; }
    if (q) continue;
    if (c === '/' && src[i + 1] === '/' && src[i - 1] !== ':') {
      push(i, 'line');
      while (i < src.length && src[i] !== '\n') i++;
      start = i + 1; depth = 0;
      continue;
    }
    if (c === '[') depth++; else if (c === ']') depth = Math.max(0, depth - 1);
    else if (!depth && c === '{') { if (labelAt(src.slice(start, i)) >= 0) words++; else push(i, c); }
    else if (!depth && c === '}') { if (words) words--; else push(i, c); }
    else if (!depth && c === ';') push(i, 'line');
  }
  push(src.length, 'line');
  return out;
}

export function parse(kind: DiagramKind, src: string): Model {
  const m: Model = {
    kind, title: '', direction: kind === 'flow' ? 'down' : 'right',
    style: { colorMode: 'pastel', styleMode: 'shadow', typeface: 'rough', textSize: 'small', wrap: 'on', connectorStyle: 'elbow' },
    autoNumber: 'off', notation: 'chen', layout: 'sequential', nodes: new Map(), edges: [], steps: [], order: [], legend: null, problems: [],
  };
  const bad = (t: Tok, message: string, severity: Problem['severity'] = 'error') => { m.problems.push({ from: t.from, to: Math.max(t.to, t.from + 1), message, severity }); };
  type Scope = { t: 'group' | 'entity' | 'block' | 'legend'; name: string; at: Tok };
  const stack: Scope[] = [];
  const parent = () => { for (let i = stack.length - 1; i >= 0; i--) if (stack[i].t === 'group') return stack[i].name; return null; };
  const defaults: Props = {}; // settings that apply to whatever is written after them

  const define = (t: Tok, group: boolean, implied = false): Node | null => {
    const { rest, props } = takeProps(t, m.problems);
    const name = unquote(rest.s);
    if (!name) { bad(t, group ? 'This group needs a name' : 'This needs a name'); return null; }
    let n = m.nodes.get(name);
    if (n) {
      if (group && !n.group && !n.implied) bad(rest, `"${name}" is already used`);
      if (group) n.group = true;
      if (n.implied && !implied) { n.implied = false; if (stack.length && !group) n.parent = parent(); if (group) n.parent = parent(); }
      Object.assign(n.props, props);
      return n;
    }
    n = { name, props: { ...defaults, ...props }, parent: implied ? null : parent(), group, at: rest.from, implied };
    m.nodes.set(name, n);
    return n;
  };
  const field = (ref: Tok): { node: string; field?: string; props: Props } | null => {
    const { rest, props } = takeProps(ref, m.problems);
    if (!rest.s) return null;
    const parts = split(rest, '.');
    let name = unquote(rest.s), f: string | undefined;
    if (!m.nodes.has(name) && parts.length > 1) { f = unquote(parts[parts.length - 1].s); name = unquote(parts.slice(0, -1).map((p) => p.s).join('.')); }
    let n = m.nodes.get(name);
    if (!n) { n = { name, props: {}, parent: null, group: false, fields: [], at: rest.from, implied: true }; m.nodes.set(name, n); }
    n.fields ??= [];
    if (f && !n.fields.some((x) => x.name === f)) n.fields.push({ name: f, type: '', meta: '' });
    return { node: name, field: f, props };
  };

  const connect = (t: Tok): boolean => {
    const c = labelAt(t.s);
    const head = c < 0 ? t : cut(t, 0, c);
    const { parts, ops } = splitOps(head);
    if (!ops.length) return false;
    const tail = c < 0 ? null : takeProps(cut(t, c + 1, t.s.length), m.problems);
    const label = tail ? unquote(tail.rest.s) : '';
    const props: Props = { ...(defaults.connectorStyle ? { connectorStyle: defaults.connectorStyle } : {}), ...(defaults.wrap ? { wrap: defaults.wrap } : {}), ...(tail?.props ?? {}) };
    if (parts.some((p) => !p.s)) { bad(t, 'A connection needs a name on both sides'); return true; }
    const sides = parts.map((p) => split(p, ',').filter((x) => x.s));
    if (kind === 'erd') {
      for (let i = 0; i < ops.length; i++) for (const a of sides[i]) for (const b of sides[i + 1]) {
        const x = field(a), y = field(b);
        if (x && y) m.edges.push({ from: x.node, to: y.node, fromField: x.field, toField: y.field, op: ops[i], label, props });
      }
      return true;
    }
    const named = sides.map((s) => s.map((x) => define(x, false, true)?.name).filter((x): x is string => !!x));
    if (kind === 'sequence') for (const s of named) for (const x of s) if (!m.order.includes(x)) m.order.push(x);
    for (let i = 0; i < ops.length; i++) for (const a of named[i]) for (const b of named[i + 1]) {
      const e = { from: a, to: b, op: ops[i], label: i === ops.length - 1 ? label : '', props };
      if (kind === 'sequence') m.steps.push({ t: 'msg', ...e }); else m.edges.push(e);
    }
    return true;
  };

  for (const st of statements(src)) {
    const scope = stack[stack.length - 1];
    const word = /^[\w-]+/.exec(st.s)?.[0] ?? '';
    const rest = st.s.slice(word.length).trim();

    if (scope?.t === 'legend') {
      if (st.s) {
        const { props } = takeProps(st, m.problems);
        if (!props.label) bad(st, 'Each legend entry needs a label', 'warning');
        else m.legend!.items.push(props as unknown as LegendItem);
      }
    } else if (scope?.t === 'entity') {
      if (st.s && st.end !== '{') {
        const bits = st.s.match(/"(?:\\.|[^"])*"|[^\s(]*\([^)]*\)|\S+/g) ?? [];
        const f: Field = { name: unquote(bits[0] ?? ''), type: unquote(bits[1] ?? ''), meta: bits.slice(2).join(' ') };
        const node = m.nodes.get(scope.name)!;
        const old = node.fields!.findIndex((x) => x.name === f.name);
        if (old >= 0) node.fields![old] = f; else node.fields!.push(f);
      }
    } else if (st.end === '{') {
      if (/^legend\b/i.test(st.s)) {
        m.legend = { position: takeProps(st, m.problems).props.position ?? 'top-right', items: [] };
        stack.push({ t: 'legend', name: '', at: st });
      } else if (kind === 'sequence') {
        const b = word.toLowerCase();
        if (!BLOCKS.includes(b)) { if (st.s) bad(st, `Blocks are: ${BLOCKS.join(', ')}`); }
        const { props } = takeProps(st, m.problems);
        if (b === 'else' || b === 'and') {
          // Joins the block that just ended, so take back its close marker.
          if (m.steps[m.steps.length - 1]?.t === 'close') m.steps.pop();
          else bad(st, `"${b}" has to follow ${b === 'else' ? 'an "alt"' : 'a "par"'} block`);
        }
        m.steps.push({ t: 'open', kind: BLOCKS.includes(b) ? b : 'opt', props });
        stack.push({ t: 'block', name: b, at: st });
      } else if (kind === 'erd') {
        const n = define(st, false);
        if (n) n.fields ??= [];
        if (n) stack.push({ t: 'entity', name: n.name, at: st }); else stack.push({ t: 'group', name: '?', at: st });
      } else {
        const n = define(st, true);
        stack.push({ t: 'group', name: n?.name ?? '?', at: st });
        if (!n) m.nodes.set('?', { name: '?', props: { label: '' }, parent: null, group: true, at: st.from });
      }
      continue;
    } else if (st.s) {
      const key = Object.keys(SETTINGS).find((k) => k.toLowerCase() === word.toLowerCase());
      if (/^title$/i.test(word) && rest && !/^[<>[-]/.test(rest)) m.title = unquote(rest);
      else if (key && SETTING_KEYS[kind].includes(key) && !/^[<>:[-]/.test(rest)) {
        const v = SETTINGS[key].find((x) => x.toLowerCase() === rest.toLowerCase());
        if (!v) bad(st, `Use one of: ${SETTINGS[key].join(', ')}`);
        else if (key === 'direction') m.direction = v as Model['direction'];
        else if (key === 'autoNumber') m.autoNumber = v as Model['autoNumber'];
        else if (key === 'notation') m.notation = v;
        else if (key === 'layout') m.layout = v;
        else if (key === 'wrap' || key === 'connectorStyle') defaults[key] = v;
        else m.style[key as keyof Style] = v;
      } else if (kind === 'sequence' && /^(activate|deactivate)$/i.test(word) && rest) {
        const n = define({ s: rest, from: st.to - rest.length, to: st.to }, false, true);
        if (n) { if (!m.order.includes(n.name)) m.order.push(n.name); m.steps.push({ t: /^a/i.test(word) ? 'on' : 'off', name: n.name }); }
      } else if (kind === 'sequence' && /^order$/i.test(word) && rest && !/^[<>]/.test(rest)) {
        const want = split({ s: rest, from: st.to - rest.length, to: st.to }, ',').filter((x) => x.s).map((x) => define(x, false)?.name).filter((x): x is string => !!x);
        m.order = [...want, ...m.order.filter((x) => !want.includes(x))];
      } else if (!connect(st)) {
        if (kind === 'erd') bad(st, 'Write a table as "name { … }" or a link as "a.id > b.id"');
        else for (const part of split(st, ',')) {
          if (!part.s) continue;
          const n = define(part, false);
          if (n && kind === 'sequence' && !m.order.includes(n.name)) m.order.push(n.name);
        }
      }
    }
    if (st.end === '}') {
      const s = stack.pop();
      if (!s) bad(st, 'This } has no matching {');
      else if (s.t === 'block') m.steps.push({ t: 'close' });
    }
  }
  for (const s of stack) bad(s.at, 'This { is never closed');
  // A parent named twice in a loop would never finish drawing.
  for (const n of m.nodes.values()) {
    const seen = new Set([n.name]);
    for (let p = n.parent; p; p = m.nodes.get(p)?.parent ?? null) { if (seen.has(p)) { n.parent = null; break; } seen.add(p); }
  }
  return m;
}
