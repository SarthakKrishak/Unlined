// Everything on the canvas becomes a short list of drawing operations. The same list is painted to
// the screen, to a PNG and to an SVG, so exports always match what you see.
import { setSrc } from '../lib/api.ts';
import { iconArt } from './icons.ts';
import { hits, type Box } from './shapes.ts';
import type { Theme } from './colors.ts';

export interface PathOp { k: 0; d: string; fill?: string; /** Filled where it lies over itself, too. Otherwise that would be a hole. */ over?: boolean; stroke?: string; sw?: number; dash?: number[]; o?: number; dx?: number; dy?: number; /** Drawn this much larger, line width included. */ z?: number; b?: Box; p?: Path2D }
export interface TextOp { k: 1; s: string; x: number; y: number; w: number; fs: number; font: string; color: string; a: 'left' | 'center' | 'right'; up?: boolean; /** y is the line the letters stand on, not their middle. */ base?: boolean; b?: Box }
export interface ImageOp { k: 2; src: string; x: number; y: number; w: number; h: number; b?: Box }
export interface IconOp { k: 3; icon: string; x: number; y: number; s: number; color: string; /** The colour somebody chose for it. */ tint?: string; theme: Theme; b?: Box }
/** Lines or dots across the inside of the outline `d`. */
export interface HatchOp { k: 4; d: string; lines: string; color: string; sw: number; dash?: number[]; gap: number; b?: Box; p?: Path2D; q?: Path2D }
export type Op = PathOp | TextOp | ImageOp | IconOp | HatchOp;

const images = new Map<string, HTMLImageElement>();
const loaded = new Set<() => void>();
/** Called each time a picture arrives. Several canvases can be on the screen at once. */
export function whenArtLoads(fn: () => void) { loaded.add(fn); return () => { loaded.delete(fn); }; }
export function getImage(src: string): HTMLImageElement | null {
  let i = images.get(src);
  if (!i) {
    i = new Image();
    i.decoding = 'async';
    i.onload = () => { for (const f of [...loaded]) f(); };
    setSrc(i, src);
    images.set(src, i);
  }
  return i.complete && i.naturalWidth ? i : null;
}

/** Paints operations. `scale` is device pixels per unit and decides how much detail is worth drawing. */
export function paint(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, ops: Op[], scale: number, view?: Box) {
  for (const op of ops) {
    if (view && op.b && !hits(op.b, view)) continue;
    switch (op.k) {
      case 0: {
        const p = (op.p ??= new Path2D(op.d));
        const shift = op.dx || op.dy;
        if (op.z) ctx.save();
        if (shift) ctx.translate(op.dx ?? 0, op.dy ?? 0);
        if (op.z) ctx.scale(op.z, op.z);
        if (op.o !== undefined) ctx.globalAlpha *= op.o;
        if (op.fill) { ctx.fillStyle = op.fill; ctx.fill(p, op.over ? 'nonzero' : 'evenodd'); }
        if (op.stroke) {
          ctx.strokeStyle = op.stroke;
          ctx.lineWidth = Math.max(op.sw ?? 1.5, 0.6 / scale / (op.z ?? 1));
          if (op.dash && scale > 0.25) { ctx.setLineDash(op.dash); ctx.stroke(p); ctx.setLineDash([]); } else ctx.stroke(p);
        }
        if (op.z) { ctx.restore(); break; }
        if (op.o !== undefined) ctx.globalAlpha /= op.o || 1;
        if (shift) ctx.translate(-(op.dx ?? 0), -(op.dy ?? 0));
        break;
      }
      case 1: {
        const px = op.fs * scale;
        if (px < 1.6) break;
        ctx.fillStyle = op.color;
        if (px < 4.5 && !op.up) { // too small to read: a bar costs far less than glyphs
          const x = op.a === 'left' ? op.x : op.a === 'center' ? op.x - op.w / 2 : op.x - op.w;
          const g = ctx.globalAlpha;
          ctx.globalAlpha = g * 0.35;
          ctx.fillRect(x, op.y - op.fs * (op.base ? 0.6 : 0.3), op.w, op.fs * 0.45);
          ctx.globalAlpha = g;
          break;
        }
        if (ctx.font !== op.font) ctx.font = op.font;
        ctx.textAlign = op.a;
        ctx.textBaseline = op.base ? 'alphabetic' : 'middle';
        if (op.up) { ctx.save(); ctx.translate(op.x, op.y); ctx.rotate(-Math.PI / 2); ctx.fillText(op.s, 0, 0); ctx.restore(); }
        else ctx.fillText(op.s, op.x, op.y);
        break;
      }
      case 2: {
        const img = getImage(op.src);
        if (img) ctx.drawImage(img, op.x, op.y, op.w, op.h);
        else { ctx.fillStyle = 'rgba(128,140,136,.16)'; ctx.fillRect(op.x, op.y, op.w, op.h); }
        break;
      }
      case 3: {
        const art = iconArt(op.icon, op.color, op.theme, op.tint);
        if (!art || op.s * scale < 3) break;
        ctx.save();
        ctx.translate(op.x, op.y);
        ctx.scale(op.s / 24, op.s / 24);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const l of art) {
          const p = (l.p ??= new Path2D(l.d));
          if (l.m) { ctx.save(); ctx.translate(l.m[0], l.m[1]); ctx.scale(l.m[2], l.m[2]); }
          if (l.fill) { ctx.fillStyle = l.fill; if (l.o !== undefined) { const a = ctx.globalAlpha; ctx.globalAlpha = a * l.o; ctx.fill(p, l.eo ? 'evenodd' : 'nonzero'); ctx.globalAlpha = a; } else ctx.fill(p, l.eo ? 'evenodd' : 'nonzero'); }
          if (l.stroke) { ctx.strokeStyle = l.stroke; ctx.lineWidth = l.sw ?? 2; ctx.stroke(p); }
          if (l.m) ctx.restore();
        }
        ctx.restore();
        break;
      }
      case 4: {
        const p = (op.p ??= new Path2D(op.d)), g = ctx.globalAlpha;
        if (op.gap * scale < 3) { ctx.globalAlpha = g * 0.2; ctx.fillStyle = op.color; ctx.fill(p, 'evenodd'); ctx.globalAlpha = g; break; } // too fine to tell apart
        ctx.save();
        ctx.clip(p, 'evenodd');
        ctx.globalAlpha = g * HATCH_ALPHA; ctx.strokeStyle = op.color; ctx.lineWidth = op.sw;
        if (op.dash) ctx.setLineDash(op.dash);
        ctx.stroke((op.q ??= new Path2D(op.lines)));
        ctx.restore();
        break;
      }
    }
  }
}
const HATCH_ALPHA = 0.5;
let clips = 0;

/** Items can come from a file or the clipboard of someone else, so whatever goes into the text of a picture is made harmless first, numbers included. */
export const esc = (v: unknown) => { const s = String(v); return /[&<>"]/.test(s) ? s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : s; };
export function opsToSvg(ops: Op[], hrefs: Map<string, string>): string {
  let out = '';
  for (const op of ops) {
    if (op.k === 0) {
      out += `<path d="${esc(op.d)}" fill="${esc(op.fill ?? 'none')}" fill-rule="${op.over ? 'nonzero' : 'evenodd'}"` + (op.stroke ? ` stroke="${esc(op.stroke)}" stroke-width="${esc(op.sw ?? 1.5)}" stroke-linecap="round" stroke-linejoin="round"` : '') +
        (op.dash ? ` stroke-dasharray="${op.dash.join(' ')}"` : '') + (op.o !== undefined ? ` opacity="${esc(op.o)}"` : '') +
        (op.dx || op.dy || op.z ? ` transform="translate(${esc(op.dx ?? 0)} ${esc(op.dy ?? 0)})${op.z ? ` scale(${esc(op.z)})` : ''}"` : '') + '/>';
    } else if (op.k === 1) {
      const m = /^(\d+) ([\d.]+)px (.*)$/.exec(op.font);
      const anchor = op.a === 'left' ? 'start' : op.a === 'center' ? 'middle' : 'end';
      out += `<text x="${esc(op.x)}" y="${esc(op.y)}" fill="${esc(op.color)}" font-family="${esc(m?.[3] ?? 'sans-serif')}" font-size="${esc(op.fs)}" font-weight="${m?.[1] ?? 400}" text-anchor="${anchor}"${op.base ? '' : ' dominant-baseline="central"'}${op.up ? ` transform="rotate(-90 ${esc(op.x)} ${esc(op.y)})"` : ''} xml:space="preserve">${esc(op.s)}</text>`;
    } else if (op.k === 2) {
      out += `<image href="${esc(hrefs.get(op.src) ?? op.src)}" x="${esc(op.x)}" y="${esc(op.y)}" width="${esc(op.w)}" height="${esc(op.h)}" preserveAspectRatio="none"/>`;
    } else if (op.k === 4) {
      const id = `h${++clips}`; // several pictures may end up in one document
      out += `<clipPath id="${id}"><path d="${esc(op.d)}" clip-rule="evenodd"/></clipPath><path d="${esc(op.lines)}" clip-path="url(#${id})" fill="none" stroke="${esc(op.color)}" stroke-width="${esc(op.sw)}" stroke-linecap="round" opacity="${HATCH_ALPHA}"${op.dash ? ` stroke-dasharray="${op.dash.join(' ')}"` : ''}/>`;
    } else {
      const art = iconArt(op.icon, op.color, op.theme, op.tint);
      if (!art) continue;
      out += `<g transform="translate(${esc(op.x)} ${esc(op.y)}) scale(${op.s / 24})" stroke-linecap="round" stroke-linejoin="round">` + art.map((l) =>
        `<path d="${l.d}" fill="${esc(l.fill ?? 'none')}"${l.eo ? ' fill-rule="evenodd"' : ''}${l.o !== undefined ? ` opacity="${l.o}"` : ''}${l.stroke ? ` stroke="${esc(l.stroke)}" stroke-width="${l.sw ?? 2}"` : ''}${l.m ? ` transform="translate(${l.m[0]} ${l.m[1]}) scale(${l.m[2]})"` : ''}/>`).join('') + '</g>';
    }
  }
  return out;
}
