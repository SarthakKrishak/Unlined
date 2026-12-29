import { memo, useMemo, useState } from 'react';
import { Archive, ChevronRight, Files, Folder, FolderPlus, PanelLeft, Search, Settings, Star, Trash } from 'lucide-react';
import { deleteFolder, moveFolder, newFolder, newPage, renameFolder, setMeta } from '../lib/actions.ts';
import { WEB } from '../lib/api.ts';
import { useLib } from '../lib/library.ts';
import { setPrefs, toggleSidebar, usePrefs } from '../lib/prefs.ts';
import { Btn, keys, MenuList, toast } from './kit.tsx';
import { StorageLine } from './Storage.tsx';

export function Mark({ size = 22 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden><path d="M5 2h9l6 6v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="var(--accent)" /><path d="M14 2l6 6h-4a2 2 0 0 1-2-2Z" fill="var(--accent-2)" /><path d="M7 17c2.5-7 4.200-7 4.700-3.600.4 2.800 1.900 2.600 4.800-1.400" fill="none" stroke="var(--paper)" strokeWidth="1.900" strokeLinecap="round" /></svg>;
}
export const Sidebar = memo(function Sidebar({ route, search, settings }: { route: string; search(): void; settings(): void }) {
  const { pages, folders, online } = useLib(), list = usePrefs((s) => s.open), open = useMemo(() => new Set(list), [list]);
  const [ctx, setCtx] = useState<{ f: string; x: number; y: number } | null>(null), [over, setOver] = useState<string | null>(null);
  const count = useMemo(() => { const m = new Map<string, number>(); for (const p of pages.values()) if (!p.archived) for (let f = p.folder; f; f = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '') m.set(f, (m.get(f) ?? 0) + 1); return m; }, [pages]);
  const cur = route.startsWith('#/f/') ? decodeURIComponent(route.slice(4)) : '';
  const parents = useMemo(() => new Set(folders.filter((f) => f.includes('/')).map((f) => f.slice(0, f.lastIndexOf('/')))), [folders]);
  const toggle = (f: string) => { const n = new Set(open); if (n.has(f)) n.delete(f); else n.add(f); setPrefs({ open: [...n] }); };
  const shown = folders.filter((f) => { const s = f.split('/'); for (let i = 1; i < s.length; i++) if (!open.has(s.slice(0, i).join('/'))) return false; return true; });
  const drop = (to: string) => ({
    onDragOver: (e: React.DragEvent) => { if ([...e.dataTransfer.types].some((t) => t.startsWith('application/x-unlined-'))) { e.preventDefault(); setOver(to); } }, onDragLeave: () => setOver(null),
    onDrop: async (e: React.DragEvent) => { e.preventDefault(); setOver(null); const p = e.dataTransfer.getData('application/x-unlined-pages'), f = e.dataTransfer.getData('application/x-unlined-folder'); if (p) { const ids = JSON.parse(p) as string[]; for (const id of ids) await setMeta(id, { folder: to }); toast(to ? `Moved to ${to.split('/').pop()}` : 'Moved to the top level'); } else if (f && f !== to) await moveFolder(f, `${to ? `${to}/` : ''}${f.split('/').pop()}`); },
  });
  const nav = (h: string, I: any, label: string, extra = {}) => <a href={h} aria-current={route === h || (h === '#/' && !route) ? 'page' : undefined} {...extra}><I size={16} />{label}</a>;
  return (
    <aside className="side" aria-label="Library">
      <div className="brand"><Mark /><strong>Unlined</strong><span className="grow" /><Btn icon={PanelLeft} title="Hide sidebar (Ctrl+\)" run={toggleSidebar} /></div>
      <button className="searchbtn" onClick={search}><Search size={15} />Search<kbd>{keys('Ctrl K')}</kbd></button>
      <nav>{nav('#/', Files, 'All pages', { 'data-over': over === '' || undefined, ...drop('') })}{nav('#/starred', Star, 'Starred')}{nav('#/archive', Archive, 'Archive')}{nav('#/trash', Trash, 'Trash')}</nav>
      <h3>Folders<Btn icon={FolderPlus} title="New folder" run={() => void newFolder()} /></h3>
      <div className="tree">
        {shown.map((f) => { const d = f.split('/').length - 1; return <div key={f} className="fold" data-over={over === f || undefined} style={{ paddingLeft: 4 + d * 14 }} {...drop(f)} onContextMenu={(e) => { e.preventDefault(); setCtx({ f, x: e.clientX, y: e.clientY }); }}>
          {parents.has(f) ? <button className="twist" aria-label={open.has(f) ? 'Collapse' : 'Expand'} aria-expanded={open.has(f)} onClick={() => toggle(f)}><ChevronRight size={14} /></button> : <span className="twist" />}
          <a href={`#/f/${encodeURIComponent(f)}`} aria-current={cur === f ? 'page' : undefined} draggable onDragStart={(e) => e.dataTransfer.setData('application/x-unlined-folder', f)}><Folder size={15} /><span>{f.split('/').pop()}</span><small>{count.get(f) ?? ''}</small></a></div>; })}
        {!folders.length && <p>{WEB ? 'Make folders to keep pages in order.' : 'Folders here are real folders on your disk.'}</p>}
      </div>
      <footer>{WEB ? <StorageLine settings={settings} /> : <span className={online ? 'net' : 'net off'}>{online ? 'Stored on this computer' : 'Reconnecting…'}</span>}<Btn icon={Settings} title="Settings" run={settings} /></footer>
      {ctx && <MenuList at={ctx} close={() => setCtx(null)} items={[{ label: 'New page here', run: () => void newPage({ folder: ctx.f }) }, { label: 'New folder inside', run: () => { if (!open.has(ctx.f)) toggle(ctx.f); void newFolder(ctx.f); } }, { label: 'Rename', run: () => void renameFolder(ctx.f) }, { line: true }, { label: 'Delete', danger: true, run: () => void deleteFolder(ctx.f) }]} />}
    </aside>
  );
});
