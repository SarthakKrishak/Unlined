import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { COLOR_NAMES, ink, type Theme } from '../canvas/colors.ts';
import { Btn } from './kit.tsx';

/** The first colour goes with the paper, so it is called what it looks like. */
export const colorName = (n: string, theme: Theme) => (n === 'ink' ? (theme === 'dark' ? 'white' : 'black') : n);
/** A colour button with the palette behind it. `text` shows it as a coloured letter. */
export function Colors({ value = 'ink', theme, pick, title = 'Colour', text, custom = true }: { value?: string; theme: Theme; pick(c: string): void; title?: string; text?: boolean; custom?: boolean }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLSpanElement>(null), c = ink(value, theme);
  return (
    <span className="colors" ref={ref}>
      <Btn title={title} run={() => setOpen(!open)}>{text ? <span className="letter" style={{ borderColor: c.line }}>A</span> : <span className="chip" style={{ background: value === 'ink' ? c.line : c.soft, borderColor: c.line }} />}</Btn>
      {open && <Swatches at={ref} value={value} theme={theme} full={text} custom={custom} pick={pick} close={() => setOpen(false)} />}
    </span>
  );
}
function Swatches({ at, value, theme, full, custom, pick, close }: { at: React.RefObject<HTMLElement | null>; value: string; theme: Theme; full?: boolean; custom: boolean; pick(c: string): void; close(): void }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => { const b = at.current!.getBoundingClientRect(), r = ref.current!.getBoundingClientRect(); setPos({ left: Math.max(6, Math.min(b.left, innerWidth - r.width - 6)), top: b.bottom + 6 + r.height > innerHeight ? b.top - r.height - 6 : b.bottom + 6 }); }, []);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const out = (e: PointerEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !at.current?.contains(t)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    window.addEventListener('pointerdown', out, true); window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', out, true); window.removeEventListener('keydown', esc, true); if (document.activeElement === document.body) back?.focus({ preventScroll: true }); };
  }, []);
  // Whoever is writing keeps the cursor in the text: pressing a colour does not take the keyboard.
  return createPortal(
    <div ref={ref} className="pop swatches" role="group" aria-label="Colours" style={pos} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('label')) e.preventDefault(); }}>
      {COLOR_NAMES.map((n) => { const x = ink(n, theme), l = colorName(n, theme); return <button key={n} type="button" title={l[0].toUpperCase() + l.slice(1)} aria-label={l} aria-pressed={value === n} style={{ background: full || n === 'ink' ? x.line : x.soft, borderColor: x.line }} onClick={() => { pick(n); close(); }} />; })}
      {custom && <label title="Any colour"><input type="color" aria-label="Any colour" value={/^#[0-9a-f]{6}$/i.test(value) ? value : ink(value, theme).line} onChange={(e) => pick(e.target.value)} /></label>}
    </div>, document.body);
}
