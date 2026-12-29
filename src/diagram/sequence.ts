// Sequence diagrams: columns across, time downwards.
import { ink, PAPER, TEXT, type Theme } from '../canvas/colors.ts';
import type { Op } from '../canvas/ops.ts';
import { headPath, linePath, trimmed } from '../canvas/route.ts';
import { rectPath, type Box, type Pt } from '../canvas/shapes.ts';
import { fontOf, LINE, sizeText, widthOf } from '../canvas/text.ts';
import { body, faceOf, fills, headsOf, textOps, type Laid, type PNode } from './layout.ts';
import type { Model, Step } from './parse.ts';

const ICON = 20;
export function sequence(m: Model): Laid {
  const { face, fs } = faceOf(m);
  const small = fs * 0.92;
  const names = [...m.order, ...[...m.nodes.keys()].filter((n) => !m.order.includes(n))];
  const cols = names.map((name) => {
    const node = m.nodes.get(name)!;
    const f = faceOf(m, node.props);
    const t = sizeText(node.props.label ?? name, f.face, f.fs, f.fs * 11);
    return { name, node, t, fs: f.fs, w: Math.max(96, t.w + (node.props.icon ? ICON + 8 : 0) + 30), h: Math.max(44, t.h + 22), x: 0 };
  });
  const at = new Map(names.map((n, i) => [n, i]));
  const headH = Math.max(44, ...cols.map((c) => c.h));

  // Space columns so every message fits between the two it joins.
  const gap = cols.map((c, i) => (i ? (cols[i - 1].w + c.w) / 2 + 26 : c.w / 2));
  const msgs = m.steps.filter((s): s is Extract<Step, { t: 'msg' }> => s.t === 'msg')
    .map((s) => ({ s, t: sizeText(s.label, face, small, small * 17), a: at.get(s.from)!, b: at.get(s.to)! }))
    .sort((p, q) => Math.abs(p.a - p.b) - Math.abs(q.a - q.b));
  const badge = m.autoNumber === 'off' ? 0 : 26;
  for (const { t, a, b } of msgs) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (lo === hi) { if (lo + 1 < cols.length) gap[lo + 1] = Math.max(gap[lo + 1], t.w + 64 + badge); continue; }
    let have = 0;
    for (let i = lo + 1; i <= hi; i++) have += gap[i];
    const need = t.w + 44 + badge - have;
    if (need > 0) for (let i = lo + 1; i <= hi; i++) gap[i] += need / (hi - lo);
  }
  let x = 0;
  cols.forEach((c, i) => { x += gap[i]; c.x = x; });

  type Block = { kind: string; y0: number; y1: number; lo: number; hi: number; depth: number; cuts: { y: number; kind: string; label: string; color?: string; icon?: string }[]; label: string; color?: string; icon?: string };
  const blocks: Block[] = [], open: Block[] = [];
  const bars: { col: number; y0: number; y1: number; level: number }[] = [], live = new Map<number, { y0: number; level: number }[]>();
  const lines: { step: Extract<Step, { t: 'msg' }>; y: number; a: number; b: number; lines: string[]; h: number; no: string; la: number; lb: number }[] = [];
  let y = headH + 20;
  let count = 0;
  const nest: number[] = [0];
  for (const s of m.steps) {
    if (s.t === 'open') {
      if ((s.kind === 'else' || s.kind === 'and') && open.length) {
        y += 12; open[open.length - 1].cuts.push({ y, kind: s.kind, label: s.props.label ?? '', color: s.props.color, icon: s.props.icon }); y += 28;
      } else {
        y += 10;
        const b: Block = { kind: s.kind, y0: y, y1: y, lo: Infinity, hi: -Infinity, depth: open.length, cuts: [], label: s.props.label ?? '', color: s.props.color, icon: s.props.icon };
        blocks.push(b); open.push(b); nest.push(0); y += 32;
      }
    } else if (s.t === 'close') {
      const b = open.pop(); nest.pop();
      if (!b) continue;
      y += 12; b.y1 = y; y += 8;
      const up = open[open.length - 1];
      if (up) { up.lo = Math.min(up.lo, b.lo); up.hi = Math.max(up.hi, b.hi); }
    } else if (s.t === 'on') {
      const c = at.get(s.name)!, l = live.get(c) ?? [];
      l.push({ y0: y - 2, level: l.length }); live.set(c, l);
    } else if (s.t === 'off') {
      const c = at.get(s.name)!, top = live.get(c)?.pop();
      if (top) bars.push({ col: c, y0: top.y0, y1: Math.max(y - 2, top.y0 + 14), level: top.level });
    } else {
      const a = at.get(s.from)!, b = at.get(s.to)!;
      const t = sizeText(s.label, face, small, a === b ? small * 14 : small * 17);
      const h = s.label ? t.h : 0;
      y += h + 14;
      for (const o of open) { o.lo = Math.min(o.lo, a, b); o.hi = Math.max(o.hi, a, b); }
      count++;
      nest[nest.length - 1]++;
      const no = m.autoNumber === 'on' ? String(count) : m.autoNumber === 'nested' ? nest.filter((n) => n).join('.') : '';
      lines.push({ step: s, y, a, b, lines: s.label ? t.lines : [], h, no, la: live.get(a)?.length ?? 0, lb: live.get(b)?.length ?? 0 });
      y += a === b ? 32 : 12;
    }
  }
  y += 16;
  for (const [c, l] of live) for (const o of l) bars.push({ col: c, y0: o.y0, y1: y - 8, level: o.level });
  while (open.length) open.pop()!.y1 = y;
  for (const b of blocks) if (b.lo > b.hi) { b.lo = 0; b.hi = Math.max(0, cols.length - 1); }

  const deepest = Math.max(0, ...blocks.map((b) => b.depth + 1));
  const left = Math.min(0, ...blocks.map((b) => cols[b.lo].x - 70 - (deepest - b.depth) * 12));
  const last = cols[cols.length - 1];
  const right = Math.max(last ? last.x + last.w / 2 : 100, ...blocks.map((b) => cols[b.hi].x + 70 + (deepest - b.depth) * 12),
    ...lines.map((l) => (l.a === l.b ? cols[l.a].x + 44 + Math.max(0, ...l.lines.map((s) => widthOf(s, fontOf(face, small)))) : 0)));
  const area: Box = { x: left, y: 0, w: right - left, h: y };
  const nodes: PNode[] = cols.map((c) => ({ name: c.name, node: c.node, group: false, x: c.x - c.w / 2, y: 0, w: c.w, h: headH, lines: c.t.lines, font: c.t.font, fs: c.fs, depth: 0 }));

  const fixed = (theme: Theme): Op[] => {
    const ops: Op[] = [];
    for (const c of cols) ops.push({ k: 0, d: `M${c.x} ${headH}V${y}`, stroke: ink(c.node.props.color, theme).line, sw: 1.2, dash: [3, 4], o: 0.7, b: { x: c.x - 2, y: headH, w: 4, h: y } });
    for (const b of blocks) {
      const c = ink(b.color, theme), pad = (deepest - b.depth) * 12;
      const x0 = cols[b.lo].x - 62 - pad, x1 = cols[b.hi].x + 62 + pad, box = { x: x0, y: b.y0, w: x1 - x0, h: b.y1 - b.y0 };
      ops.push({ k: 0, d: rectPath(x0, b.y0, x1 - x0, b.y1 - b.y0, 7), fill: c.solid, o: (theme === 'light' ? 0.06 : 0.13) * (c.solid === TEXT[theme] ? 0.5 : 1), b: box }, { k: 0, d: rectPath(x0, b.y0, x1 - x0, b.y1 - b.y0, 7), stroke: c.line, sw: 1.1, o: 0.8, b: box });
      const tab = (ty: number, kind: string, label: string, icon?: string, color?: string) => {
        const c = ink(color ?? b.color, theme);
        const f = fontOf('sans', 12, true), w = widthOf(kind, f) + 18;
        ops.push({ k: 0, d: rectPath(x0 + 7, ty + 6, w, 20, 5), fill: c.line, b: box }, ...textOps([kind], x0 + 7 + w / 2, ty + 16.5, 12, f, PAPER[theme]));
        let lx = x0 + w + 15;
        if (icon) { ops.push({ k: 3, icon, x: lx, y: ty + 8, s: 16, color: c.line, theme, b: box }); lx += 21; }
        if (label) ops.push({ k: 0, d: rectPath(lx - 3, ty + 7, widthOf(label, fontOf(face, small)) + 6, 18, 4), fill: PAPER[theme], o: 0.8, b: box }, ...textOps([label], lx, ty + 16.5, small, fontOf(face, small), c.text, 'left'));
      };
      tab(b.y0, b.kind, b.label, b.icon);
      b.cuts.forEach((k, i) => { const to = b.cuts[i + 1]?.y ?? b.y1; if (k.color) ops.push({ k: 0, d: rectPath(x0, k.y, x1 - x0, to - k.y, 7), fill: ink(k.color, theme).solid, o: 0.08, b: box }); ops.push({ k: 0, d: `M${x0} ${k.y}H${x1}`, stroke: c.line, sw: 1, dash: [6, 4], o: 0.8, b: box }); tab(k.y, k.kind, k.label, k.icon, k.color); });
    }
    for (const r of bars.sort((p, q) => p.level - q.level)) {
      const c = ink(cols[r.col].node.props.color, theme), bx = cols[r.col].x - 5 + r.level * 5;
      ops.push({ k: 0, d: rectPath(bx, r.y0, 10, r.y1 - r.y0, 3), fill: c.soft, stroke: c.line, sw: 1.2, b: { x: bx, y: r.y0, w: 10, h: r.y1 - r.y0 } });
    }
    for (const l of lines) {
      const c = ink(l.step.props.color, theme), [h1, h2] = headsOf(l.step.op), dash = l.step.op.includes('--') ? [6, 5] : undefined;
      const font = fontOf(face, small);
      let pts: Pt[], tx: number, align: 'left' | 'center' = 'center', ty = l.y - 5 - l.h / 2;
      if (l.a === l.b) {
        const sx = cols[l.a].x + (l.la ? l.la * 5 : 0);
        pts = [[sx, l.y - 4], [sx + 30, l.y - 4], [sx + 30, l.y + 18], [sx, l.y + 18]];
        tx = sx + 38; align = 'left'; ty = l.y + 7;
      } else {
        const dir = l.b > l.a ? 1 : -1;
        const edge = (col: number, level: number, side: number) => cols[col].x + (level ? (side > 0 ? level * 5 : -5) : 0);
        pts = [[edge(l.a, l.la, dir), l.y], [edge(l.b, l.lb, -dir), l.y]];
        tx = (pts[0][0] + pts[1][0]) / 2 + (l.no ? 10 : 0);
      }
      const b = { x: Math.min(...pts.map((p) => p[0])) - 12, y: l.y - 12, w: Math.abs(pts[1][0] - pts[0][0]) + 40, h: 40 };
      const n = pts.length;
      ops.push({ k: 0, d: linePath(trimmed(pts, h1, h2, 1.5), 'elbow'), stroke: c.line, sw: 1.5, dash, b });
      for (const h of [headPath(h2, pts[n - 1], pts[n - 2], 1.5), headPath(h1, pts[0], pts[1], 1.5)]) if (h) ops.push({ k: 0, d: h.d, fill: c.line, b });
      if (l.lines.length) {
        const w = Math.max(...l.lines.map((s) => widthOf(s, font)));
        const bx = align === 'left' ? tx - 3 : tx - w / 2 - 4;
        ops.push({ k: 0, d: rectPath(bx, ty - l.h / 2, w + 8, l.h, 3), fill: PAPER[theme], o: 0.85, b: { x: bx, y: ty - l.h / 2, w: w + 8, h: l.h } }, ...textOps(l.lines, tx, ty, small, font, l.step.props.color ? c.text : TEXT[theme], align));
        if (l.no) { const nx = align === 'left' ? tx + w + 18 : bx - 12; ops.push(...number(l.no, nx, ty, c.line, theme)); }
      } else if (l.no) ops.push(...number(l.no, tx, l.y - 12, c.line, theme));
    }
    for (const n of nodes) {
      const p = n.node.props, f = fills(m, p, theme);
      ops.push(...body(m, p, rectPath(n.x, n.y, n.w, n.h, 8), theme, n));
      const tw = Math.max(...n.lines.map((s) => widthOf(s, n.font))), iw = p.icon ? ICON + 8 : 0, cx = n.x + n.w / 2;
      if (p.icon) ops.push({ k: 3, icon: p.icon, x: cx - (tw + iw) / 2, y: n.h / 2 - ICON / 2, s: ICON, color: f.mode === 'bold' ? f.text : ink(p.color, theme).line, theme, b: n });
      ops.push(...textOps(n.lines, cx + iw / 2, n.h / 2, n.fs, n.font, f.text));
    }
    return ops;
  };
  return { model: m, nodes, edges: [], fixed, box: area };
}
function number(s: string, x: number, y: number, color: string, theme: Theme): Op[] {
  const f = fontOf('mono', 10.5, true), w = Math.max(18, widthOf(s, f) + 9);
  return [{ k: 0, d: rectPath(x - w / 2, y - 9, w, 18, 9), fill: color }, ...textOps([s], x, y + 0.5, 10.5, f, PAPER[theme])];
}
export { LINE };
