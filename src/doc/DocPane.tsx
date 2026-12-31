import { Editor } from '@tiptap/core';
import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AArrowDown, AArrowUp, ALargeSmall, Bold, CalendarDays, ChevronDown, Code, Heading1, Heading2, Heading3, Highlighter, Image as ImageIcon, Info, Italic, Link2, List, ListChecks, ListOrdered, ListTree, Minus, Pilcrow, Plus, Quote, Shapes, Sigma, SquareCode, Strikethrough, Table as TableIcon, Trash, Underline } from 'lucide-react';
import type { Block, El } from '../../shared/types.ts';
import type { Engine } from '../canvas/engine.ts';
import { api, isImage, uploadImage } from '../lib/api.ts';
import { itemsIn } from '../lib/clip.ts';
import { useLib } from '../lib/library.ts';
import type { Session } from '../lib/session.ts';
import { usePrefs, useTheme } from '../lib/prefs.ts';
import { Colors } from '../ui/Colors.tsx';
import { Btn, Menu, toast } from '../ui/kit.tsx';
import { titleOf } from './embed.ts';
import { extensions, hrefOf } from './extensions.ts';
import { lookOf, recolor, resize, setSize } from './look.ts';
import { looksLikeMarkdown, parseMarkdown } from './markdown.ts';
import { DocMath } from './DocMath.tsx';
import { insertMath, isMath, onEditMath } from './math.ts';

interface Heading { text: string; level: number; index: number; n: number }
/** Headings are read from the top level only, which costs one short loop even on very long pages. */
function headingsOf(doc: PMNode): Heading[] {
  const out: Heading[] = [];
  doc.forEach((n, _o, i) => { if (n.type.name === 'heading' && n.childCount) out.push({ text: n.textBetween(0, n.content.size, '', (x) => (isMath(x) ? x.attrs.latex : '')), level: n.attrs.level, index: i, n: out.length }); });
  return out;
}
const words = new WeakMap<PMNode, number>();
function countWords(doc: PMNode): number {
  let t = 0;
  doc.forEach((n) => { let c = words.get(n); if (c === undefined) { c = (n.textBetween(0, n.content.size, ' ', ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length; words.set(n, c); } t += c; });
  return t;
}
const topDom = (e: Editor, index: number) => e.view.dom.children[index] as HTMLElement | undefined;
export function scrollToHeading(e: Editor, text: string): boolean {
  const h = headingsOf(e.state.doc).find((x) => x.text === text);
  const el = h && topDom(e, h.index);
  if (!el) return false;
  // Blocks off screen have estimated heights, so settle in two steps.
  el.scrollIntoView({ block: 'start' });
  requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
  return true;
}

interface Props { head?: React.ReactNode; session: Session; engine: Engine; openHref(href: string): void; showOnCanvas(id: string): void; readOnly?: boolean; onEditor?(e: Editor | null): void }
export const DocPane = memo(function DocPane({ head, session, engine, openHref, showOnCanvas, readOnly, onEditor }: Props) {
  const host = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [toc, setToc] = useState(false);
  const { docFont, docWidth } = usePrefs();
  const calls = useRef({ openHref, showOnCanvas });
  calls.current = { openHref, showOnCanvas };

  useEffect(() => {
    let foreign = false;
    const images = async (files: File[], at?: number) => {
      for (const f of files.filter(isImage)) {
        try { const src = await uploadImage(f); const c = e.chain(); (at !== undefined ? c.insertContentAt(at, { type: 'image', attrs: { src, alt: f.name } }) : c.insertContent({ type: 'image', attrs: { src, alt: f.name } })).run(); } catch (err: any) { toast(err.message, 'bad'); }
      }
    };
    const e = new Editor({
      element: host.current!, editable: !readOnly, extensions: extensions({ engine, openHref: (h) => calls.current.openHref(h), showOnCanvas: (id) => calls.current.showOnCanvas(id) }),
      content: { type: 'doc', content: session.initial.length ? session.initial : [{ type: 'paragraph' }] },
      enableContentCheck: true,
      onContentError: ({ error, disableCollaboration }) => { console.error(error); disableCollaboration?.(); session.say('Some of this page uses a format this version does not know. It is shown read-only so nothing gets lost.'); e.setEditable(false); },
      onUpdate: () => { if (!foreign) session.touch(); },
      editorProps: {
        attributes: { spellcheck: 'true', 'aria-label': 'Document' },
        handleDOMEvents: { click: (_v, ev) => { const a = (ev.target as HTMLElement).closest('a[href]:not(.pagelink)'); if (a && !a.closest('.embed-head') && (ev.ctrlKey || ev.metaKey || readOnly)) { ev.preventDefault(); calls.current.openHref(a.getAttribute('href')!); return true; } return false; } },
        handlePaste: (view, ev) => {
          const d = ev.clipboardData;
          if (!d) return false;
          const j = itemsIn(d);
          if (j) {
            const pick = j.els.filter((x) => x.type === 'figure'), list = pick.length ? pick : j.els.filter((x) => x.type === 'diagram').length ? j.els.filter((x) => x.type === 'diagram') : j.els.slice(0, 1);
            if (j.page === session.id && list.length) { e.commands.insertContent(list.map((x) => ({ type: 'embed', attrs: { ref: x.id } }))); return true; }
          }
          const files = [...d.files].filter(isImage);
          if (files.length && !d.getData('text/html')) { void images(files); return true; }
          const text = d.getData('text/plain');
          if (!d.getData('text/html') && text && !view.state.selection.$from.parent.type.spec.code && looksLikeMarkdown(text)) { e.commands.insertContent(parseMarkdown(text)); return true; }
          return false;
        },
        handleDrop: (view, ev, _s, moved) => {
          const files = [...(ev.dataTransfer?.files ?? [])].filter(isImage);
          if (moved || !files.length) return false;
          void images(files, view.posAtCoords({ left: ev.clientX, top: ev.clientY })?.pos);
          return true;
        },
      },
    });
    if (!readOnly) session.attach(() => e.state.doc, (blocks: Block[]) => {
      // Replace only the part that differs, so the cursor and scroll position stay put.
      const next = e.schema.nodeFromJSON({ type: 'doc', content: blocks.length ? blocks : [{ type: 'paragraph' }] }), cur = e.state.doc;
      const a = cur.content.findDiffStart(next.content);
      if (a === null) return;
      let s = 0, t = 0, pos = 0;
      while (s < Math.min(cur.childCount, next.childCount) && cur.child(s).eq(next.child(s))) pos += cur.child(s++).nodeSize;
      while (t < Math.min(cur.childCount, next.childCount) - s && cur.child(cur.childCount - 1 - t).eq(next.child(next.childCount - 1 - t))) t++;
      let end = pos; for (let i = s; i < cur.childCount - t; i++) end += cur.child(i).nodeSize;
      const ins: PMNode[] = []; for (let i = s; i < next.childCount - t; i++) ins.push(next.child(i));
      foreign = true;
      try { e.view.dispatch(e.state.tr.replaceWith(pos, end, Fragment.from(ins)).setMeta('addToHistory', false)); } finally { foreign = false; }
    });
    setEditor(e); onEditor?.(e);
    return () => { if (!readOnly) session.detach(); onEditor?.(null); e.destroy(); };
  }, [session, readOnly]);

  const pickImage = () => file.current?.click();
  return (
    <section className="doc" data-font={docFont} data-width={docWidth} aria-label="Document pane">
      {editor && !readOnly && <DocBar editor={editor} engine={engine} toc={toc} setToc={setToc} pickImage={pickImage} />}
      <div className="doc-scroll" ref={scroller} onMouseDown={(ev) => { if (ev.target === scroller.current && editor && !readOnly) { ev.preventDefault(); const last = editor.state.doc.lastChild; if (last && !last.isTextblock || last?.type.spec.code) editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph' }); editor.commands.focus('end'); } }}>
        {head}
        <div ref={host} className="doc-host" />
        {editor && !readOnly && <Backlinks id={session.id} session={session} openHref={openHref} />}
      </div>
      {editor && toc && <Outline editor={editor} scroller={scroller} />}
      {editor && !readOnly && <Typeahead editor={editor} engine={engine} pageId={session.id} pickImage={pickImage} />}
      {editor && !readOnly && <Bubble editor={editor} openHref={openHref} />}
      {editor && !readOnly && <Equation editor={editor} />}
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={async (ev) => { for (const f of [...(ev.target.files ?? [])].filter(isImage)) try { editor?.commands.insertContent({ type: 'image', attrs: { src: await uploadImage(f), alt: f.name } }); } catch (err: any) { toast(err.message, 'bad'); } ev.target.value = ''; }} />
    </section>
  );
});

/**
 * Re-renders after the editor's selection or content changes, at most once per `delay`, and only if `look` gives a
 * new answer. React reads through the whole document each time it updates the screen, so on a long page this matters.
 */
function useEditorTick(editor: Editor, delay = 0, look?: () => string) {
  const [, set] = useState<string | number>(0);
  useEffect(() => {
    let t = 0;
    const go = () => { if (!t) t = window.setTimeout(() => { t = 0; set(look ?? ((n) => +n + 1)); }, delay || 16); };
    editor.on('transaction', go);
    return () => { editor.off('transaction', go); clearTimeout(t); };
  }, [editor, delay]);
}

const MARKED = ['heading', 'codeBlock', 'blockquote', 'bold', 'italic', 'underline', 'strike', 'highlight', 'code', 'bulletList', 'orderedList', 'taskList', 'table'];
function DocBar({ editor, engine, toc, setToc, pickImage }: { editor: Editor; engine: Engine; toc: boolean; setToc(b: boolean): void; pickImage(): void }) {
  useEditorTick(editor, 60, () => MARKED.map((n) => (editor.isActive(n) ? n + (n === 'heading' ? editor.getAttributes(n).level : '') : '')).join() + Object.values(lookOf(editor)));
  const theme = useTheme(), look = lookOf(editor);
  const on = (n: string, a?: any) => editor.isActive(n, a);
  const c = () => editor.chain().focus();
  const kind = on('heading', { level: 1 }) ? 'Heading 1' : on('heading', { level: 2 }) ? 'Heading 2' : on('heading', { level: 3 }) ? 'Heading 3' : on('codeBlock') ? 'Code' : on('blockquote') ? 'Quote' : 'Text';
  const figures = () => [...engine.scene.els.values()].filter((e) => e.type === 'figure' || e.type === 'diagram' || e.type === 'table');
  return (
    <div className="docbar" role="toolbar" aria-label="Text formatting">
      <Menu label={<>{kind}<ChevronDown size={13} /></>} title="Text style" className="wide" items={[
        { label: 'Text', icon: Pilcrow, run: () => c().setParagraph().run() }, { label: 'Heading 1', icon: Heading1, keys: 'Ctrl Alt 1', run: () => c().setHeading({ level: 1 }).run() },
        { label: 'Heading 2', icon: Heading2, keys: 'Ctrl Alt 2', run: () => c().setHeading({ level: 2 }).run() }, { label: 'Heading 3', icon: Heading3, keys: 'Ctrl Alt 3', run: () => c().setHeading({ level: 3 }).run() },
        { label: 'Quote', icon: Quote, run: () => c().toggleBlockquote().run() }, { label: 'Callout', icon: Info, run: () => c().wrapIn('callout').run() }, { label: 'Code block', icon: SquareCode, keys: 'Ctrl Alt C', run: () => c().toggleNode('codeBlock', 'paragraph').run() },
      ]} />
      <i />
      <Colors text custom={false} title="Text colour" theme={theme} value={look.c ?? 'ink'} pick={(x) => recolor(editor, x)} />
      <Menu label={<ALargeSmall size={18} strokeWidth={1.9} />} title="Text size" items={[{ label: 'Larger', icon: AArrowUp, keys: 'Ctrl Shift >', run: () => resize(editor, 1) }, { label: 'Smaller', icon: AArrowDown, keys: 'Ctrl Shift <', run: () => resize(editor, -1) }, { label: 'Normal size', on: !look.fs, run: () => setSize(editor, null) }, { line: true }, ...[12, 14, 16, 18, 20, 24, 28, 32, 40, 48].map((n) => ({ label: String(n), on: look.fs === n, run: () => setSize(editor, n) }))]} />
      <Btn icon={Bold} title="Bold (Ctrl+B)" on={on('bold')} run={() => c().toggleBold().run()} />
      <Btn icon={Italic} title="Italic (Ctrl+I)" on={on('italic')} run={() => c().toggleItalic().run()} />
      <Btn icon={Underline} title="Underline (Ctrl+U)" on={on('underline')} run={() => c().toggleUnderline().run()} />
      <Btn icon={Strikethrough} title="Strikethrough (Ctrl+Shift+S)" on={on('strike')} run={() => c().toggleStrike().run()} />
      <Btn icon={Highlighter} title="Highlight (Ctrl+Shift+H)" on={on('highlight')} run={() => c().toggleHighlight().run()} />
      <Btn icon={Code} title="Inline code (Ctrl+E)" on={on('code')} run={() => c().toggleCode().run()} />
      <Btn icon={Sigma} title="Equation (Ctrl+Alt+M)" run={() => insertMath(editor)} />
      <i />
      <Btn icon={List} title="Bulleted list (Ctrl+Shift+8)" on={on('bulletList')} run={() => c().toggleBulletList().run()} />
      <Btn icon={ListOrdered} title="Numbered list (Ctrl+Shift+7)" on={on('orderedList')} run={() => c().toggleOrderedList().run()} />
      <Btn icon={ListChecks} title="Checklist (Ctrl+Shift+9)" on={on('taskList')} run={() => c().toggleTaskList().run()} />
      <i />
      <Menu label={<Plus size={16} />} title="Insert" items={() => [
        { label: 'Image', icon: ImageIcon, run: pickImage }, { label: 'Table', icon: TableIcon, keys: 'Ctrl Alt T', run: () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
        { label: 'Equation', icon: Sigma, keys: 'Ctrl Alt M', run: () => insertMath(editor, true) }, { label: 'Equation in the text', icon: Sigma, run: () => insertMath(editor, false) },
        { label: 'Divider', icon: Minus, run: () => c().setHorizontalRule().run() },
        ...(figures().length ? [{ head: 'From the canvas' }] : []), ...figures().slice(0, 30).map((f) => ({ label: titleOf(f, engine), icon: Shapes, run: () => { c().insertContent({ type: 'embed', attrs: { ref: f.id } }).run(); } })),
      ]} />
      {on('table') && <Menu label={<><TableIcon size={15} /><ChevronDown size={13} /></>} title="Table" items={[
        { label: 'Add row below', run: () => c().addRowAfter().run() }, { label: 'Add row above', run: () => c().addRowBefore().run() }, { label: 'Add column right', run: () => c().addColumnAfter().run() }, { label: 'Add column left', run: () => c().addColumnBefore().run() },
        { label: 'Header row', run: () => c().toggleHeaderRow().run() }, { label: 'Merge or split cells', run: () => c().mergeOrSplit().run() }, { label: 'Delete row', run: () => c().deleteRow().run() }, { label: 'Delete column', run: () => c().deleteColumn().run() }, { label: 'Delete table', icon: Trash, run: () => c().deleteTable().run() },
      ]} />}
      <span className="grow" />
      <Count editor={editor} />
      <Btn icon={ListTree} title="Outline" on={toc} run={() => setToc(!toc)} />
    </div>
  );
}
function Count({ editor }: { editor: Editor }) {
  useEditorTick(editor, 700);
  return <span className="count">{countWords(editor.state.doc).toLocaleString()} words</span>;
}

/** The box to write an equation in, while one is open. */
function Equation({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(0);
  useEffect(() => onEditMath(editor, () => setOpen((n) => n || Date.now())), [editor]);
  return open ? <DocMath key={open} editor={editor} close={() => setOpen(0)} /> : null;
}

function Outline({ editor, scroller }: { editor: Editor; scroller: React.RefObject<HTMLDivElement | null> }) {
  useEditorTick(editor, 400);
  const list = headingsOf(editor.state.doc), [at, setAt] = useState(-1);
  useEffect(() => {
    const s = scroller.current!;
    let t = 0;
    const f = () => { if (!t) t = window.setTimeout(() => { t = 0; const top = s.getBoundingClientRect().top + 60; let k = -1; for (const h of headingsOf(editor.state.doc)) { const el = topDom(editor, h.index); if (el && el.getBoundingClientRect().top < top) k = h.n; else break; } setAt(k); }, 80); };
    s.addEventListener('scroll', f, { passive: true }); f();
    return () => { s.removeEventListener('scroll', f); clearTimeout(t); };
  }, [editor]);
  return (
    <nav className="outline" aria-label="Outline">
      {list.length ? list.map((h) => <button key={h.n} data-level={h.level} aria-current={h.n === at || undefined} onClick={() => { const el = topDom(editor, h.index); el?.scrollIntoView({ block: 'start' }); requestAnimationFrame(() => el?.scrollIntoView({ block: 'start' })); }}>{h.text}</button>) : <p>Headings you add will be listed here.</p>}
    </nav>
  );
}

function Backlinks({ id, session, openHref }: { id: string; session: Session; openHref(h: string): void }) {
  const [list, setList] = useState<{ id: string; title: string }[]>([]);
  const pages = useLib((s) => s.pages);
  useEffect(() => { let live = true; const t = setTimeout(() => { api('GET', `/pages/${id}/backlinks`).then((l) => { if (live && Array.isArray(l)) setList(l); }).catch(() => {}); }, 300); return () => { live = false; clearTimeout(t); }; }, [id, session, pages]);
  if (!list.length) return null;
  return <aside className="backlinks"><h4>Linked from</h4>{list.map((p) => <a key={p.id} href={`#/p/${p.id}`} onClick={(e) => { e.preventDefault(); openHref(`#/p/${p.id}`); }}>{p.title}</a>)}</aside>;
}

function Bubble({ editor, openHref }: { editor: Editor; openHref(h: string): void }) {
  useEditorTick(editor, 30, () => { const { from, to, empty } = editor.state.selection, href = editor.getAttributes('link').href ?? ''; return empty && !href ? '' : [from, to, href, editor.isFocused, MARKED.map((n) => +editor.isActive(n)).join(''), lookOf(editor).c].join(); });
  const theme = useTheme();
  const [link, setLink] = useState<string | null>(null), [down, setDown] = useState(false);
  const { from, to, empty } = editor.state.selection;
  useEffect(() => { const d = (e: PointerEvent) => setDown(editor.view.dom.contains(e.target as Node)), u = () => setDown(false); window.addEventListener('pointerdown', d); window.addEventListener('pointerup', u); return () => { window.removeEventListener('pointerdown', d); window.removeEventListener('pointerup', u); }; }, [editor]);
  useEffect(() => setLink(null), [from, to]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k' && !editor.state.selection.empty && editor.isFocused) { e.preventDefault(); e.stopPropagation(); setLink(editor.getAttributes('link').href ?? ''); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [editor]);
  const href = editor.getAttributes('link').href as string | undefined;
  const text = editor.state.selection instanceof TextSelection && !editor.isActive('codeBlock');
  if (down || !text || (empty && !href) || (!editor.isFocused && link === null)) return null;
  let a, b;
  try { a = editor.view.coordsAtPos(from); b = editor.view.coordsAtPos(to); } catch { return null; }
  const pane = editor.view.dom.closest('.doc')!.getBoundingClientRect();
  if (a.top < pane.top + 40 || a.top > pane.bottom) return null;
  const c = () => editor.chain().focus();
  const x = Math.max(pane.left + 10, Math.min((a.left + (b.top === a.top ? b.right : a.right + 160)) / 2 - 120, pane.right - 330)), y = a.top - 46 < pane.top + 44 ? b.bottom + 8 : a.top - 46;
  const save = () => { const v = (link ?? '').trim(); if (v) c().extendMarkRange('link').setLink({ href: /^(https?:|mailto:|#|\/)/i.test(v) ? v : `https://${v}` }).run(); else c().extendMarkRange('link').unsetLink().run(); setLink(null); };
  return (
    <div className="bubble" style={{ left: x, top: y }} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('input')) e.preventDefault(); }}>
      {link !== null ? <form onSubmit={(e) => { e.preventDefault(); save(); }}><input autoFocus value={link} placeholder="Paste a link" aria-label="Link address" onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setLink(null); editor.commands.focus(); } }} /><button>Save</button></form>
        : empty && href ? <><a href={href} onClick={(e) => { e.preventDefault(); openHref(href); }}>{href.slice(0, 48)}</a><button onClick={() => setLink(href)}>Edit</button><button onClick={() => c().extendMarkRange('link').unsetLink().run()}>Remove</button></>
          : <><Colors text custom={false} title="Text colour" theme={theme} value={lookOf(editor).c ?? 'ink'} pick={(x) => recolor(editor, x)} /><Btn icon={Bold} title="Bold" on={editor.isActive('bold')} run={() => c().toggleBold().run()} /><Btn icon={Italic} title="Italic" on={editor.isActive('italic')} run={() => c().toggleItalic().run()} /><Btn icon={Strikethrough} title="Strikethrough" on={editor.isActive('strike')} run={() => c().toggleStrike().run()} /><Btn icon={Highlighter} title="Highlight" on={editor.isActive('highlight')} run={() => c().toggleHighlight().run()} /><Btn icon={Code} title="Inline code" on={editor.isActive('code')} run={() => c().toggleCode().run()} /><Btn icon={Sigma} title="Make it an equation" run={() => insertMath(editor)} /><Btn icon={Link2} title="Link (Ctrl+K)" on={!!href} run={() => setLink(href ?? '')} /><i /><Btn icon={Heading1} title="Heading 1" on={editor.isActive('heading', { level: 1 })} run={() => c().toggleHeading({ level: 1 }).run()} /><Btn icon={Heading2} title="Heading 2" on={editor.isActive('heading', { level: 2 })} run={() => c().toggleHeading({ level: 2 }).run()} /></>}
    </div>
  );
}

interface Pick { label: string; hint?: string; icon: any; run(e: Editor): void; words?: string; head?: string }
/** The / menu and the + or [[ link menu. */
function Typeahead({ editor, engine, pageId, pickImage }: { editor: Editor; engine: Engine; pageId: string; pickImage(): void }) {
  const [st, setSt] = useState<{ kind: '/' | '+'; q: string; from: number; x: number; y: number; up: boolean } | null>(null);
  const [i, setI] = useState(0), shut = useRef<number>(-1), box = useRef<HTMLDivElement>(null);
  const pages = useLib((s) => s.pages);
  useSyncExternalStore(engine.subscribe, engine.changes);
  useEffect(() => {
    const f = () => {
      const { $from, empty } = editor.state.selection;
      if (!empty || !editor.isEditable || $from.parent.type.spec.code || !$from.parent.isTextblock) return setSt(null);
      const text = $from.parent.textBetween(Math.max(0, $from.parentOffset - 60), $from.parentOffset, undefined, '\ufffc');
      const m = /(?:^|\s)(\/|\+|\[\[)([^\n/[\]]{0,40})$/.exec(text);
      if (!m || (m[1] === '/' && /\s\s|\s$/.test(m[2])) || (m[1] === '+' && /^\s|\s\s/.test(m[2]))) return setSt(null);
      const from = $from.pos - m[1].length - m[2].length;
      if (shut.current === from) return setSt(null);
      const c = editor.view.coordsAtPos(from), up = c.bottom + 330 > innerHeight;
      setSt({ kind: m[1] === '/' ? '/' : '+', q: m[2].toLowerCase(), from, x: c.left, y: up ? c.top - 6 : c.bottom + 6, up });
      setI(0);
    };
    const upd = ({ transaction }: any) => { if (transaction.docChanged || transaction.selectionSet) f(); };
    const blur = () => setTimeout(() => { if (!editor.isFocused) setSt(null); }, 150); // it may be back already, with the next thing being typed
    editor.on('transaction', upd); editor.on('blur', blur);
    return () => { editor.off('transaction', upd); editor.off('blur', blur); };
  }, [editor]);

  const items = useMemo<Pick[]>(() => {
    if (!st) return [];
    if (st.kind === '/') {
      const put = (n: any) => (e: Editor) => { e.chain().focus().insertContent(n).run(); };
      const all: Pick[] = [
        { label: 'Heading 1', icon: Heading1, words: 'title h1', run: (e) => e.chain().focus().setHeading({ level: 1 }).run() }, { label: 'Heading 2', icon: Heading2, words: 'h2', run: (e) => e.chain().focus().setHeading({ level: 2 }).run() }, { label: 'Heading 3', icon: Heading3, words: 'h3', run: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
        { label: 'Bulleted list', icon: List, words: 'ul points', run: (e) => e.chain().focus().toggleBulletList().run() }, { label: 'Numbered list', icon: ListOrdered, words: 'ol', run: (e) => e.chain().focus().toggleOrderedList().run() }, { label: 'Checklist', icon: ListChecks, words: 'todo task', run: (e) => e.chain().focus().toggleTaskList().run() },
        { label: 'Code block', icon: SquareCode, words: 'snippet', run: (e) => e.chain().focus().setNode('codeBlock').run() }, { label: 'Table', icon: TableIcon, words: 'grid', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() }, { label: 'Image', icon: ImageIcon, words: 'picture photo', run: pickImage },
        { label: 'Equation', icon: Sigma, words: 'formula maths math latex tex fraction integral chemistry', run: (e) => insertMath(e, true) }, { label: 'Equation in the text', icon: Sigma, words: 'inline formula maths math latex tex', run: (e) => insertMath(e, false) },
        { label: 'Callout', icon: Info, words: 'note tip warning', run: (e) => e.chain().focus().wrapIn('callout').run() }, { label: 'Quote', icon: Quote, words: 'blockquote', run: (e) => e.chain().focus().toggleBlockquote().run() }, { label: 'Divider', icon: Minus, words: 'line rule', run: (e) => e.chain().focus().setHorizontalRule().run() },
        { label: 'Today’s date', icon: CalendarDays, words: 'date time', run: put(new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) + ' ') },
        ...[...engine.scene.els.values()].filter((x) => x.type === 'figure' || x.type === 'diagram' || x.type === 'table').map((x): Pick => ({ label: titleOf(x, engine), hint: 'From the canvas', icon: Shapes, words: `${x.type === 'table' ? 'table' : 'figure diagram'} embed canvas`, run: put([{ type: 'embed', attrs: { ref: x.id } }]) })),
      ];
      return all.filter((p) => `${p.label} ${p.words ?? ''}`.toLowerCase().includes(st.q)).slice(0, 40);
    }
    const link = (attrs: any) => (e: Editor) => { e.chain().focus().insertContent([{ type: 'pageLink', attrs }, { type: 'text', text: ' ' }]).run(); };
    const out: Pick[] = [];
    for (const p of [...pages.values()].filter((x) => x.id !== pageId && !x.archived && x.title.toLowerCase().includes(st.q)).sort((a, b) => b.updated - a.updated).slice(0, 12)) out.push({ label: p.title, hint: p.folder || 'Page', icon: Pilcrow, run: link({ page: p.id, label: p.title }) });
    for (const h of headingsOf(editor.state.doc)) if (h.text.toLowerCase().includes(st.q) && out.length < 24) out.push({ label: h.text, hint: 'Heading here', icon: Heading2, run: link({ at: `h:${h.text}`, label: h.text }) });
    for (const f of engine.scene.els.values()) if (f.type === 'figure' && f.name.toLowerCase().includes(st.q) && out.length < 34) out.push({ label: f.name, hint: 'On the canvas', icon: Shapes, run: link({ at: f.id, label: f.name }) });
    return out;
  }, [st, pages, engine.changes()]);

  const choose = (p: Pick) => { if (!st) return; editor.chain().focus().deleteRange({ from: st.from, to: editor.state.selection.from }).run(); setSt(null); p.run(editor); };
  const ref = useRef({ st, items, i, choose });
  ref.current = { st, items, i, choose };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const r = ref.current;
      if (!r.st || !r.items.length || !editor.isFocused) return;
      if (e.key === 'ArrowDown') setI((r.i + 1) % r.items.length); else if (e.key === 'ArrowUp') setI((r.i - 1 + r.items.length) % r.items.length);
      else if (e.key === 'Enter' || e.key === 'Tab') r.choose(r.items[r.i]); else if (e.key === 'Escape') { shut.current = r.st.from; setSt(null); } else return;
      e.preventDefault(); e.stopPropagation();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [editor]);
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [i]);
  if (!st || !items.length) return null;
  return (
    <div ref={box} className="pop typeahead" role="listbox" style={{ left: Math.min(st.x, innerWidth - 300), ...(st.up ? { bottom: innerHeight - st.y } : { top: st.y }) }}>
      {items.map((p, n) => <button key={n} role="option" aria-selected={n === i} onMouseDown={(e) => { e.preventDefault(); choose(p); }} onMouseMove={() => setI(n)}><p.icon size={16} /><span>{p.label}</span>{p.hint && <small>{p.hint}</small>}</button>)}
    </div>
  );
}
export { hrefOf };
