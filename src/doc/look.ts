// Colour and size of words in the document.
import { Mark, type Editor } from '@tiptap/core';
import { COLOR_NAMES } from '../canvas/colors.ts';
import { nextSize } from '../canvas/text.ts';
import { needNewest } from '../lib/library.ts';

export interface TextLook { c: string | null; fs: number | null }
const okColor = (c: unknown) => (typeof c === 'string' && c !== 'ink' && COLOR_NAMES.includes(c) ? c : null);
const okSize = (n: unknown) => (Number(n) >= 6 && Number(n) <= 200 ? Number(n) : null);

/** The colour is a name from the palette rather than a value, so it can be read on dark and on light paper. */
export const TextStyle = Mark.create({
  name: 'textStyle',
  addAttributes() { return { c: { default: null }, fs: { default: null } }; },
  parseHTML() { return [{ tag: 'span[data-c], span[data-fs]', getAttrs: (s) => { const c = okColor(s.getAttribute('data-c')), fs = okSize(s.getAttribute('data-fs')); return c || fs ? { c, fs } : false; } }]; },
  renderHTML({ mark }) { const c = okColor(mark.attrs.c), fs = okSize(mark.attrs.fs); return ['span', { 'data-c': c, 'data-fs': fs, style: fs && `font-size:${fs}px` }, 0]; },
  renderMarkdown: (n: any, h: any) => h.renderChildren(n),
  addKeyboardShortcuts() { const step = (d: 1 | -1) => () => { resize(this.editor, d); return true; }; return { 'Mod-Shift-.': step(1), 'Mod-Shift->': step(1), 'Mod-Shift-,': step(-1), 'Mod-Shift-<': step(-1) }; },
});

/** What the words at the start of the selection look like. */
export function lookOf(e: Editor): TextLook {
  const { selection: s, storedMarks, schema, doc } = e.state, type = schema.marks.textStyle;
  let marks = storedMarks ?? s.$from.marks();
  if (!s.empty) doc.nodesBetween(s.from, s.to, (n) => { if ((n.isText || n.type.name === 'inlineMath') && marks !== n.marks) { marks = n.marks; return false; } return marks === s.$from.marks(); });
  const a = type.isInSet(marks)?.attrs;
  return { c: a?.c ?? null, fs: a?.fs ?? null };
}
/** Changes the look of the selected words, or of what is typed next if nothing is selected. */
export function restyle(e: Editor, to: (was: TextLook, normal: () => number) => Partial<TextLook>) {
  const { state, view } = e, type = state.schema.marks.textStyle, { ranges, empty, $from } = state.selection, tr = state.tr, sizes = new Map<string, number>();
  /** The size words have in this kind of block when nothing else is set. */
  const normal = (pos: number) => () => {
    const p = state.doc.resolve(pos), key = `${p.parent.type.name}${p.parent.attrs.level ?? ''}${p.depth > 1 ? p.node(-1).type.name : ''}`;
    if (!sizes.has(key)) { const d = view.nodeDOM(p.before()); sizes.set(key, d instanceof HTMLElement ? parseFloat(getComputedStyle(d).fontSize) : 16); }
    return sizes.get(key)!;
  };
  const next = (was: TextLook, pos: number) => { const n = { ...was, ...to(was, normal(pos)) }; return n.c || n.fs ? type.create(n) : null; };
  const read = (a?: Record<string, any>): TextLook => ({ c: a?.c ?? null, fs: a?.fs ?? null });
  needNewest();
  if (empty) {
    if (!$from.parent.type.allowsMarkType(type)) return;
    const marks = state.storedMarks ?? $from.marks(), m = next(read(type.isInSet(marks)?.attrs), $from.pos);
    tr.setStoredMarks(m ? m.addToSet(marks) : type.removeFromSet(marks));
  } else for (const r of ranges) state.doc.nodesBetween(r.$from.pos, r.$to.pos, (n, pos) => {
    if (!n.isText && n.type.name !== 'inlineMath') return !n.type.spec.code;
    const a = Math.max(pos, r.$from.pos), b = Math.min(pos + n.nodeSize, r.$to.pos), m = next(read(type.isInSet(n.marks)?.attrs), a);
    if (m) tr.addMark(a, b, m); else tr.removeMark(a, b, type);
    return false;
  });
  view.dispatch(tr);
  view.focus();
}
export const recolor = (e: Editor, c: string) => restyle(e, () => ({ c: okColor(c) }));
export const resize = (e: Editor, dir: 1 | -1) => restyle(e, (was, normal) => { const n = normal(), fs = nextSize(was.fs ?? n, dir); return { fs: Math.abs(fs - n) < 0.5 ? null : fs }; });
export const setSize = (e: Editor, fs: number | null) => restyle(e, () => ({ fs }));
