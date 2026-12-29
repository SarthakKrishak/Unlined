import { useEffect, useMemo, useState } from 'react';
import type { Block, El, PageMeta, VersionInfo } from '../../shared/types.ts';
import { CanvasPane } from '../canvas/CanvasPane.tsx';
import type { Theme } from '../canvas/colors.ts';
import { Engine } from '../canvas/engine.ts';
import { modelOf } from '../diagram/store.ts';
import { DocPane } from '../doc/DocPane.tsx';
import { newPage } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import type { Session } from '../lib/session.ts';
import { attempt, confirmDo, Dialog, keys, toast } from './kit.tsx';

const when = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export function HistoryDialog({ session, theme, close }: { session: Session; theme: Theme; close(): void }) {
  const [list, setList] = useState<VersionInfo[] | null>(null), [pick, setPick] = useState<string | null>(null), [page, setPage] = useState<{ id: string; meta: PageMeta; doc: Block[]; canvas: El[] } | null>(null), [side, setSide] = useState<'doc' | 'canvas'>('doc');
  useEffect(() => { void attempt(async () => { await session.flush(); const l = await api<VersionInfo[]>('GET', `/pages/${session.id}/versions`); setList(l); setPick(l[0]?.id ?? null); }); }, []);
  useEffect(() => { if (!pick) return; let live = true; void attempt(async () => { const p = await api('GET', `/pages/${session.id}/versions/${encodeURIComponent(pick)}`); if (live) { setPage({ ...p, id: pick }); if (!p.doc.length && p.canvas.length) setSide('canvas'); } }); return () => { live = false; }; }, [pick]);
  const v = list?.find((x) => x.id === pick);
  const restore = async () => {
    if (!v || !(await confirmDo('Go back to this version?', 'What you have now is kept in the history first, so you can return to it.', 'Restore', false))) return;
    await attempt(async () => { await session.flush(); await api('POST', `/pages/${session.id}/versions/${encodeURIComponent(v.id)}/restore`); await session.reload(); toast(`Restored the version from ${when(v.at)}`); close(); });
  };
  return <Dialog title="Version history" close={close} wide foot={page && v && <><button className="plain" onClick={() => void newPage({ title: `${page.meta.title} (${when(v.at)})`, folder: session.folder, doc: page.doc, canvas: page.canvas }).then(close)}>Open as a new page</button><button className="main" onClick={() => void restore()}>Restore this version</button></>}>
    {list && !list.length ? <p>No earlier versions yet. One is kept each time you start editing after a break, and whenever you press {keys('Ctrl+S')}.</p> : <div className="history">
      <div className="vlist" role="listbox" aria-label="Versions">{list?.map((x) => <button key={x.id} role="option" aria-selected={x.id === pick} onClick={() => setPick(x.id)}><strong>{x.name || when(x.at)}</strong><small>{x.name ? when(x.at) : `${Math.max(1, Math.round(x.size / 1024)).toLocaleString()} KB`}</small></button>)}</div>
      <div className="vview"><div className="modes"><button className="btn" aria-pressed={side === 'doc'} onClick={() => setSide('doc')}>Document</button><button className="btn" aria-pressed={side === 'canvas'} onClick={() => setSide('canvas')}>Canvas</button></div>{page && <Preview key={page.id + side} page={page} side={side} theme={theme} />}</div>
    </div>}
  </Dialog>;
}
const nothing = () => {};
function Preview({ page, side, theme }: { page: { id: string; doc: Block[]; canvas: El[] }; side: 'doc' | 'canvas'; theme: Theme }) {
  const { engine, session } = useMemo(() => {
    const e = new Engine();
    e.model = modelOf; e.setTheme(theme); e.scene.load(page.canvas); e.scene.readonly = true;
    return { engine: e, session: { id: page.id, initial: page.doc, touch: nothing, say: nothing } as unknown as Session };
  }, [page]);
  useEffect(() => { if (side === 'canvas') engine.fitAll(0); }, [side]);
  return side === 'doc' ? <DocPane session={session} engine={engine} openHref={nothing} showOnCanvas={nothing} readOnly /> : <CanvasPane session={session} engine={engine} codeId={null} setCodeId={nothing} readOnly />;
}
