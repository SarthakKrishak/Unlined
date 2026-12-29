// Turned items. An item keeps its upright box and is turned about the middle of it, so everything that
// deals with sizes stays as it is, and only what deals with places on the canvas has to know.
import type { El } from '../../shared/types.ts';
import type { Box, Pt } from './shapes.ts';

/** Figures and diagrams stay upright. A connector has no box of its own to turn: its ends move instead. */
export const canTurn = (e: El) => e.type !== 'figure' && e.type !== 'diagram' && e.type !== 'line';
export const middle = (b: Box): Pt => [b.x + b.w / 2, b.y + b.h / 2];
export function turn(p: Pt, c: Pt, deg: number): Pt {
  if (!deg) return p;
  const a = (deg * Math.PI) / 180, k = Math.cos(a), s = Math.sin(a), x = p[0] - c[0], y = p[1] - c[1];
  return [c[0] + x * k - y * s, c[1] + x * s + y * k];
}
/** The upright box around an item as it is seen. */
export function boxOf(e: Box & { rot?: number }): Box {
  if (!e.rot) return e;
  const a = (e.rot * Math.PI) / 180, k = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), w = e.w * k + e.h * s, h = e.w * s + e.h * k;
  return { x: e.x + (e.w - w) / 2, y: e.y + (e.h - h) / 2, w, h };
}
/** An item after it went round `c` with everything else that is selected. */
export function turned(e: El, c: Pt, by: number): El {
  if (e.type === 'line') {
    const n = { ...e, a: turn(e.a, c, by), b: turn(e.b, c, by) };
    if (e.bend) n.bend = turn(e.bend, c, by);
    delete n.path;
    return n;
  }
  const [x, y] = turn(middle(e), c, by), n = { ...e, x: x - e.w / 2, y: y - e.h / 2 }, rot = Math.round((((e.rot ?? 0) + by) % 360 + 360) * 10) / 10 % 360;
  if (canTurn(e) && rot) n.rot = rot; else delete n.rot;
  return n;
}
/** Gives an item another size. The point `ax` along its top edge stays where it is seen. */
export function sized<T extends El>(e: T, w: number, h: number, ax = 0): T {
  const n = { ...e, x: e.x + (e.w - w) * ax, w, h };
  if (!e.rot) return n;
  const [px, py] = turn([e.x + e.w * ax, e.y], middle(e), e.rot), [vx, vy] = turn([(ax - 0.5) * w, -h / 2], [0, 0], e.rot);
  n.x = px - vx - w / 2; n.y = py - vy - h / 2;
  return n;
}
/** Sets a canvas up so that an item's own drawing lands in the right place. `x` and `y` are the corner of its upright box, in pixels. */
export function place(ctx: CanvasRenderingContext2D, e: El, x: number, y: number, s: number) {
  if (!e.rot) return ctx.setTransform(s, 0, 0, s, x, y);
  const a = (e.rot * Math.PI) / 180, k = Math.cos(a) * s, q = Math.sin(a) * s, w = e.w / 2, h = e.h / 2;
  ctx.setTransform(k, q, -q, k, x + w * s - w * k + h * q, y + h * s - w * q - h * k);
}
