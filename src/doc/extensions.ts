// The document's building blocks. Node views are plain DOM, not React, so long pages stay light.
import { setSrc } from '../lib/api.ts';
import { Extension, mergeAttributes, Node, type AnyExtension, type Editor } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Highlight from '@tiptap/extension-highlight';
import { TableKit } from '@tiptap/extension-table';
import { Markdown } from '@tiptap/markdown';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import type { Engine } from '../canvas/engine.ts';
import { LANGS, langOf, tokensOf } from '../lib/highlight.ts';
import { useLib } from '../lib/library.ts';
import { embedView } from './embed.ts';
import { TextStyle } from './look.ts';
import { BlockMath, InlineMath } from './math.ts';

export interface DocContext { engine: Engine; openHref(href: string): void; showOnCanvas(id: string): void }

/** A block that shows a figure or diagram from this page's canvas, live. */
const Embed = (ctx: DocContext | null) => Node.create({
  name: 'embed', group: 'block', atom: true, draggable: true, selectable: true,
  addAttributes() { return { ref: { default: '' }, open: { default: true }, label: { default: null }, width: { default: 100 } }; },
  parseHTML() { return [{ tag: 'div[data-embed]', getAttrs: (d) => ({ ref: d.getAttribute('data-embed'), open: d.getAttribute('data-open') !== 'false', label: d.getAttribute('data-label') }) }]; },
  renderHTML({ node }) { return ['div', { 'data-embed': node.attrs.ref, 'data-open': String(node.attrs.open), 'data-label': node.attrs.label ?? undefined }]; },
  renderMarkdown: (n: any) => `*[${n.attrs?.label ?? 'Canvas figure'}]*`,
  ...(ctx ? { addNodeView() { return embedView(ctx); } } : {}),
});

const PageLink = (ctx: DocContext | null) => Node.create({
  name: 'pageLink', group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes() { return { page: { default: null }, at: { default: null }, label: { default: '' } }; },
  parseHTML() { return [{ tag: 'a[data-page-link]', priority: 100, getAttrs: (a) => ({ page: a.getAttribute('data-page') || null, at: a.getAttribute('data-at') || null, label: a.textContent }) }]; },
  renderHTML({ node }) { return ['a', { 'data-page-link': '', 'data-page': node.attrs.page, 'data-at': node.attrs.at, href: hrefOf(node.attrs) }, node.attrs.label]; },
  renderText({ node }) { return node.attrs.label; },
  renderMarkdown: (n: any) => `[${n.attrs.label}](${hrefOf(n.attrs)})`,
  ...(ctx ? {
    addNodeView() {
      return ({ node }: { node: PMNode }) => {
        const dom = document.createElement('a');
        dom.className = 'pagelink'; dom.href = hrefOf(node.attrs); dom.draggable = false;
        const paint = () => { const p = node.attrs.page && useLib.getState().pages.get(node.attrs.page); dom.textContent = node.attrs.page && !node.attrs.at ? (p ? p.title : node.attrs.label) : node.attrs.label; dom.classList.toggle('gone', !!node.attrs.page && useLib.getState().ready && !p); };
        paint();
        const off = node.attrs.page ? useLib.subscribe((a, b) => { if (a.pages !== b.pages) paint(); }) : () => {};
        dom.onclick = (e) => { e.preventDefault(); ctx.openHref(hrefOf(node.attrs)); };
        return { dom, destroy: off };
      };
    },
  } : {}),
});
export function hrefOf(a: { page?: string | null; at?: string | null }) { return (a.page ? `#/p/${a.page}` : '#') + (a.at ? `?at=${encodeURIComponent(a.at)}` : ''); }

const Picture = Node.create({
  name: 'image', group: 'block', atom: true, draggable: true, selectable: true,
  addAttributes() { return { src: { default: '' }, alt: { default: '' }, width: { default: null } }; },
  parseHTML() { return [{ tag: 'img[src]', getAttrs: (i) => (/^(\/assets\/|https?:|data:image\/)/.test(i.getAttribute('src') ?? '') ? { src: i.getAttribute('src'), alt: i.getAttribute('alt') ?? '', width: +(i.getAttribute('data-width') ?? 0) || null } : false) }]; },
  renderHTML({ node, HTMLAttributes }) { return ['img', mergeAttributes(HTMLAttributes, { 'data-width': node.attrs.width })]; },
  markdownTokenName: 'image',
  parseMarkdown: (t: any, h: any) => h.createNode('image', { src: t.href, alt: t.text ?? '' }),
  renderMarkdown: (n: any) => `![${n.attrs.alt ?? ''}](${n.attrs.src})`,
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let cur = node;
      const dom = document.createElement('figure'), img = document.createElement('img'), grip = document.createElement('span');
      dom.className = 'pic'; grip.className = 'grip'; img.loading = 'lazy'; img.decoding = 'async';
      let shown = '';
      const paint = () => { if (shown !== cur.attrs.src) { shown = cur.attrs.src; setSrc(img, shown); } img.alt = cur.attrs.alt; dom.style.width = cur.attrs.width ? `${cur.attrs.width}%` : ''; };
      paint();
      dom.append(img, grip);
      grip.onpointerdown = (e) => {
        e.preventDefault(); e.stopPropagation();
        grip.setPointerCapture(e.pointerId);
        const full = dom.parentElement!.clientWidth, x0 = e.clientX, w0 = dom.offsetWidth;
        let w = cur.attrs.width;
        grip.onpointermove = (m) => { w = Math.round(Math.max(10, Math.min(100, ((w0 + m.clientX - x0) / full) * 100))); dom.style.width = `${w}%`; };
        grip.onpointerup = () => { grip.onpointermove = grip.onpointerup = null; const p = getPos(); if (p !== undefined && editor.isEditable) editor.view.dispatch(editor.state.tr.setNodeAttribute(p, 'width', w)); };
      };
      return { dom, update: (n) => { if (n.type !== cur.type) return false; cur = n; paint(); return true; }, ignoreMutation: () => true, stopEvent: (e) => e.target === grip };
    };
  },
});

const TONES = ['note', 'tip', 'warning', 'danger'] as const;
const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes() { return { tone: { default: 'note' } }; },
  parseHTML() { return [{ tag: 'div[data-callout]', getAttrs: (d) => ({ tone: d.getAttribute('data-callout') }) }]; },
  renderHTML({ node }) { return ['div', { 'data-callout': node.attrs.tone }, 0]; },
  renderMarkdown: (n: any, h: any) => `> **${n.attrs.tone[0].toUpperCase() + n.attrs.tone.slice(1)}**\n` + h.renderChildren(n.content ?? [], '\n\n').split('\n').map((l: string) => `> ${l}`).join('\n'),
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let cur = node;
      const dom = document.createElement('div'), tab = document.createElement('button'), contentDOM = document.createElement('div');
      tab.type = 'button'; tab.contentEditable = 'false'; tab.title = 'Change the kind of callout';
      const paint = () => { dom.dataset.callout = cur.attrs.tone; tab.textContent = cur.attrs.tone; };
      tab.onclick = () => { const p = getPos(); if (p !== undefined && editor.isEditable) editor.view.dispatch(editor.state.tr.setNodeAttribute(p, 'tone', TONES[(TONES.indexOf(cur.attrs.tone) + 1) % TONES.length])); };
      paint(); dom.append(tab, contentDOM);
      return { dom, contentDOM, update: (n) => { if (n.type !== cur.type) return false; cur = n; paint(); return true; }, ignoreMutation: (m) => !contentDOM.contains(m.target) };
    };
  },
  addKeyboardShortcuts() {
    return { Backspace: () => { const { $from, empty } = this.editor.state.selection; if (!empty || $from.parentOffset || $from.depth < 2 || $from.node(-1).type.name !== 'callout' || $from.index(-1)) return false; return this.editor.commands.lift('callout'); } };
  },
});

const hl = new PluginKey<DecorationSet>('code-colours');
function colour(doc: PMNode, from: number, to: number): Decoration[] {
  const out: Decoration[] = [];
  doc.nodesBetween(from, to, (n, pos) => {
    if (n.type.name !== 'codeBlock') return n.isBlock && !n.isTextblock;
    let at = pos + 1;
    for (const [text, cls] of tokensOf(n.textContent, n.attrs.language ?? 'plain')) { if (cls) out.push(Decoration.inline(at, at + text.length, { class: cls })); at += text.length; }
    return false;
  });
  return out;
}
/** Only code blocks that were touched are coloured again; everything else is just shifted. */
const codeColours = () => new Plugin<DecorationSet>({
  key: hl,
  state: {
    init: (_, s) => DecorationSet.create(s.doc, colour(s.doc, 0, s.doc.content.size)),
    apply(tr, set) {
      if (!tr.docChanged) return set;
      set = set.map(tr.mapping, tr.doc);
      let from = Infinity, to = -Infinity;
      tr.mapping.maps.forEach((m, i) => m.forEach((_a, _b, s, e) => { const rest = tr.mapping.slice(i + 1); from = Math.min(from, rest.map(s, -1)); to = Math.max(to, rest.map(e, 1)); }));
      if (to < 0) return set;
      from = Math.max(0, from - 1); to = Math.min(tr.doc.content.size, to + 1);
      tr.doc.nodesBetween(from, to, (n, pos) => {
        if (n.type.name !== 'codeBlock') return n.isBlock && !n.isTextblock;
        set = set.remove(set.find(pos, pos + n.nodeSize)).add(tr.doc, colour(tr.doc, pos, pos + 1));
        return false;
      });
      return set;
    },
  },
  props: { decorations(s) { return hl.getState(s); } },
});
const CodeBlock = Node.create({
  name: 'codeBlock', group: 'block', content: 'text*', marks: '', code: true, defining: true,
  addAttributes() { return { language: { default: 'plain' } }; },
  parseHTML() { return [{ tag: 'pre', preserveWhitespace: 'full', getAttrs: (p) => ({ language: langOf(p.getAttribute('data-language') ?? /language-([\w-]+)/.exec(p.querySelector('code')?.className ?? '')?.[1]) }) }]; },
  renderHTML({ node }) { return ['pre', { 'data-language': node.attrs.language }, ['code', 0]]; },
  markdownTokenName: 'code',
  parseMarkdown: (t: any, h: any) => h.createNode('codeBlock', { language: langOf(t.lang) }, t.text ? [h.createTextNode(t.text)] : []),
  renderMarkdown: (n: any, h: any) => { const lang = n.attrs.language === 'plain' ? '' : n.attrs.language, text = h.renderChildren(n.content ?? []), f = text.includes('```') ? '````' : '```'; return `${f}${lang}\n${text}\n${f}`; },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let cur = node;
      const dom = document.createElement('div'), bar = document.createElement('div'), pick = document.createElement('select'), copy = document.createElement('button'), pre = document.createElement('pre'), contentDOM = document.createElement('code');
      dom.className = 'codeblock'; bar.className = 'codebar'; bar.contentEditable = 'false'; copy.type = 'button'; copy.textContent = 'Copy'; pick.title = 'Language'; pick.setAttribute('aria-label', 'Language');
      // The full list is only added when someone opens it. A page can hold hundreds of these.
      const show = () => { pick.replaceChildren(new Option(cur.attrs.language, cur.attrs.language)); };
      const fill = () => { if (pick.options.length < 2) { pick.replaceChildren(...[...new Set([...LANGS, cur.attrs.language])].map((l) => new Option(l, l))); pick.value = cur.attrs.language; } };
      show(); pick.onpointerdown = fill; pick.onfocus = fill;
      pick.onchange = () => { const p = getPos(); if (p !== undefined && editor.isEditable) editor.view.dispatch(editor.state.tr.setNodeAttribute(p, 'language', pick.value)); };
      copy.onclick = () => { void navigator.clipboard.writeText(cur.textContent).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1200); }); };
      pre.append(contentDOM); bar.append(pick, copy); dom.append(bar, pre); pre.spellcheck = false;
      return { dom, contentDOM, update: (n) => { if (n.type !== cur.type) return false; const l = cur.attrs.language; cur = n; if (l !== n.attrs.language) show(); return true; }, ignoreMutation: (m) => !contentDOM.contains(m.target), stopEvent: (e) => bar.contains(e.target as globalThis.Node) };
    };
  },
  addKeyboardShortcuts() {
    const inside = () => this.editor.isActive('codeBlock');
    return {
      'Mod-Alt-c': () => this.editor.commands.toggleNode('codeBlock', 'paragraph'),
      Tab: () => inside() && this.editor.commands.insertContent('  '),
      'Mod-Enter': () => inside() && this.editor.commands.exitCode(),
      Backspace: () => { const { empty, $from } = this.editor.state.selection; return inside() && empty && $from.parentOffset === 0 && !$from.parent.textContent ? this.editor.commands.setNode('paragraph') : false; },
      Enter: () => { const { $from, empty } = this.editor.state.selection; if (!inside() || !empty || $from.parentOffset !== $from.parent.content.size || !$from.parent.textContent.endsWith('\n\n')) return false; return this.editor.chain().command(({ tr }) => { tr.delete($from.pos - 2, $from.pos); return true; }).exitCode().run(); },
      'Mod-a': () => { const { $from } = this.editor.state.selection; return inside() && this.editor.commands.setTextSelection({ from: $from.start(), to: $from.end() }); },
    };
  },
  addInputRules() { return []; },
  addProseMirrorPlugins() {
    return [codeColours(), new Plugin({
      props: {
        // Typing ``` (optionally with a language) and then Enter starts a code block.
        handleKeyDown: (view, e) => {
          if (e.key !== 'Enter') return false;
          const { $from, empty } = view.state.selection, m = /^```([\w+#-]*)$/.exec($from.parent.textContent);
          if (!empty || !m || $from.parent.type.name !== 'paragraph') return false;
          const lang = langOf(m[1]), type = view.state.schema.nodes.codeBlock;
          view.dispatch(view.state.tr.delete($from.start(), $from.end()).setBlockType($from.start(), $from.start(), type, { language: lang }));
          return true;
        },
      },
    })];
  },
});

/** A hint in the empty line the cursor is on. Looks at one node, whatever the length of the page. */
const Hint = Extension.create({
  name: 'hint',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      props: {
        decorations(s) {
          const { $anchor, $head, empty } = s.selection, n = $anchor.parent, out: Decoration[] = [];
          // Blocks off screen are skipped by the browser (see styles.css), and so is a new block until the next
          // frame. A caret inside a skipped block lands in the wrong place, so those around it are exempt.
          const i = $head.index(0);
          let pos = $head.depth ? $head.before(1) : $head.pos;
          if (i > 0) pos -= s.doc.child(i - 1).nodeSize;
          for (let k = Math.max(0, i - 1); k <= Math.min(i + 1, s.doc.childCount - 1); k++) { const b = s.doc.child(k); out.push(Decoration.node(pos, pos + b.nodeSize, { class: 'near' })); pos += b.nodeSize; }
          const near = () => DecorationSet.create(s.doc, out);
          if (!editor.isEditable || !empty || n.content.size || !n.isTextblock || n.type.name === 'codeBlock') return near();
          const text = n.type.name === 'heading' ? `Heading ${n.attrs.level}` : s.doc.childCount === 1 ? 'Start writing, or type / to insert something' : 'Type / to insert';
          out.push(Decoration.node($anchor.before(), $anchor.after(), { class: 'hint', 'data-hint': text }));
          return near();
        },
      },
    })];
  },
});
const Keys = Extension.create({
  name: 'keys',
  addKeyboardShortcuts() {
    const e = this.editor;
    return {
      'Mod-Alt-t': () => e.commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
      'Alt-ArrowUp': () => moveBlock(e, -1), 'Alt-ArrowDown': () => moveBlock(e, 1),
      'Mod-Shift-d': () => { const { $from } = e.state.selection; if (!$from.depth) return false; const n = $from.node(1); return e.commands.insertContentAt($from.after(1), n.toJSON()); },
    };
  },
});
/** Moves the current top-level block up or down. */
export function moveBlock(e: Editor, dir: 1 | -1): boolean {
  const { state } = e, sel = state.selection, $f = sel.$from;
  const i = $f.index(0), other = i + dir;
  if (other < 0 || other >= state.doc.childCount) return true;
  const node = state.doc.child(i), pos = $f.depth ? $f.before(1) : sel.from, size = state.doc.child(other).nodeSize;
  const to = dir > 0 ? pos + size : pos - size, offset = sel.from - pos;
  const tr = state.tr.delete(pos, pos + node.nodeSize).insert(to, node);
  tr.setSelection(sel instanceof NodeSelection ? NodeSelection.create(tr.doc, to) : (sel.constructor as any).near(tr.doc.resolve(to + offset)));
  e.view.dispatch(tr.scrollIntoView());
  return true;
}

export function extensions(ctx: DocContext | null): AnyExtension[] {
  return [
    StarterKit.configure({ codeBlock: false, trailingNode: false, heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer', target: null } }, dropcursor: { color: 'var(--accent)', width: 2 }, undoRedo: { depth: 300, newGroupDelay: 400 } }),
    CodeBlock, Picture, Callout, Embed(ctx), PageLink(ctx), InlineMath, BlockMath, Highlight, TextStyle, TaskList, TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: true, lastColumnResizable: false, cellMinWidth: 60 } }), Markdown, Hint, Keys,
  ];
}
