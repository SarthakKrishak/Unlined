import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Zap } from 'lucide-react';
import type { SearchHit } from '../../shared/types.ts';
import { go } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useLib } from '../lib/library.ts';
import { ago, keys } from './kit.tsx';
export interface Command { label: string; keys?: string; run(): void }

export function Palette({ close, commands }: { close(): void; commands: Command[] }) {
  const pages = useLib((s) => s.pages), [q, setQ] = useState(''), [hits, setHits] = useState<SearchHit[]>([]), [i, setI] = useState(0), box = useRef<HTMLDialogElement>(null), list = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current!.showModal(); }, []);
  useEffect(() => { if (q.trim().length < 2) return setHits([]); const c = new AbortController(), t = setTimeout(() => { api<SearchHit[]>('GET', `/search?q=${encodeURIComponent(q)}`, undefined, { signal: c.signal }).then((l) => { if (!c.signal.aborted) setHits(l); }, () => {}); }, 70); return () => { clearTimeout(t); c.abort(); }; }, [q]);
  const items = useMemo(() => {
    const s = q.toLowerCase().trim(), all = [...pages.values()];
    const named = (s ? all.filter((p) => p.title.toLowerCase().includes(s)) : all.filter((p) => !p.archived)).sort((a, b) => (s ? +b.title.toLowerCase().startsWith(s) - +a.title.toLowerCase().startsWith(s) : 0) || b.updated - a.updated).slice(0, 9);
    const seen = new Set(named.map((p) => p.id)), snip = new Map(hits.map((h) => [h.id, h.snippet]));
    return [
      ...named.map((p) => ({ key: p.id, group: s ? 'Pages' : 'Recent', label: p.title, side: p.folder || ago(p.updated), snippet: snip.get(p.id), icon: FileText, run: () => go(`#/p/${p.id}`) })),
      // Text matches arrive a moment after the rest, so they go last and never shift what Enter would open.
      ...commands.filter((c) => !s || c.label.toLowerCase().includes(s)).slice(0, s ? 5 : 6).map((c) => ({ key: c.label, group: 'Actions', label: c.label, side: keys(c.keys ?? ''), snippet: undefined, icon: Zap, run: c.run })),
      ...hits.filter((h) => !seen.has(h.id)).slice(0, 20).map((h) => ({ key: h.id, group: 'Found inside', label: h.title, side: h.folder, snippet: h.snippet, icon: FileText, run: () => go(`#/p/${h.id}`) })),
    ];
  }, [q, pages, hits, commands]);
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [i]);
  const run = (n: number) => { const it = items[n]; if (it) { close(); it.run(); } };
  let g = '';
  return <dialog ref={box} className="palette" aria-label="Search" onCancel={(e) => { e.preventDefault(); close(); }} onPointerDown={(e) => { if (e.target === box.current) close(); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'ArrowDown') setI(Math.min(items.length - 1, i + 1)); else if (e.key === 'ArrowUp') setI(Math.max(0, i - 1)); else if (e.key === 'Enter') run(i); else return; e.preventDefault(); }}>
    <input autoFocus value={q} placeholder="Search every page, diagram and command" aria-label="Search" onChange={(e) => { setQ(e.target.value); setI(0); }} />
    <div ref={list} role="listbox">{items.map((it, n) => { const h = it.group !== g; g = it.group; return <div key={it.key}>{h && <h5>{it.group}</h5>}<button role="option" aria-selected={n === i} onMouseMove={() => n !== i && setI(n)} onClick={() => run(n)}><it.icon size={16} /><span>{it.label}{it.snippet && <em>{it.snippet.split(/[\u0001\u0002]/).map((x, k) => (k % 2 ? <mark key={k}>{x}</mark> : x))}</em>}</span><small>{it.side}</small></button></div>; })}{!items.length && <p>Nothing found for “{q}”.</p>}</div>
  </dialog>;
}
