// Draws the other people on a shared board: their pointers, what they have selected, and strokes and
// moves they have not finished yet.
import type { El } from '../../shared/types.ts';
import { luma } from '../canvas/colors.ts';
import type { Engine } from '../canvas/engine.ts';
import { routeLine } from '../canvas/picture.ts';
import { moveEl } from '../canvas/scene.ts';
import { FAMILY } from '../canvas/text.ts';
import { place } from '../canvas/turn.ts';
import type { Peer } from './sync.ts';

const GLIDE = 90; // ms a pointer takes to its next place, as places arrive about every 50 ms
interface Mark { x: number; y: number; fx: number; fy: number; t0: number }

export class Others {
  private marks = new Map<string, Mark>();
  private strokes = new Map<string, { n: number; el: El }>(); // unfinished ones, worked out again only when they grew
  private engine: Engine; private peers: ReadonlyMap<string, Peer>;
  constructor(engine: Engine, peers: ReadonlyMap<string, Peer>) { this.engine = engine; this.peers = peers; engine.overlay = (c, draw, dpr) => this.draw(c, draw, dpr); }

  moved(p: Peer) {
    const m = this.marks.get(p.client), here = this.peers.get(p.client) === p;
    if (!here || p.live?.t !== 'pen') this.strokes.delete(p.client);
    if (!here || !p.at) this.marks.delete(p.client);
    else if (!m) this.marks.set(p.client, { x: p.at[0], y: p.at[1], fx: p.at[0], fy: p.at[1], t0: 0 });
    else if (m.x !== p.at[0] || m.y !== p.at[1]) { const [fx, fy] = this.place(m); this.marks.set(p.client, { x: p.at[0], y: p.at[1], fx, fy, t0: performance.now() }); }
    const up = new Set<string>();
    for (const q of this.peers.values()) if (q.live?.t === 'move') { for (const id of q.live.ids) up.add(id); for (const id of this.engine.scene.linesOf(q.live.ids)) up.add(id); }
    this.engine.lift(up);
    // Somebody's first stroke should not run through the hint for an empty board.
    document.querySelector('.board')?.toggleAttribute('data-drawing', [...this.peers.values()].some((q) => q.live));
    this.engine.invalidate();
  }
  private place(m: Mark): [number, number] { const t = Math.min(1, (performance.now() - m.t0) / GLIDE); return [m.fx + (m.x - m.fx) * t, m.fy + (m.y - m.fy) * t]; }

  private draw(c: CanvasRenderingContext2D, draw: (e: El, dx?: number, dy?: number) => void, dpr: number): boolean {
    const { scene, view } = this.engine;
    let going = false;
    for (const p of this.peers.values()) {
      const l = p.live;
      if (l?.t === 'new') draw(l.el);
      else if (l?.t === 'pen') {
        let s = this.strokes.get(p.client);
        if (l.pts.length && (s?.el.id !== l.id || s.n !== l.pts.length)) {
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (let i = 0; i < l.pts.length; i += 3) { x0 = Math.min(x0, l.pts[i]); x1 = Math.max(x1, l.pts[i]); y0 = Math.min(y0, l.pts[i + 1]); y1 = Math.max(y1, l.pts[i + 1]); }
          s = { n: l.pts.length, el: { id: l.id, type: 'draw', x: x0, y: y0, w: x1 - x0, h: y1 - y0, z: 0, color: l.color, sw: l.sw, pts: l.pts.map((v, i) => (i % 3 === 0 ? v - x0 : i % 3 === 1 ? v - y0 : v)) } };
          this.strokes.set(p.client, s);
        }
        if (s) draw(s.el);
      } else if (l?.t === 'move') {
        const ids = new Set(l.ids), get = (id: string) => { const e = scene.get(id); return e && ids.has(id) ? moveEl(e, l.dx, l.dy) : e; };
        for (const id of ids) { const e = scene.get(id); if (e) draw(e, l.dx, l.dy); }
        for (const id of scene.linesOf(ids)) { const e = scene.get(id); if (e?.type === 'line' && !ids.has(id)) draw(routeLine(e, get)); }
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const at = ([x, y]: [number, number]): [number, number] => [(x - view.x) * view.k, (y - view.y) * view.k];
      c.strokeStyle = p.who.color; c.lineWidth = 1.5;
      for (const id of p.sel) { const e = scene.get(id); if (!e) continue; const by = l?.t === 'move' && l.ids.includes(id) ? [l.dx, l.dy] : [0, 0], [x, y] = at([e.x + by[0], e.y + by[1]]), g = 3 / view.k; place(c, e, x * dpr, y * dpr, view.k * dpr); c.lineWidth = 1.5 / view.k; c.strokeRect(-g, -g, e.w + 2 * g, e.h + 2 * g); }
    }
    for (const [id, m] of this.marks) {
      const p = this.peers.get(id);
      if (!p) continue;
      if (performance.now() - m.t0 < GLIDE) going = true;
      const [wx, wy] = this.place(m), x = (wx - view.x) * view.k, y = (wy - view.y) * view.k;
      c.setTransform(dpr, 0, 0, dpr, x * dpr, y * dpr);
      c.fillStyle = p.who.color; c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(4.6, 15); c.lineTo(8, 9.2); c.lineTo(14.6, 7.6); c.closePath(); c.fill(); c.stroke();
      c.font = `600 12px ${FAMILY.sans}`; c.textBaseline = 'middle'; c.textAlign = 'left';
      const name = p.who.name, w = c.measureText(name).width;
      c.beginPath(); c.roundRect(12, 15, w + 14, 21, 6); c.fill();
      c.fillStyle = luma(p.who.color) > 0.45 ? '#111' : '#fff'; c.fillText(name, 19, 26);
    }
    return going;
  }
}
