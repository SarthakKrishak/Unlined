import { ask, showable } from '../web/client.ts';
import { EMBED } from './where.ts';

/** True in the version served as a website, where pages live in the browser instead of on a local server. */
export const WEB = import.meta.env.MODE === 'web' || import.meta.env.MODE === 'embed';
export const CLIENT = Math.random().toString(36).slice(2, 10);
export class ApiError extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status; } }

export async function api<T = any>(method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown, o: { keepalive?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  if (WEB) {
    try { const v = await ask('api', { method, url, body, client: CLIENT }); return (typeof v === 'string' ? JSON.parse(v) : (v ?? { ok: true })) as T; } catch (e: any) { throw new ApiError(e.status ?? 500, e.message); }
  }
  let r: Response;
  try {
    r = await fetch(`/api${url}`, {
      method, headers: { 'x-client': CLIENT, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), ...o,
    });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'Unlined is not running. Your edits are kept in this browser until it is back.');
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, j?.error ?? `Request failed (${r.status})`);
  return j as T;
}
const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'image/avif'];
export const isImage = (f: { type: string }) => TYPES.includes(f.type);
let store: ((f: Blob) => Promise<string>) | null = null;
/** Has pictures kept somewhere else than with the pages. */
export function storeImages(f: (f: Blob) => Promise<string>) { store = f; }
export async function uploadImage(f: Blob): Promise<string> {
  if (store) return store(f);
  if (WEB) return ask<string>('upload', f).catch((e) => { throw new ApiError(e.status, e.message); });
  const r = await fetch('/api/assets', { method: 'POST', headers: { 'x-client': CLIENT, 'content-type': f.type }, body: f }).catch(() => { throw new ApiError(0, 'The image could not be saved because Unlined is not running'); });
  const j = await r.json();
  if (!r.ok) throw new ApiError(r.status, j.error);
  return j.src;
}
/** Gives an image element its picture, wherever that is kept. */
export function setSrc(i: HTMLImageElement, src: string) {
  if (WEB && !EMBED && src.startsWith('/assets/')) void showable(src).then((u) => { i.src = u || src; }, () => { i.src = src; });
  else i.src = src;
}
/** The address to fetch or open for an image. */
export const addressOf = async (src: string) => (WEB && !EMBED && src.startsWith('/assets/') ? (await showable(src)) || src : src);
export function imageSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((ok) => { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth || 400, h: i.naturalHeight || 300 }); i.onerror = () => ok({ w: 400, h: 300 }); setSrc(i, src); });
}
