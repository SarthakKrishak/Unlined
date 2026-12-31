// One open page. Works out what changed, saves it, and never lets go of an edit until the page store has
// confirmed that it is on disk. Edits on their way are also kept as a draft in case either side dies.
import type { Node as PMNode } from '@tiptap/pm/model';
import { diffList, isEmptyPatch, uid } from '../../shared/content.ts';
import type { Block, El, PageData, PageMeta, PageRow, Patch } from '../../shared/types.ts';
import { Scene } from '../canvas/scene.ts';
import { api, ApiError } from './api.ts';
import { holdPage, recoverDraft, type Draft } from './drafts.ts';
import { idb } from './idb.ts';
import { onPageEvent, whenOnline } from './library.ts';

export type SaveState = 'saved' | 'saving' | 'waiting' | 'offline';
/** What the store holds: its revision, its document and the editor's view of it, and its canvas. */
interface Known { rev: number; ack: readonly PMNode[] | null; seen: readonly PMNode[] | null; els: Map<string, El> }

export class Session {
  id: string; meta: PageMeta; folder: string; rev: number;
  scene = new Scene();
  initial: Block[];
  /** Set by the document editor. Until then the document is whatever was loaded. */
  doc: (() => PMNode) | null = null;
  replaceDoc: ((blocks: Block[]) => void) | null = null;
  state: SaveState = 'saved';
  notice: string | null = null;

  /** The document as the server has it, and the editor's document at that moment. They differ when the
   *  editor pads what it loads (an empty page becomes one blank line), which must not count as an edit. */
  private ackDoc: readonly PMNode[] | null = null; private seenDoc: readonly PMNode[] | null = null;
  private ackEls: Map<string, El>;
  private timer = 0; private firstEdit = 0; private sending: Promise<void> | null = null; private going: { patch: Patch; doc: readonly PMNode[] | null; els: Map<string, El> } | null = null; private leaving = false;
  /** A save that got no answer. It may have been stored all the same, so it is sent again as it was: the store knows it by its id. */
  private unsure: Session['going'] = null; private retry = 500; private retryTimer = 0;
  private pulling = false; private closed = false;
  private subs = new Set<() => void>(); private ver = 0;
  private off: (() => void)[] = [];

  private constructor(d: PageData) {
    this.id = d.meta.id; this.meta = d.meta; this.folder = d.folder; this.rev = d.rev; this.initial = d.doc;
    this.scene.load(d.canvas);
    this.ackEls = new Map(this.scene.els);
    this.off.push(this.scene.subscribe(() => this.touch()), onPageEvent((id, rev) => { if (id === this.id && rev > this.rev) void this.pull(); }), whenOnline(() => { this.retry = 500; if (this.pending()) void this.flush(); else void this.pull(true); }));
    const leave = (e: Event) => { this.leaving = e.type === 'pagehide' || document.visibilityState === 'hidden'; if (this.leaving) void this.flush(true); };
    const unload = (e: BeforeUnloadEvent) => { if (this.pending()) { void this.flush(true); if (this.state === 'offline') e.preventDefault(); } };
    document.addEventListener('visibilitychange', leave); window.addEventListener('pagehide', leave); window.addEventListener('beforeunload', unload);
    this.off.push(holdPage(this.id), () => { document.removeEventListener('visibilitychange', leave); window.removeEventListener('pagehide', leave); window.removeEventListener('beforeunload', unload); });
  }

  static async open(id: string): Promise<Session> {
    const note = await recoverDraft(id);
    const s = new Session(await api<PageData>('GET', `/pages/${id}`));
    s.notice = note;
    return s;
  }
  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  version = () => this.ver;
  private notify() { this.ver++; for (const s of this.subs) s(); }
  private setState(s: SaveState) { if (s !== this.state) { this.state = s; this.notify(); } }
  say(m: string | null) { this.notice = m; this.notify(); }

  /** The editor calls this once it holds the document. */
  attach(doc: () => PMNode, replace: (b: Block[]) => void) { this.doc = doc; this.replaceDoc = replace; this.settle(this.initial.length); }
  /** The editor is going away. Its last document stays, so edits made just before still get saved. */
  detach() { if (!this.doc) return; const last = this.doc(); this.doc = () => last; this.replaceDoc = null; }
  private settle(serverBlocks: number) { const c = this.doc!().content.content; this.seenDoc = c; this.ackDoc = c.length > serverBlocks ? c.slice(0, serverBlocks) : c; }
  blocks(): Block[] { return this.doc ? (this.doc().toJSON().content ?? []) : this.initial; }

  /** Something changed. Saves shortly after typing pauses, and regularly while it continues. */
  touch() {
    if (this.closed || this.pulling) return;
    const t = performance.now();
    if (!this.firstEdit) this.firstEdit = t;
    this.setState(this.state === 'offline' ? 'offline' : 'waiting');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), Math.max(0, Math.min(350, this.firstEdit + 1500 - t)));
  }

  private known(): Known { return { rev: this.rev, ack: this.ackDoc, seen: this.seenDoc, els: this.ackEls }; }
  /** What the store will hold once this save has arrived. */
  private after(d: NonNullable<Session['going']>, rev: number): Known {
    const whole = !!d.doc && (!!d.patch.doc || d.doc === this.ackDoc);
    return { rev, ack: whole ? d.doc : this.ackDoc, seen: whole ? d.doc : this.seenDoc, els: d.els };
  }
  private diff(k = this.known()): NonNullable<Session['going']> {
    const patch: Patch = { pid: uid(), base: k.rev };
    const doc = this.doc ? this.doc().content.content : null;
    if (doc && k.ack && doc !== k.seen) { const h = diffList(k.ack, doc, (n) => n.toJSON() as Block); if (h.length && (h[0].del || h[0].ins.length)) patch.doc = h; }
    const els = this.scene.els, put: El[] = [], del: string[] = [];
    for (const [id, e] of els) if (k.els.get(id) !== e) put.push(e);
    for (const id of k.els.keys()) if (!els.has(id)) del.push(id);
    if (put.length) patch.put = put;
    if (del.length) patch.del = del;
    return { patch, doc, els: new Map(els) };
  }
  pending(): boolean {
    if (this.sending) return true;
    if (this.doc && this.ackDoc && this.doc().content.content !== this.seenDoc) { const a = this.doc().content.content, b = this.ackDoc; if (a.length !== b.length || a.some((n, i) => n !== b[i])) return true; }
    if (this.scene.els.size !== this.ackEls.size) return true;
    for (const [id, e] of this.scene.els) if (this.ackEls.get(id) !== e) return true;
    return false;
  }

  async flush(leaving = false): Promise<void> {
    clearTimeout(this.timer); clearTimeout(this.retryTimer);
    if (this.sending) {
      if (leaving && this.going) {
        // The window may be gone before the running save is answered, so what came after it is kept too.
        const next = this.diff(this.after(this.going, this.rev + 1)).patch;
        if (!isEmptyPatch(next)) void this.keep({ patch: this.going.patch, next });
      }
      await this.sending.catch(() => {}); if (this.pending() && !this.closed) return this.flush(leaving);
      return;
    }
    const again = this.unsure, d = again ?? this.diff();
    this.firstEdit = 0;
    if (isEmptyPatch(d.patch)) { this.setState('saved'); return; }
    this.setState(this.state === 'offline' ? 'offline' : 'saving');
    this.going = d;
    this.sending = this.send(d, leaving).finally(() => { this.sending = null; this.going = null; });
    await this.sending;
    if (again && !this.unsure && this.state === 'saved' && this.pending()) return this.flush(leaving);
    if (!this.closed && this.state === 'saved' && this.pending()) this.touch();
  }
  private keep(d: Pick<Draft, 'patch' | 'next'>) { return idb.set('drafts', this.id, { ...d, title: this.meta.title, at: Date.now() } satisfies Draft).catch(() => {}); }
  private async send(d: ReturnType<Session['diff']>, leaving: boolean) {
    // Keep a draft first. It is dropped once the page store says the edit is on disk.
    const again = d === this.unsure, next = again ? this.diff(this.after(d, this.rev + 1)).patch : null;
    const kept = this.keep({ patch: d.patch, ...(next && !isEmptyPatch(next) ? { next } : {}) });
    if (!leaving) await kept;
    try {
      const small = leaving && JSON.stringify(d.patch).length < 60_000; // browsers cap what may outlive a tab
      const r = await api<{ rev: number; updated: number }>('POST', `/pages/${this.id}/patch`, d.patch, { keepalive: small });
      this.unsure = null;
      const k = this.after(d, r.rev);
      this.rev = k.rev; this.ackEls = k.els; this.ackDoc = k.ack; this.seenDoc = k.seen;
      this.meta = { ...this.meta, updated: r.updated };
      this.retry = 500;
      await kept;
      const rest = this.leaving || again ? this.diff().patch : null;
      await (rest && !isEmptyPatch(rest) ? this.keep({ patch: rest }) : idb.del('drafts', this.id).catch(() => {}));
      this.state = 'saved'; this.notify();
    } catch (e) {
      let err = e as ApiError;
      this.unsure = err.status === 0 ? d : null;
      if (err.status === 409) try { return await this.conflict(); } catch (x) { err = x as ApiError; }
      if (err.status === 404) { this.say('This page was deleted or moved out of the folder. Your latest text is still open here; copy it somewhere safe.'); this.setState('offline'); return; }
      this.setState('offline');
      if (err.status > 0) this.say(`Not saved yet: ${err.message}. Trying again.`);
      this.retryTimer = window.setTimeout(() => { if (!this.closed) void this.flush(); }, this.retry);
      this.retry = Math.min(this.retry * 1.7, 8000);
    }
  }
  /** The copy made for a conflict that is not settled yet, and what it holds. Trying again goes on with it instead of making another. */
  private copy: { id: string; has: Known } | null = null;
  /** The page also changed somewhere else. Keep both: ours becomes a copy, then the newest loads. */
  private async conflict() {
    const here = (rev = -1): Known => { const doc = this.doc?.().content.content ?? null; return { rev, ack: doc, seen: doc, els: new Map(this.scene.els) }; };
    if (!this.copy) { const has = here(); this.copy = { id: (await api<PageRow>('POST', '/pages', { title: `${this.meta.title} (my edits)`, folder: this.folder, doc: this.blocks(), canvas: [...this.scene.els.values()] })).id, has }; }
    const c = this.copy;
    // Typing goes on meanwhile. The copy gets all of it before the page is replaced.
    await this.load(async () => {
      try {
        for (let d = this.diff(c.has); !isEmptyPatch(d.patch); d = this.diff(c.has)) {
          const now = here();
          if (c.has.rev < 0) d.patch.base = (await api<PageData>('GET', `/pages/${c.id}`)).rev;
          now.rev = (await api<{ rev: number }>('POST', `/pages/${c.id}/patch`, d.patch)).rev; c.has = now;
        }
      } catch (e) {
        if (![404, 409].includes((e as ApiError).status)) throw e;
        this.copy = null; // somebody deleted or changed the copy, so the next try makes its own
        throw new ApiError(500, 'The copy with your edits has to be made again');
      }
      return true;
    });
    this.copy = null;
    await idb.del('drafts', this.id).catch(() => {});
    this.say(`This page was edited in two places at once. Your version was saved next to it as "${this.meta.title} (my edits)".`);
  }
  private async pull(ifNewer = false) {
    if (this.pulling || this.closed || this.sending || this.pending()) return; // our own save will settle it
    // Whoever types while the page is on its way keeps what they typed: saving it then finds the change and sorts it out.
    try { await this.load((d) => !(ifNewer && d.rev === this.rev) && !this.sending && !this.pending()); } catch { /* the next event tries again */ }
  }
  /** Replaces what is open by what is stored, unless `may` says no once it is here. */
  private async load(may?: (d: PageData) => boolean | Promise<boolean>) {
    const d = await api<PageData>('GET', `/pages/${this.id}`);
    if (may && !(await may(d))) return;
    this.pulling = true;
    try {
      // First, because it fails if this version cannot read the page. Then nothing here has changed yet.
      this.replaceDoc?.(d.doc);
      this.unsure = null; this.rev = d.rev; this.meta = d.meta; this.folder = d.folder;
      const next = new Map(d.canvas.map((e) => [e.id, e]));
      const same = (a: El | undefined, b: El) => !!a && JSON.stringify(a) === JSON.stringify(b);
      const c = new Map<string, El | null>();
      for (const [id, e] of next) if (!same(this.scene.get(id), e)) c.set(id, e);
      for (const id of this.scene.els.keys()) if (!next.has(id)) c.set(id, null);
      this.scene.change(c, { history: false, route: false });
      this.ackEls = new Map(this.scene.els);
      if (this.replaceDoc) this.settle(d.doc.length); else this.initial = d.doc;
    } finally { this.pulling = false; }
    this.state = 'saved'; this.notify();
  }
  reload() { return this.load(); }

  async close() {
    await this.flush();
    this.closed = true;
    clearTimeout(this.timer); clearTimeout(this.retryTimer);
    for (const f of this.off) f();
  }
}
