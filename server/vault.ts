// The vault: a plain folder of pages. The files are the truth; the SQLite index is a cache that can
// be deleted at any time. Every edit is appended to a per-page journal and flushed to disk before it
// is acknowledged, then folded into the page file a moment later.
import { createHash } from 'node:crypto';
import { promises as fs, watch, type FSWatcher, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { extractText, uid } from '../shared/content.ts';
import type { Block, El, LiveEvent, PageMeta, PageRow, Patch, SearchHit, TrashInfo, VersionInfo } from '../shared/types.ts';
import { applyPatch, ASSET_NAME, decodePage, encodePage, EXT, HttpError, isBigLoss, pageJson, safeFolder, safeName, thinned, type RawPage } from '../shared/page.ts';
import type { NewPage, PageStore } from '../shared/routes.ts';
import { atomicWrite, exists, retry } from './files.ts';

const zip = promisify(gzip);
const unzip = promisify(gunzip);
const INDEX_VERSION = 2;
const FOLD_IDLE = 900;           // write the page file this long after the last edit
const FOLD_MAX = 6000;           // and at least this often while typing continuously
const SNAPSHOT_EVERY = 10 * 60_000;
const KEEP_LOADED = 24;

interface Loaded extends RawPage {
  file: string;                  // path relative to the vault, with forward slashes
  journal: number;               // patches waiting in the journal
  firstDirty: number;
  timer: NodeJS.Timeout | null;
  used: number;
  lastSnap: number;
}
interface IndexRow { id: string; file: string; title: string; created: number; updated: number; favorite: number; archived: number; size: number; mtime: number }

export class Vault implements PageStore {
  root: string;
  private db: DatabaseSync;
  private rows = new Map<string, IndexRow>();
  private byFile = new Map<string, string>();
  private folderSet = new Set<string>();
  private loaded = new Map<string, Loaded>();
  private locks = new Map<string, Promise<unknown>>();
  private listeners = new Set<(e: LiveEvent) => void>();
  private watcher: FSWatcher | null = null;
  private scanTimer: NodeJS.Timeout | null = null;
  private scanning: Promise<void> | null = null;
  private closed = false;
  private progress?: (done: number, total: number) => void;
  /** Files that could not be read, so the app can say so instead of hiding them. */
  problems = new Map<string, string>();

  private constructor(root: string, db: DatabaseSync) { this.root = root; this.db = db; }

  static async open(root: string, cacheDir: string, progress?: (done: number, total: number) => void): Promise<Vault> {
    root = path.resolve(root);
    for (const d of ['', '.unlined', '.unlined/journal', '.unlined/history', '.unlined/trash', '_assets']) {
      await fs.mkdir(path.join(root, d), { recursive: true });
    }
    mkdirSync(cacheDir, { recursive: true });
    const key = createHash('sha1').update(root.toLowerCase()).digest('hex').slice(0, 12);
    const dbFile = path.join(cacheDir, `index-${key}.db`);
    let db: DatabaseSync;
    try { db = openIndex(dbFile); } catch {
      // A damaged index is never a reason to fail: it is rebuilt from the page files.
      for (const s of ['', '-wal', '-shm']) await fs.rm(dbFile + s, { force: true });
      db = openIndex(dbFile);
    }
    const v = new Vault(root, db);
    v.progress = progress;
    for (const r of db.prepare('SELECT * FROM pages').all() as unknown as IndexRow[]) { v.rows.set(r.id, r); v.byFile.set(r.file, r.id); }
    await v.scan();
    await v.replayJournals();
    v.startWatching();
    v.progress = undefined;
    return v;
  }

  on(fn: (e: LiveEvent) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit(e: LiveEvent) { for (const l of this.listeners) l(e); }

  private abs(rel: string) { return path.join(this.root, rel); }
  private hidden(...p: string[]) { return path.join(this.root, '.unlined', ...p); }
  private journalFile(id: string) { return this.hidden('journal', `${id}.jsonl`); }

  /** Runs work on one page strictly in order. */
  private lock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(id) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    const tail = next.catch(() => {});
    this.locks.set(id, tail);
    void tail.then(() => { if (this.locks.get(id) === tail) this.locks.delete(id); });
    return next;
  }

  // -------------------------------------------------------------- listing

  private toRow(r: IndexRow): PageRow {
    const dir = path.posix.dirname(r.file);
    return {
      id: r.id, title: r.title, folder: dir === '.' ? '' : dir, created: r.created, updated: r.updated, size: r.size,
      ...(r.favorite ? { favorite: true } : {}), ...(r.archived ? { archived: true } : {}),
    };
  }
  library(): { pages: PageRow[]; folders: string[]; problems: { file: string; error: string }[] } {
    return {
      pages: [...this.rows.values()].map((r) => this.toRow(r)),
      folders: [...this.folderSet].sort(),
      problems: [...this.problems].map(([file, error]) => ({ file, error })),
    };
  }
  private row(id: string): IndexRow {
    const r = this.rows.get(id);
    if (!r) throw new HttpError(404, 'That page no longer exists');
    return r;
  }

  // -------------------------------------------------------------- index

  private indexPage(p: RawPage, file: string, size: number, mtime: number) {
    const { text, links } = extractText(p.doc.map((s) => JSON.parse(s) as Block), [...p.canvas.values()].map((s) => JSON.parse(s) as El));
    const m = p.meta;
    const row: IndexRow = { id: m.id, file, title: m.title, created: m.created, updated: m.updated, favorite: m.favorite ? 1 : 0, archived: m.archived ? 1 : 0, size, mtime };
    this.putRow(row);
    // The search table is keyed by row number. Looking rows up by id there would read the whole table.
    const { n } = this.db.prepare('SELECT n FROM pages WHERE id = ?').get(m.id) as { n: number };
    this.db.prepare('DELETE FROM fts WHERE rowid = ?').run(n);
    this.db.prepare('INSERT INTO fts (rowid, title, body) VALUES (?, ?, ?)').run(n, m.title, text);
    this.db.prepare('DELETE FROM links WHERE src = ?').run(m.id);
    const ins = this.db.prepare('INSERT OR IGNORE INTO links (src, dst) VALUES (?, ?)');
    for (const l of links) ins.run(m.id, l);
  }
  private putRow(row: IndexRow) {
    const old = this.rows.get(row.id);
    if (old && old.file !== row.file && this.byFile.get(old.file) === row.id) this.byFile.delete(old.file);
    this.rows.set(row.id, row);
    this.byFile.set(row.file, row.id);
    this.db.prepare(`INSERT INTO pages (id, file, title, created, updated, favorite, archived, size, mtime) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET file=excluded.file, title=excluded.title, created=excluded.created, updated=excluded.updated,
      favorite=excluded.favorite, archived=excluded.archived, size=excluded.size, mtime=excluded.mtime`)
      .run(row.id, row.file, row.title, row.created, row.updated, row.favorite, row.archived, row.size, row.mtime);
  }
  private dropRow(id: string) {
    const r = this.rows.get(id);
    if (r && this.byFile.get(r.file) === id) this.byFile.delete(r.file);
    this.rows.delete(id);
    for (const q of ['DELETE FROM fts WHERE rowid = (SELECT n FROM pages WHERE id = ?)', 'DELETE FROM pages WHERE id = ?', 'DELETE FROM links WHERE src = ?']) this.db.prepare(q).run(id);
  }

  /** Brings the index in line with the folder. Only files whose size or time changed are read. */
  scan(): Promise<void> {
    this.scanning ??= this.scanNow().finally(() => { this.scanning = null; });
    return this.scanning;
  }
  private async scanNow() {
    const found = new Map<string, { size: number; mtime: number }>();
    const folders = new Set<string>();
    const visit = async (rel: string): Promise<void> => {
      let list;
      try { list = await fs.readdir(this.abs(rel), { withFileTypes: true }); } catch { return; }
      const jobs: Promise<void>[] = [];
      for (const d of list) {
        if (d.name.startsWith('.') || (rel === '' && d.name === '_assets')) continue;
        const r = rel ? `${rel}/${d.name}` : d.name;
        if (d.isDirectory()) { folders.add(r); jobs.push(visit(r)); }
        else if (d.isFile() && d.name.endsWith(EXT)) {
          jobs.push(fs.stat(this.abs(r)).then((s) => { found.set(r, { size: s.size, mtime: s.mtimeMs }); }, () => {}));
        }
      }
      await Promise.all(jobs);
    };
    await visit('');

    const put: PageRow[] = [];
    const gone = new Map<string, string>(); // id -> file it used to be at
    for (const r of this.rows.values()) if (!found.has(r.file)) gone.set(r.id, r.file);
    for (const f of this.problems.keys()) if (!found.has(f)) this.problems.delete(f);

    const changed = [...found].filter(([f, s]) => {
      const id = this.byFile.get(f);
      const r = id ? this.rows.get(id) : undefined;
      return !r || r.size !== s.size || Math.abs(r.mtime - s.mtime) > 1;
    });
    for (let i = 0; i < changed.length; i += 64) {
      this.progress?.(i, changed.length);
      const batch = changed.slice(i, i + 64);
      const texts = await Promise.all(batch.map(([f]) => fs.readFile(this.abs(f), 'utf8').catch(() => null)));
      const fix: { file: string; page: RawPage }[] = [];
      this.db.exec('BEGIN');
      try {
        batch.forEach(([file, s], k) => {
          const text = texts[k];
          if (text === null) return;
          let page: RawPage;
          try { page = decodePage(text); this.problems.delete(file); } catch (e: any) { this.problems.set(file, String(e?.message ?? e)); return; }
          const stem = path.posix.basename(file, EXT);
          // Renamed in Explorer: the file name wins, unless it is just our own safe spelling of the title.
          if (safeName(page.meta.title) !== stem.replace(/ \(\d+\)$/, '') && safeName(page.meta.title) !== stem) page.meta.title = stem;
          const clash = page.meta.id ? this.rows.get(page.meta.id) : undefined;
          if (!page.meta.id || (clash && clash.file !== file && found.has(clash.file))) {
            // A copy made in Explorer carries the same id. Give the copy its own identity.
            page.meta.id = uid();
            fix.push({ file, page });
          }
          const l = this.loaded.get(page.meta.id);
          if (l) {
            if (l.journal) { l.file = file; return; } // our unsaved edits win; the next write covers it
            if (l.rev !== page.rev || l.lastPid !== page.lastPid || encodePage(l) !== encodePage(page)) {
              page.rev = Math.max(page.rev, l.rev) + 1;
              Object.assign(l, { meta: page.meta, rev: page.rev, doc: page.doc, canvas: page.canvas, lastPid: '' });
              this.emit({ t: 'page', id: page.meta.id, rev: page.rev, by: 'disk' });
            }
            l.file = file;
          }
          gone.delete(page.meta.id);
          this.indexPage(page, file, s.size, s.mtime);
          put.push(this.toRow(this.rows.get(page.meta.id)!));
        });
        this.db.exec('COMMIT');
      } catch (e) { this.db.exec('ROLLBACK'); throw e; }
      for (const f of fix) await atomicWrite(this.abs(f.file), encodePage(f.page)).catch(() => {});
    }

    const del: string[] = [];
    for (const [id, file] of gone) {
      const l = this.loaded.get(id);
      if (l && l.journal) continue; // being edited right now: it will be written back
      if (this.rows.get(id)?.file !== file) continue;
      this.loaded.delete(id);
      this.dropRow(id);
      del.push(id);
    }
    const same = folders.size === this.folderSet.size && [...folders].every((f) => this.folderSet.has(f));
    this.folderSet = folders;
    if (!same) this.emit({ t: 'folders', folders: [...folders].sort() });
    if (put.length || del.length) this.emit({ t: 'pages', put, del });
  }

  private startWatching() {
    try {
      this.watcher = watch(this.root, { recursive: true }, (_e, name) => {
        const n = String(name ?? '').replaceAll('\\', '/');
        if (n.startsWith('.unlined') || n.startsWith('_assets') || n.endsWith('.tmp')) return;
        if (this.scanTimer) clearTimeout(this.scanTimer);
        this.scanTimer = setTimeout(() => { if (!this.closed) void this.scan().catch(() => {}); }, 400);
      });
      this.watcher.on('error', () => { this.watcher?.close(); this.watcher = null; });
    } catch { this.watcher = null; } // some network drives cannot be watched; the app still works
  }

  // -------------------------------------------------------------- loading and saving

  private async load(id: string): Promise<Loaded> {
    const hit = this.loaded.get(id);
    if (hit) { hit.used = Date.now(); return hit; }
    const row = this.row(id);
    const page = decodePage(await retry(() => fs.readFile(this.abs(row.file), 'utf8')));
    page.meta.id = id;
    page.meta.title = row.title;
    const l: Loaded = { ...page, file: row.file, journal: 0, firstDirty: 0, timer: null, used: Date.now(), lastSnap: await this.newestVersion(id) };
    this.loaded.set(id, l);
    if (this.loaded.size > KEEP_LOADED) {
      const idle = [...this.loaded.values()].filter((x) => !x.journal && !x.timer && x !== l).sort((a, b) => a.used - b.used);
      for (const x of idle.slice(0, this.loaded.size - KEEP_LOADED)) this.loaded.delete(x.meta.id);
    }
    return l;
  }

  /** The page as JSON text, joined from stored strings without parsing them. */
  readRaw(id: string): Promise<string> {
    return this.lock(id, async () => {
      const l = await this.load(id);
      const dir = path.posix.dirname(l.file);
      return pageJson(l, dir === '.' ? '' : dir);
    });
  }

  patch(id: string, p: Patch, by: string): Promise<{ rev: number; updated: number }> {
    return this.lock(id, async () => {
      const l = await this.load(id);
      if (p.pid && p.pid === l.lastPid) return { rev: l.rev, updated: l.meta.updated }; // a retry of something we have
      if (p.base !== l.rev) throw new HttpError(409, 'This page changed somewhere else');
      const next = applyPatch(l, p);
      const at = Date.now();
      if (isBigLoss(l, next)) await this.storeVersion(l.meta.id, encodePage(l), Date.now(), 'Before a large deletion');
      const line = JSON.stringify({ rev: l.rev + 1, at, p }) + '\n';
      const fh = await retry(() => fs.open(this.journalFile(id), 'a'));
      try { await fh.appendFile(line); await fh.datasync(); } finally { await fh.close(); }
      l.doc = next.doc; l.canvas = next.canvas; l.rev++; l.lastPid = p.pid; l.meta = { ...l.meta, updated: at };
      l.journal++;
      if (!l.firstDirty) l.firstDirty = at;
      this.scheduleFold(l);
      this.emit({ t: 'page', id, rev: l.rev, by });
      return { rev: l.rev, updated: at };
    });
  }

  private scheduleFold(l: Loaded, delay?: number) {
    if (l.timer) clearTimeout(l.timer);
    const wait = delay ?? Math.max(0, Math.min(FOLD_IDLE, l.firstDirty + FOLD_MAX - Date.now()));
    l.timer = setTimeout(() => {
      l.timer = null;
      void this.lock(l.meta.id, () => this.fold(l)).catch((e) => {
        // The journal still holds everything, so nothing is lost. Try again shortly.
        console.error(`Could not write "${l.meta.title}", will retry:`, e?.message ?? e);
        if (!this.closed) this.scheduleFold(l, 5000);
      });
    }, wait);
  }

  /** Folds journalled edits into the page file. Must run inside the page's lock. */
  private async fold(l: Loaded) {
    if (!l.journal) return;
    if (l.timer) { clearTimeout(l.timer); l.timer = null; }
    const file = this.abs(l.file);
    if (Date.now() - l.lastSnap > SNAPSHOT_EVERY) {
      // Keep the version from before this burst of edits.
      const before = await fs.readFile(file).catch(() => null);
      if (before) await this.storeVersion(l.meta.id, before, (await fs.stat(file).catch(() => null))?.mtimeMs ?? Date.now());
      l.lastSnap = Date.now();
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    await atomicWrite(file, encodePage(l));
    await fs.rm(this.journalFile(l.meta.id), { force: true });
    l.journal = 0; l.firstDirty = 0;
    const s = await fs.stat(file);
    this.indexPage(l, l.file, s.size, s.mtimeMs);
    this.emit({ t: 'pages', put: [this.toRow(this.rows.get(l.meta.id)!)], del: [] });
  }

  /** After a crash or power cut, edits that never reached the page file are still in the journal. */
  private async replayJournals() {
    for (const name of await fs.readdir(this.hidden('journal'))) {
      if (!name.endsWith('.jsonl')) continue;
      const id = name.slice(0, -6);
      const file = this.hidden('journal', name);
      if (!this.rows.has(id)) { await retry(() => fs.rename(file, `${file}.orphan`)).catch(() => {}); continue; }
      const l = await this.load(id);
      for (const line of (await fs.readFile(file, 'utf8')).split('\n')) {
        if (!line) continue;
        let j: { rev: number; at: number; p: Patch };
        try { j = JSON.parse(line); } catch { break; } // the write that was cut short was never acknowledged
        if (j.rev <= l.rev) continue;
        if (j.rev !== l.rev + 1) break;
        const next = applyPatch(l, j.p);
        l.doc = next.doc; l.canvas = next.canvas; l.rev = j.rev; l.lastPid = j.p.pid; l.meta = { ...l.meta, updated: j.at };
        l.journal++;
      }
      if (l.journal) await this.lock(id, () => this.fold(l));
      else await fs.rm(file, { force: true });
    }
  }

  // -------------------------------------------------------------- pages

  private async freeFile(folder: string, title: string, except?: string): Promise<string> {
    const stem = safeName(title);
    for (let n = 1; ; n++) {
      const rel = (folder ? folder + '/' : '') + stem + (n > 1 ? ` (${n})` : '') + EXT;
      if (rel === except) return rel;
      if (rel.toLowerCase() === except?.toLowerCase()) return rel;
      if (!(await exists(this.abs(rel)))) return rel;
    }
  }

  async create(o: NewPage): Promise<PageRow> {
    const folder = safeFolder(o.folder ?? '');
    const now = Date.now();
    const id = o.id && !this.rows.has(o.id) ? o.id : uid();
    const page: RawPage = {
      meta: { id, title: (o.title ?? '').trim() || 'Untitled', created: o.created ?? now, updated: now, ...(o.favorite ? { favorite: true } : {}) },
      rev: 0, lastPid: '',
      doc: (o.doc ?? []).map((b) => JSON.stringify(b)),
      canvas: new Map((o.canvas ?? []).map((e) => [e.id, JSON.stringify(e)])),
    };
    return this.lock('*names', async () => {
      await fs.mkdir(this.abs(folder), { recursive: true });
      const file = await this.freeFile(folder, page.meta.title);
      await atomicWrite(this.abs(file), encodePage(page));
      const s = await fs.stat(this.abs(file));
      this.indexPage(page, file, s.size, s.mtimeMs);
      this.noteFolder(folder);
      const row = this.toRow(this.rows.get(id)!);
      this.emit({ t: 'pages', put: [row], del: [] });
      return row;
    });
  }

  private noteFolder(folder: string) {
    let grew = false;
    for (let f = folder; f; f = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '') if (!this.folderSet.has(f)) { this.folderSet.add(f); grew = true; }
    if (grew) this.emit({ t: 'folders', folders: [...this.folderSet].sort() });
  }

  async setMeta(id: string, o: { title?: string; folder?: string; favorite?: boolean; archived?: boolean }): Promise<PageRow> {
    return this.lock('*names', () => this.lock(id, async () => {
      const l = await this.load(id);
      const curDir = path.posix.dirname(l.file) === '.' ? '' : path.posix.dirname(l.file);
      const folder = o.folder === undefined ? curDir : safeFolder(o.folder);
      const title = o.title === undefined ? l.meta.title : o.title.trim().slice(0, 300) || 'Untitled';
      const meta: PageMeta = { id, title, created: l.meta.created, updated: o.title === undefined ? l.meta.updated : Date.now() };
      if (o.favorite ?? l.meta.favorite) meta.favorite = true;
      if (o.archived ?? l.meta.archived) meta.archived = true;
      const stemSame = safeName(title) === safeName(l.meta.title);
      const file = folder === curDir && stemSame ? l.file : await this.freeFile(folder, title, l.file);
      l.meta = meta;
      if (file !== l.file) {
        await fs.mkdir(this.abs(folder), { recursive: true });
        await retry(() => fs.rename(this.abs(l.file), this.abs(file)));
        l.file = file;
      }
      await atomicWrite(this.abs(file), encodePage(l));
      await fs.rm(this.journalFile(id), { force: true });
      if (l.timer) { clearTimeout(l.timer); l.timer = null; }
      l.journal = 0; l.firstDirty = 0;
      const s = await fs.stat(this.abs(file));
      this.indexPage(l, file, s.size, s.mtimeMs);
      this.noteFolder(folder);
      const row = this.toRow(this.rows.get(id)!);
      this.emit({ t: 'pages', put: [row], del: [] });
      return row;
    }));
  }

  async duplicate(id: string): Promise<PageRow> {
    const p = JSON.parse(await this.readRaw(id));
    return this.create({ title: `${p.meta.title} copy`, folder: p.folder, doc: p.doc, canvas: p.canvas });
  }

  /** Moves a page to the trash folder. Nothing is erased until the trash is emptied. */
  async trash(id: string): Promise<void> {
    await this.lock(id, async () => {
      const l = await this.load(id);
      if (l.journal) await this.fold(l);
      const dir = path.posix.dirname(l.file);
      const info: TrashInfo = { id, title: l.meta.title, folder: dir === '.' ? '' : dir, deletedAt: Date.now() };
      await atomicWrite(this.hidden('trash', `${id}.json`), JSON.stringify(info));
      await retry(() => fs.rename(this.abs(l.file), this.hidden('trash', id + EXT)));
      if (l.timer) clearTimeout(l.timer);
      this.loaded.delete(id);
      this.dropRow(id);
    });
    this.emit({ t: 'pages', put: [], del: [id] });
  }
  async trashList(): Promise<TrashInfo[]> {
    const names = (await fs.readdir(this.hidden('trash'))).filter((n) => n.endsWith('.json'));
    const all = await Promise.all(names.map((n) => fs.readFile(this.hidden('trash', n), 'utf8').then((t) => JSON.parse(t) as TrashInfo).catch(() => null)));
    return all.filter((x): x is TrashInfo => !!x).sort((a, b) => b.deletedAt - a.deletedAt);
  }
  async restoreTrash(id: string): Promise<PageRow> {
    checkId(id);
    const page = decodePage(await fs.readFile(this.hidden('trash', id + EXT), 'utf8').catch(() => { throw new HttpError(404, 'Not in the trash'); }));
    const info = (await this.trashList()).find((t) => t.id === id);
    const row = await this.create({
      id, title: info?.title ?? page.meta.title, folder: info?.folder ?? '', created: page.meta.created, favorite: page.meta.favorite,
      doc: page.doc.map((s) => JSON.parse(s)), canvas: [...page.canvas.values()].map((s) => JSON.parse(s)),
    });
    await fs.rm(this.hidden('trash', id + EXT), { force: true });
    await fs.rm(this.hidden('trash', `${id}.json`), { force: true });
    return row;
  }
  /** Permanent. Only reached from an explicit, confirmed action in the trash view. */
  async purge(ids: string[]): Promise<void> {
    for (const id of ids) {
      checkId(id);
      if (!(await exists(this.hidden('trash', `${id}.json`)))) continue;
      await fs.rm(this.hidden('trash', id + EXT), { force: true });
      await fs.rm(this.hidden('trash', `${id}.json`), { force: true });
      if (!this.rows.has(id)) await fs.rm(this.hidden('history', id), { recursive: true, force: true });
    }
  }

  // -------------------------------------------------------------- folders

  async createFolder(folder: string): Promise<void> {
    folder = safeFolder(folder);
    if (!folder) throw new HttpError(400, 'Give the folder a name');
    if (await exists(this.abs(folder))) throw new HttpError(409, 'A folder with that name already exists');
    await fs.mkdir(this.abs(folder), { recursive: true });
    this.noteFolder(folder);
  }
  async moveFolder(from: string, to: string): Promise<void> {
    from = safeFolder(from); to = safeFolder(to);
    if (!from || !to) throw new HttpError(400, 'Give the folder a name');
    if (to === from) return;
    if ((to + '/').startsWith(from + '/')) throw new HttpError(400, 'A folder cannot be moved into itself');
    const caseOnly = from.toLowerCase() === to.toLowerCase();
    if (!caseOnly && (await exists(this.abs(to)))) throw new HttpError(409, 'A folder with that name already exists there');
    await this.lock('*names', async () => {
      const inside = [...this.rows.values()].filter((r) => r.file.startsWith(from + '/'));
      for (const r of inside) await this.lock(r.id, async () => { const l = this.loaded.get(r.id); if (l?.journal) await this.fold(l); });
      await fs.mkdir(path.dirname(this.abs(to)), { recursive: true });
      await retry(() => fs.rename(this.abs(from), this.abs(to)));
      for (const r of inside) {
        const file = to + r.file.slice(from.length);
        const l = this.loaded.get(r.id);
        if (l) l.file = file;
        this.putRow({ ...r, file });
      }
      this.folderSet = new Set([...this.folderSet].map((f) => (f === from || f.startsWith(from + '/') ? to + f.slice(from.length) : f)));
      this.noteFolder(to);
      this.emit({ t: 'folders', folders: [...this.folderSet].sort() });
      this.emit({ t: 'pages', put: inside.map((r) => this.toRow(this.rows.get(r.id)!)), del: [] });
    });
  }
  /** Pages inside go to the trash. A folder that still holds other files is left in place. */
  async deleteFolder(folder: string): Promise<{ kept: boolean }> {
    folder = safeFolder(folder);
    if (!folder) throw new HttpError(400, 'Choose a folder');
    for (const r of [...this.rows.values()].filter((x) => x.file.startsWith(folder + '/'))) await this.trash(r.id);
    const sub = [...this.folderSet].filter((f) => f === folder || f.startsWith(folder + '/')).sort((a, b) => b.length - a.length);
    let kept = false;
    for (const f of sub) await fs.rmdir(this.abs(f)).then(() => this.folderSet.delete(f), () => { kept = true; });
    this.emit({ t: 'folders', folders: [...this.folderSet].sort() });
    return { kept };
  }

  // -------------------------------------------------------------- search and links

  /** Brings the index up to the last keystroke before it is asked anything. */
  private async freshen() {
    await Promise.all([...this.loaded.values()].filter((l) => l.journal).map((l) => this.lock(l.meta.id, () => this.fold(l)).catch(() => {})));
  }
  async search(q: string, limit = 40): Promise<SearchHit[]> {
    const words = q.toLowerCase().match(/[\p{L}\p{N}_]+/gu);
    if (!words) return [];
    await this.freshen();
    const match = words.map((w) => `"${w}"*`).join(' ');
    const rows = this.db.prepare(`SELECT p.id, f.snip FROM (SELECT rowid AS n, snippet(fts, 1, char(1), char(2), '…', 14) AS snip, bm25(fts, 10.0, 1.0) AS rank FROM fts WHERE fts MATCH ? ORDER BY rank LIMIT ?) f JOIN pages p ON p.n = f.n ORDER BY f.rank`)
      .all(match, limit) as { id: string; snip: string }[];
    return rows.flatMap((r) => {
      const row = this.rows.get(r.id);
      if (!row) return [];
      const p = this.toRow(row);
      return [{ id: p.id, title: p.title, folder: p.folder, updated: p.updated, snippet: r.snip }];
    });
  }
  async backlinks(id: string): Promise<PageRow[]> {
    await this.freshen();
    return (this.db.prepare('SELECT src FROM links WHERE dst = ?').all(id) as { src: string }[])
      .flatMap(({ src }) => { const r = this.rows.get(src); return r && src !== id ? [this.toRow(r)] : []; });
  }

  // -------------------------------------------------------------- versions

  private async newestVersion(id: string): Promise<number> {
    const list = await fs.readdir(this.hidden('history', id)).catch(() => [] as string[]);
    return list.reduce((m, n) => Math.max(m, parseInt(n, 10) || 0), 0);
  }
  private async storeVersion(id: string, data: Uint8Array | string, at: number, name?: string) {
    const dir = this.hidden('history', id);
    await fs.mkdir(dir, { recursive: true });
    const label = name ? `~${Buffer.from(name.slice(0, 60)).toString('base64url')}` : '';
    await atomicWrite(path.join(dir, `${Math.round(at)}${label}.gz`), await zip(data));
    await this.thinHistory(id);
  }
  private async thinHistory(id: string) {
    for (const v of thinned(await this.versions(id))) await fs.rm(path.join(this.hidden('history', id), v.id), { force: true });
  }
  async versions(id: string): Promise<VersionInfo[]> {
    checkId(id);
    const dir = this.hidden('history', id);
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    const out: VersionInfo[] = [];
    for (const n of names) {
      const m = /^(\d+)(?:~([\w-]+))?\.gz$/.exec(n);
      if (!m) continue;
      const s = await fs.stat(path.join(dir, n)).catch(() => null);
      out.push({ id: n, at: +m[1], size: s?.size ?? 0, ...(m[2] ? { name: Buffer.from(m[2], 'base64url').toString() } : {}) });
    }
    return out.sort((a, b) => b.at - a.at);
  }
  saveVersion(id: string, name: string): Promise<void> {
    return this.lock(id, async () => { await this.storeVersion(id, encodePage(await this.load(id)), Date.now(), name.trim() || 'Saved version'); });
  }
  async readVersion(id: string, vid: string): Promise<{ meta: PageMeta; doc: Block[]; canvas: El[] }> {
    checkId(id);
    if (!/^\d+(~[\w-]+)?\.gz$/.test(vid)) throw new HttpError(400, 'Unknown version');
    const buf = await fs.readFile(path.join(this.hidden('history', id), vid)).catch(() => { throw new HttpError(404, 'That version no longer exists'); });
    const p = decodePage((await unzip(buf)).toString('utf8'));
    return { meta: p.meta, doc: p.doc.map((s) => JSON.parse(s)), canvas: [...p.canvas.values()].map((s) => JSON.parse(s)) };
  }
  async restoreVersion(id: string, vid: string): Promise<{ rev: number }> {
    const v = await this.readVersion(id, vid);
    return this.lock(id, async () => {
      const l = await this.load(id);
      await this.storeVersion(id, encodePage(l), Date.now(), 'Before restoring');
      l.doc = v.doc.map((b) => JSON.stringify(b));
      l.canvas = new Map(v.canvas.map((e) => [e.id, JSON.stringify(e)]));
      l.rev++; l.lastPid = ''; l.meta = { ...l.meta, updated: Date.now() };
      l.journal++;
      await this.fold(l);
      this.emit({ t: 'page', id, rev: l.rev, by: 'restore' });
      return { rev: l.rev };
    });
  }

  // -------------------------------------------------------------- assets

  async saveAsset(data: Buffer, ext: string): Promise<string> {
    const name = `${createHash('sha256').update(data).digest('hex').slice(0, 24)}.${ext}`;
    const file = path.join(this.root, '_assets', name);
    if (!(await exists(file))) await atomicWrite(file, data);
    return name;
  }
  assetPath(name: string): string {
    if (!ASSET_NAME.test(name)) throw new HttpError(404, 'Not found');
    return path.join(this.root, '_assets', name);
  }
  filePath(id: string): string { return this.abs(this.row(id).file); }

  /** Writes everything still in memory. Safe to call more than once. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.watcher?.close();
    if (this.scanTimer) clearTimeout(this.scanTimer);
    await this.scanning?.catch(() => {});
    for (const l of [...this.loaded.values()]) await this.lock(l.meta.id, () => this.fold(l)).catch((e) => console.error('Kept in journal:', e?.message));
    this.db.close();
  }
}

function checkId(id: string) { if (!/^[\w-]{1,64}$/.test(id)) throw new HttpError(400, 'Bad id'); }

function openIndex(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = OFF;');
  const v = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (v !== INDEX_VERSION) db.exec('DROP TABLE IF EXISTS pages; DROP TABLE IF EXISTS fts; DROP TABLE IF EXISTS links;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS pages (n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, file TEXT, title TEXT, created REAL, updated REAL, favorite INTEGER, archived INTEGER, size INTEGER, mtime REAL);
    CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(title, body, tokenize = 'unicode61 remove_diacritics 2');
    CREATE TABLE IF NOT EXISTS links (src TEXT, dst TEXT, PRIMARY KEY (src, dst));
    CREATE INDEX IF NOT EXISTS links_dst ON links (dst);
    PRAGMA user_version = ${INDEX_VERSION};`);
  return db;
}
