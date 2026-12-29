// Equations in the document: one kind sits in a line of text, the other has a line of its own.
import { InputRule, Node, type Editor } from '@tiptap/core';
import type { Node as PMNode, NodeType, ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { needNewest } from '../lib/library.ts';
import { mathSvg } from '../math/draw.ts';
import { mathsOf, onMaths } from '../math/store.ts';
import { looksLikeMaths } from '../math/words.ts';
import { toast } from '../ui/kit.tsx';

// What is stored about an equation. Other programs that use the same editor keep them the same way.
const latex = { default: '', parseHTML: (d: HTMLElement) => d.getAttribute('data-latex') /* none leaves what the rules below found */, renderHTML: (a: Record<string, any>) => ({ 'data-latex': a.latex }) };
/** The source that other websites put next to the formulas they show. */
const annotated = (d: HTMLElement) => { const s = d.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim(); return s ? { latex: s } : false; };
const wiki = (i: HTMLElement) => { const s = (i.getAttribute('alt') ?? '').trim(), m = /^\{\\(?:displaystyle|textstyle)\s+([\s\S]*)\}$/.exec(s); return m ? { latex: m[1].trim() } : false; };

// Finished formulas arrive for all of them at once, so there is one listener for all.
const waiting = new Set<() => void>();
onMaths(() => { for (const f of [...waiting]) f(); });
function view(own: boolean) {
  return ({ node }: { node: PMNode }) => {
    let cur = node;
    needNewest(); // before this page is stored with something in it that older versions do not know
    const dom = document.createElement(own ? 'div' : 'span');
    dom.className = own ? 'math own' : 'math'; dom.draggable = false;
    const paint = () => {
      const src = String(cur.attrs.latex ?? '');
      if (!src.trim()) { waiting.delete(paint); dom.classList.remove('bad', 'raw'); dom.classList.add('none'); dom.textContent = own ? 'New equation' : 'equation'; return; }
      const a = mathsOf(src, own);
      if (!a) { waiting.add(paint); if (!dom.firstElementChild) { dom.classList.add('none'); dom.textContent = src; } return; }
      waiting.delete(paint);
      // Half-typed formulas keep the last picture that could be drawn.
      if ('error' in a) { dom.title = a.error; dom.classList.add('bad'); if (!dom.firstElementChild) { dom.classList.remove('none'); dom.classList.add('raw'); dom.textContent = src; } return; }
      dom.classList.remove('bad', 'none', 'raw'); dom.removeAttribute('title');
      dom.innerHTML = mathSvg(a, src);
    };
    paint();
    return { dom, update: (n: PMNode) => { if (n.type !== cur.type) return false; const same = n.attrs.latex === cur.attrs.latex; cur = n; if (!same) paint(); return true; }, ignoreMutation: () => true, destroy: () => { waiting.delete(paint); } };
  };
}

export const isMath = (n: PMNode | null | undefined) => n?.type.name === 'inlineMath' || n?.type.name === 'blockMath';
/** The selected equation, if one is. */
export function mathAt(s: EditorState) { const { selection: x } = s; return x instanceof NodeSelection && isMath(x.node) ? { pos: x.from, node: x.node } : null; }

// The box to write in belongs to the page (DocPane). It shows itself for the selected equation when it is asked to.
const boxes = new WeakMap<Editor, () => void>();
export function onEditMath(e: Editor, open: () => void) { boxes.set(e, open); return () => { boxes.delete(e); }; }
export const editMath = (e: Editor) => boxes.get(e)?.();

/** Puts in an equation and opens it for writing. Selected words become the equation. */
export function insertMath(e: Editor, own?: boolean) {
  const { state } = e, { $from, from, to, empty } = state.selection, { inlineMath, blockMath } = state.schema.nodes;
  if (mathAt(state)) return editMath(e);
  if ($from.parent.type.spec.code) return;
  const words = empty ? '' : state.doc.textBetween(from, to, '\n', (n) => (isMath(n) ? n.attrs.latex : ' ')).trim(), alone = $from.parent.isTextblock && !$from.parent.content.size;
  // The first line of a list item has to be a line of text, so there it goes into the line.
  if (alone && !fits($from, blockMath)) own = false;
  if (own ?? (alone && $from.depth === 1)) {
    if (!empty) { const tr = state.tr, at = $from.start() === from && $from.sameParent(state.selection.$to) && state.selection.$to.parentOffset === $from.parent.content.size ? { a: $from.before(), b: $from.after() } : null; if (at) tr.replaceWith(at.a, at.b, blockMath.create({ latex: words })); else { tr.delete(from, to); place(tr, tr.mapping.map(from), blockMath.create({ latex: words })); } pick(e, tr); return; }
    const tr = state.tr; place(tr, from, blockMath.create()); pick(e, tr); return;
  }
  if (!$from.parent.inlineContent) return;
  pick(e, state.tr.replaceSelectionWith(inlineMath.create({ latex: words.replace(/\n+/g, ' ') }), true));
}
/** Whether a block can stand in place of the line the cursor is in. */
const fits = ($p: ResolvedPos, type: NodeType) => $p.depth > 0 && $p.node(-1).canReplaceWith($p.index(-1), $p.index(-1) + 1, type);
/** Puts a block where the cursor is: instead of an empty line, or after the line. */
function place(tr: Transaction, pos: number, node: PMNode) {
  const $p = tr.doc.resolve(pos), at = $p.parent.isTextblock ? $p.before() : pos, instead = $p.parent.isTextblock && !$p.parent.content.size && fits($p, node.type);
  if (instead) tr.replaceWith(at, $p.after(), node); else tr.insert($p.parent.isTextblock ? $p.after() : pos, node);
}
function pick(e: Editor, tr: Transaction) {
  // The step before last knows where it went.
  let found = -1;
  const map = tr.mapping.maps[tr.mapping.maps.length - 1];
  map?.forEach((_a, _b, s, t) => { tr.doc.nodesBetween(s, Math.min(t, tr.doc.content.size), (n, p) => { if (isMath(n) && found < 0) found = p; return found < 0; }); });
  if (found >= 0) tr.setSelection(NodeSelection.create(tr.doc, found));
  begun.set(e, tr);
  e.view.dispatch(tr.scrollIntoView());
  editMath(e);
}
const begun = new WeakMap<Editor, Transaction>();
/** The step that put the equation in, if that has just happened. Writing it belongs to the same step. */
export function begunWith(e: Editor): Transaction | null { const t = begun.get(e) ?? null; begun.delete(e); return t; }
/** Goes on after an equation, as if it had been typed. An empty one goes away again. */
export function leaveMath(e: Editor, first?: Transaction | null) {
  const m = mathAt(e.state);
  if (!m) return e.view.focus();
  const tr = e.state.tr, after = m.pos + m.node.nodeSize, own = m.node.type.name === 'blockMath';
  if (!String(m.node.attrs.latex).trim()) {
    if (own) { const p = e.state.schema.nodes.paragraph.create(); tr.replaceWith(m.pos, after, p).setSelection(TextSelection.create(tr.doc, m.pos + 1)); } else tr.delete(m.pos, after);
  } else if (own) {
    const $a = tr.doc.resolve(after);
    if (!$a.nodeAfter?.isTextblock) tr.insert(after, e.state.schema.nodes.paragraph.create());
    tr.setSelection(TextSelection.near(tr.doc.resolve(after + 1)));
  } else tr.setSelection(TextSelection.create(tr.doc, after));
  if (first) tr.setMeta('appendedTransaction', first);
  e.view.dispatch(tr); e.view.focus();
}
/** Moves the selected equation between a line of text and a line of its own. */
export function moveMath(e: Editor, own: boolean) {
  const m = mathAt(e.state);
  if (!m || (m.node.type.name === 'blockMath') === own) return;
  const { schema } = e.state, tr = e.state.tr, attrs = { latex: m.node.attrs.latex }, end = m.pos + m.node.nodeSize;
  if (!own) tr.replaceWith(m.pos, end, schema.nodes.paragraph.create(null, schema.nodes.inlineMath.create(attrs))).setSelection(NodeSelection.create(tr.doc, m.pos + 1));
  else {
    const $p = tr.doc.resolve(m.pos), node = schema.nodes.blockMath.create(attrs);
    if (!fits($p, node.type)) { toast('The first line of a list item has to be text. Put the equation on the next line.'); return; }
    if ($p.parent.childCount === 1) tr.replaceWith($p.before(), $p.after(), node).setSelection(NodeSelection.create(tr.doc, $p.before()));
    else { // the words before it, the equation, the words after it
      const before = $p.parent.content.cut(0, $p.parentOffset), rest = $p.parent.content.cut($p.parentOffset + 1), parts = [before.size ? $p.parent.copy(before) : null, node, rest.size ? $p.parent.copy(rest) : null].filter((n) => !!n);
      tr.replaceWith($p.before(), $p.after(), parts).setSelection(NodeSelection.create(tr.doc, $p.before() + (before.size ? parts[0].nodeSize : 0)));
    }
  }
  e.view.dispatch(tr);
}

export const InlineMath = Node.create({
  name: 'inlineMath', group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes() { return { latex }; },
  parseHTML() { return [{ tag: 'span[data-type="inline-math"]', priority: 60 }, { tag: 'span.katex', priority: 60, getAttrs: annotated }, { tag: 'math:not([display="block"])', priority: 60, getAttrs: annotated }, { tag: 'img.mwe-math-fallback-image-inline', priority: 60, getAttrs: wiki }]; },
  renderHTML({ node, HTMLAttributes }) { return ['span', { 'data-type': 'inline-math', ...HTMLAttributes }, `$${node.attrs.latex}$`]; },
  renderText({ node }) { return `$${node.attrs.latex}$`; },
  markdownTokenName: 'inlineMath',
  markdownTokenizer: {
    name: 'inlineMath', level: 'inline',
    start: (s) => s.search(/\$|\\\(/),
    tokenize: (s) => {
      const m = /^\\\(([\s\S]+?)\\\)/.exec(s) ?? /^\$((?:\\[^]|[^$\\\n])+)\$(?!\d)/.exec(s);
      return m && (m[0][0] === '\\' || looksLikeMaths(m[1])) ? { type: 'inlineMath', raw: m[0], text: m[1].trim() } : undefined;
    },
  },
  parseMarkdown: (t: any, h: any) => h.createNode('inlineMath', { latex: t.text }),
  renderMarkdown: (n: any) => `$${String(n.attrs.latex).replace(/\s*\n\s*/g, ' ').trim()}$`,
  addNodeView() { return view(false) as any; },
  addInputRules() {
    const type = this.type;
    return [new InputRule({
      find: (t) => { const m = /(?:^|[\s([{"'“‘–—-])\$([^$\n]+)\$$/.exec(t); return m && looksLikeMaths(m[1]) ? { index: t.length - m[1].length - 2, text: t.slice(-m[1].length - 2), data: { latex: m[1] } } : null; },
      handler: ({ state, range, match }) => { state.tr.replaceWith(range.from, range.to, type.create({ latex: (match as any).data.latex }, null, state.doc.resolve(range.from).marks())); },
    })];
  },
});
export const BlockMath = Node.create({
  name: 'blockMath', group: 'block', atom: true, selectable: true, draggable: true,
  addAttributes() { return { latex }; },
  parseHTML() { return [{ tag: 'div[data-type="block-math"]', priority: 60 }, { tag: 'span.katex-display', priority: 61, getAttrs: annotated }, { tag: 'math[display="block"]', priority: 61, getAttrs: annotated }, { tag: 'img.mwe-math-fallback-image-display', priority: 61, getAttrs: wiki }]; },
  renderHTML({ node, HTMLAttributes }) { return ['div', { 'data-type': 'block-math', ...HTMLAttributes }, `$$${node.attrs.latex}$$`]; },
  renderText({ node }) { return `$$${node.attrs.latex}$$`; },
  markdownTokenName: 'blockMath',
  markdownTokenizer: {
    name: 'blockMath', level: 'block',
    start: (s) => { const m = /(?:^|\n) {0,3}(\$\$|\\\[)/.exec(s); return m ? m.index + m[0].length - 2 : -1; },
    tokenize: (s) => { const m = /^ {0,3}\$\$([^$]+?)\$\$[ \t]*(?:\n|$)/.exec(s) ?? /^ {0,3}\\\[([\s\S]+?)\\\][ \t]*(?:\n|$)/.exec(s); return m && m[1].trim() ? { type: 'blockMath', raw: m[0], text: m[1].trim() } : undefined; },
  },
  parseMarkdown: (t: any, h: any) => h.createNode('blockMath', { latex: t.text }),
  renderMarkdown: (n: any) => { const s = String(n.attrs.latex).trim().replace(/\n\s*\n+/g, '\n'); return s.includes('\n') ? `$$\n${s}\n$$` : `$$${s}$$`; },
  addNodeView() { return view(true) as any; },
  addKeyboardShortcuts() { return { 'Mod-Alt-m': () => { insertMath(this.editor); return true; } }; },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      props: {
        // $$ and Enter starts an equation, and $$x^2$$ and Enter turns the line into one.
        handleKeyDown: (v, ev) => {
          if (ev.key !== 'Enter' || ev.shiftKey || ev.ctrlKey || ev.metaKey || !editor.isEditable) return false;
          if (mathAt(v.state)) { editMath(editor); return true; }
          const { $from, empty } = v.state.selection, m = $from.parent.type.name === 'paragraph' && $from.parent.childCount === 1 ? /^\$\$(?:([^$]+)\$\$)?$/.exec($from.parent.textContent) : null;
          if (!empty || !m) return false;
          const { blockMath, inlineMath } = v.state.schema.nodes, attrs = { latex: (m[1] ?? '').trim() }, own = fits($from, blockMath), at = own ? $from.before() : $from.start(), tr = v.state.tr.replaceWith(at, own ? $from.after() : $from.end(), (own ? blockMath : inlineMath).create(attrs));
          v.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)));
          if (m[1]) leaveMath(editor); else editMath(editor);
          return true;
        },
        handleClickOn: (v, _pos, node, at, _ev, direct) => {
          if (!direct || !isMath(node) || !editor.isEditable) return false;
          v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, at)));
          editMath(editor);
          return true;
        },
      },
    })];
  },
});
