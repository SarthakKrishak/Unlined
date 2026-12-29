// What the app can ask of its page store. The local server answers over HTTP, the website from a worker.
import { HttpError } from './page.ts';
import type { Block, El, PageMeta, PageRow, Patch, SearchHit, TrashInfo, VersionInfo } from './types.ts';

export interface NewPage { title?: string; folder?: string; doc?: Block[]; canvas?: El[]; id?: string; favorite?: boolean; created?: number }
export interface PageStore {
  root: string;
  library(): unknown;
  search(q: string): Promise<SearchHit[]>;
  create(o: NewPage): Promise<PageRow>;
  /** The page as JSON text. */
  readRaw(id: string): Promise<string>;
  patch(id: string, p: Patch, by: string): Promise<{ rev: number; updated: number }>;
  setMeta(id: string, o: { title?: string; folder?: string; favorite?: boolean; archived?: boolean }): Promise<PageRow>;
  duplicate(id: string): Promise<PageRow>;
  trash(id: string): Promise<void>;
  backlinks(id: string): Promise<PageRow[]>;
  versions(id: string): Promise<VersionInfo[]>;
  saveVersion(id: string, name: string): Promise<void>;
  readVersion(id: string, vid: string): Promise<{ meta: PageMeta; doc: Block[]; canvas: El[] }>;
  restoreVersion(id: string, vid: string): Promise<{ rev: number }>;
  createFolder(folder: string): Promise<void>;
  moveFolder(from: string, to: string): Promise<void>;
  deleteFolder(folder: string): Promise<{ kept: boolean }>;
  trashList(): Promise<TrashInfo[]>;
  restoreTrash(id: string): Promise<PageRow>;
  purge(ids: string[]): Promise<void>;
}

type Handler = (v: PageStore, p: string[], body: any, q: URLSearchParams, client: string) => unknown;
const on = (method: string, pattern: string, h: Handler): [string, RegExp, Handler] => [method, new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`), h];
const ROUTES = [
  on('GET', '/library', (v) => v.library()),
  on('GET', '/search', (v, _p, _b, q) => v.search(q.get('q') ?? '')),
  on('POST', '/pages', (v, _p, b) => v.create(b)),
  on('GET', '/pages/:id', (v, p) => v.readRaw(p[0])),
  on('POST', '/pages/:id/patch', (v, p, b, _q, client) => v.patch(p[0], b, client)),
  on('POST', '/pages/:id/meta', (v, p, b) => v.setMeta(p[0], b)),
  on('POST', '/pages/:id/duplicate', (v, p) => v.duplicate(p[0])),
  on('DELETE', '/pages/:id', (v, p) => v.trash(p[0])),
  on('GET', '/pages/:id/backlinks', (v, p) => v.backlinks(p[0])),
  on('GET', '/pages/:id/versions', (v, p) => v.versions(p[0])),
  on('POST', '/pages/:id/versions', (v, p, b) => v.saveVersion(p[0], String(b.name ?? ''))),
  on('GET', '/pages/:id/versions/:v', (v, p) => v.readVersion(p[0], p[1])),
  on('POST', '/pages/:id/versions/:v/restore', (v, p) => v.restoreVersion(p[0], p[1])),
  on('POST', '/folders', (v, _p, b) => v.createFolder(String(b.path ?? ''))),
  on('POST', '/folders/move', (v, _p, b) => v.moveFolder(String(b.from ?? ''), String(b.to ?? ''))),
  on('POST', '/folders/delete', (v, _p, b) => v.deleteFolder(String(b.path ?? ''))),
  on('GET', '/trash', (v) => v.trashList()),
  on('POST', '/trash/purge', (v, _p, b) => v.purge(Array.isArray(b.ids) ? b.ids.map(String) : [])),
  on('POST', '/trash/:id/restore', (v, p) => v.restoreTrash(p[0])),
];
/** Finds who answers a request, or null. `path` is without the /api prefix. */
export function findRoute(method: string, path: string): ((v: PageStore, body: any, q: URLSearchParams, client: string) => unknown) | null {
  for (const [m, re, h] of ROUTES) { const hit = m === method ? re.exec(path) : null; if (hit) return (v, b, q, c) => h(v, hit.slice(1), b ?? {}, q, c); }
  return null;
}
export async function answer(v: PageStore, method: string, url: string, body: unknown, client: string): Promise<unknown> {
  const u = new URL(url, 'http://localhost'), run = findRoute(method, decodeURIComponent(u.pathname));
  if (!run) throw new HttpError(404, 'Not found');
  return run(v, body, u.searchParams, client);
}
