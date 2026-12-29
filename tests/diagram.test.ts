import ELK from 'elkjs/lib/elk.bundled.js';
import { beforeAll, expect, test } from 'vitest';
import { setMeter } from '../src/canvas/text.ts';
import { draw, layout, setElk } from '../src/diagram/layout.ts';
import { parse } from '../src/diagram/parse.ts';
import { hits, inside } from '../src/canvas/shapes.ts';

beforeAll(() => {
  setMeter({ font: '', measureText(s: string) { return { width: s.length * (parseFloat(/([\d.]+)px/.exec((this as any).font)?.[1] ?? '14') * 0.52) }; } });
  const elk = new ELK();
  setElk((g) => elk.layout(g));
});
const errs = (m: ReturnType<typeof parse>) => m.problems.map((p) => p.message);

test('flow: nodes, groups, chains, branches, labels, props', () => {
  const m = parse('flow', `// a comment
title Order flow
direction right
Start [shape: oval, icon: flag]
Loop Group [color: blue] { One, Two
  Inner { Three }
}
Start > One > Two: done [color: green]
Two > Three, Four
well-known <> "https://x.io:80": GET /a/{id}
A -- B`);
  expect(errs(m)).toEqual([]);
  expect(m.title).toBe('Order flow');
  expect(m.nodes.get('Start')!.props).toEqual({ shape: 'oval', icon: 'flag' });
  expect(m.nodes.get('Three')!.parent).toBe('Inner');
  expect(m.nodes.get('Inner')!.parent).toBe('Loop Group');
  expect(m.edges.map((e) => `${e.from}${e.op}${e.to}|${e.label}`)).toEqual(['Start>One|', 'One>Two|done', 'Two>Three|', 'Two>Four|', 'well-known<>https://x.io:80|GET /a/{id}', 'A--B|']);
  expect(m.edges[1].props.color).toBe('green');
});
test('mistakes become messages and the rest still reads', () => {
  const m = parse('flow', 'A > \nB [color: nope]\nG {\n C\nD [shape: blob');
  expect(errs(m).length).toBeGreaterThanOrEqual(4);
  expect([...m.nodes.keys()]).toEqual(expect.arrayContaining(['B', 'G', 'C', 'D']));
  expect(() => parse('flow', '{{{}}}][[ ">< - -- : ::')).not.toThrow();
  for (const k of ['flow', 'cloud', 'erd', 'sequence', 'bpmn'] as const) for (let i = 0; i < 300; i++) {
    const junk = Array.from({ length: 40 }, () => 'ab >-<:[]{}",.\n/;'[Math.floor(Math.random() * 18)]).join('');
    expect(() => parse(k, junk)).not.toThrow();
  }
});
test('erd: fields, types with spaces, relations create what is missing', () => {
  const m = parse('erd', `users [icon: user] {
  id string pk
  price decimal(10,2) unique not null
  format "enum(DVD, Blu-ray)"
}
users.teamId > teams.id
notation crows-foot`);
  expect(errs(m)).toEqual([]);
  expect(m.nodes.get('users')!.fields).toEqual([{ name: 'id', type: 'string', meta: 'pk' }, { name: 'price', type: 'decimal(10,2)', meta: 'unique not null' }, { name: 'format', type: 'enum(DVD, Blu-ray)', meta: '' }, { name: 'teamId', type: '', meta: '' }]);
  expect(m.nodes.get('teams')!.fields![0].name).toBe('id');
});
test('sequence: order, blocks, activation, nested numbers', async () => {
  const m = parse('sequence', `autoNumber nested
order DB, Web
Web [icon: monitor] > API: Login
activate API
alt [label: ok] {
  API > DB: Read
}
else [label: fail] {
  API > API: Retry
}
API --> Web: 200
deactivate API`);
  expect(errs(m)).toEqual([]);
  expect(m.order).toEqual(['DB', 'Web', 'API']);
  expect(m.steps.map((s) => s.t)).toEqual(['msg', 'on', 'open', 'msg', 'open', 'msg', 'close', 'msg', 'off']);
  const d = draw(await layout(m), 'light');
  expect(d.w).toBeGreaterThan(300);
  expect(d.ops.some((o) => o.k === 1 && o.s === '1.1')).toBe(true);
});
test('layout: siblings never overlap, children stay inside, moving a node follows', async () => {
  for (const kind of ['flow', 'cloud', 'bpmn'] as const) {
    const m = parse(kind, `P1 { L1 { a, b [icon: user], c }\n L2 { d [type: event], e } }\nP2 { f [type: gateway], g }\na > b > c > d > e > f > g\nc > a: again\na > f\nlegend { [color: red, label: Bad] }\ntitle Hello`);
    expect(errs(m)).toEqual([]);
    const l = await layout(m);
    const d = draw(l, 'dark');
    const leaf = d.nodes.filter((n) => !n.group);
    expect(leaf.length).toBe(7);
    for (const a of leaf) for (const b of leaf) if (a !== b) expect(hits(a, b), `${kind} ${a.name} ${b.name}`).toBe(false);
    for (const n of leaf) expect(inside(d.nodes.find((g) => g.name === m.nodes.get(n.name)!.parent)!, n), `${kind} ${n.name}`).toBe(true);
    for (const o of d.ops) if (o.b) expect(o.b.x >= -20 && o.b.y >= -20 && o.b.x + o.b.w <= d.w + 20 && o.b.y + o.b.h <= d.h + 20).toBe(true);
    const e = draw(l, 'dark', { g: [300, 200] });
    expect(e.w).toBeGreaterThan(d.w);
    const pts = e.edges.find((x) => x.to === 'g')!.pts, g = e.nodes.find((n) => n.name === 'g')!;
    const [x, y] = pts[pts.length - 1];
    expect(x >= g.x - 1 && x <= g.x + g.w + 1 && y >= g.y - 1 && y <= g.y + g.h + 1).toBe(true);
  }
});
test('names that look like object internals are ordinary names', async () => {
  const m = parse('flow', 'constructor > __proto__ > toString');
  expect(draw(await layout(m), 'light').nodes.length).toBe(3);
});
