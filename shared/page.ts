// The page file format and the names pages may have. Used by the local server and by the website alike.
import { applyHunks } from './content.ts';
import type { PageMeta, Patch } from './types.ts';

export const EXT = '.unlined';
export const FORMAT = 'unlined/1';

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Turns any title into a file or folder name that Windows, macOS and Linux all accept. */
export function safeName(title: string): string {
  let s = title.normalize('NFC').replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^\.+/, '').replace(/[. ]+$/, '').slice(0, 120).trim();
  if (!s) s = 'Untitled';
  if (RESERVED.test(s)) s += '_';
  return s;
}

/** Normalises a folder path and refuses anything that could leave the pages folder. */
export function safeFolder(folder: string): string {
  const parts = folder.split(/[\\/]+/).filter(Boolean);
  for (const p of parts) {
    if (p === '.' || p === '..' || p.startsWith('.') || p === '_assets' || p === '_trash' || safeName(p) !== p) {
      throw new HttpError(400, `"${p}" cannot be used as a folder name`);
    }
  }
  return parts.join('/');
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export interface RawPage {
  meta: PageMeta;
  rev: number;
  lastPid: string;
  /** Each block and element as compact JSON, so unchanged content is never re-serialised. */
  doc: string[];
  canvas: Map<string, string>;
}

/** Valid JSON with one block or element per line, which keeps git diffs and sync small and readable. */
export function encodePage(p: RawPage): string {
  return `{\n"format": "${FORMAT}",\n"meta": ${JSON.stringify(p.meta)},\n"rev": ${p.rev},\n"lastPid": ${JSON.stringify(p.lastPid)},\n` +
    `"doc": [\n${p.doc.join(',\n')}\n],\n"canvas": [\n${[...p.canvas.values()].join(',\n')}\n]\n}\n`;
}

export function decodePage(text: string): RawPage {
  const j = JSON.parse(text);
  if (typeof j?.format !== 'string' || !j.format.startsWith('unlined/') || !j.meta || !Array.isArray(j.doc) || !Array.isArray(j.canvas)) {
    throw new Error('Not an Unlined page');
  }
  const canvas = new Map<string, string>();
  for (const e of j.canvas) canvas.set(String(e.id), JSON.stringify(e));
  const now = Date.now();
  return {
    meta: {
      id: String(j.meta.id ?? ''), title: String(j.meta.title ?? 'Untitled'),
      created: +j.meta.created || now, updated: +j.meta.updated || now,
      ...(j.meta.favorite ? { favorite: true } : {}), ...(j.meta.archived ? { archived: true } : {}),
    },
    rev: +j.rev || 0,
    lastPid: String(j.lastPid ?? ''),
    doc: j.doc.map((b: unknown) => JSON.stringify(b)),
    canvas,
  };
}

/** The page as the editor wants it, joined from stored strings without parsing them. */
export function pageJson(p: RawPage, folder: string): string {
  return `{"meta":${JSON.stringify(p.meta)},"folder":${JSON.stringify(folder)},"rev":${p.rev},"lastPid":${JSON.stringify(p.lastPid)},"doc":[${p.doc.join(',')}],"canvas":[${[...p.canvas.values()].join(',')}]}`;
}

export function applyPatch(l: { doc: string[]; canvas: Map<string, string> }, p: Patch): { doc: string[]; canvas: Map<string, string> } {
  let doc = l.doc;
  let canvas = l.canvas;
  if (p.doc?.length) {
    try { doc = applyHunks(l.doc, p.doc, (b) => JSON.stringify(b)); } catch (e: any) { throw new HttpError(409, e.message); }
  }
  if (p.put?.length || p.del?.length) {
    canvas = new Map(canvas);
    for (const id of p.del ?? []) canvas.delete(id);
    for (const e of p.put ?? []) canvas.set(e.id, JSON.stringify(e));
  }
  return { doc, canvas };
}

export const contentSize = (p: { doc: string[]; canvas: Map<string, string> }) => { let n = 0; for (const s of p.doc) n += s.length; for (const s of p.canvas.values()) n += s.length; return n; };
/** An edit that removes most of a page. The full version is kept first, however recent the last one is. */
export function isBigLoss(before: { doc: string[]; canvas: Map<string, string> }, next: { doc: string[]; canvas: Map<string, string> }): boolean {
  const n = contentSize(before);
  return n > 1500 && contentSize(next) < n * 0.5;
}

/** Which unnamed versions to drop: everything is kept for two days, then hourly for a month, then daily. */
export function thinned<T extends { at: number; name?: string }>(newestFirst: T[], now = Date.now()): T[] {
  const seen = new Set<string>();
  return newestFirst.filter((v) => {
    const age = now - v.at;
    if (v.name || age < 2 * 86400_000) return false;
    const slot = age < 30 * 86400_000 ? `h${Math.floor(v.at / 3600_000)}` : `d${Math.floor(v.at / 86400_000)}`;
    if (seen.has(slot)) return true;
    seen.add(slot);
    return false;
  });
}

export const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif' };
export const ASSET_NAME = /^[a-f0-9]{24}\.(png|jpg|gif|webp|svg|avif)$/;
