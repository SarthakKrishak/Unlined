// The list of pages and folders, kept live by events from the page store.
import { create } from 'zustand';
import type { LiveEvent, PageRow } from '../../shared/types.ts';
import { listen } from '../web/client.ts';
import { api, CLIENT, WEB } from './api.ts';

interface Lib {
  /** While a large folder is read for the first time, or if it cannot be opened. */
  wait: { done: number; total: number; error: string } | null;
  ready: boolean; online: boolean; root: string;
  pages: Map<string, PageRow>; folders: string[]; problems: { file: string; error: string }[];
}
export const useLib = create<Lib>(() => ({ wait: null, ready: false, online: true, root: '', pages: new Map(), folders: [], problems: [] }));
const pageSubs = new Set<(id: string, rev: number, by: string) => void>();
export function onPageEvent(fn: (id: string, rev: number, by: string) => void) { pageSubs.add(fn); return () => { pageSubs.delete(fn); }; }

export async function refreshLibrary() {
  // The answer waits until the folder is open. Say why if that takes more than a moment.
  const slow = WEB ? undefined : setInterval(() => void fetch('/api/ping').then((r) => r.json()).then((p) => { if (!p.ready && !useLib.getState().ready) useLib.setState({ wait: p }); }).catch(() => {}), 500);
  let j;
  try { j = await api('GET', '/library'); } catch (e: any) { if (e.status === 503) useLib.setState({ wait: { done: 0, total: 0, error: e.message } }); throw e; } finally { clearInterval(slow); }
  useLib.setState({ wait: null, ready: true, root: j.root, folders: j.folders, problems: j.problems, pages: new Map(j.pages.map((p: PageRow) => [p.id, p])) });
}
export function putPage(p: PageRow) { useLib.setState((s) => ({ pages: new Map(s.pages).set(p.id, p) })); }

/** Goes up when pages can hold something older versions of the app do not know. */
const FORMAT = 3;
/** Tabs that still run an older version reload before such a page reaches them, so they cannot save over it. */
let asked = false;
export function needNewest() {
  if (!WEB || asked) return;
  asked = true;
  try { if (Number(localStorage.getItem('unlined-format')) >= FORMAT) return; localStorage.setItem('unlined-format', String(FORMAT)); } catch { /* then they are told each time */ }
  const c = new BroadcastChannel('unlined-pages');
  c.postMessage({ t: 'reset', format: FORMAT } satisfies LiveEvent);
  c.close();
}

let started = false;
export function startLibrary() {
  if (started) return;
  started = true;
  if (WEB) return listen({ live, ready: () => { void refreshLibrary().catch(() => {}); for (const f of onlineSubs) f(); }, broken: (error) => useLib.setState({ wait: { done: 0, total: 0, error } }) });
  const es = new EventSource('/api/events');
  es.onopen = () => { useLib.setState({ online: true }); void refreshLibrary().catch(() => {}); for (const f of onlineSubs) f(); };
  es.onerror = () => { useLib.setState({ online: false }); if (es.readyState === EventSource.CLOSED) { started = false; setTimeout(startLibrary, 1500); } };
  es.onmessage = (m) => live(JSON.parse(m.data) as LiveEvent);
}
function live(e: LiveEvent) {
  if (e.t === 'pages') useLib.setState((s) => { const pages = new Map(s.pages); for (const id of e.del) pages.delete(id); for (const p of e.put) pages.set(p.id, p); return { pages }; });
  else if (e.t === 'folders') useLib.setState({ folders: e.folders });
  else if (e.t === 'reset') { if (!e.format) location.replace('/'); else if (e.format > FORMAT) location.reload(); }
  else if (e.by !== CLIENT) for (const f of pageSubs) f(e.id, e.rev, e.by);
}
/** Resolves once the list of pages is known, or after a few seconds if something is in the way. */
export const whenListed = () => new Promise<void>((ok) => { if (useLib.getState().ready) return ok(); const off = useLib.subscribe((s) => { if (s.ready) done(); }), t = setTimeout(() => done(), 8000), done = () => { off(); clearTimeout(t); ok(); }; });
const onlineSubs = new Set<() => void>();
export function whenOnline(fn: () => void) { onlineSubs.add(fn); return () => { onlineSubs.delete(fn); }; }
