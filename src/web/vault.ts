// The website's pages. Same rules as the local server: an edit is added to a journal and flushed to
// disk before it counts as saved, and is folded into the page itself a moment later. Runs in a worker,
// so none of this can make typing stutter. Several tabs may be open, each with its own copy of this
// class; the database settles who was first.
import { extractText, uid } from '../../shared/content.ts';
import { applyPatch, contentSize, decodePage, encodePage, HttpError, isBigLoss, pageJson, safeFolder, thinned, type RawPage } from '../../shared/page.ts';
import type { NewPage, PageStore } from '../../shared/routes.ts';
import type { Block, El, LiveEvent, PageMeta, PageRow, Patch, SearchHit, TrashInfo, VersionInfo } from '../../shared/types.ts';
import { tx, within, type Tx } from './db.ts';
import { gunzip, gzip } from './zip.ts';

const FOLD_IDLE = 900, FOLD_MAX = 6000, SNAPSHOT_EVERY = 10 * 60_000, KEEP_LOADED = 12;

/** What is known about a page without reading it. */
export interface Head extends PageRow { rev: number; lastPid: string }
interface Content { rev: number; at: number; doc: string[]; ids: string[]; els: string[] }
interface TextRow { id: string; text: string; links: string[] }
interface Loaded { rev: number; doc: string[]; canvas: Map<string, string>; journal: number; firstDirty: number; timer: ReturnType<typeof setTimeout> | null; used: number; lastSnap: number }

const rowOf = (h: Head): PageRow => { const { rev: _r, lastPid: _l, ...row } = h; return row; };
export const metaOf = (h: Head): PageMeta => ({ id: h.id, title: h.title, created: h.created, updated: h.updated, ...(h.favorite ? { favorite: true } : {}), ...(h.archived ? { archived: true } : {}) });
const pack = (p: { rev: number; doc: string[]; canvas: Map<string, string> }, at: number): Content => ({ rev: p.rev, at, doc: p.doc, ids: [...p.canvas.keys()], els: [...p.canvas.values()] });
const unpack = (c: Content) => ({ rev: c.rev, doc: c.doc, canvas: new Map(c.ids.map((id, i) => [id, c.els[i]])) });
const textOf = (id: string, p: { doc: string[]; canvas: Map<string, string> }): TextRow => ({ id, ...extractText(p.doc.map((s) => JSON.parse(s) as Block), [...p.canvas.values()].map((s) => JSON.parse(s) as El)) });
const parents = (f: string) => { const out: string[] = []; for (; f; f = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '') out.push(f); return out; };
const gone = () => new HttpError(404, 'That page no longer exists');
const tooLate = () => new HttpError(409, 'This page changed somewhere else');

export class WebVault implements PageStore {
  root = '';
  private heads = new Map<string, Head>();
  private loaded = new Map<string, Loaded>();
  private locks = new Map<string, Promise<unknown>>();
  private listeners = new Set<(e: LiveEvent) => void>();
  private channel = new BroadcastChannel('unlined-pages');
  private words: Map<string, string> | null = null; private stale = new Set<string>();

  static async open(): Promise<WebVault> {
    const v = new WebVault();
    v.channel.onmessage = (m) => v.heard(m.data as LiveEvent);
    for (const h of await tx(['heads'], 'readonly', (t) => t.all<Head>('heads'))) v.heads.set(h.id, h);
    void v.recover().catch((e) => console.error('Could not finish earlier edits, they stay queued:', e));
    return v;
  }
  on(fn: (e: LiveEvent) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private tell(e: LiveEvent) { for (const l of this.listeners) l(e); }
  private emit(e: LiveEvent) { this.note(e); this.tell(e); this.channel.postMessage(e); }
  /** News from another tab. */
  private heard(e: LiveEvent) { this.note(e); if (e.t === 'pages') for (const p of e.put) if (this.words) this.stale.add(p.id); this.tell(e); }
  private note(e: LiveEvent) {
    if (e.t !== 'pages') return;
    for (const id of e.del) { this.heads.delete(id); this.words?.delete(id); this.loaded.delete(id); }
    for (const p of e.put) this.heads.set(p.id, { ...(this.heads.get(p.id) ?? { rev: 0, lastPid: '' }), ...p, favorite: p.favorite, archived: p.archived });
  }

  /** Runs work on one page strictly in order. */
  private lock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const next = (this.locks.get(id) ?? Promise.resolve()).catch(() => {}).then(fn), tail = next.catch(() => {});
    this.locks.set(id, tail);
    void tail.then(() => { if (this.locks.get(id) === tail) this.locks.delete(id); });
    return next;
  }

  // -------------------------------------------------------------- listing

  async library() {
    const [heads, folders] = await tx(['heads', 'folders'], 'readonly', (t) => Promise.all([t.all<Head>('heads'), t.keys('folders')]));
    this.heads = new Map(heads.map((h) => [h.id, h]));
    return { root: '', pages: heads.map(rowOf), folders: (folders as string[]).sort(), problems: [] };
  }
  rows(): Head[] { return [...this.heads.values()]; }

  // -------------------------------------------------------------- loading and saving

  /** Reads a page and the edits still waiting in its journal. */
  private async materialize(t: Tx, id: string) {
    const [c, j] = await Promise.all([t.get<Content>('content', id), t.all<{ rev: number; p: Patch }>('journal', within(id))]);
    if (!c) throw gone();
    let p = unpack(c), waiting = 0;
    for (const e of j) { if (e.rev !== p.rev + 1) continue; p = { rev: e.rev, ...applyPatch(p, e.p) }; waiting++; }
    return { ...p, waiting };
  }
  private async load(id: string): Promise<{ h: Head; l: Loaded }> {
    const hit = this.loaded.get(id);
    const [h, p, snap] = await tx(['heads', 'content', 'journal', 'vinfo'], 'readonly', async (t) => {
      const h = await t.get<Head>('heads', id);
      if (!h) throw gone();
      if (hit?.rev === h.rev) return [h, null, 0] as const;
      const [p, v] = await Promise.all([this.materialize(t, id), t.all<VersionInfo>('vinfo', within(id))]);
      return [h, p, v.reduce((m, x) => Math.max(m, x.at), 0)] as const;
    });
    if (!p) { hit!.used = Date.now(); return { h, l: hit! }; }
    if (hit?.timer) clearTimeout(hit.timer);
    const l: Loaded = { rev: p.rev, doc: p.doc, canvas: p.canvas, journal: p.waiting, firstDirty: p.waiting ? Date.now() : 0, timer: null, used: Date.now(), lastSnap: snap };
    this.loaded.set(id, l);
    if (l.journal) this.scheduleFold(id, l);
    if (this.loaded.size > KEEP_LOADED) for (const [k] of [...this.loaded].filter(([, x]) => !x.journal && !x.timer && x !== l).sort((a, b) => a[1].used - b[1].used).slice(0, this.loaded.size - KEEP_LOADED)) this.loaded.delete(k);
    return { h, l };
  }
  readRaw(id: string): Promise<string> { return this.lock(id, async () => { const { h, l } = await this.load(id); return pageJson({ meta: metaOf(h), lastPid: h.lastPid, ...l }, h.folder); }); }
  /** The page as a file, for backups and for the copy in a folder. Does not keep it in memory. */
  async file(id: string): Promise<{ head: Head; text: string }> {
    return tx(['heads', 'content', 'journal'], 'readonly', async (t) => { const [head, p] = await Promise.all([t.get<Head>('heads', id), this.materialize(t, id)]); if (!head) throw gone(); return { head, text: encodePage({ meta: metaOf(head), lastPid: head.lastPid, ...p }) }; });
  }

  patch(id: string, p: Patch, by: string): Promise<{ rev: number; updated: number }> {
    return this.lock(id, async () => {
      const { h, l } = await this.load(id);
      if (p.pid && p.pid === h.lastPid) return { rev: h.rev, updated: h.updated }; // a retry of something we have
      if (p.base !== l.rev) throw tooLate();
      const next = applyPatch(l, p), at = Date.now();
      if (isBigLoss(l, next)) await this.storeVersion(id, encodePage({ meta: metaOf(h), lastPid: h.lastPid, ...l }), at, 'Before a large deletion');
      const head = await tx(['heads', 'journal'], 'readwrite', async (t) => {
        const now = await t.get<Head>('heads', id);
        if (!now) throw gone();
        if (now.rev !== p.base) throw tooLate(); // another tab was quicker
        const n: Head = { ...now, rev: now.rev + 1, lastPid: p.pid, updated: at };
        t.put('heads', n, id); t.put('journal', { rev: n.rev, at, p }, [id, n.rev]);
        return n;
      });
      Object.assign(l, next); l.rev = head.rev; l.journal++; l.firstDirty ||= at;
      this.heads.set(id, head);
      this.scheduleFold(id, l);
      this.emit({ t: 'page', id, rev: head.rev, by });
      return { rev: head.rev, updated: at };
    });
  }
  private scheduleFold(id: string, l: Loaded, delay?: number) {
    if (l.timer) clearTimeout(l.timer);
    l.timer = setTimeout(() => { l.timer = null; void this.lock(id, () => this.fold(id, l)).catch((e) => { console.error('Will try again:', e); this.scheduleFold(id, l, 5000); }); }, delay ?? Math.max(0, Math.min(FOLD_IDLE, l.firstDirty + FOLD_MAX - Date.now())));
  }
  /** Folds journalled edits into the page. Must run inside the page's lock. */
  private async fold(id: string, l: Loaded) {
    if (!l.journal || this.loaded.get(id) !== l) return;
    if (l.timer) { clearTimeout(l.timer); l.timer = null; }
    if (Date.now() - l.lastSnap > SNAPSHOT_EVERY) {
      // Keep the version from before this burst of edits.
      const old = await tx(['heads', 'content'], 'readonly', (t) => Promise.all([t.get<Head>('heads', id), t.get<Content>('content', id)]));
      if (old[0] && old[1]) await this.storeVersion(id, encodePage({ meta: metaOf(old[0]), lastPid: '', ...unpack(old[1]) }), old[1].at);
      l.lastSnap = Date.now();
    }
    const text = textOf(id, l), size = contentSize(l);
    const head = await tx(['heads', 'content', 'journal', 'text'], 'readwrite', async (t) => {
      const h = await t.get<Head>('heads', id);
      if (!h || h.rev !== l.rev) return null; // deleted, or another tab has gone further and will do this
      const n = { ...h, size };
      t.put('heads', n, id); t.put('content', pack(l, h.updated), id); t.put('text', text, id); t.del('journal', within(id));
      return n;
    });
    l.journal = 0; l.firstDirty = 0;
    if (!head) return;
    this.setWords(text);
    this.emit({ t: 'pages', put: [rowOf(head)], del: [] });
  }
  /** Folds everything still in the journal, also from other tabs and from ones that closed too soon. */
  private async recover() {
    const ids = new Set((await tx(['journal'], 'readonly', (t) => t.keys('journal'))).map((k) => (k as [string, number])[0]));
    for (const id of ids) await this.lock(id, async () => { const { l } = await this.load(id); await this.fold(id, l); }).catch(() => {});
  }

  // -------------------------------------------------------------- pages

  async create(o: NewPage): Promise<PageRow> {
    const folder = safeFolder(o.folder ?? ''), now = Date.now();
    return this.add({ meta: { id: o.id ?? uid(), title: (o.title ?? '').trim().slice(0, 300) || 'Untitled', created: o.created ?? now, updated: now, ...(o.favorite ? { favorite: true } : {}) }, rev: 0, lastPid: '', doc: (o.doc ?? []).map((b) => JSON.stringify(b)), canvas: new Map((o.canvas ?? []).map((e) => [e.id, JSON.stringify(e)])) }, folder);
  }
  /** Adds a whole page. If its id is in use, it gets a new one. */
  async add(p: RawPage, folder: string, bulk = false): Promise<PageRow> {
    const size = contentSize(p);
    const head = await tx(['heads', 'content', 'text', 'folders'], 'readwrite', async (t) => {
      const id = (await t.get('heads', p.meta.id)) ? uid() : p.meta.id;
      const h: Head = { ...p.meta, id, folder, size, rev: p.rev, lastPid: p.lastPid };
      t.put('heads', h, id); t.put('content', pack(p, h.updated), id); t.put('text', textOf(id, p), id);
      for (const f of parents(folder)) t.put('folders', 1, f);
      return h;
    }, bulk);
    this.heads.set(head.id, head);
    if (this.words) this.stale.add(head.id);
    if (!bulk) await this.announce([rowOf(head)]);
    return rowOf(head);
  }
  async announce(put: PageRow[]) { this.emit({ t: 'pages', put, del: [] }); if (put.some((p) => p.folder)) await this.sayFolders(); }
  async setMeta(id: string, o: { title?: string; folder?: string; favorite?: boolean; archived?: boolean }): Promise<PageRow> {
    const folder = o.folder === undefined ? undefined : safeFolder(o.folder);
    const head = await tx(['heads', 'folders'], 'readwrite', async (t) => {
      const h = await t.get<Head>('heads', id);
      if (!h) throw gone();
      const n: Head = { ...h };
      if (o.title !== undefined) { n.title = o.title.trim().slice(0, 300) || 'Untitled'; n.updated = Date.now(); }
      if (folder !== undefined) { n.folder = folder; for (const f of parents(folder)) t.put('folders', 1, f); }
      if (o.favorite !== undefined) n.favorite = o.favorite || undefined;
      if (o.archived !== undefined) n.archived = o.archived || undefined;
      t.put('heads', n, id);
      return n;
    });
    this.emit({ t: 'pages', put: [rowOf(head)], del: [] });
    if (folder) await this.sayFolders();
    return rowOf(head);
  }
  async duplicate(id: string): Promise<PageRow> {
    const p = JSON.parse(await this.readRaw(id));
    return this.create({ title: `${p.meta.title} copy`, folder: p.folder, doc: p.doc, canvas: p.canvas });
  }
  /** Moves a page to the trash. Nothing is erased until the trash is emptied. */
  async trash(id: string): Promise<void> {
    await this.lock(id, async () => {
      await tx(['heads', 'content', 'journal', 'text', 'trash', 'trashed'], 'readwrite', async (t) => {
        const h = await t.get<Head>('heads', id);
        if (!h) throw gone();
        const p = await this.materialize(t, id), info: TrashInfo = { id, title: h.title, folder: h.folder, deletedAt: Date.now() };
        t.put('trash', info, id); t.put('trashed', encodePage({ meta: metaOf(h), lastPid: h.lastPid, ...p }), id);
        t.del('heads', id); t.del('content', id); t.del('text', id); t.del('journal', within(id));
      });
      const l = this.loaded.get(id);
      if (l?.timer) clearTimeout(l.timer);
    });
    this.emit({ t: 'pages', put: [], del: [id] });
  }
  async trashList(): Promise<TrashInfo[]> { return (await tx(['trash'], 'readonly', (t) => t.all<TrashInfo>('trash'))).sort((a, b) => b.deletedAt - a.deletedAt); }
  async trashed(id: string) { return tx(['trash', 'trashed'], 'readonly', async (t) => { const [info, text] = await Promise.all([t.get<TrashInfo>('trash', id), t.get<string>('trashed', id)]); return info && text ? { info, text } : null; }); }
  async restoreTrash(id: string): Promise<PageRow> {
    const x = await this.trashed(id);
    if (!x) throw new HttpError(404, 'Not in the trash');
    const p = decodePage(x.text);
    p.meta = { ...p.meta, id, title: x.info.title, updated: Date.now() };
    const row = await this.add(p, x.info.folder);
    await tx(['trash', 'trashed'], 'readwrite', (t) => { t.del('trash', id); t.del('trashed', id); });
    return row;
  }
  /** Permanent. Only reached from an explicit, confirmed action in the trash view. */
  async purge(ids: string[]): Promise<void> {
    await tx(['trash', 'trashed', 'heads', 'vinfo', 'vdata'], 'readwrite', async (t) => {
      for (const id of ids) {
        if (!(await t.get('trash', id))) continue;
        t.del('trash', id); t.del('trashed', id);
        if (!(await t.get('heads', id))) { t.del('vinfo', within(id)); t.del('vdata', within(id)); }
      }
    });
    this.emit({ t: 'pages', put: [], del: [] });
  }

  // -------------------------------------------------------------- folders

  private async sayFolders() { this.emit({ t: 'folders', folders: ((await tx(['folders'], 'readonly', (t) => t.keys('folders'))) as string[]).sort() }); }
  async createFolder(folder: string): Promise<void> {
    folder = safeFolder(folder);
    if (!folder) throw new HttpError(400, 'Give the folder a name');
    await tx(['folders'], 'readwrite', async (t) => {
      if (((await t.keys('folders')) as string[]).some((f) => f.toLowerCase() === folder.toLowerCase())) throw new HttpError(409, 'A folder with that name already exists');
      for (const f of parents(folder)) t.put('folders', 1, f);
    });
    await this.sayFolders();
  }
  async moveFolder(from: string, to: string): Promise<void> {
    from = safeFolder(from); to = safeFolder(to);
    if (!from || !to) throw new HttpError(400, 'Give the folder a name');
    if (to === from) return;
    if ((to + '/').startsWith(from + '/')) throw new HttpError(400, 'A folder cannot be moved into itself');
    const inside = (f: string) => f === from || f.startsWith(from + '/'), moved = (f: string) => to + f.slice(from.length);
    const put = await tx(['heads', 'folders'], 'readwrite', async (t) => {
      const all = (await t.keys('folders')) as string[];
      if (from.toLowerCase() !== to.toLowerCase() && all.some((f) => f.toLowerCase() === to.toLowerCase())) throw new HttpError(409, 'A folder with that name already exists there');
      for (const f of all.filter(inside)) { t.del('folders', f); t.put('folders', 1, moved(f)); }
      for (const f of parents(to)) t.put('folders', 1, f);
      const rows = (await t.all<Head>('heads')).filter((h) => inside(h.folder)).map((h) => ({ ...h, folder: moved(h.folder) }));
      for (const h of rows) t.put('heads', h, h.id);
      return rows.map(rowOf);
    });
    await this.sayFolders();
    this.emit({ t: 'pages', put, del: [] });
  }
  /** Pages inside go to the trash. */
  async deleteFolder(folder: string): Promise<{ kept: boolean }> {
    folder = safeFolder(folder);
    if (!folder) throw new HttpError(400, 'Choose a folder');
    const inside = (f: string) => f === folder || f.startsWith(folder + '/');
    const ids = (await tx(['heads'], 'readonly', (t) => t.all<Head>('heads'))).filter((h) => inside(h.folder)).map((h) => h.id);
    for (const id of ids) await this.trash(id);
    await tx(['folders'], 'readwrite', async (t) => { for (const f of ((await t.keys('folders')) as string[]).filter(inside)) t.del('folders', f); });
    await this.sayFolders();
    return { kept: false };
  }

  // -------------------------------------------------------------- search and links

  private setWords(t: TextRow) { this.words?.set(t.id, plain(t.text)); this.stale.delete(t.id); }
  async search(q: string, limit = 40): Promise<SearchHit[]> {
    const words = [...new Set(plain(q).match(/[\p{L}\p{N}_]+/gu) ?? [])];
    if (!words.length) return [];
    await this.recover(); // up to the last keystroke
    if (!this.words) {
      const all = await tx(['text'], 'readonly', (t) => t.all<TextRow>('text'));
      this.words = new Map(); this.stale.clear();
      for (const t of all) this.setWords(t);
    } else if (this.stale.size) {
      const ids = [...this.stale];
      for (const t of await tx(['text'], 'readonly', (t) => Promise.all(ids.map((id) => t.get<TextRow>('text', id))))) if (t) this.setWords(t);
      for (const id of ids) this.stale.delete(id);
    }
    const found: { id: string; score: number; at: number }[] = [];
    for (const [id, h] of this.heads) {
      const title = plain(h.title), body = this.words.get(id) ?? '';
      let score = 0, at = -1;
      for (const w of words) {
        const i = wordAt(title, w), j = wordAt(body, w);
        if (i < 0 && j < 0) { score = -1; break; }
        if (i >= 0) score += 10 + (i === 0 ? 4 : 0) + (title.length === w.length ? 6 : 0);
        if (j >= 0) { score += 1 + Math.min(3, count(body, w, j) / 4); if (at < 0) at = j; }
      }
      if (score > 0) found.push({ id, score, at });
    }
    found.sort((a, b) => b.score - a.score || this.heads.get(b.id)!.updated - this.heads.get(a.id)!.updated);
    const top = found.slice(0, limit), texts = await tx(['text'], 'readonly', (t) => Promise.all(top.map((f) => t.get<TextRow>('text', f.id))));
    return top.map((f, i) => { const h = this.heads.get(f.id)!; return { id: h.id, title: h.title, folder: h.folder, updated: h.updated, snippet: snippet(texts[i]?.text ?? '', this.words!.get(f.id) ?? '', f.at, words) }; });
  }
  async backlinks(id: string): Promise<PageRow[]> {
    await this.recover();
    const src = (await tx(['text'], 'readonly', (t) => t.byLink(id))) as string[];
    return src.flatMap((s) => { const h = this.heads.get(s); return h && s !== id ? [rowOf(h)] : []; });
  }

  // -------------------------------------------------------------- versions

  async storeVersion(id: string, text: string, at: number, name?: string) {
    const data = await gzip(text), v: VersionInfo = { id: `${Math.round(at)}-${uid(4)}`, at: Math.round(at), size: data.byteLength, ...(name ? { name: name.slice(0, 60) } : {}) };
    await tx(['vinfo', 'vdata'], 'readwrite', async (t) => {
      const old = await t.all<VersionInfo>('vinfo', within(id));
      t.put('vinfo', v, [id, v.id]); t.put('vdata', data, [id, v.id]);
      for (const x of thinned(old.sort((a, b) => b.at - a.at))) { t.del('vinfo', [id, x.id]); t.del('vdata', [id, x.id]); }
    });
  }
  async versions(id: string): Promise<VersionInfo[]> { return (await tx(['vinfo'], 'readonly', (t) => t.all<VersionInfo>('vinfo', within(id)))).sort((a, b) => b.at - a.at); }
  saveVersion(id: string, name: string): Promise<void> { return this.lock(id, async () => { const { h, l } = await this.load(id); await this.storeVersion(id, encodePage({ meta: metaOf(h), lastPid: h.lastPid, ...l }), Date.now(), name.trim() || 'Saved version'); }); }
  async readVersion(id: string, vid: string): Promise<{ meta: PageMeta; doc: Block[]; canvas: El[] }> {
    const data = await tx(['vdata'], 'readonly', (t) => t.get<Uint8Array<ArrayBuffer>>('vdata', [id, vid]));
    if (!data) throw new HttpError(404, 'That version no longer exists');
    const p = decodePage(await gunzip(data));
    return { meta: p.meta, doc: p.doc.map((s) => JSON.parse(s)), canvas: [...p.canvas.values()].map((s) => JSON.parse(s)) };
  }
  async restoreVersion(id: string, vid: string): Promise<{ rev: number }> {
    const v = await this.readVersion(id, vid);
    return this.lock(id, async () => {
      const { h, l } = await this.load(id);
      await this.storeVersion(id, encodePage({ meta: metaOf(h), lastPid: h.lastPid, ...l }), Date.now(), 'Before restoring');
      const p = { doc: v.doc.map((b) => JSON.stringify(b)), canvas: new Map(v.canvas.map((e) => [e.id, JSON.stringify(e)])) }, text = textOf(id, p);
      const head = await tx(['heads', 'content', 'journal', 'text'], 'readwrite', async (t) => {
        const now = await t.get<Head>('heads', id);
        if (!now) throw gone();
        const n: Head = { ...now, rev: now.rev + 1, lastPid: '', updated: Date.now(), size: contentSize(p) };
        t.put('heads', n, id); t.put('content', pack({ rev: n.rev, ...p }, n.updated), id); t.put('text', text, id); t.del('journal', within(id));
        return n;
      });
      if (l.timer) clearTimeout(l.timer);
      this.loaded.delete(id); this.setWords(text);
      this.emit({ t: 'pages', put: [rowOf(head)], del: [] });
      this.emit({ t: 'page', id, rev: head.rev, by: 'restore' });
      return { rev: head.rev };
    });
  }

  // -------------------------------------------------------------- images

  async saveAsset(data: Blob, ext: string): Promise<string> {
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await data.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24), name = `${hash}.${ext}`;
    await tx(['assets'], 'readwrite', (t) => t.put('assets', data, name));
    return name;
  }
  asset(name: string): Promise<Blob | undefined> { return tx(['assets'], 'readonly', (t) => t.get<Blob>('assets', name)); }
  async assetNames(): Promise<string[]> { return (await tx(['assets'], 'readonly', (t) => t.keys('assets'))) as string[]; }
}

// ---------------------------------------------------------------- text matching

const folded = new Map<string, string>();
/** Lower case without accents, and always exactly as long as the original so positions still match. */
function plain(s: string): string {
  return s.replace(/[^\x00-\x7f]/g, (c) => { let f = folded.get(c); if (f === undefined) { f = c.normalize('NFD')[0].toLowerCase()[0] ?? c; folded.set(c, f); } return f; }).toLowerCase();
}
const letter = /[\p{L}\p{N}_]/u;
/** Where a word starting with `w` begins, or -1. */
function wordAt(s: string, w: string, from = 0): number {
  for (let i = s.indexOf(w, from); i >= 0; i = s.indexOf(w, i + 1)) if (i === 0 || !letter.test(s[i - 1])) return i;
  return -1;
}
function count(s: string, w: string, from: number): number { let n = 0; for (let i = from; i >= 0 && n < 12; i = wordAt(s, w, i + w.length)) n++; return n; }
/** A few words around the first match, with matches between the marks the palette looks for. */
function snippet(text: string, low: string, at: number, words: string[]): string {
  if (at < 0) return '';
  let a = Math.max(0, at - 40), b = Math.min(text.length, at + 90);
  if (a > 0) { const s = text.indexOf(' ', a); if (s >= 0 && s < at) a = s + 1; }
  if (b < text.length) { const s = text.lastIndexOf(' ', b); if (s > at) b = s; }
  if (low.length !== text.length) return text.slice(a, b);
  const marks: [number, number][] = [];
  for (const w of words) for (let i = wordAt(low, w, a); i >= 0 && i < b; i = wordAt(low, w, i + w.length)) { let e = i + w.length; while (e < b && letter.test(low[e])) e++; marks.push([i, e]); }
  marks.sort((x, y) => x[0] - y[0]);
  let out = a > 0 ? '…' : '', p = a;
  for (const [i, e] of marks) { if (i < p) continue; out += `${text.slice(p, i)}\u0001${text.slice(i, e)}\u0002`; p = e; }
  return out + text.slice(p, b) + (b < text.length ? '…' : '');
}
