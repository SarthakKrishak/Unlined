import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PanelLeft } from 'lucide-react';
import { LOOKS, type Look, type Theme } from './canvas/colors.ts';
import { fromTemplate, go, newFolder, newPage, reveal } from './lib/actions.ts';
import { WEB } from './lib/api.ts';
import { currentPage } from './lib/current.ts';
import { recoverAll } from './lib/drafts.ts';
import { editorNow, loadEditor, loadRest } from './lib/editor.ts';
import { startOver } from './web/fresh.ts';
import { useLib, whenListed, whenOnline } from './lib/library.ts';
import { decoded, folderIn } from './lib/route.ts';
import { setPrefs, toggleSidebar, usePrefs, useSidebar, useTheme, type Mode } from './lib/prefs.ts';
import { TEMPLATES } from './templates.ts';
import { SettingsDialog, ShortcutsDialog } from './ui/Dialogs.tsx';
import { Guard } from './ui/Guard.tsx';
import { Home } from './ui/Home.tsx';
import { Btn, Overlays, toast } from './ui/kit.tsx';
import { Palette, type Command } from './ui/Palette.tsx';
import { Sidebar } from './ui/Sidebar.tsx';
import { makeBackup, UpdateBar } from './ui/Storage.tsx';
import { beforeUpdate, watchForUpdates } from './web/updates.ts';

/** Resolves when the browser has nothing more pressing to do. */
const idle = () => new Promise<void>((ok) => { if ('requestIdleCallback' in window) requestIdleCallback(() => ok(), { timeout: 1500 }); else setTimeout(ok, 200); });
const onHash = (f: () => void) => { window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); };

export function App() {
  const route = useSyncExternalStore(onHash, () => location.hash || '#/');
  const prefs = usePrefs(), side = useSidebar(), online = useLib((s) => s.online), wait = useLib((s) => s.wait);
  const theme = useTheme(), { look } = prefs;
  const [open, setOpen] = useState<'palette' | 'settings' | 'keys' | null>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme; root.dataset.look = look;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--wash').trim());
  }, [theme, look]);
  const m = /^#\/p\/([^?]+)(?:\?at=(.*))?$/.exec(route);
  const folder = useRef('');
  folder.current = folderIn(route) ?? (m ? (useLib.getState().pages.get(m[1])?.folder ?? '') : '');

  useEffect(() => {
    // Edits that a crash or a closed window left behind are saved as soon as the server answers.
    const run = () => void recoverAll().then((l) => l.forEach((t) => toast(t)));
    run();
    return whenOnline(run);
  }, []);
  useEffect(() => { beforeUpdate(() => !currentPage()?.session.pending(), async () => { await currentPage()?.session.flush(); }); watchForUpdates(whenListed().then(idle).then(loadEditor).then(idle).then(loadRest)); }, []);
  const create = useCallback(() => void newPage({ folder: folder.current }), []);
  const search = useCallback(() => setOpen('palette'), []), settings = useCallback(() => setOpen('settings'), []), keys = useCallback(() => setOpen('keys'), []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key !== '?') return; // plain typing must cost nothing, and the search below reads the whole page
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), page = currentPage(), blocked = !!document.querySelector('dialog[open], .present');
      const hit = () => { e.preventDefault(); e.stopPropagation(); };
      if (blocked) { if (mod && k === 's') hit(); return; }
      if (mod && !e.shiftKey && !e.altKey && k === 'k') { hit(); setOpen('palette'); }
      else if (mod && k === '\\') { hit(); toggleSidebar(); }
      else if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { hit(); create(); }
      else if (mod && !e.altKey && k === 's' && !e.shiftKey) { hit(); page?.version(); }
      else if (mod && e.shiftKey && k === 'e' && page) { hit(); page.export(); }
      else if (e.altKey && !mod && /^Digit[123]$/.test(e.code)) { hit(); setPrefs({ mode: (['doc', 'both', 'canvas'] as Mode[])[+e.code[5] - 1] }); }
      else if (e.key === '?' && !(e.target as HTMLElement).closest('input, textarea, select, [contenteditable=true]')) { hit(); setOpen('keys'); }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);
  const commands = useMemo<Command[]>(() => {
    const p = currentPage();
    return open !== 'palette' ? [] : [
      { label: 'New page', keys: 'Ctrl Alt N', run: create },
      ...(p ? [{ label: 'Export this page', keys: 'Ctrl Shift E', run: p.export }, { label: 'Version history', run: p.history }, { label: 'Save a named version', keys: 'Ctrl S', run: p.version }, { label: 'Present', run: p.present }, { label: 'Show document only', keys: 'Alt 1', run: () => setPrefs({ mode: 'doc' }) }, { label: 'Show document and canvas', keys: 'Alt 2', run: () => setPrefs({ mode: 'both' }) }, { label: 'Show canvas only', keys: 'Alt 3', run: () => setPrefs({ mode: 'canvas' }) }] : []),
      ...TEMPLATES.slice(1).map((t) => ({ label: `New page from template: ${t.name}`, run: () => void fromTemplate(t, folder.current) })),
      { label: 'New folder', run: () => void newFolder() }, { label: 'Go to all pages', run: () => go('#/') }, { label: 'Go to starred', run: () => go('#/starred') }, { label: 'Go to archive', run: () => go('#/archive') }, { label: 'Go to trash', run: () => go('#/trash') },
      { label: theme === 'dark' ? 'Use light appearance' : 'Use dark appearance', run: () => setPrefs({ theme: theme === 'dark' ? 'light' : 'dark' }) }, WEB ? { label: 'Download a backup', run: () => void makeBackup() } : { label: 'Open the pages folder', run: () => void reveal() }, { label: 'Settings', run: () => setOpen('settings') }, { label: 'Keyboard shortcuts', keys: '?', run: () => setOpen('keys') },
      ...(Object.keys(LOOKS) as Look[]).filter((l) => l !== look).map((l) => ({ label: `Theme: ${LOOKS[l].name}`, run: () => setPrefs({ look: l }) })),
    ];
  }, [open, theme, look]);
  return (
    <div className="app" data-side={side.open || undefined}>
      {side.open && side.over && <div className="scrim" onClick={toggleSidebar} />}
      {side.open && <Sidebar route={route} search={search} settings={settings} />}
      <div className="body">
        {WEB && <UpdateBar />}
        {!online && <div className="offline" role="alert">Unlined’s local server has stopped. Keep writing: edits are held in this browser and saved when it is back.</div>}
        {!side.open && !m && <Btn className="showside" icon={PanelLeft} title="Show sidebar (Ctrl+\)" run={toggleSidebar} />}
        {wait ? <div className="waiting">{wait.error ? WEB ? <><h2>Your pages can’t be opened</h2><p>{wait.error}</p><button className="main" onClick={() => location.reload()}>Reload</button></> : <><h2>Your pages folder can’t be opened</h2><p>{wait.error}</p><p>If it is on another drive, connect it and restart Unlined, or choose a folder in Settings.</p><button className="main" onClick={settings}>Open Settings</button></> : <><h2>Reading your pages</h2><progress max={wait.total || undefined} value={wait.total ? wait.done : undefined} /><p>{wait.total ? `${wait.done.toLocaleString()} of ${wait.total.toLocaleString()}. This happens once per folder.` : 'Looking through the folder.'}</p></>}</div>
          : <Guard key={m ? m[1] : 'home'}>{m ? <Page id={m[1]} at={m[2] ? decoded(m[2]) : null} theme={theme} shortcuts={keys} /> : <Home route={route} />}</Guard>}
      </div>
      {open === 'palette' && <Palette close={() => setOpen(null)} commands={commands} />}
      {open === 'settings' && <SettingsDialog close={() => setOpen(null)} />}
      {open === 'keys' && <ShortcutsDialog close={() => setOpen(null)} />}
      <Overlays />
    </div>
  );
}
/** Opens at once when the editor is already here, which it is unless someone is very quick or their connection slow. */
function Page(p: { id: string; at: string | null; theme: Theme; shortcuts(): void }) {
  const [part, setPart] = useState(editorNow), [failed, setFailed] = useState(false);
  useEffect(() => { let live = true; if (!part) loadEditor().then((x) => { if (live) setPart(x); }, async () => { if (live && !(await startOver())) setFailed(true); }); return () => { live = false; }; }, []);
  // Nothing is open yet, so there is nothing to lose by starting over when the connection is back.
  useEffect(() => { if (!failed) return; const f = () => location.reload(); window.addEventListener('online', f); return () => window.removeEventListener('online', f); }, [failed]);
  if (part) return <part.PageView {...p} />;
  if (failed) return <main className="home"><div className="blank"><h2>The editor did not load</h2><p>Check your connection and try again. Your pages are safe.</p><button className="main" onClick={() => location.reload()}>Try again</button></div></main>;
  return <main className="page loading" aria-busy="true"><div className="waiting late"><h2>Opening the editor</h2><progress /></div></main>;
}
