// The code editor for diagrams.
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from '@codemirror/commands';
import { bracketMatching, HighlightStyle, indentUnit, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { linter, type Diagnostic } from '@codemirror/lint';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { memo, useEffect, useRef, useState } from 'react';
import { BookOpen, Copy, RotateCcw, X } from 'lucide-react';
import type { DiagramEl } from '../../shared/types.ts';
import { BLOCKS, settingsFor, SETTINGS, SHAPES } from '../diagram/parse.ts';
import { GUIDE, KINDS, STARTERS } from '../diagram/starters.ts';
import { modelOf } from '../diagram/store.ts';
import { Btn, confirmDo, toast } from '../ui/kit.tsx';
import { COLOR_NAMES } from './colors.ts';
import type { Engine } from './engine.ts';
import { searchIcons } from './icons.ts';

const words = new Set([...Object.keys(SETTINGS).map((k) => k.toLowerCase()), ...BLOCKS, 'title', 'legend', 'activate', 'deactivate', 'order']);
const lang = StreamLanguage.define<{ props: boolean; label: boolean }>({
  startState: () => ({ props: false, label: false }),
  token(s, st) {
    if (s.sol()) { st.label = false; st.props = false; }
    if (s.eatSpace()) return null;
    if (s.match('//')) { s.skipToEnd(); return 'comment'; }
    if (s.match(/^"(?:\\.|[^"])*"?/)) return 'string';
    if (s.eat('[')) { st.props = true; return 'bracket'; }
    if (s.eat(']')) { st.props = false; return 'bracket'; }
    if (s.match(/^[{}]/)) return 'brace';
    if (st.props) { if (s.match(/^[\w-]+(?=\s*:)/)) return 'propertyName'; if (s.match(/^#[0-9a-f]+/i)) return 'number'; if (s.match(/^[^,\]:\s]+/)) return 'atom'; s.next(); return 'punctuation'; }
    if (!st.label && s.match(/^(<-->|<--|-->|<>|--(?=\s)|[<>]|-(?=\s))/)) return 'operator';
    if (s.eat(':')) { st.label = true; return 'punctuation'; }
    if (st.label) { s.match(/^[^[{]+/) || s.next(); return 'string'; }
    const first = /^\s*$/.test(s.string.slice(0, s.start));
    const m = s.match(/^[^\s<>:[\]{}",]+/) as RegExpMatchArray | null;
    if (m) return first && words.has(m[0].toLowerCase()) ? 'keyword' : 'variableName';
    s.next();
    return null;
  },
  languageData: { commentTokens: { line: '//' }, closeBrackets: { brackets: ['[', '{', '"'] } },
});
const look = HighlightStyle.define([
  { tag: t.comment, color: 'var(--muted)', fontStyle: 'italic' }, { tag: t.string, color: 'var(--c-green)' }, { tag: t.keyword, color: 'var(--c-pink)', fontWeight: '600' }, { tag: t.propertyName, color: 'var(--c-violet)' },
  { tag: t.atom, color: 'var(--c-orange)' }, { tag: t.number, color: 'var(--c-orange)' }, { tag: t.operator, color: 'var(--accent)', fontWeight: '700' }, { tag: t.variableName, color: 'var(--text)' }, { tag: [t.bracket, t.brace, t.punctuation], color: 'var(--muted)' },
]);

export const CodePanel = memo(function CodePanel({ engine, id, close }: { engine: Engine; id: string; close(): void }) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null), typed = useRef(''), el = engine.scene.get(id) as DiagramEl | undefined;
  const [guide, setGuide] = useState(false), [, tick] = useState(0), kind = el?.kind ?? 'flow';

  useEffect(() => {
    const now = () => engine.scene.get(id) as DiagramEl | undefined;
    typed.current = now()?.code ?? '';
    let timer = 0;
    const push = () => { clearTimeout(timer); timer = 0; const e = now(); if (e && e.code !== typed.current) engine.scene.change(new Map([[id, { ...e, code: typed.current }]]), { merge: `code${id}` }); };
    const complete = (c: CompletionContext) => {
      const line = c.state.doc.lineAt(c.pos), before = line.text.slice(0, c.pos - line.from), inProps = before.lastIndexOf('[') > before.lastIndexOf(']');
      const kv = inProps && /(\w+)\s*:\s*([^,[\]]*)$/.exec(before);
      if (kv) {
        const from = c.pos - kv[2].length, k = kv[1];
        if (k === 'icon') return { from, options: searchIcons(kv[2], 80).map((x) => ({ label: x.name, detail: x.group })), filter: false };
        const vals = k === 'color' ? COLOR_NAMES : k === 'shape' ? SHAPES : k === 'type' ? ['activity', 'event', 'gateway'] : SETTINGS[k];
        return vals ? { from, options: vals.map((v) => ({ label: v })) } : null;
      }
      if (inProps) { const w = c.matchBefore(/\w*/)!; return { from: w.from, options: ['icon', 'color', 'label', 'link', 'shape', 'type', 'colorMode', 'styleMode', 'typeface', 'textSize', 'wrap', 'connectorStyle'].filter((p) => (p !== 'type' || kind === 'bpmn') && (p !== 'shape' || kind === 'flow')).map((p) => ({ label: p, apply: `${p}: `, type: 'property' })) }; }
      const set = /^\s*(\w+)\s+(\w*)$/.exec(before), key = set && settingsFor(kind).find((k) => k.toLowerCase() === set[1].toLowerCase());
      if (set && key) return { from: c.pos - set[2].length, options: SETTINGS[key].map((v) => ({ label: v })) };
      const w = c.matchBefore(/[^\s<>:,{}[\]"][^<>:,{}[\]"]*/);
      if (!w && !c.explicit) return null;
      const start = /^\s*\S*$/.test(before);
      return { from: w?.from ?? c.pos, options: [...[...modelOf({ kind, code: c.state.doc.toString() }).nodes.keys()].filter((n) => n !== w?.text).map((n) => ({ label: n, type: 'variable' })), ...(start ? [...settingsFor(kind), 'title', 'legend', ...(kind === 'sequence' ? [...BLOCKS, 'activate', 'deactivate', 'order'] : [])].map((k) => ({ label: k, type: 'keyword' })) : [])] };
    };
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: typed.current,
        extensions: [
          lineNumbers(), history(), drawSelection(), highlightActiveLine(), bracketMatching(), closeBrackets(), indentUnit.of('  '), lang, syntaxHighlighting(look), EditorView.lineWrapping,
          autocompletion({ override: [complete], icons: false }),
          linter((x) => modelOf({ kind, code: x.state.doc.toString() }).problems.map((p): Diagnostic => ({ from: Math.min(p.from, x.state.doc.length), to: Math.min(p.to, x.state.doc.length), severity: p.severity, message: p.message })), { delay: 250 }),
          keymap.of([{ key: 'Mod-/', run: toggleComment }, { key: 'Escape', run: () => { close(); return true; } }, ...closeBracketsKeymap, ...completionKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.contentAttributes.of({ 'aria-label': 'Diagram code', spellcheck: 'false' }),
          EditorView.updateListener.of((u) => { if (u.docChanged) { typed.current = u.state.doc.toString(); clearTimeout(timer); timer = window.setTimeout(push, 90); } }),
        ],
      }),
    });
    view.current = v;
    v.focus();
    // Undo on the canvas or a change from another window shows up here too.
    const off = engine.scene.subscribe((c) => { if (!c.has(id)) return; const e = now(); if (!e) return close(); if (!timer && e.code !== typed.current) { typed.current = e.code; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: e.code } }); clearTimeout(timer); timer = 0; } tick((n) => n + 1); });
    // Picking a node on the canvas finds it in the code.
    let node: string | null = null;
    const off2 = engine.subscribe(() => { if (engine.node === node || !engine.sel.has(id)) return; node = engine.node; const at = node ? modelOf({ kind, code: typed.current }).nodes.get(node)?.at : undefined; if (at !== undefined && at <= v.state.doc.length && !v.hasFocus) v.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }) }); });
    return () => { off(); off2(); if (timer) push(); v.destroy(); };
  }, [id, kind]);

  if (!el) return null;
  const k = KINDS.find((x) => x.kind === kind)!;
  const example = async () => { const v = view.current!; if (typed.current.trim() && typed.current !== STARTERS[kind] && !(await confirmDo('Replace the code?', 'The example takes the place of what is written now. Undo brings it back.', 'Replace', false))) return; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: STARTERS[kind] } }); };
  return (
    <aside className="codepanel" data-scroll aria-label="Diagram code" onKeyDown={(e) => e.stopPropagation()}>
      <header><strong>{k.name}</strong><span className="grow" />
        {el.moved && Object.keys(el.moved).length > 0 && <Btn icon={RotateCcw} title="Undo manual moves and use the automatic layout" run={() => { const n = { ...el }; delete n.moved; engine.scene.change(new Map([[id, n]])); }} />}
        <Btn icon={Copy} title="Copy code" run={() => void navigator.clipboard.writeText(typed.current).then(() => toast('Code copied'))} />
        <Btn icon={BookOpen} title="Quick reference" on={guide} run={() => setGuide(!guide)} />
        <Btn icon={X} title="Close (Esc)" run={close} /></header>
      <div ref={host} className="cm" />
      {guide && <div className="guide"><h4>Quick reference</h4><dl>{GUIDE[kind].map(([a, b]) => <div key={a}><dt><code>{a}</code></dt><dd>{b}</dd></div>)}</dl><button className="plain" onClick={example}>Load the example</button></div>}
    </aside>
  );
});
