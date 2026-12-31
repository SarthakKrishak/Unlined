// Exports use the same drawing operations as the screen.
import handUrl from '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2?url';
import sansUrl from '@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2?url';
import monoUrl from '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?url';
import type { El } from '../../shared/types.ts';
import { addressOf } from '../lib/api.ts';
import { ensure } from '../diagram/store.ts';
import { PAPER, type Theme } from './colors.ts';
import { iconsReady } from './icons.ts';
import { esc, opsToSvg, type Op } from './ops.ts';
import { ensureFormula, isFormula, pictureOf } from './picture.ts';
import { outer } from './scene.ts';
import { grow, union, type Box } from './shapes.ts';
import { boxOf } from './turn.ts';

export interface ExportOpts { theme: Theme; background: boolean; pad?: number }
/** Pictures from other sites cannot be fetched, but can be drawn if that site allows it (CORS). */
const foreign = (url: string) => new Promise<string>((ok, no) => {
  const i = new Image();
  i.crossOrigin = 'anonymous'; i.onerror = () => no(new Error('That site does not share the picture'));
  i.onload = () => { try { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d')!.drawImage(i, 0, 0); ok(c.toDataURL()); } catch (e) { no(e); } };
  i.src = url;
});
const dataUrl = async (url: string) => {
  if (/^https?:/.test(url) && new URL(url).origin !== location.origin) return foreign(url);
  const b = await (await fetch(url)).blob(); return new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(b); }); };
const FONTS: [string, string, string][] = [['Patrick Hand', handUrl, '400'], ['Instrument Sans Variable', sansUrl, '400 700'], ['JetBrains Mono Variable', monoUrl, '100 800']];

export async function toSvg(list: El[], o: ExportOpts, frame?: Box): Promise<{ svg: string; w: number; h: number }> {
  if (!list.length) throw new Error('There is nothing on the canvas to export');
  await document.fonts.ready;
  await Promise.all(list.map((e) => (e.type === 'diagram' ? ensure(e) : isFormula(e) ? ensureFormula(e) : null)));
  const icons = new Set<string>(), images = new Set<string>();
  let faces = '';
  const scan = (ops: Op[]) => { for (const p of ops) if (p.k === 3) icons.add(p.icon); else if (p.k === 2) images.add(p.src); else if (p.k === 1) faces += p.font; };
  const pics = list.map((e) => { const ops = pictureOf(e, o.theme); scan(ops); return [e, ops] as const; });
  await iconsReady(icons);
  const hrefs = new Map<string, string>();
  await Promise.all([...images].map(async (s) => { hrefs.set(s, await addressOf(s).then(dataUrl).catch(() => s)); }));
  let b: Box | null = frame ?? null;
  if (!frame) for (const e of list) b = union(b, e.type === 'line' || e.type === 'figure' ? outer(e) : grow(boxOf(e), 5));
  const area = grow(b!, o.pad ?? 16), w = Math.ceil(area.w), h = Math.ceil(area.h);
  const css = (await Promise.all(FONTS.filter(([n]) => faces.includes(n)).map(async ([n, u, wt]) => `@font-face{font-family:"${n}";src:url(${await dataUrl(u)}) format("woff2");font-weight:${wt}}`))).join('');
  let body = '';
  for (const [e, ops] of pics) { const k = e.type === 'diagram' ? (e.k ?? 1) : 1; body += `<g transform="translate(${+(e.x - area.x).toFixed(2)} ${+(e.y - area.y).toFixed(2)})${k !== 1 ? ` scale(${esc(k)})` : ''}${e.rot ? ` rotate(${esc(e.rot)} ${e.w / 2} ${e.h / 2})` : ''}"${e.opacity !== undefined ? ` opacity="${esc(e.opacity)}"` : ''}>${opsToSvg(ops, hrefs)}</g>`; }
  return { w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${css ? `<style>${css}</style>` : ''}${o.background ? `<rect width="100%" height="100%" fill="${PAPER[o.theme]}"/>` : ''}${body}</svg>` };
}
export async function toPng(list: El[], o: ExportOpts & { scale: number }, frame?: Box): Promise<Blob> {
  const { svg, w, h } = await toSvg(list, o, frame);
  // Browsers refuse canvases past a certain size, so a very large drawing is scaled down to fit.
  const k = Math.min(o.scale, 16000 / Math.max(w, h), Math.sqrt(180e6 / (w * h)));
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('The picture could not be made')); img.src = url; });
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture is too large'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
