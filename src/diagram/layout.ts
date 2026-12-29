// Turns a diagram model into positions, then into drawing operations.
import type { Face, Head, Route, ShapeKind } from '../../shared/types.ts';
import { ink, PAPER, QUIET, TEXT, type Theme } from '../canvas/colors.ts';
import type { Op } from '../canvas/ops.ts';
import { arcPts, elbow, facing, headPath, linePath, pointAlong, sideOf, trimmed } from '../canvas/route.ts';
import { edgePoint, ellipsePath, hits, polyPath, ptsBox, rectPath, shapePath, textInset, touch, union, type Box, type Pt } from '../canvas/shapes.ts';
import { fontOf, LINE, sizeText, widthOf } from '../canvas/text.ts';
import { SHAPES, type Edge, type Model, type Node, type Props } from './parse.ts';

export interface PNode extends Box { name: string; node: Node; group: boolean; lines: string[]; font: string; fs: number; depth: number; rowY?: number[]; cols?: number[] }
export interface PEdge { edge: Edge; pts: Pt[]; label?: Box & { lines: string[]; font: string; fs: number } }
export interface Laid { model: Model; nodes: PNode[]; edges: PEdge[]; fixed?: (t: Theme) => Op[]; box: Box }
export interface Drawn { ops: Op[]; w: number; h: number; nodes: (Box & { name: string; group: boolean })[]; edges: { pts: Pt[]; from: string; to: string }[] }

const FACE: Record<string, Face> = { rough: 'hand', clean: 'sans', mono: 'mono' };
const SIZE: Record<string, number> = { small: 14, medium: 17, large: 21 };
/** Takes out steps of a few pixels, which look like a mistake, by sliding the next stretch in line with the last. */
function straighten(pts: Pt[]): Pt[] {
  for (let i = 0; i + 4 < pts.length; i++) {
    const [a, b, c, d, e] = pts.slice(i, i + 5);
    for (const k of [0, 1] as const) {
      const o = (1 - k) as 0 | 1, step = Math.abs(c[o] - b[o]);
      // along k, a small step, along k again, and then a turn that can absorb the difference
      if (a[o] === b[o] && b[k] === c[k] && c[o] === d[o] && d[k] === e[k] && step > 0 && step < 9 && Math.abs(e[o] - d[o]) > step + 12) {
        const n = d.slice() as Pt; n[o] = a[o];
        pts.splice(i + 1, 3, n); i = -1; break;
      }
    }
  }
  return pts;
}
export function faceOf(m: Model, p: Props = {}): { face: Face; fs: number } {
  const face = FACE[p.typeface ?? m.style.typeface] ?? 'hand';
  const fs = SIZE[p.textSize ?? m.style.textSize] ?? 14;
  return { face, fs: face === 'hand' ? fs * 1.18 : face === 'mono' ? fs * 0.92 : fs };
}
const labelOf = (n: Node) => n.props.label ?? n.name;
const ICON = 20;
const TILE = 48; // the icon with a little air around it
const isVertical = (m: Model, n: Node) => m.kind === 'cloud' && !!n.props.icon && !n.group;
/** Icons without a box of their own: lines should meet the icon, not the space its caption takes. */
const isTile = (m: Model, n: Node) => isVertical(m, n) && !n.props.color;
const pin = (m: Model, n: PNode, to: Box): Box => {
  if (!isTile(m, n.node)) return n;
  const across = Math.abs(to.x + to.w / 2 - n.x - n.w / 2) > Math.abs(to.y + to.h / 2 - n.y - n.h / 2);
  return { x: n.x + (n.w - TILE) / 2, y: n.y + 3, w: TILE, h: across ? TILE : n.h - 3 };
};

export type ElkRun = (graph: any) => Promise<any>;
let runElk: ElkRun = async () => { throw new Error('Layout engine not ready'); };
export function setElk(fn: ElkRun) { runElk = fn; }

function measure(m: Model, n: Node): Omit<PNode, 'x' | 'y' | 'depth' | 'name' | 'node' | 'group'> {
  const { face, fs } = faceOf(m, n.props);
  const wrap = n.props.wrap === 'off' ? Infinity : fs * (n.group ? 24 : 11);
  const t = sizeText(labelOf(n), face, fs, wrap, n.group);
  if (n.fields) {
    const mono = fontOf('mono', fs * 0.82), name = fontOf(face, fs);
    const cols = [0, 0, 0];
    for (const f of n.fields) {
      cols[0] = Math.max(cols[0], widthOf(f.name, name)); cols[1] = Math.max(cols[1], widthOf(f.type, mono)); cols[2] = Math.max(cols[2], widthOf(f.meta, mono));
    }
    const head = Math.max(38, t.h + 16), row = Math.round(fs * 1.9);
    const w = Math.max(150, t.w + 32 + (n.props.icon ? ICON + 8 : 0), 24 + cols[0] + (cols[1] ? cols[1] + 20 : 0) + (cols[2] ? cols[2] + 20 : 0));
    return { w: Math.ceil(w), h: head + n.fields.length * row + (n.fields.length ? 6 : 0), lines: t.lines, font: t.font, fs, rowY: n.fields.map((_, i) => head + 3 + row * (i + 0.5)), cols };
  }
  if (isVertical(m, n)) return { w: Math.max(76, t.w + 16), h: 54 + t.h + 8, lines: t.lines, font: t.font, fs };
  const iw = n.props.icon ? ICON + 8 : 0;
  if (n.group) return { w: t.w + iw + 40, h: 56, lines: t.lines, font: t.font, fs };
  if (m.kind === 'bpmn') {
    const type = n.props.type ?? 'activity';
    if (type === 'event') return { w: 42, h: 42, lines: t.lines, font: t.font, fs };
    if (type === 'gateway') return { w: 54, h: 54, lines: t.lines, font: t.font, fs };
    return { w: Math.max(110, t.w + iw + 32), h: Math.max(54, t.h + 24), lines: t.lines, font: t.font, fs };
  }
  const shape = shapeOf(n);
  const [ix, iy] = textInset(shape);
  let w = Math.max(84, (t.w + iw + (ix === 1 ? 34 : 14)) / ix), h = Math.max(44, (Math.max(t.h, iw ? ICON : 0) + (iy === 1 ? 22 : 12)) / iy);
  if (shape === 'circle') w = h = Math.max(w, h) * 0.92;
  if (shape === 'diamond') { w = Math.max(w, 110); h = Math.max(h, 66); }
  return { w: Math.ceil(w), h: Math.ceil(h), lines: t.lines, font: t.font, fs };
}
const shapeOf = (n: Node): ShapeKind => (SHAPES.includes(n.props.shape as ShapeKind) ? (n.props.shape as ShapeKind) : 'rectangle');

const DIR = { right: 'RIGHT', left: 'LEFT', up: 'UP', down: 'DOWN' };

async function layered(m: Model): Promise<Laid> {
  const kids = new Map<string | null, Node[]>();
  for (const n of m.nodes.values()) { const k = n.parent && m.nodes.has(n.parent) ? n.parent : null; if (!kids.has(k)) kids.set(k, []); kids.get(k)!.push(n); }
  const size = new Map<string, ReturnType<typeof measure>>();
  const ids = new Map<string, string>(); // names may hold characters the engine dislikes
  const names = new Map<string, string>();
  let c = 0;
  for (const n of m.nodes.values()) { const id = `n${c++}`; ids.set(n.name, id); names.set(id, n.name); size.set(n.name, measure(m, n)); }
  const erd = m.kind === 'erd', side = m.direction === 'right' || m.direction === 'left';
  const build = (n: Node): any => {
    const s = size.get(n.name)!;
    const ch = kids.get(n.name) ?? [];
    if (ch.length) {
      const top = Math.max(38, s.lines.length * s.fs * LINE + 20);
      return {
        id: ids.get(n.name), children: ch.map(build),
        layoutOptions: { 'elk.padding': `[top=${top},left=20,bottom=20,right=20]`, 'elk.nodeSize.constraints': 'MINIMUM_SIZE', 'elk.nodeSize.minimum': `(${s.w},${top + 20})` },
      };
    }
    // Lines meet the icon itself. Its caption hangs underneath and only takes up room.
    if (side && isTile(m, n)) return {
      id: ids.get(n.name), width: TILE, height: TILE, labels: [{ text: ' ', width: s.w, height: s.h - TILE - 3 }],
      layoutOptions: { 'elk.nodeLabels.placement': '[H_CENTER, V_BOTTOM, OUTSIDE]' },
    };
    const node: any = { id: ids.get(n.name), width: s.w, height: s.h };
    if (erd) {
      node.layoutOptions = { 'elk.portConstraints': 'FIXED_POS' };
      node.ports = (n.fields ?? []).flatMap((f, i) => [
        { id: `${ids.get(n.name)}/${i}/E`, x: s.w, y: s.rowY![i], width: 0, height: 0, layoutOptions: { 'elk.port.side': 'EAST' } },
        { id: `${ids.get(n.name)}/${i}/W`, x: 0, y: s.rowY![i], width: 0, height: 0, layoutOptions: { 'elk.port.side': 'WEST' } },
      ]).concat([
        { id: `${ids.get(n.name)}/h/E`, x: s.w, y: 19, width: 0, height: 0, layoutOptions: { 'elk.port.side': 'EAST' } },
        { id: `${ids.get(n.name)}/h/W`, x: 0, y: 19, width: 0, height: 0, layoutOptions: { 'elk.port.side': 'WEST' } },
      ] as any);
    }
    return node;
  };
  const labels = m.edges.map((e) => {
    if (!e.label) return undefined;
    const { face, fs } = faceOf(m);
    const t = sizeText(e.label, face, fs * 0.9, e.props.wrap === 'off' ? Infinity : fs * 11);
    return { x: 0, y: 0, w: t.w + 10, h: t.h + 4, lines: t.lines, font: t.font, fs: fs * 0.9 };
  });
  const port = (name: string, f: string | undefined, side: string) => {
    if (!erd) return ids.get(name);
    const i = f ? (m.nodes.get(name)!.fields ?? []).findIndex((x) => x.name === f) : -1;
    return `${ids.get(name)}/${i < 0 ? 'h' : i}/${side}`;
  };
  const graph = {
    id: 'root', children: (kids.get(null) ?? []).map(build),
    edges: m.edges.map((e, i) => ({
      id: `e${i}`,
      // Things appear in the order they are written; "<" only turns the arrowhead around.
      sources: [port(e.from, e.fromField, 'E')], targets: [port(e.to, e.toField, 'W')],
      ...(labels[i] ? { labels: [{ id: `l${i}`, text: ' ', width: labels[i]!.w, height: labels[i]!.h }] } : {}),
    })),
    layoutOptions: {
      'elk.algorithm': 'layered', 'elk.direction': erd ? DIR[m.direction === 'left' ? 'left' : 'right'] : DIR[m.direction],
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN', 'elk.edgeRouting': 'ORTHOGONAL',
      'org.eclipse.elk.json.shapeCoords': 'ROOT', 'org.eclipse.elk.json.edgeCoords': 'ROOT',
      'elk.layered.spacing.nodeNodeBetweenLayers': erd ? '70' : '46', 'elk.spacing.nodeNode': '30', 'elk.layered.spacing.edgeNodeBetweenLayers': '22',
      'elk.spacing.edgeNode': '20', 'elk.spacing.edgeEdge': '14', 'elk.layered.spacing.edgeEdgeBetweenLayers': '14', 'elk.spacing.componentComponent': '44', 'elk.spacing.edgeLabel': '4',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES', 'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX', 'elk.layered.nodePlacement.favorStraightEdges': 'true',
      'elk.edgeLabels.inline': 'true', 'elk.edgeLabels.placement': 'CENTER',
      'elk.layered.thoroughness': m.nodes.size > 150 ? '2' : '7',
    },
  };
  const out = await runElk(graph);
  const nodes: PNode[] = [];
  const visit = (g: any, depth: number) => {
    for (const k of g.children ?? []) {
      const name = names.get(k.id)!, node = m.nodes.get(name)!;
      const s = size.get(name)!;
      if (side && isTile(m, node)) nodes.push({ ...s, name, node, group: false, x: k.x - (s.w - TILE) / 2, y: k.y - 3, depth });
      else nodes.push({ ...s, name, node, group: node.group, x: k.x, y: k.y, w: k.width, h: k.height, depth });
      visit(k, depth + 1);
    }
  };
  visit(out, 0);
  const edges: PEdge[] = [];
  const gather = (g: any) => {
    for (const e of g.edges ?? []) {
      const i = +e.id.slice(1);
      const s = e.sections?.[0];
      if (!s) continue;
      const pts = straighten([s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((p: any) => [p.x, p.y]));
      const l = labels[i];
      if (l && e.labels?.[0]) { l.x = e.labels[0].x; l.y = e.labels[0].y; }
      edges.push({ edge: m.edges[i], pts, label: l });
    }
    for (const k of g.children ?? []) gather(k);
  };
  gather(out);
  return { model: m, nodes, edges, box: bounds(nodes, edges) };
}
const back = (e: Edge) => e.op === '<' || e.op === '<--';

function bounds(nodes: Box[], edges: PEdge[], extra: Box[] = []): Box {
  let b: Box | null = null;
  for (const n of nodes) b = union(b, n);
  for (const e of edges) { b = union(b, ptsBox(e.pts)); if (e.label) b = union(b, e.label); }
  for (const x of extra) b = union(b, x);
  return b ?? { x: 0, y: 0, w: 160, h: 60 };
}

// ---------------------------------------------------------------- swimlanes

function swimlanes(m: Model): Laid {
  const vertical = m.direction === 'down' || m.direction === 'up';
  const leaf = [...m.nodes.values()].filter((n) => !n.group);
  const edges = m.edges.filter((e) => !m.nodes.get(e.from)?.group && !m.nodes.get(e.to)?.group);
  // Column = longest path from a start, ignoring links that loop back.
  const next = new Map<string, string[]>();
  for (const e of edges) { const [a, b] = back(e) ? [e.to, e.from] : [e.from, e.to]; if (!next.has(a)) next.set(a, []); next.get(a)!.push(b); }
  const state = new Map<string, number>(), topo: string[] = [], skip = new Set<string>();
  for (const root of leaf) {
    const stack: [string, number][] = [[root.name, 0]];
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top[1] === 0 && state.get(top[0]) !== 1) { if (state.has(top[0])) { stack.pop(); continue; } state.set(top[0], 1); }
      const list = next.get(top[0]) ?? [];
      if (top[1] < list.length) { const to = list[top[1]++]; if (state.get(to) === 1) skip.add(`${top[0]}\n${to}`); else if (!state.has(to)) stack.push([to, 0]); }
      else { state.set(top[0], 2); topo.push(top[0]); stack.pop(); }
    }
  }
  const col = new Map<string, number>(leaf.map((n) => [n.name, 0]));
  for (const a of topo.reverse()) for (const b of next.get(a) ?? []) if (!skip.has(`${a}\n${b}`)) col.set(b, Math.max(col.get(b)!, col.get(a)! + 1));

  const depthOf = (n: Node) => { let d = 0; for (let p = n.parent; p; p = m.nodes.get(p)?.parent ?? null) d++; return d; };
  const pools = [...m.nodes.values()].filter((n) => n.group && depthOf(n) === 0);
  const loose = leaf.filter((n) => !n.parent);
  type Lane = { node: Node | null; items: Node[] };
  type Pool = { node: Node | null; lanes: Lane[] };
  const under = (n: Node, g: string): boolean => { for (let p = n.parent; p; p = m.nodes.get(p)?.parent ?? null) if (p === g) return true; return false; };
  const plan: Pool[] = [];
  if (loose.length) plan.push({ node: null, lanes: [{ node: null, items: loose }] });
  for (const p of pools) {
    const lanes: Lane[] = [...m.nodes.values()].filter((n) => n.group && n.parent === p.name).map((l) => ({ node: l, items: leaf.filter((n) => under(n, l.name)) }));
    const direct = leaf.filter((n) => n.parent === p.name);
    if (direct.length || !lanes.length) lanes.unshift({ node: null, items: direct });
    plan.push({ node: p, lanes });
  }
  if (m.layout === 'compact') for (const p of plan) for (const l of p.lanes) [...l.items].sort((a, b) => col.get(a.name)! - col.get(b.name)!).forEach((n, i) => col.set(n.name, i));

  const size = new Map(leaf.map((n) => [n.name, measure(m, n)]));
  const labelH = (n: Node) => (n.props.type === 'event' || n.props.type === 'gateway' ? size.get(n.name)!.lines.length * size.get(n.name)!.fs * LINE + 6 : 0);
  // "main" runs along the flow, "cross" across the lanes.
  // Captions hang below, so room is kept on both sides and centres still line up.
  const mainOf = (n: Node) => (vertical ? size.get(n.name)!.h + 2 * labelH(n) : Math.max(size.get(n.name)!.w, labelH(n) ? Math.max(...size.get(n.name)!.lines.map((l) => widthOf(l, size.get(n.name)!.font))) : 0));
  const crossOf = (n: Node) => (vertical ? Math.max(size.get(n.name)!.w, 90) : size.get(n.name)!.h + 2 * labelH(n));
  const colW: number[] = [];
  for (const n of leaf) colW[col.get(n.name)!] = Math.max(colW[col.get(n.name)!] ?? 0, mainOf(n));
  const HEAD = 34, gap = 46;
  const nested = plan.some((p) => p.lanes.some((l) => l.node));
  const start = HEAD * (nested ? 2 : 1) + 26;
  const colX: number[] = [];
  let at = start;
  for (let i = 0; i < colW.length; i++) { colX[i] = at; at += (colW[i] ?? 0) + gap; }
  const mainEnd = Math.max(at - gap + 26, 260);
  const nodes: PNode[] = [];
  const place = (a: number, c: number, w: number, h: number): Box => (vertical ? { x: c, y: a, w: h, h: w } : { x: a, y: c, w, h });
  let cross = 0;
  for (const p of plan) {
    const p0 = cross;
    for (const l of p.lanes) {
      const l0 = cross;
      const byCol = new Map<number, Node[]>();
      for (const n of l.items) { const k = col.get(n.name)!; if (!byCol.has(k)) byCol.set(k, []); byCol.get(k)!.push(n); }
      let span = 74;
      for (const list of byCol.values()) span = Math.max(span, list.reduce((s, n) => s + crossOf(n) + 20, 0) + 20);
      if (l.node) span = Math.max(span, widthOf(labelOf(l.node), fontOf('sans', 14)) + 30);
      if (p.node && p.lanes.length === 1) span = Math.max(span, widthOf(labelOf(p.node), fontOf('sans', 15)) + 34);
      for (const [k, list] of byCol) {
        const total = list.reduce((s, n) => s + crossOf(n) + 20, -20);
        let c = l0 + (span - total) / 2;
        for (const n of list) {
          const s = size.get(n.name)!;
          const cx = colX[k] + colW[k] / 2, cc = c + crossOf(n) / 2;
          const x = vertical ? cc - s.w / 2 : cx - s.w / 2, y = (vertical ? cx : cc) - s.h / 2;
          nodes.push({ ...s, name: n.name, node: n, group: false, x, y, depth: 2 });
          c += crossOf(n) + 20;
        }
      }
      cross += span;
      if (l.node) nodes.unshift({ ...measure(m, l.node), name: l.node.name, node: l.node, group: true, depth: 1, ...place(HEAD, l0, mainEnd - HEAD, span) });
    }
    if (p.node) nodes.unshift({ ...measure(m, p.node), name: p.node.name, node: p.node, group: true, depth: 0, ...place(0, p0, mainEnd, cross - p0) });
    cross += 24;
  }
  nodes.sort((a, b) => a.depth - b.depth);
  const by = new Map(nodes.map((n) => [n.name, n]));
  const { face, fs } = faceOf(m);
  const pedges: PEdge[] = edges.map((e) => {
    const a = by.get(e.from)!, b = by.get(e.to)!;
    const pts = between(a, b, nodes.filter((n) => !n.group));
    let label: PEdge['label'];
    if (e.label) { const t = sizeText(e.label, face, fs * 0.9, fs * 9); const [x, y] = pointAlong(pts); label = { x: x - t.w / 2 - 5, y: y - t.h / 2 - 2, w: t.w + 10, h: t.h + 4, lines: t.lines, font: t.font, fs: fs * 0.9 }; }
    return { edge: e, pts, label };
  });
  return { model: m, nodes, edges: pedges, box: bounds(nodes, pedges, nodes.filter((n) => labelH(n.node)).map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h + labelH(n.node) }))) };
}

function between(a: Box, b: Box, others: Box[] = []): Pt[] {
  if (a === b) return selfLoop(a);
  const [p, da, q, db] = facing(a, b);
  const pts = elbow(p, da, q, db, [a, b]);
  // If something sits in the way, look for a way round using the other sides.
  const busy = others.filter((o) => o !== a && o !== b);
  const blocked = (path: Pt[]) => { let n = 0; for (let i = 1; i < path.length; i++) { const s = ptsBox([path[i - 1], path[i]]); for (const o of busy) if (hits({ x: s.x, y: s.y, w: s.w || 0.1, h: s.h || 0.1 }, o)) n++; } return n; };
  let best = pts, score = blocked(pts) * 1000 + pts.length;
  if (score >= 1000) {
    const sides = (o: Box): [Pt, [number, number]][] => [[[o.x + o.w / 2, o.y], [0, -1]], [[o.x + o.w / 2, o.y + o.h], [0, 1]], [[o.x, o.y + o.h / 2], [-1, 0]], [[o.x + o.w, o.y + o.h / 2], [1, 0]]];
    for (const [s, ds] of sides(a)) for (const [e, de] of sides(b)) { const t = elbow(s, ds, e, de, [a, b]); const v = blocked(t) * 1000 + t.length; if (v < score) { best = t; score = v; } }
  }
  return best;
}
const selfLoop = (b: Box): Pt[] => { const x = b.x + b.w, y = b.y + b.h / 2; return [[x, y - 10], [x + 26, y - 10], [x + 26, y + 10], [x, y + 10]]; };

// ---------------------------------------------------------------- drawing shared parts

function fills(m: Model, p: Props, theme: Theme, fallback = 'ink') {
  const c = ink(p.color ?? fallback, theme);
  const mode = p.colorMode ?? m.style.colorMode;
  return { fill: mode === 'bold' ? c.solid : mode === 'outline' ? PAPER[theme] : c.soft, stroke: c.line, text: mode === 'bold' ? c.onSolid : TEXT[theme], mode };
}
function body(m: Model, p: Props, d: string, theme: Theme, b: Box, fallback?: string): Op[] {
  const f = fills(m, p, theme, fallback);
  const style = p.styleMode ?? m.style.styleMode;
  const ops: Op[] = [];
  if (style === 'watercolor' && f.mode !== 'outline') {
    const c = ink(p.color ?? fallback ?? 'ink', theme);
    ops.push({ k: 0, d, fill: PAPER[theme], b }, { k: 0, d, fill: c.solid, o: 0.13, dx: -2, dy: 1.5, b }, { k: 0, d, fill: c.solid, o: 0.13, dx: 1.5, dy: -1, b }, { k: 0, d, fill: c.solid, o: 0.1, dx: 2.5, dy: 2.5, b }, { k: 0, d, stroke: f.stroke, sw: 1.2, o: 0.55, b });
    return ops;
  }
  if (style === 'shadow') ops.push({ k: 0, d, fill: f.stroke, o: theme === 'light' ? 0.2 : 0.34, dx: 3, dy: 3, b: { x: b.x, y: b.y, w: b.w + 4, h: b.h + 4 } });
  ops.push({ k: 0, d, fill: f.fill, stroke: f.stroke, sw: 1.4, b });
  return ops;
}
function textOps(lines: string[], x: number, cy: number, fs: number, font: string, color: string, a: 'left' | 'center' | 'right' = 'center'): Op[] {
  const lh = fs * LINE;
  return lines.map((s, i) => {
    const w = widthOf(s, font), y = cy + (i - (lines.length - 1) / 2) * lh;
    return { k: 1, s, x, y, w, fs, font, color, a, b: { x: a === 'left' ? x : a === 'center' ? x - w / 2 : x - w, y: y - lh / 2, w, h: lh } } as Op;
  });
}

function drawNode(m: Model, n: PNode, theme: Theme): Op[] {
  const p = n.node.props;
  const f = fills(m, p, theme);
  const iconColor = f.mode === 'bold' ? f.text : ink(p.color, theme).line;
  const icon = (x: number, y: number, s: number): Op[] => (p.icon ? [{ k: 3, icon: p.icon, x, y, s, color: iconColor, theme, b: { x, y, w: s, h: s } }] : []);
  if (n.group && m.kind === 'bpmn') {
    const vertical = m.direction === 'down' || m.direction === 'up';
    const c = ink(p.color ?? m.nodes.get(n.node.parent ?? '')?.props.color, theme);
    const head: Box = vertical ? { x: n.x, y: n.y, w: n.w, h: 34 } : { x: n.x, y: n.y, w: 34, h: n.h };
    const ops: Op[] = [
      { k: 0, d: rectPath(n.x, n.y, n.w, n.h, n.depth ? 0 : 6), fill: PAPER[theme], stroke: c.line, sw: n.depth ? 0.8 : 1.4, b: n },
      { k: 0, d: rectPath(head.x, head.y, head.w, head.h, n.depth ? 0 : 6), fill: n.depth ? c.soft : c.solid, o: n.depth ? 0.7 : 1, b: head },
    ];
    const color = n.depth ? c.text : c.onSolid, text = labelOf(n.node), w = widthOf(text, n.font);
    const cx = head.x + head.w / 2, cy = head.y + head.h / 2;
    ops.push({ k: 1, s: text, x: cx, y: cy, w, fs: n.fs, font: n.font, color, a: 'center', up: !vertical });
    if (p.icon) ops.push({ k: 3, icon: p.icon, x: vertical ? cx - w / 2 - 24 : cx - 9, y: vertical ? cy - 9 : cy + w / 2 + 6, s: 18, color, theme });
    return ops;
  }
  if (n.group) {
    const c = ink(p.color, theme);
    const mode = p.colorMode ?? m.style.colorMode;
    const ops: Op[] = [{ k: 0, d: rectPath(n.x, n.y, n.w, n.h, 10), fill: mode === 'outline' ? undefined : c.solid, o: (theme === 'light' ? 0.075 : 0.16) * (c.solid === TEXT[theme] ? 0.5 : 1), b: n }, { k: 0, d: rectPath(n.x, n.y, n.w, n.h, 10), stroke: c.line, sw: 1.2, o: 0.75, b: n }];
    const top = n.y + 10 + (n.lines.length * n.fs * LINE) / 2;
    return ops.concat(p.icon ? [{ k: 3, icon: p.icon, x: n.x + 12, y: top - 10, s: ICON, color: c.line, theme, b: { x: n.x + 12, y: top - 10, w: ICON, h: ICON } }] : [], textOps(n.lines, n.x + 14 + (p.icon ? ICON + 6 : 0), top, n.fs, n.font, c.text, 'left'));
  }
  if (n.rowY) {
    const c = ink(p.color ?? 'blue', theme);
    const mode = p.colorMode ?? m.style.colorMode;
    const head = Math.max(38, n.lines.length * n.fs * LINE + 16);
    const face = faceOf(m, p).face;
    const ops = body(m, { ...p, colorMode: 'outline', color: p.color ?? 'blue' }, rectPath(n.x, n.y, n.w, n.h, 7), theme, n);
    const hr = `M${n.x} ${n.y + head}V${n.y + 7}q0 -7 7 -7H${n.x + n.w - 7}q7 0 7 7V${n.y + head}Z`;
    ops.push({ k: 0, d: hr, fill: mode === 'bold' ? c.solid : mode === 'outline' ? undefined : c.soft, stroke: c.line, sw: 1.2, b: n });
    const ix = p.icon ? ICON + 8 : 0;
    const htext = mode === 'bold' ? c.onSolid : c.text;
    if (p.icon) ops.push({ k: 3, icon: p.icon, x: n.x + 12, y: n.y + head / 2 - 10, s: ICON, color: htext, theme, b: { x: n.x + 12, y: n.y, w: 24, h: head } });
    ops.push(...textOps(n.lines, n.x + 13 + ix, n.y + head / 2, n.fs, n.font, htext, 'left'));
    const mono = fontOf('mono', n.fs * 0.82), nameF = fontOf(face, n.fs);
    n.node.fields!.forEach((fl, i) => {
      const y = n.y + n.rowY![i], h = n.fs * 1.9;
      if (i) ops.push({ k: 0, d: `M${n.x + 1} ${y - h / 2}H${n.x + n.w - 1}`, stroke: c.line, sw: 0.8, o: 0.25, b: { x: n.x, y: y - h / 2 - 1, w: n.w, h: 2 } });
      ops.push(...textOps([fl.name], n.x + 13, y, n.fs, nameF, TEXT[theme], 'left'));
      if (fl.meta) ops.push(...textOps([fl.meta], n.x + n.w - 12, y, n.fs * 0.82, mono, c.line, 'right'));
      if (fl.type) ops.push(...textOps([fl.type], n.x + n.w - 12 - (n.cols![2] ? n.cols![2] + 20 : 0), y, n.fs * 0.82, mono, QUIET[theme], 'right'));
    });
    return ops;
  }
  if (isVertical(m, n.node)) {
    const cx = n.x + n.w / 2;
    const ops = p.color ? body(m, p, rectPath(n.x, n.y, n.w, n.h, 9), theme, n) : [];
    return ops.concat(icon(cx - 20, n.y + 7, 40), textOps(n.lines, cx, n.y + 54 + (n.lines.length * n.fs * LINE) / 2, n.fs, n.font, p.color ? f.text : TEXT[theme]));
  }
  const tw = Math.max(0, ...n.lines.map((l) => widthOf(l, n.font)));
  if (m.kind === 'bpmn' && (p.type === 'event' || p.type === 'gateway')) {
    const d = p.type === 'event' ? ellipsePath(n.x + n.w / 2, n.y + n.h / 2, n.w / 2, n.h / 2) : shapePath('diamond', n.x, n.y, n.w, n.h);
    const ops = body(m, p, d, theme, n, p.type === 'event' ? 'green' : 'yellow');
    const c = ink(p.color ?? (p.type === 'event' ? 'green' : 'yellow'), theme);
    if (p.icon) ops.push({ k: 3, icon: p.icon, x: n.x + n.w / 2 - 10, y: n.y + n.h / 2 - 10, s: ICON, color: f.mode === 'bold' ? c.onSolid : c.line, theme, b: n });
    if (n.lines.some(Boolean)) { const w = Math.max(...n.lines.map((l) => widthOf(l, n.font))) + 8, h = n.lines.length * n.fs * LINE, b = { x: n.x + n.w / 2 - w / 2, y: n.y + n.h + 5, w, h }; ops.push({ k: 0, d: rectPath(b.x, b.y, w, h, 3), fill: PAPER[theme], o: 0.92, b }); }
    return ops.concat(textOps(n.lines, n.x + n.w / 2, n.y + n.h + 5 + (n.lines.length * n.fs * LINE) / 2, n.fs, n.font, TEXT[theme]));
  }
  const shape = m.kind === 'bpmn' || m.kind === 'cloud' && !p.shape ? 'rectangle' : shapeOf(n.node);
  const cy = n.y + n.h / 2 + (shape === 'triangle' ? n.h * 0.2 : shape === 'cylinder' ? Math.min(n.h * 0.08, 10) : shape === 'document' ? -n.h * 0.05 : 0);
  const iw = p.icon ? ICON + 8 : 0;
  const cx = n.x + n.w / 2;
  return body(m, p, shapePath(shape, n.x, n.y, n.w, n.h), theme, n).concat(icon(cx - (tw + iw) / 2, cy - ICON / 2, ICON), textOps(n.lines, cx + iw / 2, cy, n.fs, n.font, f.text));
}

const CROW: Record<string, [string, string]> = { '<': ['one', 'many'], '>': ['many', 'one'], '-': ['one', 'one'], '<>': ['many', 'many'], '--': ['one', 'one'], '-->': ['many', 'one'], '<--': ['one', 'many'], '<-->': ['many', 'many'] };
export function headsOf(op: string): [Head, Head] {
  return [op.startsWith('<') ? 'triangle' : 'none', op.endsWith('>') ? 'triangle' : 'none'];
}
function drawEdge(m: Model, e: PEdge, theme: Theme): Op[] {
  const c = ink(e.edge.props.color, theme);
  const dash = e.edge.op.includes('--') ? [6, 5] : undefined;
  const route = (e.edge.props.connectorStyle ?? 'elbow') as Route;
  const box = { ...ptsBox(e.pts) };
  const b = { x: box.x - 14, y: box.y - 14, w: box.w + 28, h: box.h + 28 };
  const ops: Op[] = [];
  if (m.kind === 'erd') {
    ops.push({ k: 0, d: linePath(e.pts, 'elbow'), stroke: c.line, sw: 1.5, dash, b });
    const ends: [Pt, Pt, string][] = [[e.pts[0], e.pts[1], CROW[e.edge.op][0]], [e.pts[e.pts.length - 1], e.pts[e.pts.length - 2], CROW[e.edge.op][1]]];
    for (const [tip, from, kind] of ends) {
      const l = Math.hypot(from[0] - tip[0], from[1] - tip[1]) || 1, ux = (from[0] - tip[0]) / l, uy = (from[1] - tip[1]) / l;
      const at = (f: number, s: number) => `${tip[0] + ux * f - uy * s} ${tip[1] + uy * f + ux * s}`;
      if (m.notation === 'crows-foot') ops.push({ k: 0, d: kind === 'many' ? `M${at(0, 6)}L${at(12, 0)}L${at(0, -6)}` : `M${at(8, 5)}L${at(8, -5)}`, stroke: c.line, sw: 1.5, b });
      else {
        const [x, y] = [tip[0] + ux * 13 - uy * 10, tip[1] + uy * 13 - Math.abs(ux) * 10];
        ops.push({ k: 0, d: ellipsePath(tip[0], tip[1], 2.8, 2.8), fill: c.line, b }, ...textOps([kind === 'many' ? 'n' : '1'], x, y, 12, fontOf('mono', 12, true), c.line));
      }
    }
  } else {
    const [h1, h2] = headsOf(e.edge.op);
    ops.push({ k: 0, d: linePath(trimmed(e.pts, h1, h2, 1.5), route), stroke: c.line, sw: 1.5, dash, b });
    const n = e.pts.length;
    for (const h of [headPath(h2, e.pts[n - 1], e.pts[n - 2], 1.5), headPath(h1, e.pts[0], e.pts[1], 1.5)]) if (h) ops.push({ k: 0, d: h.d, [h.filled ? 'fill' : 'stroke']: c.line, sw: 1.5, b } as Op);
  }
  if (e.label) ops.push({ k: 0, d: rectPath(e.label.x, e.label.y, e.label.w, e.label.h, 4), fill: PAPER[theme], o: 0.92, b: e.label }, ...textOps(e.label.lines, e.label.x + e.label.w / 2, e.label.y + e.label.h / 2, e.label.fs, e.label.font, c.text));
  return ops;
}

function legendOps(m: Model, area: Box, theme: Theme): { ops: Op[]; box: Box } | null {
  if (!m.legend?.items.length) return null;
  const { face, fs } = faceOf(m);
  const font = fontOf(face, fs);
  const row = fs * 1.75, w = 58 + Math.max(...m.legend.items.map((i) => widthOf(i.label, font))) + 14, h = m.legend.items.length * row + 16;
  const pos = m.legend.position;
  const x = pos.includes('left') ? area.x - w - 28 : pos.includes('right') ? area.x + area.w + 28 : area.x + (area.w - w) / 2;
  const y = pos === 'top' ? area.y - h - 28 : pos === 'bottom' ? area.y + area.h + 28 : pos.startsWith('top') ? area.y : pos.startsWith('bottom') ? area.y + area.h - h : area.y + (area.h - h) / 2;
  const box = { x, y, w, h };
  const ops: Op[] = [{ k: 0, d: rectPath(x, y, w, h, 7), fill: PAPER[theme], stroke: QUIET[theme], sw: 0.9, b: box }];
  m.legend.items.forEach((it, i) => {
    const cy = y + 8 + row * (i + 0.5), c = ink(it.color, theme);
    if (it.connection) {
      const [h1, h2] = headsOf(it.connection), pts: Pt[] = [[x + 12, cy], [x + 44, cy]];
      ops.push({ k: 0, d: linePath(trimmed(pts, h1, h2, 1.4), 'straight'), stroke: c.line, sw: 1.4, dash: it.connection.includes('--') ? [5, 4] : undefined });
      for (const q of [headPath(h2, pts[1], pts[0], 1.2), headPath(h1, pts[0], pts[1], 1.2)]) if (q) ops.push({ k: 0, d: q.d, fill: c.line });
    } else if (it.icon) ops.push({ k: 3, icon: it.icon, x: x + 19, y: cy - 9, s: 18, color: c.line, theme });
    else ops.push({ k: 0, d: shapePath((SHAPES.includes(it.shape as ShapeKind) ? it.shape : 'rectangle') as ShapeKind, x + 17, cy - 8, 22, 16), fill: c.soft, stroke: c.line, sw: 1.2 });
    ops.push(...textOps([it.label], x + 56, cy, fs, font, TEXT[theme], 'left'));
  });
  return { ops, box };
}

const PAD = 18;
export function draw(l: Laid, theme: Theme, moved: Record<string, [number, number]> = {}): Drawn {
  const m = l.model;
  let nodes = l.nodes, edges = l.edges, area = l.box;
  if (Object.keys(moved).length && !l.fixed) {
    const shift = (n: PNode): [number, number] => {
      let dx = 0, dy = 0;
      for (let k: string | null = n.name; k; k = m.nodes.get(k)?.parent ?? null) if (moved[k]) { dx += moved[k][0]; dy += moved[k][1]; }
      return [dx, dy];
    };
    const off = new Map(nodes.map((n) => [n.name, shift(n)]));
    nodes = nodes.map((n) => { const [dx, dy] = off.get(n.name)!; return dx || dy ? { ...n, x: n.x + dx, y: n.y + dy } : n; });
    const by = new Map(nodes.map((n) => [n.name, n]));
    const leaves = nodes.filter((n) => !n.group);
    edges = edges.map((e) => {
      const [ax, ay] = off.get(e.edge.from) ?? [0, 0], [bx, by_] = off.get(e.edge.to) ?? [0, 0];
      if (!ax && !ay && !bx && !by_) return e;
      let pts: Pt[];
      if (ax === bx && ay === by_) pts = e.pts.map((p) => [p[0] + ax, p[1] + ay]);
      else {
        const a = by.get(e.edge.from)!, b = by.get(e.edge.to)!;
        if (m.kind === 'erd') {
          const ya = e.pts[0][1] + ay, yb = e.pts[e.pts.length - 1][1] + by_;
          const right = b.x + b.w / 2 >= a.x + a.w / 2, over = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0;
          pts = over ? elbow([a.x + a.w, ya], [1, 0], [b.x + b.w, yb], [1, 0], [a, b]) : elbow([right ? a.x + a.w : a.x, ya], [right ? 1 : -1, 0], [right ? b.x : b.x + b.w, yb], [right ? -1 : 1, 0], [a, b]);
        } else pts = a === b ? selfLoop(pin(m, a, { ...a, x: a.x + 99 })) : between(pin(m, a, b), pin(m, b, a), leaves.filter((n) => n !== a && n !== b));
      }
      const label = e.label && { ...e.label };
      if (label) { const [x, y] = pointAlong(pts); label.x = x - label.w / 2; label.y = y - label.h / 2; }
      return { ...e, pts, label };
    });
    area = bounds(nodes, edges);
  }
  // Straight and curved connections run edge to edge instead of following the right-angled route.
  if (m.kind === 'flow' || m.kind === 'cloud' || m.kind === 'bpmn') {
    const by = new Map(nodes.map((n) => [n.name, n]));
    const pairs = new Map<string, number>();
    const key = (e: Edge) => [e.from, e.to].sort().join('\n');
    for (const e of edges) pairs.set(key(e.edge), (pairs.get(key(e.edge)) ?? 0) + 1);
    edges = edges.map((e) => {
      const style = e.edge.props.connectorStyle ?? 'elbow';
      const a = by.get(e.edge.from), b = by.get(e.edge.to);
      if (style === 'elbow' || !a || !b || a === b || pairs.get(key(e.edge))! > 1 || contains(m, a.name, b.name) || contains(m, b.name, a.name)) return style === 'elbow' ? e : { ...e, edge: { ...e.edge, props: { ...e.edge.props, connectorStyle: 'elbow' } } };
      const ca: Pt = [a.x + a.w / 2, a.y + a.h / 2], cb: Pt = [b.x + b.w / 2, b.y + b.h / 2];
      const p = edgePoint(a.group ? undefined : shapeOf(a.node), pin(m, a, b), cb), q = edgePoint(b.group ? undefined : shapeOf(b.node), pin(m, b, a), ca);
      const pts = style === 'arc' ? arcPts(p, q) : [p, q];
      const label = e.label && { ...e.label };
      if (label) { const [x, y] = pointAlong(pts); label.x = x - label.w / 2; label.y = y - label.h / 2; }
      return { ...e, pts, label };
    });
  }
  if (m.kind === 'flow' || m.kind === 'bpmn') {
    // Lines were routed to each node's box. Bring them up to slanted and rounded outlines.
    const by = new Map(nodes.map((n) => [n.name, n]));
    const outline = (n?: PNode): ShapeKind => (!n || n.group ? 'rectangle' : m.kind === 'flow' ? shapeOf(n.node) : n.node.props.type === 'event' ? 'circle' : n.node.props.type === 'gateway' ? 'diamond' : 'rectangle');
    edges = edges.map((e) => {
      const a = by.get(e.edge.from), b = by.get(e.edge.to), sa = outline(a), sb = outline(b), n = e.pts.length;
      if (n < 2 || (sa === 'rectangle' && sb === 'rectangle')) return e;
      const pts = [...e.pts];
      if (sa !== 'rectangle') pts[0] = touch(sa, a!, pts[0], pts[1]);
      if (sb !== 'rectangle') pts[n - 1] = touch(sb, b!, pts[n - 1], pts[n - 2]);
      // Events and gateways carry their name underneath. Lines from below stop there, not behind it.
      if (m.kind === 'bpmn') for (const [node, i, j] of [[a, 0, 1], [b, n - 1, n - 2]] as [PNode | undefined, number, number][]) {
        if (!node || node.group || !/^(event|gateway)$/.test(node.node.props.type ?? '') || !node.lines.some(Boolean)) continue;
        const under = node.y + node.h + node.lines.length * node.fs * LINE + 9;
        if (Math.abs(pts[i][0] - pts[j][0]) < 1 && Math.abs(pts[i][1] - node.y - node.h) < 3 && pts[j][1] > under + 8) pts[i] = [pts[i][0], under];
      }
      return { ...e, pts };
    });
  }
  let ops: Op[] = [];
  if (l.fixed) ops = l.fixed(theme);
  else {
    for (const n of nodes) if (n.group) ops.push(...drawNode(m, n, theme));
    const labels: Op[] = [];
    for (const e of edges) { const all = drawEdge(m, e, theme); const cut = e.label ? all.length - 1 - e.label.lines.length : all.length; ops.push(...all.slice(0, cut)); labels.push(...all.slice(cut)); }
    for (const n of nodes) if (!n.group) ops.push(...drawNode(m, n, theme));
    ops.push(...labels);
  }
  const lg = legendOps(m, area, theme);
  if (lg) { ops.push(...lg.ops); area = union(area, lg.box); }
  if (m.title) {
    const { face, fs } = faceOf(m);
    const t = sizeText(m.title, face, fs * 1.45, Math.max(area.w, 260), true);
    const y = area.y - t.h - 14;
    ops.push(...textOps(t.lines, area.x, y + t.h / 2, fs * 1.45, t.font, TEXT[theme], 'left'));
    area = union(area, { x: area.x, y, w: t.w, h: t.h });
  }
  const dx = PAD - area.x, dy = PAD - area.y;
  return {
    ops: ops.map((o) => shiftOp(o, dx, dy)), w: Math.ceil(area.w + PAD * 2), h: Math.ceil(area.h + PAD * 2),
    nodes: nodes.map((n) => ({ name: n.name, group: n.group, x: n.x + dx, y: n.y + dy, w: n.w, h: n.h })),
    edges: edges.map((e) => ({ from: e.edge.from, to: e.edge.to, pts: e.pts.map((p) => [p[0] + dx, p[1] + dy] as Pt) })),
  };
}
const contains = (m: Model, outer: string, name: string) => { for (let p = m.nodes.get(name)?.parent; p; p = m.nodes.get(p)?.parent) if (p === outer) return true; return false; };
function shiftOp(o: Op, dx: number, dy: number): Op {
  const b = o.b && { x: o.b.x + dx, y: o.b.y + dy, w: o.b.w, h: o.b.h };
  if (o.k === 0) return { ...o, dx: (o.dx ?? 0) + dx, dy: (o.dy ?? 0) + dy, b, p: undefined };
  return o.k === 4 ? o : { ...o, x: o.x + dx, y: o.y + dy, b };
}

export async function layout(m: Model): Promise<Laid> {
  if (m.kind === 'sequence') return (await import('./sequence.ts')).sequence(m);
  if (m.kind === 'bpmn') return swimlanes(m);
  return layered(m);
}
export { body, fills, polyPath, sideOf, textOps };
