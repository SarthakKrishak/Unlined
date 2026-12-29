import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

type Icon = ComponentType<{ size?: number; strokeWidth?: number }>;
/** Shortcut names as they are printed on this computer's keyboard. */
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
export const keys = (s: string) => (MAC ? s.replaceAll('Ctrl', '⌘').replace(/\bAlt\b/g, '⌥').replace(/\bShift\b(?=[ +])/g, '⇧') : s);
export function Btn({ icon: I, title, on, run, disabled, children, className = '' }: { icon?: Icon; title: string; on?: boolean; run(e: React.MouseEvent): void; disabled?: boolean; children?: ReactNode; className?: string }) {
  return <button type="button" className={`btn ${className}`} title={keys(title)} aria-label={title} aria-pressed={on} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={run}>{I && <I size={16} strokeWidth={1.9} />}{children}</button>;
}

export interface Item { label?: string; icon?: Icon; keys?: string; run?(): void; danger?: boolean; head?: string; line?: boolean; on?: boolean; disabled?: boolean }
export function MenuList({ items, at, close, anchor }: { items: Item[]; at: { x: number; y: number }; close(): void; anchor?: HTMLElement | null }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState(at);
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); setPos({ x: Math.max(6, Math.min(at.x, innerWidth - r.width - 6)), y: at.y + r.height > innerHeight - 6 ? Math.max(6, anchor ? anchor.getBoundingClientRect().top - r.height - 4 : innerHeight - r.height - 6) : at.y }); }, [at.x, at.y]);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node)) close(); };
    window.addEventListener('pointerdown', out, true); window.addEventListener('blur', close);
    return () => { window.removeEventListener('pointerdown', out, true); window.removeEventListener('blur', close); if (document.activeElement === document.body) back?.focus({ preventScroll: true }); };
  }, []);
  const key = (e: React.KeyboardEvent) => {
    const all = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')], i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') all[(i + 1) % all.length]?.focus(); else if (e.key === 'ArrowUp') all[(i - 1 + all.length) % all.length]?.focus(); else if (e.key === 'Escape' || e.key === 'Tab') close(); else return;
    e.preventDefault(); e.stopPropagation();
  };
  return createPortal(<div ref={ref} className="pop menu" role="menu" style={{ left: pos.x, top: pos.y }} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}>
    {items.map((it, i) => it.head ? <h5 key={i}>{it.head}</h5> : it.line ? <hr key={i} /> : <button key={i} role="menuitem" className={it.danger ? 'danger' : ''} disabled={it.disabled} aria-checked={it.on} onClick={() => { close(); it.run?.(); }}>{it.icon ? <it.icon size={15} /> : <b />}<span>{it.label}</span>{it.on && <em>✓</em>}{it.keys && <kbd>{keys(it.keys)}</kbd>}</button>)}
  </div>, document.body);
}
export function Menu({ label, title, items, className = '' }: { label: ReactNode; title: string; items: Item[] | (() => Item[]); className?: string }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null), ref = useRef<HTMLButtonElement>(null);
  return <><button ref={ref} type="button" className={`btn ${className}`} title={title} aria-label={title} aria-haspopup="menu" aria-expanded={!!at} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.stopPropagation(); const r = ref.current!.getBoundingClientRect(); setAt(at ? null : { x: r.left, y: r.bottom + 4 }); }}>{label}</button>{at && <MenuList items={typeof items === 'function' ? items() : items} at={at} close={() => setAt(null)} anchor={ref.current} />}</>;
}

const Depth = createContext(0);
export function Dialog({ title, close, children, wide, foot }: { title: string; close(): void; children: ReactNode; wide?: boolean; foot?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), d = useContext(Depth);
  useEffect(() => { const x = ref.current!; x.showModal(); return () => x.close(); }, []);
  return createPortal(<dialog ref={ref} className={wide ? 'dialog wide' : 'dialog'} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onPointerDown={(e) => { if (e.target === ref.current) close(); }} onKeyDown={(e) => e.stopPropagation()}>
    <Depth.Provider value={d + 1}><div className="dialog-in"><header><h2>{title}</h2><button type="button" className="btn" aria-label="Close" onClick={close}>✕</button></header><div className="dialog-body">{children}</div>{foot && <footer>{foot}</footer>}</div></Depth.Provider>
  </dialog>, document.body);
}

interface Ask { title: string; text?: string; value?: string; ok: string; danger?: boolean; done(v: string | null): void }
interface Toast { id: number; text: string; tone: 'ok' | 'bad'; act?: { label: string; run(): void } }
const useUi = create<{ ask: Ask | null; toasts: Toast[] }>(() => ({ ask: null, toasts: [] }));
let n = 0;
export function toast(text: string, tone: 'ok' | 'bad' = 'ok', act?: Toast['act']) {
  const id = ++n;
  useUi.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone, act }] }));
  setTimeout(() => useUi.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === 'bad' || act ? 7000 : 3200);
}
export const confirmDo = (title: string, text: string, ok: string, danger = true) => new Promise<boolean>((r) => useUi.setState({ ask: { title, text, ok, danger, done: (v) => r(v !== null) } }));
export const askText = (title: string, value: string, ok: string) => new Promise<string | null>((r) => useUi.setState({ ask: { title, value, ok, done: r } }));
export function Overlays() {
  const { ask, toasts } = useUi();
  return <>{ask && <AskBox key={ask.title} ask={ask} />}{createPortal(<div className="toasts" role="status">{toasts.map((t) => <div key={t.id} className={`toast ${t.tone}`}><span>{t.text}</span>{t.act && <button onClick={() => { t.act!.run(); useUi.setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) })); }}>{t.act.label}</button>}</div>)}</div>, document.body)}</>;
}
function AskBox({ ask }: { ask: Ask }) {
  const [v, setV] = useState(ask.value ?? '');
  const end = (r: string | null) => { useUi.setState({ ask: null }); ask.done(r); };
  return <Dialog title={ask.title} close={() => end(null)}><form onSubmit={(e) => { e.preventDefault(); if (ask.value === undefined || v.trim()) end(v.trim()); }}>
    {ask.text && <p>{ask.text}</p>}{ask.value !== undefined && <input autoFocus className="field" aria-label={ask.title} value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} />}
    <div className="row end"><button type="button" className="plain" onClick={() => end(null)}>Cancel</button><button className={ask.danger ? 'main danger' : 'main'} autoFocus={ask.value === undefined}>{ask.ok}</button></div>
  </form></Dialog>;
}
export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> { try { return await fn(); } catch (e: any) { toast(e?.message ?? 'Something went wrong', 'bad'); return undefined; } }
export function ago(t: number): string {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'Just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`; if (s < 172800) return 'Yesterday';
  const d = new Date(t); return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
