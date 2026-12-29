import { common, createLowlight } from 'lowlight';
import type { Theme } from '../canvas/colors.ts';

const low = createLowlight(common);
export const LANGS = ['plain', ...low.listLanguages().sort()];
const SHORT: Record<string, string> = { js: 'javascript', jsx: 'javascript', mjs: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', sh: 'bash', zsh: 'bash', console: 'shell', html: 'xml', svg: 'xml', vue: 'xml', yml: 'yaml', md: 'markdown', rb: 'ruby', rs: 'rust', cs: 'csharp', 'c#': 'csharp', 'c++': 'cpp', h: 'c', golang: 'go', jsonc: 'json', kt: 'kotlin', toml: 'ini', make: 'makefile', text: 'plain', txt: 'plain', postgres: 'sql', postgresql: 'sql', mysql: 'sql' };
/** The name we use for a language. Unknown ones are kept as written, and simply not coloured. */
export const langOf = (s: string | null | undefined): string => { const n = (s ?? '').trim().split(/[\s{]/)[0].toLowerCase(); return !n ? 'plain' : SHORT[n] ?? n; };
export type Token = [text: string, cls: string];
const cache = new Map<string, Token[]>();

export function tokensOf(code: string, lang: string): Token[] {
  const key = `${lang}\n${code}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out: Token[] = [];
  if (code.length > 60_000 || !low.registered(lang)) out.push([code, '']);
  else {
    const walk = (n: any, cls: string) => {
      if (n.type === 'text') out.push([n.value, cls]);
      else for (const c of n.children ?? []) walk(c, n.properties?.className?.[0] ?? cls);
    };
    walk(low.highlight(lang, code), '');
  }
  if (cache.size > 400) cache.clear();
  cache.set(key, out);
  return out;
}
const C: Record<string, [string, string]> = {
  keyword: ['#A2387A', '#EE9BCB'], built_in: ['#2B68B4', '#8DBBF0'], type: ['#0B7A66', '#6BD0BC'], literal: ['#B2520B', '#F0AC6B'], number: ['#B2520B', '#F0AC6B'], string: ['#2F7D42', '#8BD29B'], regexp: ['#2F7D42', '#8BD29B'],
  comment: ['#717171', '#8C8C8C'], doctag: ['#717171', '#8C8C8C'], meta: ['#717171', '#8C8C8C'], title: ['#2B68B4', '#8DBBF0'], attr: ['#6A4BB8', '#B9A5EF'], attribute: ['#6A4BB8', '#B9A5EF'], property: ['#6A4BB8', '#B9A5EF'], variable: ['#B2520B', '#F0AC6B'], name: ['#A2387A', '#EE9BCB'],
  'selector-tag': ['#A2387A', '#EE9BCB'], 'selector-class': ['#6A4BB8', '#B9A5EF'], symbol: ['#B2520B', '#F0AC6B'], section: ['#2B68B4', '#8DBBF0'], addition: ['#2F7D42', '#8BD29B'], deletion: ['#C2412F', '#EE8474'], tag: ['#A2387A', '#EE9BCB'],
};
export function tokenColor(cls: string, theme: Theme): string | null {
  const c = C[cls.replace(/^hljs-/, '').replace(/_$/, '')];
  return c ? c[theme === 'light' ? 0 : 1] : null;
}
