import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { contentOf, entriesOf, isChange, mergeContent } from '../sdk/unlined-sdk.js';
import type { El } from '../shared/types.ts';
import { Scene } from '../src/canvas/scene.ts';
import { setMeter } from '../src/canvas/text.ts';
import { Board } from '../src/embed/board.ts';
import { clean, cleanEntries } from '../src/embed/clean.ts';
import { split, Sync, whoOf } from '../src/embed/sync.ts';

const shape = (id: string, o: object = {}): El => ({ id, type: 'shape', shape: 'rectangle', x: 0, y: 0, w: 10, h: 10, z: 1, color: 'blue', fill: 'soft', sw: 1, dash: 'solid', ...o }) as El;
/** The same text for the same content, whatever order its parts were added in. */
const sorted = (v: any): string => (Array.isArray(v) ? `[${v.map(sorted)}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${k}:${sorted(v[k])}`)}}` : JSON.stringify(v));
/** Chance that is the same on every run. */
const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

beforeEach(() => { vi.useFakeTimers(); setMeter({ font: '', measureText: (s: string) => ({ width: s.length * 8 }) }); });
afterEach(() => { vi.useRealTimers(); });

/** People in a room whose connection loses, repeats and delays messages. */
function room(o: { loss?: number; twice?: number; delay?: number; seed?: number; max?: number; server?: (from: { sync: Sync }, text: string) => boolean } = {}) {
  const chance = dice(o.seed ?? 1), all: P[] = [], sent: string[] = [];
  const net = { ...o };
  class P {
    board: Board; sync: Sync; name: string; here = true; news = 0;
    constructor(name: string, ro = false) {
      this.name = name; this.board = new Board(name);
      this.sync = new Sync(this.board, whoOf({ id: `u-${name}`, name }, name, ro), {
        send: (text) => {
          sent.push(text);
          if (!this.here || (net.server && !net.server(this, text))) return;
          for (const p of all) {
            if (p === this && chance() > 0.2) continue; // some relays also send a message back to its author
            for (let k = chance() < (net.twice ?? 0) ? 2 : 1; k--;) if (chance() >= (net.loss ?? 0)) setTimeout(() => { if (p.here) p.sync.receive(text); }, 5 + chance() * (net.delay ?? 0));
          }
        },
        news: (ids) => { this.news += ids.length; }, mine: () => {}, people: () => {}, moved: () => {},
      });
      if (o.max) this.sync.max = o.max;
      all.push(this);
    }
    join() { this.sync.link(true); return this; }
    put(e: El | null, id = e!.id) { this.sync.changed(this.board.set(id, e)); }
    get text() { return sorted(contentOf(this.board.all())); }
  }
  return { P: (name: string, ro?: boolean) => new P(name, ro), all, sent, net, chance };
}
const pass = (ms: number) => vi.advanceTimersByTime(ms);

test('of two versions of an item everybody keeps the same one, in whatever order they arrive', () => {
  const a = new Board('a'), b = new Board('b'), c = new Board('c');
  const l = [a.set('x', shape('x', { x: 1 })), a.set('x', shape('x', { x: 2 })), b.set('x', shape('x', { x: 3 })), b.set('x', null), a.set('y', shape('y')), b.set('y', shape('y', { x: 9 }))];
  for (const e of l) { a.take([e]); }
  for (const e of [...l].reverse()) { b.take([e]); c.take([e]); }
  expect(new Set([a, b, c].map((s) => s.sum())).size).toBe(1);
  expect(contentOf(a.all())).toEqual(contentOf(c.all()));
  expect(a.sum()).not.toBe(new Board('d').sum());
});
test('four people drawing at once over a bad connection end up with the same board', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const r = room({ loss: 0.15, twice: 0.1, delay: 400, seed }), ps = ['ann', 'bo', 'cy', 'di'].map((n) => r.P(n).join());
    for (let i = 0; i < 300; i++) {
      const p = ps[Math.floor(r.chance() * 4)], id = `s${Math.floor(r.chance() * 40)}`;
      p.put(r.chance() < 0.15 ? null : shape(id, { x: i, text: `${p.name} ${i}` }), id);
      pass(r.chance() * 120);
    }
    r.net.loss = 0;
    pass(120_000);
    expect(new Set(ps.map((p) => p.text)).size, `seed ${seed}`).toBe(1);
  }
});
test('somebody who comes later gets everything, once', () => {
  const r = room(), a = r.P('ann').join(), b = r.P('bo').join(), c = r.P('cy').join();
  pass(1000);
  for (let i = 0; i < 200; i++) a.put(shape(`s${i}`));
  a.put(null, 's3'); pass(1000);
  r.sent.length = 0;
  const d = r.P('di').join(); pass(1500);
  expect(d.text).toBe(a.text); expect(b.text).toBe(c.text);
  expect(contentOf(d.board.all()).elements.length).toBe(199);
  expect(r.sent.map((s) => JSON.parse(s)).filter((m) => m.kind === 'state' && !m.part || m.part?.[1] === 0).length).toBe(1);
});
test('work done without a connection is put together when it returns, on both sides', () => {
  const r = room(), a = r.P('ann').join(), b = r.P('bo').join();
  a.put(shape('both', { x: 1 })); pass(500);
  b.here = false;
  a.put(shape('a1')); b.put(shape('b1')); b.put(shape('both', { x: 5 })); a.put(null, 'both'); b.put(shape('both', { x: 6 })); pass(3000);
  b.here = true; b.sync.link(true); pass(2000);
  expect(a.text).toBe(b.text);
  expect(contentOf(a.board.all()).elements.map((e) => e.id).sort()).toEqual(['a1', 'b1', 'both']);
  expect((a.board.get('both') as any).x).toBe(6);
});
test('a lost message is noticed and made up for without anybody doing anything', () => {
  const r = room(), a = r.P('ann').join(), b = r.P('bo').join();
  pass(500); r.net.loss = 1; a.put(shape('x')); pass(100); r.net.loss = 0;
  expect(b.board.get('x')).toBeNull(); pass(26_000);
  expect(b.board.get('x')).not.toBeNull();
});
test('boards that are the same do not send each other their contents', () => {
  const r = room(), list = Array.from({ length: 50 }, (_, i) => shape(`s${i}`)), first = new Board('old');
  for (const e of list) first.set(e.id, e);
  const saved = contentOf(first.all()), ps = ['ann', 'bo'].map((n) => { const p = r.P(n); p.board.take(entriesOf(JSON.stringify(saved))); return p.join(); });
  pass(60_000);
  expect(r.sent.some((s) => isChange(s))).toBe(false); expect(ps[0].news).toBe(0);
  expect(contentOf(ps[0].board.all())).toEqual(saved);
});
test('people who may only watch see everything, also when the server refuses their content', () => {
  const r = room({ server: (from, text) => !(from.sync.who.ro && isChange(text)) }), v = r.P('aa', true).join(), w = r.P('ab', true).join(), a = r.P('zed').join();
  pass(500); a.put(shape('x')); pass(500);
  const b = r.P('bo').join(); pass(1500);
  for (const p of [v, w, b]) expect(p.board.get('x')).not.toBeNull();
  r.net.loss = 1; a.put(shape('y')); pass(200); r.net.loss = 0; pass(60_000);
  expect(v.board.get('y')).not.toBeNull();
});
test('contents larger than the connection allows are sent in pieces', () => {
  const r = room({ max: 1000, delay: 50 }), a = r.P('ann'), text = 'a "quoted" \\ line\nñ 漢字 🙂 '.repeat(400);
  a.board.set('x', shape('x', { text })); a.join(); const b = r.P('bo').join();
  pass(5000);
  expect((b.board.get('x') as any).text).toBe(text);
  for (const s of r.sent) expect(new TextEncoder().encode(s).length).toBeLessThanOrEqual(1000);
  expect(split('🙂🙂"', 7).join('')).toBe('🙂🙂"');
});
test('people appear, take a name, and go', () => {
  const r = room(), a = r.P('ann').join(), b = r.P('bo').join(); pass(1000);
  expect([...a.sync.peers.values()].map((p) => p.who.name)).toEqual(['bo']);
  b.sync.setWho(whoOf({ id: 'u-bo', name: 'Bob' }, 'bo', false)); pass(100);
  expect([...a.sync.peers.values()][0].who.name).toBe('Bob');
  b.sync.bye(); pass(100); expect(a.sync.peers.size).toBe(0);
  const c = r.P('cy').join(); pass(1000); expect(a.sync.peers.size).toBe(1);
  a.sync.left('u-cy'); expect(a.sync.peers.size).toBe(0);
  pass(6000); expect(a.sync.peers.size).toBe(1);
  c.here = false; pass(25_000); expect(a.sync.peers.size).toBe(0);
});
test('a stroke is seen while it is being drawn, and is sent in pieces', () => {
  const r = room(), a = r.P('ann').join(), b = r.P('bo').join(), pts: number[] = []; pass(1000); r.sent.length = 0;
  for (let i = 0; i < 100; i++) { pts.push(i, i, 0.5); a.sync.show({ at: [i, i], sel: [], view: null, live: { t: 'pen', id: 'p', color: 'ink', sw: 3, pts } }); pass(16); }
  const seen = b.sync.peers.get('ann')!.live as any;
  expect(seen.pts.length).toBeGreaterThan(260); expect(r.sent.join('').length).toBeLessThan(12_000);
  a.sync.show({ at: null, sel: [], view: null, live: null }); a.put(shape('p')); pass(80);
  expect(b.sync.peers.get('ann')!.live).toBeNull(); expect(b.board.get('p')).not.toBeNull();
});
test('undo takes back what this person did and leaves what others did since', () => {
  const s = new Scene(); s.shared = true;
  s.take(new Map([['x', shape('x')], ['y', shape('y')]]));
  const set = (id: string, o: object) => s.change(new Map([[id, { ...s.get(id)!, ...o } as El]]));
  set('x', { x: 50 }); s.take(new Map([['x', { ...s.get('x')!, color: 'red' } as El]]));
  s.undo(); expect(s.get('x')).toMatchObject({ x: 0, color: 'red' });
  s.redo(); expect(s.get('x')).toMatchObject({ x: 50, color: 'red' });
  set('y', { x: 9 }); s.take(new Map([['y', null]]));
  s.undo(); expect(s.get('y')).toBeUndefined();
  s.change(new Map([['x', null]])); s.undo(); expect(s.get('x')).toMatchObject({ x: 50, color: 'red' });
});
test('items from outside are checked before they are used', () => {
  expect(clean({ id: 'a', type: 'image', src: 'javascript:alert(1)' })).toBeNull();
  expect(clean({ id: 'a', type: 'image', src: '/assets/secret.png', w: 1, h: 1 })).toBeNull();
  expect(clean({ id: 'a', type: 'image', src: 'https://example.com/a.png', w: 1, h: 1 })).toMatchObject({ src: 'https://example.com/a.png' });
  expect(clean({ id: 'a', type: 'text', text: 'x', link: 'javascript:alert(1)' })).not.toHaveProperty('link');
  expect(clean({ id: '__proto__', type: 'text' })).toBeNull(); expect(clean({ id: 'a', type: 'script' })).toBeNull();
  expect(clean(shape('a', { x: NaN, w: -5, color: '"><b>', fs: 1e9, extra: 1 }))).toMatchObject({ x: 0, w: 0, color: 'ink', fs: 2000 });
  expect(clean(shape('a', { extra: 1 }))).not.toHaveProperty('extra');
  expect(clean(shape('a', { rot: 'x', fill: 'url(x)' }))).toMatchObject({ fill: 'soft' }); expect(clean(shape('a', { rot: 'x' }))).not.toHaveProperty('rot'); expect(clean({ id: 'a', type: 'figure', name: 'F', rot: 20 })).not.toHaveProperty('rot');
  expect(cleanEntries([['a', [1, 'me'], null], ['b', [-1, 'me'], null], ['c', [1, 'me'], shape('other')], 'x', null, ['d', ['1', 'x'], null]])).toEqual([['a', [1, 'me'], null]]);
  const r = room(), a = r.P('ann').join();
  for (const t of ['', 'null', '[]', '{"unlined":1}', '{"unlined":1,"from":"x","kind":"presence","live":{"t":"pen","id":"a","pts":["x",1,2]}}', '{"unlined":1,"from":"x","kind":"hello","have":[1],"to":"ann"}', '{"unlined":1,"from":"x","part":[1,2,3]}', '{"unlined":1,"from":"x","part":["a",0,1e9],"text":"x"}']) a.sync.receive(t);
  expect(a.board.all()).toEqual([]);
});
test('everything the app itself makes gets through that check unchanged', () => {
  const b = { x: 1, y: 2, w: 30, h: 40, z: 5 };
  const all: any[] = [
    shape('a', { text: 'Hi', face: 'hand', fs: 18, align: 'left', bold: true, tc: 'red', round: false, group: 'g', locked: true, opacity: 0.5, link: 'https://example.com' }),
    { ...b, id: 'b', type: 'text', text: 'T', auto: true }, { ...b, id: 'c', type: 'note', color: 'yellow', text: '' }, { ...b, id: 'd', type: 'draw', pts: [0, 0, 0.5, 1, 1, 0.5], color: '#123456', sw: 3 },
    { ...b, id: 'e', type: 'line', a: [0, 0], b: [5, 5], bend: [1, 2], path: [[0, 0], [5, 0], [5, 5]], from: { id: 'a', fx: 0.5, fy: 0 }, route: 'elbow', h1: 'none', h2: 'triangle', color: 'ink', sw: 1.5, dash: 'solid', label: 'x' },
    { ...b, id: 'f', type: 'figure', name: 'F' }, { ...b, id: 'g', type: 'diagram', kind: 'flow', code: 'A > B', moved: { A: [1, 2] }, k: 1.5 }, { ...b, id: 'h', type: 'icon', icon: 'aws-ec2', label: 'EC2' },
    { ...b, id: 'i', type: 'image', src: 'data:image/png;base64,AAAA', alt: 'a.png' }, { ...b, id: 'j', type: 'code', code: 'x', lang: 'python' }, { ...b, id: 'k', type: 'device', device: 'phone' }, shape('l', { rot: 45, fill: 'hatch' }), shape('m', { rot: 359.5, fill: 'cross' }), shape('n', { fill: 'dots' }), { ...b, id: 'o', type: 'text', text: 'T', rot: 15 },
  ];
  for (const e of all) expect(clean(e)).toEqual(e);
});
test('saved copies can be put together on a server', () => {
  const a = new Board('ann'), b = new Board('bo');
  b.take([a.set('x', shape('x')), a.set('y', shape('y'))]);
  a.set('x', shape('x', { x: 5 })); b.set('y', null); b.set('n', shape('n'));
  const one = mergeContent(contentOf(a.all()), JSON.stringify(contentOf(b.all()))), two = mergeContent(contentOf(b.all()), contentOf(a.all()));
  expect(one).toEqual(two); expect(one.elements.map((e) => [e.id, e.x])).toEqual([['n', 0], ['x', 5]]); expect(Object.keys(one.deleted)).toEqual(['y']);
  expect(mergeContent(null, one)).toEqual(one);
  expect(entriesOf({ format: 'unlined/1', canvas: [shape('q')] } as any)).toHaveLength(1); expect(() => entriesOf('{"a":1}')).toThrow('not the content');
});
