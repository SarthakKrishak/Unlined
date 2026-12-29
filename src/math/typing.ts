// What a field for formulas does while somebody types in it.
import type { ChangeEvent } from 'react';
import { GAP, meant } from './words.ts';

/** Goes through the browser, so that Ctrl+Z in the field works. */
export function typeOver(f: HTMLTextAreaElement, from: number, to: number, text: string) {
  f.focus({ preventScroll: true }); f.setSelectionRange(from, to);
  if (text) document.execCommand('insertText', false, text); else document.execCommand('delete');
}
/** Turns what was just typed into what is meant by it. */
export function assist(e: ChangeEvent<HTMLTextAreaElement>, moved: () => void = () => {}) {
  const f = e.target, ev = e.nativeEvent as InputEvent;
  if (ev.inputType !== 'insertText' || !ev.data || ev.isComposing || f.selectionStart !== f.selectionEnd || ev.data.length > 1) return;
  const m = meant(f.value, f.selectionStart), end = f.selectionStart;
  if (!m) return;
  queueMicrotask(() => {
    typeOver(f, m.from, m.to, m.put);
    const g = m.put.includes(GAP) ? f.value.indexOf(GAP, m.from) : -1, p = m.cursor ?? end + m.put.length - (m.to - m.from), next = f.value.startsWith(`{${GAP}`, p) ? 1 : 0;
    if (g >= 0) f.setSelectionRange(g, g + 1); else f.setSelectionRange(p + next, p + next * 2);
    moved();
  });
}
