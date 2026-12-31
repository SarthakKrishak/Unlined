import { getSchema } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { DOMSerializer, Node as PMNode } from '@tiptap/pm/model';
import type { Block, El } from '../../shared/types.ts';
import { looksLikeMaths } from '../math/words.ts';
import { extensions } from './extensions.ts';

let mgr: MarkdownManager | null = null;
const manager = () => (mgr ??= new MarkdownManager({ extensions: extensions(null) }));
const schema = () => (sch ??= getSchema(extensions(null)));
let sch: ReturnType<typeof getSchema> | null = null;

export function parseMarkdown(md: string): Block[] {
  const j = manager().parse(md.replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''));
  const list = (j.content ?? []) as Block[];
  // Images on their own line arrive wrapped in a paragraph; here they are blocks of their own.
  return list.flatMap((b) => {
    if (b.type !== 'paragraph' || !b.content?.some((c) => c.type === 'image')) return [b];
    const out: Block[] = [];
    let run: Block[] = [];
    const end = () => { if (run.some((r) => r.text?.trim() || r.type !== 'text')) out.push({ ...b, content: run }); run = []; };
    for (const c of b.content) if (c.type === 'image') { end(); out.push(c); } else run.push(c);
    end();
    return out;
  });
}
/** A table from the canvas as one of the document. */
const tableBlock = (cells: string[][], head: boolean): Block => ({ type: 'table', content: cells.map((r, i) => ({ type: 'tableRow', content: r.map((s) => ({ type: head && !i ? 'tableHeader' : 'tableCell', content: [{ type: 'paragraph', ...(s ? { content: [{ type: 'text', text: s.replace(/\s*\n\s*/g, ' ') }] } : {}) }] })) })) });
export function toMarkdown(doc: Block[], els: Map<string, El> = new Map(), title?: string): string {
  // Diagrams travel as their code, so nothing is lost outside the app.
  const swap = (b: Block): Block => {
    if (b.type === 'embed') { const e = els.get(b.attrs?.ref); if (e?.type === 'diagram') return { type: 'codeBlock', attrs: { language: `unlined-${e.kind}` }, content: [{ type: 'text', text: e.code }] }; if (e?.type === 'table') return tableBlock(e.cells, e.head); return { ...b, attrs: { ...b.attrs, label: b.attrs?.label ?? (e?.type === 'figure' ? e.name : null) } }; }
    return b.content ? { ...b, content: b.content.map(swap) } : b;
  };
  const md = manager().serialize({ type: 'doc', content: doc.map(swap) as any });
  return (title ? `# ${title}\n\n` : '') + md.trim() + '\n';
}
export function toHtml(doc: Block[]): string {
  const node = PMNode.fromJSON(schema(), { type: 'doc', content: doc.length ? doc : [{ type: 'paragraph' }] });
  const d = document.createElement('div');
  d.append(DOMSerializer.fromSchema(schema()).serializeFragment(node.content));
  return d.innerHTML;
}
/** Pasted plain text is treated as markdown only when it clearly is. */
export function looksLikeMarkdown(t: string): boolean {
  let n = 0;
  if (/^#{1,3} \S/m.test(t)) n += 2;
  if (/^```/m.test(t)) n += 2;
  if (/^\|.+\|\s*\n\|[ :|-]+\|/m.test(t)) n += 2;
  if ((t.match(/^\s*([-*+]|\d+\.) \S/gm) ?? []).length > 1) n += 2;
  if (/^\s*[-*] \[[ x]\] /m.test(t)) n += 2;
  if (/\*\*[^*\n]+\*\*/.test(t)) n++;
  if (/\[[^\]\n]+\]\([^)\n]+\)/.test(t)) n++;
  if (/^> /m.test(t)) n++;
  if (/^\s*(\$\$|\\\[)/m.test(t) || /\\\([^\n]+?\\\)/.test(t)) n += 2;
  for (const m of t.matchAll(/\$([^$\n]+)\$(?!\d)/g)) if (/[\\^_=]/.test(m[1]) && looksLikeMaths(m[1])) { n += 2; break; }
  return n >= 2;
}
