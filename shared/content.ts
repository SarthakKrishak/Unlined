// Pure helpers over page content, used on both sides of the wire.
import type { Block, DocHunk, El, Patch } from './types.ts';

export function uid(len = 12): string {
  const abc = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (let i = 0; i < len; i++) s += abc[bytes[i] % 62];
  return s;
}

/** Applies hunks to a list. Works for parsed blocks and for pre-serialised strings alike. */
export function applyHunks<T>(list: T[], hunks: DocHunk[], conv: (b: Block) => T): T[] {
  let out = list;
  const sorted = [...hunks].sort((a, b) => b.at - a.at);
  for (const h of sorted) {
    if (h.at < 0 || h.del < 0 || h.at + h.del > list.length) throw new Error('Patch does not fit this page');
    out = out.slice(0, h.at).concat(h.ins.map(conv), out.slice(h.at + h.del));
  }
  return out;
}

/** Finds what changed between two lists of immutable items by comparing references. */
export function diffList<T>(prev: readonly T[], next: readonly T[], ser: (t: T) => Block): DocHunk[] {
  if (prev.length === next.length) {
    const hunks: DocHunk[] = [];
    for (let i = 0; i < next.length; i++) {
      if (prev[i] === next[i]) continue;
      const at = i;
      const ins: Block[] = [];
      while (i < next.length && prev[i] !== next[i]) ins.push(ser(next[i++]));
      hunks.push({ at, del: ins.length, ins });
    }
    return hunks;
  }
  let a = 0;
  const min = Math.min(prev.length, next.length);
  while (a < min && prev[a] === next[a]) a++;
  let e = 0;
  while (e < min - a && prev[prev.length - 1 - e] === next[next.length - 1 - e]) e++;
  return [{ at: a, del: prev.length - a - e, ins: next.slice(a, next.length - e).map(ser) }];
}

export function isEmptyPatch(p: Patch): boolean {
  return !p.doc?.length && !p.put?.length && !p.del?.length;
}

function walk(b: Block, out: string[], links: Set<string>) {
  if (b.text) out.push(b.text);
  if (b.type === 'pageLink' && b.attrs) {
    if (b.attrs.label) out.push(String(b.attrs.label));
    if (b.attrs.page) links.add(String(b.attrs.page));
  }
  if ((b.type === 'inlineMath' || b.type === 'blockMath') && b.attrs?.latex) { out.push(String(b.attrs.latex)); if (b.type === 'blockMath') out.push('\n'); }
  if (b.marks) for (const m of b.marks) {
    const id = pageIdFromHref(m.attrs?.href);
    if (id) links.add(id);
  }
  if (b.content) {
    for (const c of b.content) walk(c, out, links);
    out.push('\n');
  }
}

/** Page links are stored as ordinary hrefs of the form `#/p/<id>`. */
export function pageIdFromHref(href: unknown): string | null {
  const m = typeof href === 'string' ? /#\/p\/([\w-]+)/.exec(href) : null;
  return m ? m[1] : null;
}

/** Everything a person could search for on a page, plus the pages it links to. */
export function extractText(doc: Block[], els: El[]): { text: string; links: string[] } {
  const out: string[] = [];
  const links = new Set<string>();
  for (const b of doc) walk(b, out, links);
  for (const e of els) {
    if (e.type === 'diagram') { if (e.name) out.push(e.name); out.push(e.code); }
    else if (e.type === 'code') out.push(e.code);
    else if (e.type === 'figure') out.push(e.name);
    else if (e.type === 'icon' || e.type === 'line') { if (e.label) out.push(e.label); }
    else if (e.type === 'table') { for (const r of e.cells ?? []) out.push(r.join(' '), '\n'); }
    else if ('text' in e && e.text) out.push(e.text);
    const id = pageIdFromHref(e.link);
    if (id) links.add(id);
    out.push('\n');
  }
  return { text: out.join(' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(), links: [...links] };
}
