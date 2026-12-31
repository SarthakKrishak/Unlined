// A copy of every page in a real folder on the computer, and backups in one file. Pages always live in
// the browser; the folder is written after them. A file that something else changed is never overwritten.
import { ASSET_NAME, decodePage, EXT, HttpError, IMAGE_EXT, safeFolder, safeName, type RawPage } from '../../shared/page.ts';
import { uid } from '../../shared/content.ts';
import type { PageRow, TrashInfo } from '../../shared/types.ts';
import { tx } from './db.ts';
import { metaOf, type Head, type WebVault } from './vault.ts';
import { readZip, ZipWriter } from './zip.ts';

type Dir = FileSystemDirectoryHandle & { queryPermission?(o: { mode: string }): Promise<PermissionState>; values(): AsyncIterable<FileSystemHandle> };
interface Copy { path: string; sig: string; size: number; mtime: number }
export interface FolderState { state: 'none' | 'ask' | 'copying' | 'done' | 'failed'; name: string; done: number; total: number; error: string }

const mimeOf = (name: string) => Object.entries(IMAGE_EXT).find(([, e]) => name.endsWith(`.${e}`))?.[0] ?? '';
const splitPath = (p: string): [string[], string] => { const s = p.split('/'); return [s.slice(0, -1), s[s.length - 1]]; };
const dirAt = async (root: Dir, parts: string[], create = false) => { let d: FileSystemDirectoryHandle = root; for (const p of parts) d = await d.getDirectoryHandle(p, { create }); return d as Dir; };
const missing = (e: any) => { if (e?.name === 'NotFoundError' || e?.name === 'TypeMismatchError') return null; throw e; };
const fileAt = async (root: Dir, path: string) => { const [d, n] = splitPath(path); return dirAt(root, d).then((x) => x.getFileHandle(n)).then((h) => h.getFile()).catch(missing); };
const sigOf = (h: Head) => JSON.stringify([h.title, h.folder, h.rev, !!h.favorite, !!h.archived]);

export class FolderCopy {
  now: FolderState = { state: 'none', name: '', done: 0, total: 0, error: '' };
  private v: WebVault; private say: (s: FolderState) => void; private root: Dir | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null; private running: Promise<void> | null = null; private again = false;
  constructor(v: WebVault, say: (s: FolderState) => void) { this.v = v; this.say = say; }
  private set(s: Partial<FolderState>) { this.now = { ...this.now, ...s }; this.say(this.now); }

  /** Picks up the folder chosen earlier. The browser may want to be asked again first. */
  async resume() {
    const root = await tx(['kv'], 'readonly', (t) => t.get<Dir>('kv', 'folder'));
    if (!root) return this.set({ state: 'none', name: '' });
    this.root = root;
    const ok = (await root.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt')) ?? 'granted';
    if (ok !== 'granted') return this.set({ state: 'ask', name: root.name });
    this.set({ name: root.name });
    this.soon(0);
  }
  /** Starts copying to a folder. Pages found there that this browser does not have are brought in. */
  async connect(root: Dir): Promise<{ added: number; kept: number }> {
    const old = await tx(['kv'], 'readonly', (t) => t.get<Dir>('kv', 'folder'));
    const same = !!old && (await old.isSameEntry(root).catch(() => false));
    await this.running?.catch(() => {});
    await tx(['kv', 'copies'], 'readwrite', (t) => { t.put('kv', root, 'folder'); if (!same) t.del('copies', IDBKeyRange.lowerBound('')); });
    this.root = root;
    this.set({ state: 'copying', name: root.name, done: 0, total: 0, error: '' });
    const r = await this.adopt(root);
    this.soon(0);
    return r;
  }
  async forget() { this.root = null; if (this.timer) clearTimeout(this.timer); await tx(['kv'], 'readwrite', (t) => t.del('kv', 'folder')); this.set({ state: 'none', name: '', done: 0, total: 0, error: '' }); }

  private async adopt(root: Dir) {
    const known = new Set((await tx(['copies'], 'readonly', (t) => t.all<Copy>('copies'))).map((c) => c.path)), files: Incoming[] = [];
    const visit = async (d: Dir, at: string): Promise<void> => {
      for await (const h of d.values()) {
        if (h.name.startsWith('.') || (!at && (h.name === '_assets' || h.name === '_trash'))) continue;
        const path = at ? `${at}/${h.name}` : h.name;
        if (h.kind === 'directory') await visit(h as Dir, path);
        else if (h.name.endsWith(EXT) && !known.has(path)) files.push({ path, read: () => (h as FileSystemFileHandle).getFile() });
      }
    };
    await visit(root, '');
    return bringIn(this.v, files, (n) => fileAt(root, `_assets/${n}`), (done, total) => this.set({ done, total }), async (path, id, f) => {
      const h = this.v.rows().find((x) => x.id === id);
      if (h) await tx(['copies'], 'readwrite', (t) => t.put('copies', { path, sig: f.same ? sigOf(h) : '', size: f.file.size, mtime: f.file.lastModified } satisfies Copy, id));
    });
  }

  /** Something changed. Copies it across once things have been quiet for a moment. */
  soon(delay = 1500) {
    if (!this.root || this.now.state === 'ask') return;
    if (this.running) { this.again = true; return; }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.running = navigator.locks.request('unlined-folder', () => this.pass()).catch((e) => this.trouble(e)).finally(() => { this.running = null; if (this.again) { this.again = false; this.soon(); } });
    }, delay);
  }
  private async trouble(e: any) {
    if (e?.name === 'NotAllowedError') return this.set({ state: 'ask' });
    console.error('Folder copy:', e);
    this.set({ state: 'failed', error: e?.name === 'NotFoundError' ? 'The folder was moved or its drive is not connected.' : `${e?.message ?? e}` });
    if (this.timer === null) this.timer = setTimeout(() => { this.timer = null; this.soon(0); }, 60_000);
  }
  /** Compares what is in the browser with what was last written, and writes the difference. */
  private async pass() {
    const root = this.root;
    if (!root) return;
    for await (const _ of root.values()) break; // fails now, with a clear reason, if the folder is not there
    const [heads, trash, ids, copies, assets, folders] = await tx(['heads', 'trash', 'copies', 'assets', 'folders'], 'readonly', (t) => Promise.all([t.all<Head>('heads'), t.all<TrashInfo>('trash'), t.keys('copies'), t.all<Copy>('copies'), t.keys('assets'), t.keys('folders')]));
    const have = new Map(ids.map((k, i) => [String(k), copies[i]])), used = new Set(copies.map((c) => c.path.toLowerCase()));
    const want = new Map<string, { sig: string; dir: string; title: string; text(): Promise<string> }>();
    for (const h of heads) want.set(h.id, { sig: sigOf(h), dir: h.folder, title: h.title, text: async () => (await this.v.file(h.id)).text });
    for (const x of trash) if (!want.has(x.id)) want.set(x.id, { sig: `trash ${x.deletedAt}`, dir: '_trash', title: x.title, text: async () => (await this.v.trashed(x.id))!.text });
    const todo = [...want].filter(([id, w]) => have.get(id)?.sig !== w.sig), extra = [...have.keys()].filter((k) => !k.startsWith('asset:') && !want.has(k)), pics = (assets as string[]).filter((a) => !have.has(`asset:${a}`));
    const total = todo.length + extra.length + pics.length;
    if (total) this.set({ state: 'copying', done: 0, total });
    let done = 0;
    const step = () => { if (++done % 10 === 0 || done === total) this.set({ done }); };
    const write = async (path: string, data: string | Blob) => { const [d, n] = splitPath(path), h = await (await dirAt(root, d, true)).getFileHandle(n, { create: true }), w = await h.createWritable(); await w.write(data); await w.close(); return h.getFile(); };
    /** True only if the file is still exactly as we left it. */
    const ours = async (c: Copy | undefined) => { if (!c) return false; const f = await fileAt(root, c.path); return !!f && f.size === c.size && f.lastModified === c.mtime; };
    const remove = async (c: Copy) => { if (!(await ours(c))) return; const [d, n] = splitPath(c.path); await (await dirAt(root, d)).removeEntry(n).catch(missing); used.delete(c.path.toLowerCase()); for (let k = d.length; k > 0; k--) { const f = d.slice(0, k).join('/'); if ((folders as string[]).includes(f)) break; try { await (await dirAt(root, d.slice(0, k - 1))).removeEntry(d[k - 1]); } catch { break; } } };
    const free = async (dir: string, title: string, mine?: string) => { for (let n = 1; ; n++) { const p = `${dir ? `${dir}/` : ''}${safeName(title)}${n > 1 ? ` (${n})` : ''}${EXT}`; if (p.toLowerCase() === mine?.toLowerCase()) return mine; if (!used.has(p.toLowerCase()) && !(await fileAt(root, p))) return p; } };

    for (const f of folders as string[]) if (![...have.values()].some((c) => c.path.startsWith(`${f}/`))) await dirAt(root, f.split('/'), true);
    for (const a of pics) { const b = await this.v.asset(a); if (b) { const f = await write(`_assets/${a}`, b); await tx(['copies'], 'readwrite', (t) => t.put('copies', { path: `_assets/${a}`, sig: '1', size: f.size, mtime: f.lastModified } satisfies Copy, `asset:${a}`)); } step(); }
    for (const [id, w] of todo) {
      if (this.root !== root) return;
      const old = have.get(id), mine = await ours(old);
      if (old && !mine && !(await fileAt(root, old.path))) used.delete(old.path.toLowerCase()); // it was removed there: put it back
      let text: string;
      try { text = await w.text(); } catch { step(); continue; } // deleted a moment ago: the next pass sees it
      const path = await free(w.dir, w.title, mine ? old!.path : undefined), f = await write(path, text);
      used.add(path.toLowerCase());
      if (old && mine && old.path !== path) await remove(old);
      await tx(['copies'], 'readwrite', (t) => t.put('copies', { path, sig: w.sig, size: f.size, mtime: f.lastModified } satisfies Copy, id));
      step();
    }
    for (const id of extra) { await remove(have.get(id)!); await tx(['copies'], 'readwrite', (t) => t.del('copies', id)); step(); }
    this.set({ state: 'done', done: total, total, error: '' });
  }
}

// ---------------------------------------------------------------- bringing pages in

interface Incoming { path: string; read(): Promise<Blob> }
/** Adds pages from files. A page that is already here is never replaced: an older copy goes into its
 *  version history, and a newer one is added next to it. */
async function bringIn(v: WebVault, files: Incoming[], image: (name: string) => Promise<Blob | null>, progress: (done: number, total: number) => void, note: (path: string, id: string, f: { file: File; same: boolean }) => Promise<void> = async () => {}): Promise<{ added: number; kept: number }> {
  let added = 0, kept = 0, n = 0, news: PageRow[] = [];
  const have = new Set(await v.assetNames()), errors: string[] = [];
  const add = async (p: RawPage, dir: string) => { const row = await v.add(p, dir, true); news.push(row); added++; return row; };
  for (const f of files) {
    if (++n % 100 === 0) { progress(n, files.length); await v.announce(news); news = []; }
    let p: RawPage, file: Blob, text: string;
    try { file = await f.read(); text = await file.text(); p = decodePage(text); } catch (e) { errors.push(f.path); console.error(f.path, e); continue; }
    for (const [name] of text.matchAll(/(?<=\/assets\/)[a-f0-9]{24}\.\w+/g)) {
      if (have.has(name) || !ASSET_NAME.test(name)) continue;
      const b = await image(name).catch(() => null);
      if (b) { await tx(['assets'], 'readwrite', (t) => t.put('assets', new Blob([b], { type: mimeOf(name) }), name)); have.add(name); }
    }
    let dir = splitPath(f.path)[0].join('/');
    try { dir = safeFolder(dir); } catch { dir = ''; }
    const id = /^[\w-]{1,64}$/.test(p.meta.id) ? p.meta.id : uid(), here = v.rows().find((h) => h.id === id), bin = !here && (await v.trashed(id));
    p.meta.id = id;
    if (here) {
      const mine = await v.file(id);
      if (mine.head.rev === p.rev && mine.head.updated === p.meta.updated) { await note(f.path, id, { file: file as File, same: metaOf(mine.head).title === p.meta.title }); continue; }
      if (p.meta.updated <= mine.head.updated) { await v.storeVersion(id, text, p.meta.updated, 'From a copy'); await note(f.path, id, { file: file as File, same: false }); kept++; continue; }
      p.meta = { ...p.meta, id: uid(), title: `${p.meta.title} (from a copy)` };
      await add(p, dir);
    } else if (bin) { kept++; } else { const row = await add(p, dir); await note(f.path, row.id, { file: file as File, same: true }); }
  }
  await v.announce(news);
  // Added pages were written in bulk. One ordinary step after them makes the browser put them all on disk.
  await tx(['kv'], 'readwrite', (t) => t.put('kv', Date.now(), 'brought'));
  if (errors.length) throw new Error(`${added ? `${added} pages were brought in, but ` : ''}${errors.length === 1 ? `${errors[0]} could not be read` : `${errors.length} files could not be read, such as ${errors[0]}`}`);
  return { added, kept };
}
export async function restore(v: WebVault, file: Blob, progress: (done: number, total: number) => void) {
  const all = await readZip(file), pics = new Map(all.filter((e) => e.name.startsWith('_assets/')).map((e) => [e.name.slice(8), e]));
  return bringIn(v, all.filter((e) => e.name.endsWith(EXT) && !e.name.startsWith('_trash/')).map((e) => ({ path: e.name, read: () => e.read() })), async (n) => (await pics.get(n)?.read()) ?? null, progress);
}
/** Everything in one .zip, laid out just like the folder. */
export async function backup(v: WebVault, progress: (done: number, total: number) => void): Promise<Blob> {
  const z = new ZipWriter(), rows = v.rows(), names = await v.assetNames(), trash = await v.trashList(), used = new Set<string>(), total = rows.length + names.length + trash.length, enc = new TextEncoder();
  let done = 0;
  const free = (dir: string, title: string) => { for (let n = 1; ; n++) { const p = `${dir ? `${dir}/` : ''}${safeName(title)}${n > 1 ? ` (${n})` : ''}${EXT}`; if (!used.has(p.toLowerCase())) { used.add(p.toLowerCase()); return p; } } };
  const step = () => { if (++done % 25 === 0) progress(done, total); };
  for (const h of rows) {
    // One that was deleted since the list was made is in the trash. Anything else that goes wrong has to be heard of.
    const f = await v.file(h.id).catch((e) => { if (e instanceof HttpError && e.status === 404) return null; throw new Error(`“${h.title}” could not be read, so there is no complete backup: ${e?.message ?? e}`); });
    if (f) await z.add(free(f.head.folder, f.head.title), enc.encode(f.text), f.head.updated);
    step();
  }
  for (const i of trash) { const x = await v.trashed(i.id); if (x) await z.add(free('_trash', i.title), enc.encode(x.text), i.deletedAt); step(); }
  for (const n of names) { const b = await v.asset(n); if (b) await z.add(`_assets/${n}`, new Uint8Array(await b.arrayBuffer()), Date.now(), n.endsWith('.svg')); step(); }
  await tx(['kv'], 'readwrite', (t) => t.put('kv', Date.now(), 'backup'));
  return z.finish();
}
