import type { Editor } from '@tiptap/core';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRightLeft, Columns2, Download, Ellipsis, FileText, History as HistoryIcon, Keyboard, PanelLeft, Play, Shapes, Star, Trash } from 'lucide-react';
import type { PageRow } from '../shared/types.ts';
import { CanvasPane } from './canvas/CanvasPane.tsx';
import type { Theme } from './canvas/colors.ts';
import { Engine } from './canvas/engine.ts';
import { modelOf, onLaidOut } from './diagram/store.ts';
import { DocPane, scrollToHeading } from './doc/DocPane.tsx';
import { duplicate, go, reveal, setMeta, trashPages } from './lib/actions.ts';
import { addressOf, api, WEB } from './lib/api.ts';
import { useLib, whenOnline } from './lib/library.ts';
import { closePage, keepPlace, openPage, placeOf } from './lib/pages.ts';
import { setPrefs, toggleSidebar, usePrefs, useSidebar, type Mode } from './lib/prefs.ts';
import type { Session } from './lib/session.ts';
import { ExportDialog } from './ui/Dialogs.tsx';
import { MoveDialog } from './ui/Home.tsx';
import { askText, attempt, Btn, Menu, toast } from './ui/kit.tsx';
const HistoryDialog = lazy(() => import('./ui/History.tsx').then((m) => ({ default: m.HistoryDialog })));
const Present = lazy(() => import('./ui/Present.tsx').then((m) => ({ default: m.Present })));

/** What the rest of the app can ask of the open page. */
export interface PageHandle { session: Session; engine: Engine; export(): void; history(): void; present(): void; version(): void }
let current: PageHandle | null = null;
export const currentPage = () => current;
// Lets the tests and anyone curious look at the open page from the console.
(window as any).unlined = { page: currentPage, api };

export function openLink(href: string) {
  if (href.startsWith('/assets/')) void addressOf(href).then((u) => window.open(u, '_blank', 'noopener,noreferrer'));
  else if (/^(https?:|mailto:)/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
  else if (href.startsWith('#/')) go(href);
}

export const PageView = memo(function PageView({ id, at, theme, shortcuts }: { id: string; at: string | null; theme: Theme; shortcuts(): void }) {
  const [s, setS] = useState<{ session: Session; engine: Engine } | null>(null), [error, setError] = useState(''), [tries, setTries] = useState(0), look = usePrefs((p) => p.look);
  // A page that could not be read because the server was away is tried again when it is back.
  useEffect(() => (error ? whenOnline(() => setTries((n) => n + 1)) : undefined), [error]);
  useEffect(() => {
    let live = true, mine: Session | null = null;
    setS(null); setError('');
    openPage(id).then((session) => {
      if (!live) return closePage(session);
      mine = session;
      const engine = new Engine();
      engine.scene = session.scene; engine.model = modelOf; engine.setTheme(theme);
      setS({ session, engine });
    }, (e) => { if (live) setError(e.message); });
    return () => { live = false; if (mine) closePage(mine); };
  }, [id, tries]);
  useEffect(() => { s?.engine.setTheme(theme); }, [theme, look, s]);
  if (error) return <main className="home"><div className="blank"><h2>This page could not be opened</h2><p>{error}</p><button className="plain" onClick={() => go('#/')}>Back to all pages</button></div></main>;
  if (!s) return <main className="page loading" aria-busy="true" />;
  return <Open key={id} {...s} at={at} shortcuts={shortcuts} theme={theme} />;
});

function Open({ session, engine, at, shortcuts, theme }: { session: Session; engine: Engine; at: string | null; shortcuts(): void; theme: Theme }) {
  const id = session.id, prefs = usePrefs(), side = useSidebar(), row = useLib((x) => x.pages.get(id));
  useSyncExternalStore(session.subscribe, session.version);
  const [codeId, setCodeId] = useState<string | null>(null), [open, setOpen] = useState<'export' | 'history' | 'present' | 'move' | null>(null);
  const mode: Mode = side.over && prefs.mode === 'both' ? 'doc' : prefs.mode, box = useRef<HTMLDivElement>(null), editor = useRef<Editor | null>(null), jumpTo = useRef<string | null>(null);
  // Panes are made the first time they are needed, then only hidden, so switching is instant.
  const [made, setMade] = useState({ doc: mode !== 'canvas', canvas: mode !== 'doc' });
  useEffect(() => setMade((m) => ({ doc: m.doc || mode !== 'canvas', canvas: m.canvas || mode !== 'doc' })), [mode]);
  if (row && (row.title !== session.meta.title || row.favorite !== session.meta.favorite || row.folder !== session.folder)) { session.meta = { ...session.meta, title: row.title, favorite: row.favorite, archived: row.archived }; session.folder = row.folder; }
  const title = row?.title ?? session.meta.title;
  useEffect(() => { document.title = `${title} · Unlined`; return () => { document.title = 'Unlined'; }; }, [title]);

  const jump = useCallback((a: string) => {
    if (a.startsWith('h:')) { if (usePrefs.getState().mode === 'canvas') setPrefs({ mode: 'both' }); setTimeout(() => { if (editor.current && !scrollToHeading(editor.current, a.slice(2))) toast('That heading is no longer on the page', 'bad'); }, 30); return; }
    if (!engine.scene.get(a)) return toast('That item is no longer on the canvas', 'bad');
    if (usePrefs.getState().mode === 'doc') { jumpTo.current = a; setPrefs({ mode: 'both' }); setTimeout(() => { if (jumpTo.current === a) { jumpTo.current = null; engine.goTo(a); } }, 60); } else engine.goTo(a);
  }, [engine]);
  const openHref = useCallback((h: string) => { if (h.startsWith('#?at=')) jump(decodeURIComponent(h.slice(5))); else if (h.startsWith(`#/p/${id}?at=`)) jump(decodeURIComponent(h.split('?at=')[1])); else openLink(h); }, [id, jump]);
  const editCode = useCallback((x: string | null) => setCodeId(x), []);
  useEffect(() => { engine.onLink = openHref; }, [engine, openHref]);
  useEffect(() => { if (at) setTimeout(() => jump(at), 80); }, [at]);

  // Canvas: go back to where the reader left off, or show everything.
  useEffect(() => {
    if (!made.canvas) return;
    const p = placeOf(id);
    let auto = false;
    if (p.k) engine.setView({ x: p.x!, y: p.y!, k: p.k }); else if (engine.scene.els.size) { engine.fitAll(0); auto = true; }
    let v = engine.view;
    // A new diagram only knows its size once it is laid out, so frame it again then.
    const off1 = onLaidOut(() => { if (auto && engine.view === v) { engine.fitAll(0); v = engine.view; } });
    const off2 = engine.subscribe(() => { if (engine.view !== v) { v = engine.view; auto = false; keepPlace(id, { x: v.x, y: v.y, k: v.k }); } });
    return () => { off1(); off2(); };
  }, [made.canvas, engine]);
  const gotEditor = useCallback((e: Editor | null) => {
    editor.current = e;
    if (!e) return;
    const sc = e.view.dom.closest('.doc-scroll')!, top = placeOf(id).top;
    if (top && !at) { sc.scrollTop = top; requestAnimationFrame(() => { sc.scrollTop = top; }); }
    sc.addEventListener('scroll', () => keepPlace(id, { top: sc.scrollTop }), { passive: true });
  }, [id]);

  const saveVersion = useCallback(() => void attempt(async () => { await session.flush(); const n = await askText('Name this version', '', 'Save version'); if (n) { await api('POST', `/pages/${id}/versions`, { name: n }); toast('Version saved'); } }), [session]);
  useEffect(() => {
    const h: PageHandle = { session, engine, export: () => setOpen('export'), history: () => setOpen('history'), present: () => setOpen('present'), version: saveVersion };
    current = h;
    return () => { if (current === h) current = null; };
  }, [session, engine]);

  const drag = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect(), t = e.currentTarget as HTMLElement;
    let v = prefs.split;
    t.setPointerCapture(e.pointerId);
    t.onpointermove = (m) => { v = Math.max(0.2, Math.min(0.8, (m.clientX - r.left) / r.width)); box.current!.style.setProperty('--split', `${v * 100}%`); };
    t.onpointerup = () => { t.onpointermove = t.onpointerup = null; setPrefs({ split: v }); };
  };
  const head = useMemo(() => <DocTitle id={id} fallback={session.meta.title} onDone={() => { const e = editor.current; if (!e) return; e.view.focus(); e.commands.focus('start'); /* the first line alone would wait a frame, and the next key must not land in the title */ }} />, [id]);
  const st = session.state;
  const modes: [Mode, any, string][] = [['doc', FileText, 'Document (Alt+1)'], ['both', Columns2, 'Both (Alt+2)'], ['canvas', Shapes, 'Canvas (Alt+3)']];
  return (
    <main className="page">
      <header className="top">
        {!side.open && <Btn icon={PanelLeft} title="Show sidebar (Ctrl+\)" run={toggleSidebar} />}
        <nav className="crumbs" aria-label="Location">{(row?.folder ?? session.folder).split('/').filter(Boolean).map((f, i, a) => <a key={i} href={`#/f/${encodeURIComponent(a.slice(0, i + 1).join('/'))}`}>{f}</a>)}<TopTitle key={title} id={id} title={title} /></nav>
        <Btn icon={Star} title={row?.favorite ? 'Remove star' : 'Star this page'} on={!!row?.favorite} run={() => void setMeta(id, { favorite: !row?.favorite })} />
        <span className="state" data-state={st} role="status" title={st === 'offline' ? (WEB ? 'The last edits are not stored yet. Keep this tab open; it keeps trying.' : 'Your edits are safe in this browser and will be saved as soon as Unlined is running again.') : WEB ? 'Every edit is stored in this browser as you work.' : 'Every edit is written to your disk as you work.'}>{st === 'offline' ? 'Waiting to save' : st === 'saved' ? 'Saved' : 'Saving…'}</span>
        <span className="grow" />
        <div className="modes" role="group" aria-label="View">{modes.filter(([m]) => m !== 'both' || !side.over).map(([m, I, t]) => <Btn key={m} icon={I} title={t} on={mode === m} run={() => setPrefs({ mode: m })} />)}</div>
        <Btn icon={Play} className="roomy" title="Present" run={() => setOpen('present')} />
        <Btn icon={HistoryIcon} className="roomy" title="Version history" run={() => setOpen('history')} />
        <Btn icon={Download} className="roomy" title="Export (Ctrl+Shift+E)" run={() => setOpen('export')} />
        <Menu title="More" label={<Ellipsis size={17} />} items={() => [
          ...(side.over ? [{ label: 'Present', icon: Play, run: () => setOpen('present') }, { label: 'Version history', icon: HistoryIcon, run: () => setOpen('history') }, { label: 'Export', icon: Download, run: () => setOpen('export') }, { line: true }] : []),
          { label: 'Save a named version', icon: HistoryIcon, keys: 'Ctrl S', run: saveVersion }, { label: 'Duplicate page', run: () => void session.flush().then(() => duplicate(id)) }, { label: 'Move to folder', icon: ArrowRightLeft, run: () => setOpen('move') },
          { label: 'Copy link to page', run: () => void navigator.clipboard.writeText(`${location.origin}/#/p/${id}`).then(() => toast(WEB ? 'Link copied. It opens this page in this browser only.' : 'Link copied')) }, ...(WEB ? [] : [{ label: 'Show file in Explorer', run: () => void reveal(id) }]), { label: 'Keyboard shortcuts', icon: Keyboard, keys: '?', run: shortcuts }, { line: true },
          { label: 'Move to Trash', icon: Trash, danger: true, run: () => void session.flush().then(() => { go('#/'); return trashPages([id]); }) },
        ]} />
      </header>
      {session.notice && <div className="notice" role="alert"><span>{session.notice}</span><button className="plain" onClick={() => session.say(null)}>Dismiss</button></div>}
      <div ref={box} className="panes" data-mode={mode} style={{ '--split': `${prefs.split * 100}%` } as React.CSSProperties}>
        {made.doc && <div className="pane left">{<DocPane head={head} session={session} engine={engine} openHref={openHref} showOnCanvas={jump} onEditor={gotEditor} />}</div>}
        <div className="splitter" role="separator" aria-orientation="vertical" aria-label="Resize panes" onPointerDown={drag} onDoubleClick={() => setPrefs({ split: 0.42 })} />
        {made.canvas && <div className="pane right"><CanvasPane session={session} engine={engine} codeId={codeId} setCodeId={editCode} /></div>}
      </div>
      {open === 'export' && <ExportDialog session={session} engine={engine} close={() => setOpen(null)} />}
      {open === 'move' && <MoveDialog ids={[id]} close={() => setOpen(null)} />}
      <Suspense>{open === 'history' && <HistoryDialog session={session} theme={theme} close={() => setOpen(null)} />}{open === 'present' && <Present scene={session.scene} theme={theme} title={title} close={() => setOpen(null)} />}</Suspense>
    </main>
  );
}

const rename = (id: string, from: string, v: string) => { const t = v.replace(/\s+/g, ' ').trim(); if (t && t !== from) return setMeta(id, { title: t }) as Promise<PageRow | undefined>; };
function TopTitle({ id, title }: { id: string; title: string }) {
  const [v, setV] = useState(title);
  return <input className="toptitle" aria-label="Page title" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (!v.trim()) setV(title); void rename(id, title, v); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(title); requestAnimationFrame(() => (e.target as HTMLElement).blur()); } }} />;
}
/** The large title over the document. Renames the file a moment after typing stops. */
function DocTitle({ id, fallback, onDone }: { id: string; fallback: string; onDone(): void }) {
  const title = useLib((s) => s.pages.get(id)?.title) ?? fallback;
  const [v, setV] = useState(title === 'Untitled' ? '' : title), busy = useRef(false), t = useRef(0), last = useRef({ v, title });
  last.current = { v, title };
  useEffect(() => { if (!busy.current) setV(title === 'Untitled' ? '' : title); }, [title]);
  const save = () => { clearTimeout(t.current); t.current = 0; return rename(id, last.current.title, last.current.v); };
  useEffect(() => () => { if (t.current) void save(); }, []);
  return <textarea className="doctitle" rows={1} value={v} autoFocus={title === 'Untitled'} placeholder="Untitled" aria-label="Page title" spellCheck={false} onFocus={() => { busy.current = true; }}
    onChange={(e) => { const x = e.target.value.replace(/\n/g, ' '); setV(x); last.current.v = x; clearTimeout(t.current); t.current = window.setTimeout(() => void save(), 900); }} onBlur={() => { busy.current = false; void save(); }}
    onKeyDown={(e) => { if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionEnd === v.length)) { e.preventDefault(); onDone(); } }} />;
}
