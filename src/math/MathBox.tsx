// The box in which a formula is written. The formula itself changes in its place while you type.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { mathSvg } from './draw.ts';
import { mathsOf, onMaths, whileWriting } from './store.ts';
import { assist, typeOver } from './typing.ts';
import { GAP, GROUPS, suggest, type Bit } from './words.ts';

let round = 0;
onMaths(() => { round++; });
const useMaths = () => useSyncExternalStore(onMaths, () => round);
/** A formula as part of the app itself, such as on a button. */
export function Formula({ src, display = false }: { src: string; display?: boolean }) {
  useMaths();
  const a = mathsOf(src, display);
  return a && 'w' in a ? <span className="formula" dangerouslySetInnerHTML={{ __html: mathSvg(a, src) }} /> : <span className="formula" />;
}

export interface MathBoxProps {
  value: string;
  display: boolean;
  /** Where the formula is now, in the window. */
  place(): DOMRect | null;
  /** Follows the formula while the page around it moves. */
  follow?(fn: () => void): () => void;
  change(v: string): void;
  close(): void;
  /** For documents: whether it stands on a line of its own. */
  own?: boolean;
  setOwn?(on: boolean): void;
  /** One step larger or smaller. */
  resize?(dir: 1 | -1): void;
}
export function MathBox({ value, display, place, follow, change, close, own, setOwn, resize }: MathBoxProps) {
  useMaths();
  const ref = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null), [tab, setTab] = useState(0), [at, setAt] = useState(value.length), [pos, setPos] = useState<{ x: number; y: number } | null>(null), above = useRef<boolean | null>(null);
  const answer = value.trim() ? mathsOf(value, display) : null, wrong = answer && 'error' in answer ? answer.error : '', [told, setTold] = useState('');
  // Half a formula is always wrong for a moment, so it only says so when nothing more is typed.
  useEffect(() => { if (!wrong) { setTold(''); return; } const t = setTimeout(() => setTold(wrong), 700); return () => clearTimeout(t); }, [wrong, value]);
  useEffect(() => whileWriting(), []);
  useLayoutEffect(() => { const f = field.current!; f.focus({ preventScroll: true }); const g = value.indexOf(GAP); if (g >= 0) f.setSelectionRange(g, g + 1); else f.setSelectionRange(value.length, value.length); }, []);
  useLayoutEffect(() => {
    let last = '';
    const go = () => {
      const r = place(), b = ref.current?.getBoundingClientRect();
      if (!r || !b) return;
      // Which side it opens on stays, so that it does not jump while the formula grows.
      above.current ??= r.bottom + 14 + b.height > innerHeight && r.top - 14 - b.height > 0;
      const x = Math.round(Math.max(8, Math.min(r.left + r.width / 2 - b.width / 2, innerWidth - b.width - 8))), y = Math.round(Math.max(8, Math.min(above.current ? r.top - 12 - b.height : r.bottom + 12, innerHeight - b.height - 8)));
      if (last !== `${x},${y}`) { last = `${x},${y}`; setPos({ x, y }); }
    };
    go();
    const off = [follow?.(go), onMaths(() => requestAnimationFrame(go))], size = new ResizeObserver(go);
    size.observe(ref.current!); window.addEventListener('resize', go); window.addEventListener('scroll', go, true);
    return () => { for (const f of off) f?.(); size.disconnect(); window.removeEventListener('resize', go); window.removeEventListener('scroll', go, true); };
  }, []);
  useEffect(() => {
    const out = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest?.('.mathbox, .propbar, .swatches, .menu, .docbar .colors')) close(); };
    window.addEventListener('pointerdown', out, true);
    return () => window.removeEventListener('pointerdown', out, true);
  }, [close]);

  const read = () => { const f = field.current; if (f) setAt(f.selectionStart === f.selectionEnd ? f.selectionStart : -1); };
  const gap = (from: number, back = false) => { const f = field.current!, s = f.value, g = back ? s.lastIndexOf(GAP, from) : s.indexOf(GAP, from); if (g < 0) return false; f.setSelectionRange(g, g + 1); read(); return true; };
  const put = (b: Bit, over = 0) => {
    const f = field.current!, s = f.value, from = f.selectionStart - over, to = f.selectionEnd, chosen = s.slice(from, over ? from : to), left = s.slice(0, from);
    let t = b.put;
    // A power or an index goes to what stands before it.
    if (/^□[\^_]/.test(t) && !chosen && /[\w)}\]]$/.test(left)) t = t.slice(1);
    if (chosen && chosen !== GAP) t = t.replace(GAP, () => chosen);
    if (/\\[a-z]+$/i.test(t) && /^([a-z]|$)/i.test(s.slice(to))) t += ' ';
    if (/^[a-z]/i.test(t) && /\\[a-z]+$/i.test(left)) t = ` ${t}`;
    typeOver(f, from, to, t);
    if (t.includes(GAP)) gap(from); else read();
  };
  const word = at < 0 ? '' : /\\[a-z]+$/i.exec(value.slice(0, at))?.[0] ?? '', ideas = useMemo(() => (word && !/[a-z]/i.test(value[at] ?? '') ? suggest(word) : []), [word]);
  const shown = ideas.length ? ideas : GROUPS[tab].bits;

  return createPortal(
    <div ref={ref} className="pop mathbox" role="dialog" aria-label="Equation" style={pos ? { left: pos.x, top: pos.y } : { left: 0, top: 0, opacity: 0 /* hidden parts cannot take the keyboard */ }} onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => { if (e.target !== field.current) e.preventDefault(); }}>
      <textarea ref={field} value={value} rows={1} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Formula" placeholder="Type a formula, such as a^2 + b^2 = c^2" aria-invalid={!!told}
        onSelect={read} onBlur={() => requestAnimationFrame(() => { if (field.current && document.hasFocus() && !document.activeElement?.closest('.menu, .swatches, .mathbox, .propbar, dialog')) field.current.focus({ preventScroll: true }); /* choosing a colour is part of writing */ })}
        onChange={(e) => {
          change(e.target.value); read(); assist(e, read);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing) return;
          if (resize && (e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === 'Period' || e.code === 'Comma')) { e.preventDefault(); resize(e.code === 'Period' ? 1 : -1); }
          else if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); close(); }
          else if (e.key === 'Tab') { e.preventDefault(); const f = field.current!; if (!e.shiftKey && ideas.length) put(ideas[0], word.length); else if (!(e.shiftKey ? gap(Math.max(0, f.selectionStart - 1), true) : gap(f.selectionEnd) || gap(0))) { if (!e.shiftKey) f.setSelectionRange(f.value.length, f.value.length); read(); } }
        }} />
      <p className={told ? 'bad' : ''} role="status">{told || (ideas.length ? 'Tab takes the first one' : value.includes(GAP) ? 'Tab goes to the next empty box' : 'Enter when done. Shift+Enter starts a new line.')}</p>
      <div className="mathtabs" role="tablist">
        {GROUPS.map((g, i) => <button key={g.name} type="button" role="tab" aria-selected={!ideas.length && i === tab} onClick={() => { setTab(i); setAt(-1); }}>{g.name}</button>)}
        <span className="grow" />
        {setOwn && <button type="button" className="plain" aria-pressed={own} title={own ? 'Put it in the line of text' : 'Give it a line of its own'} onClick={() => setOwn(!own)}>{own ? 'In the text' : 'Own line'}</button>}
        <button type="button" className="main" onClick={close}>Done</button>
      </div>
      <div className={!ideas.length && GROUPS[tab].wide ? 'mathbits wide' : 'mathbits'} data-scroll role="tabpanel">
        {shown.map((b) => <button key={b.put} type="button" title={ideas.length || !b.show ? `${b.name}  ${b.put.replaceAll(GAP, '…')}` : b.name} aria-label={b.name} onClick={() => put(b, ideas.length ? word.length : 0)}>{b.show ? <b className={b.name === 'Colour' ? 'red' : ''}>{b.show}</b> : <Formula src={b.draw!} />}{!ideas.length && GROUPS[tab].wide && <small>{b.name}</small>}</button>)}
      </div>
    </div>, document.body);
}
