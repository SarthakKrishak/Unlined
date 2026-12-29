import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Copy, Ellipsis, FileText, Folder, FolderInput, FolderOpen, FolderPlus, Pencil, Plus, Star, Trash, Upload } from 'lucide-react';
import type { PageRow, TrashInfo } from '../../shared/types.ts';
import { deleteFolder, duplicate, fromTemplate, go, importFiles, newFolder, newPage, renameFolder, renamePage, reveal, setMeta, trashPages } from '../lib/actions.ts';
import { api, WEB } from '../lib/api.ts';
import { useLib } from '../lib/library.ts';
import { setPrefs, usePrefs } from '../lib/prefs.ts';
import { TEMPLATES } from '../templates.ts';
import { SafetyNotice } from './Storage.tsx';
import { ago, attempt, Btn, confirmDo, Dialog, Menu, MenuList, toast, type Item } from './kit.tsx';

const ROW = 46;
export function pageItems(p: PageRow, move: () => void): Item[] {
  return [
    { label: 'Rename', icon: Pencil, run: () => void renamePage(p) }, { label: 'Duplicate', icon: Copy, run: () => void duplicate(p.id) }, { label: 'Move to folder', icon: FolderInput, run: move },
    { label: p.favorite ? 'Remove star' : 'Star', icon: Star, run: () => void setMeta(p.id, { favorite: !p.favorite }) }, ...(WEB ? [] : [{ label: 'Show in Explorer', icon: FolderOpen, run: () => void reveal(p.id) }]), { line: true },
    { label: p.archived ? 'Take out of archive' : 'Archive', icon: p.archived ? ArchiveRestore : Archive, run: () => void setMeta(p.id, { archived: !p.archived }) }, { label: 'Move to Trash', icon: Trash, danger: true, run: () => void trashPages([p.id]) },
  ];
}
export function MoveDialog({ ids, close }: { ids: string[]; close(): void }) {
  const folders = useLib((s) => s.folders), [q, setQ] = useState('');
  const list = ['', ...folders].filter((f) => (f || 'top level').toLowerCase().includes(q.toLowerCase()));
  return <Dialog title={ids.length > 1 ? `Move ${ids.length} pages` : 'Move page'} close={close}><input autoFocus className="field" placeholder="Find a folder" aria-label="Find a folder" value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="picklist">{list.map((f) => <button key={f} onClick={async () => { close(); for (const id of ids) await setMeta(id, { folder: f }); toast('Moved'); }}><Folder size={15} />{f || 'Top level'}</button>)}{!list.length && <p>No folder matches.</p>}</div></Dialog>;
}

export const Home = memo(function Home({ route }: { route: string }) {
  const { pages, ready, folders, problems, root } = useLib(), { sort } = usePrefs();
  const [pick, setPick] = useState<Set<string>>(new Set()), [move, setMove] = useState<string[] | null>(null), [ctx, setCtx] = useState<{ p: PageRow; x: number; y: number } | null>(null), [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null), last = useRef<string | null>(null);
  const folder = route.startsWith('#/f/') ? decodeURIComponent(route.slice(4)) : null, trash = route === '#/trash', view = route === '#/starred' ? 'starred' : route === '#/archive' ? 'archive' : folder !== null ? 'folder' : 'all';
  useEffect(() => { setPick(new Set()); }, [route]);
  const list = useMemo(() => {
    const l = [...pages.values()].filter((p) => (view === 'archive' ? p.archived : !p.archived && (view === 'starred' ? p.favorite : view === 'folder' ? p.folder === folder || p.folder.startsWith(`${folder}/`) : true)));
    return l.sort(sort === 'title' ? (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }) : (a, b) => b[sort] - a[sort]);
  }, [pages, view, folder, sort]);
  const title = view === 'starred' ? 'Starred' : view === 'archive' ? 'Archive' : folder !== null ? folder.split('/').pop()! : 'All pages';
  if (trash) return <TrashView />;
  const select = (p: PageRow, e: React.MouseEvent) => {
    const n = new Set(pick);
    if (e.shiftKey && last.current) { const a = list.findIndex((x) => x.id === last.current), b = list.indexOf(p); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (list[i]) n.add(list[i].id); } else if (n.has(p.id)) n.delete(p.id); else n.add(p.id);
    last.current = p.id; setPick(n);
  };
  return (
    <main className={over ? 'home over' : 'home'} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (e.currentTarget === e.target) setOver(false); }} onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); void attempt(() => importFiles([...e.dataTransfer.files], folder ?? '')); }}>
      <header className="home-head">
        <div>{folder?.includes('/') && <p className="crumbs">{folder.split('/').slice(0, -1).map((s, i, a) => <a key={i} href={`#/f/${encodeURIComponent(a.slice(0, i + 1).join('/'))}`}>{s}</a>)}</p>}<h1>{title}</h1></div>
        {folder !== null && <Menu title="Folder options" label={<Ellipsis size={17} />} items={[{ label: 'New folder inside', icon: FolderPlus, run: () => void newFolder(folder) }, { label: 'Rename folder', icon: Pencil, run: () => void renameFolder(folder) }, { label: 'Delete folder', icon: Trash, danger: true, run: () => void deleteFolder(folder) }]} />}
        <span className="grow" />
        <Btn icon={Upload} title={WEB ? 'Import Markdown, Unlined pages or a backup' : 'Import Markdown or Unlined files'} run={() => file.current?.click()}>Import</Btn>
        <NewButton folder={folder ?? ''} />
        <input ref={file} type="file" multiple hidden accept={`.md,.markdown,.txt,.unlined${WEB ? ',.zip' : ''}`} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void attempt(() => importFiles(f, folder ?? '')); }} />
      </header>
      {WEB && <SafetyNotice />}
      {problems.length > 0 && <details className="problems"><summary>{problems.length === 1 ? 'One file' : `${problems.length} files`} in your folder could not be read</summary><ul>{problems.map((p) => <li key={p.file}><code>{p.file}</code> {p.error}</li>)}</ul><p>They were left untouched. A sync tool may still be copying them.</p></details>}
      {pick.size > 0 ? <div className="listbar"><strong>{pick.size} selected</strong><button className="plain" onClick={() => setMove([...pick])}>Move</button><button className="plain" onClick={async () => { for (const id of pick) await setMeta(id, { archived: view !== 'archive' }); setPick(new Set()); }}>{view === 'archive' ? 'Take out of archive' : 'Archive'}</button><button className="plain danger" onClick={() => { void trashPages([...pick]); setPick(new Set()); }}>Move to Trash</button><span className="grow" /><button className="plain" onClick={() => setPick(new Set())}>Clear</button></div>
        : list.length > 0 && <div className="listbar cols"><button aria-pressed={sort === 'title'} onClick={() => setPrefs({ sort: 'title' })}>Name</button><span>Folder</span><button aria-pressed={sort === 'updated'} onClick={() => setPrefs({ sort: 'updated' })}>Edited</button><button aria-pressed={sort === 'created'} onClick={() => setPrefs({ sort: 'created' })}>Created</button><span /></div>}
      {!list.length && ready ? <div className="blank">
        {view === 'all' ? <><h2>Your pages will live here</h2>{WEB ? <p>A document and a canvas on every page, as many as you like. They are stored in this browser and never sent anywhere.</p> : <p>Each one is a file in <button className="linkish" onClick={() => void reveal()}>{root}</button>. Make as many as you like.</p>}<div className="cards">{TEMPLATES.map((t) => <button key={t.id} onClick={() => void fromTemplate(t)}><strong>{t.name}</strong><span>{t.about}</span></button>)}</div></>
          : <p>{view === 'starred' ? 'Star a page to keep it close at hand.' : view === 'archive' ? 'Pages you archive leave the main list and wait here.' : 'This folder is empty.'}</p>}
      </div> : <Rows list={list} render={(p) => (
        <div key={p.id} className="prow" data-picked={pick.has(p.id) || undefined} draggable onDragStart={(e) => { e.dataTransfer.setData('application/x-unlined-pages', JSON.stringify(pick.has(p.id) ? [...pick] : [p.id])); e.dataTransfer.effectAllowed = 'move'; }} onContextMenu={(e) => { e.preventDefault(); setCtx({ p, x: e.clientX, y: e.clientY }); }}>
          <span className="pname"><input type="checkbox" checked={pick.has(p.id)} aria-label={`Select ${p.title}`} onClick={(e) => select(p, e)} onChange={() => {}} /><FileText size={16} /><a href={`#/p/${p.id}`} onClick={(e) => { if (e.ctrlKey || e.metaKey) return; if (e.shiftKey) { e.preventDefault(); select(p, e); } }}>{p.title}</a>{p.favorite && <Star size={13} className="star" />}</span>
          <span className="pfolder">{p.folder && p.folder !== folder ? <a href={`#/f/${encodeURIComponent(p.folder)}`}>{p.folder}</a> : ''}</span><time title={new Date(p.updated).toLocaleString()}>{ago(p.updated)}</time><time title={new Date(p.created).toLocaleString()}>{ago(p.created)}</time>
          <Menu title={`Options for ${p.title}`} label={<Ellipsis size={16} />} items={() => pageItems(p, () => setMove([p.id]))} />
        </div>)} />}
      {ctx && <MenuList at={ctx} close={() => setCtx(null)} items={pageItems(ctx.p, () => setMove([ctx.p.id]))} />}
      {move && <MoveDialog ids={move} close={() => { setMove(null); setPick(new Set()); }} />}
      {folders.length === 0 && list.length > 3 && view === 'all' && <p className="tip">Tip: make a folder in the sidebar, then drag pages onto it.</p>}
    </main>
  );
});
export function NewButton({ folder }: { folder: string }) {
  return <span className="split"><button className="main" onClick={() => void newPage({ folder })}><Plus size={16} />New page</button><Menu title="Start from a template" className="main" label="▾" items={TEMPLATES.slice(1).map((t) => ({ label: t.name, run: () => void fromTemplate(t, folder) }))} /></span>;
}
/** Only the rows in view exist, so ten thousand pages scroll like ten. */
function Rows({ list, render }: { list: PageRow[]; render(p: PageRow): React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [r, setR] = useState({ a: 0, b: 40 });
  useEffect(() => { const s = ref.current!, f = () => { const a = Math.max(0, Math.floor(s.scrollTop / ROW) - 8), b = Math.ceil((s.scrollTop + s.clientHeight) / ROW) + 8; setR((o) => (o.a === a && o.b === b ? o : { a, b })); }; f(); s.addEventListener('scroll', f, { passive: true }); const ro = new ResizeObserver(f); ro.observe(s); return () => { s.removeEventListener('scroll', f); ro.disconnect(); }; }, []);
  return <div className="rows" ref={ref}><div style={{ height: list.length * ROW, position: 'relative' }}><div style={{ transform: `translateY(${r.a * ROW}px)` }}>{list.slice(r.a, r.b).map(render)}</div></div></div>;
}
function TrashView() {
  const [list, setList] = useState<TrashInfo[] | null>(null), pages = useLib((s) => s.pages);
  const load = () => void attempt(async () => setList(await api('GET', '/trash')));
  useEffect(load, [pages]);
  const purge = async (ids: string[], what: string) => { if (await confirmDo(`Permanently delete ${what}?`, WEB ? 'This removes them and their version history for good. It cannot be undone.' : 'This removes the files and their version history from your disk. It cannot be undone.', 'Delete permanently')) { await attempt(() => api('POST', '/trash/purge', { ids })); load(); } };
  return <main className="home"><header className="home-head"><h1>Trash</h1><span className="grow" />{!!list?.length && <button className="plain danger" onClick={() => void purge(list.map((t) => t.id), list.length === 1 ? 'this page' : `all ${list.length} pages`)}>Empty trash</button>}</header>
    {list && !list.length && <div className="blank"><p>Nothing here. Deleted pages stay until you remove them yourself.</p></div>}
    <div className="rows">{list?.map((t) => <div className="prow trash" key={t.id}><span className="pname"><FileText size={16} /><span>{t.title}</span></span><span className="pfolder">{t.folder}</span><time>{ago(t.deletedAt)}</time><button className="plain" onClick={() => void attempt(async () => { const p = await api('POST', `/trash/${t.id}/restore`); toast('Page restored', 'ok', { label: 'Open', run: () => go(`#/p/${p.id}`) }); load(); })}>Restore</button><button className="plain danger" onClick={() => void purge([t.id], `“${t.title}”`)}>Delete</button></div>)}</div></main>;
}
