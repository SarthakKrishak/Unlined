import { useState } from 'react';
import type { El } from '../../shared/types.ts';
import type { Engine } from '../canvas/engine.ts';
import { COLOR_NAMES, ink } from '../canvas/colors.ts';
import { toPng, toSvg } from '../canvas/export.ts';
import { addressOf } from '../lib/api.ts';
import { download } from '../lib/download.ts';
import type { Session } from '../lib/session.ts';
import { mathSvg } from '../math/draw.ts';
import { ensureMaths } from '../math/store.ts';
import { Pick } from './Dialogs.tsx';
import { attempt, Dialog, toast } from './kit.tsx';

export function ExportDialog({ session, engine, close }: { session: Session; engine: Engine; close(): void }) {
  const hasSel = engine.sel.size > 0, hasCanvas = engine.scene.els.size > 0;
  const [area, setArea] = useState<'canvas' | 'selection' | 'doc' | 'page'>(hasSel ? 'selection' : hasCanvas ? 'canvas' : 'doc'), [kind, setKind] = useState<'png' | 'svg' | 'pdf' | 'md' | 'html' | 'fold'>(hasCanvas ? 'png' : 'md'), [scale, setScale] = useState<'1' | '2' | '3'>('2'), [bg, setBg] = useState<'paper' | 'clear'>('paper'), [tone, setTone] = useState(engine.theme), [busy, setBusy] = useState(false);
  const canvas = area === 'canvas' || area === 'selection';
  const kinds: [typeof kind, string][] = canvas ? [['png', 'PNG'], ['svg', 'SVG'], ['pdf', 'PDF']] : area === 'doc' ? [['md', 'Markdown'], ['html', 'HTML'], ['pdf', 'PDF']] : [['fold', 'Unlined file'], ['pdf', 'PDF']];
  const k = kinds.some(([x]) => x === kind) ? kind : kinds[0][0], name = session.meta.title.replace(/[<>:"/\\|?*]/g, ' ').trim() || 'page';
  const parts = (): El[] => (area === 'selection' ? [...engine.scene.expand(engine.sel, true)].map((i) => engine.scene.get(i)!).sort((a, b) => a.z - b.z) : engine.scene.list);
  const run = async () => {
    setBusy(true);
    const ok = await attempt(async () => {
      const o = { theme: tone, background: bg === 'paper' };
      if (k === 'png') download(await toPng(parts(), { ...o, scale: +scale }), `${name}.png`);
      else if (k === 'svg') download((await toSvg(parts(), o)).svg, `${name}.svg`, 'image/svg+xml');
      else if (k === 'md') { const { toMarkdown } = await import('../doc/markdown.ts'); download(toMarkdown(session.blocks(), engine.scene.els, session.meta.title), `${name}.md`, 'text/markdown'); }
      else if (k === 'html') download(await pageHtml(session, engine), `${name}.html`, 'text/html');
      else if (k === 'fold') download(JSON.stringify({ format: 'unlined/1', meta: session.meta, rev: 0, doc: session.blocks(), canvas: engine.scene.list }), `${name}.unlined`, 'application/json');
      else await print(canvas ? `<div class="sheet">${(await toSvg(parts(), { theme: 'light', background: false })).svg}</div>` : await docBody(session, engine) + (area === 'page' && engine.scene.els.size ? `<div class="sheet break">${(await toSvg(engine.scene.list, { theme: 'light', background: false })).svg}</div>` : ''), session.meta.title);
      return true;
    });
    setBusy(false);
    if (ok) { close(); if (k !== 'pdf') toast('Exported'); }
  };
  return <Dialog title="Export" close={close} foot={<><button className="plain" onClick={close}>Cancel</button><button className="main" disabled={busy || (canvas && !hasCanvas)} onClick={() => void run()}>{busy ? 'Working…' : k === 'pdf' ? 'Continue to PDF' : 'Export'}</button></>}>
    <Pick name="What" value={area} set={setArea} opts={[['canvas', 'Whole canvas'], ...(hasSel ? [['selection', 'Selection'] as ['selection', string]] : []), ['doc', 'Document'], ['page', 'Everything']]} />
    <Pick name="File type" value={k} set={setKind} opts={kinds} />
    {canvas && k === 'png' && <Pick name="Size" value={scale} set={setScale} opts={[['1', '1×'], ['2', '2×'], ['3', '3×']]} />}
    {canvas && k !== 'pdf' && <><Pick name="Background" value={bg} set={setBg} opts={[['paper', 'Paper'], ['clear', 'Transparent']]} /><Pick name="Colours" value={tone} set={setTone} opts={[['light', 'Light'], ['dark', 'Dark']]} /></>}
    {canvas && !hasCanvas && <p>The canvas is empty.</p>}
  </Dialog>;
}
async function docBody(session: Session, engine: Engine): Promise<string> {
  const { toHtml } = await import('../doc/markdown.ts'), { embedParts } = await import('../doc/embed.ts');
  const d = document.implementation.createHTMLDocument(''), root = d.createElement('main');
  root.innerHTML = toHtml(session.blocks());
  for (const n of root.querySelectorAll<HTMLElement>('[data-embed]')) { const e = engine.scene.get(n.dataset.embed!); if (!e) { n.remove(); continue; } const p = embedParts(engine, e); if (p.list.length) n.innerHTML = (await toSvg(p.list, { theme: 'light', background: false }, e.type === 'diagram' ? undefined : p.box)).svg; }
  for (const n of root.querySelectorAll<HTMLElement>('[data-type$="-math"]')) { const s = n.dataset.latex ?? '', a = s.trim() ? await ensureMaths(s, n.dataset.type === 'block-math') : null; if (!a) n.remove(); else if ('w' in a) n.innerHTML = mathSvg(a, s); }
  for (const i of root.querySelectorAll('img')) { const s = i.getAttribute('src')!; if (s.startsWith('/assets/')) { const b = await (await fetch(await addressOf(s))).blob(); i.src = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(b); }); } if (i.dataset.width) i.style.width = `${i.dataset.width}%`; }
  const h = d.createElement('h1'); h.className = 'title'; h.textContent = session.meta.title;
  root.prepend(h);
  return root.outerHTML;
}
const PRINT = `[data-type=block-math]{text-align:center;margin:1.1rem 0;break-inside:avoid}[data-type$=-math] svg{max-width:none}body{font:16px/1.6 "Segoe UI",system-ui,sans-serif;color:#171717;margin:0}main{max-width:46rem;margin:2rem auto;padding:0 1rem}h1,h2,h3{line-height:1.25;break-after:avoid}.title{font-size:2.200rem}pre{background:#F3F5F4;padding:1rem;border-radius:6px;white-space:pre-wrap;font:13px/1.5 Consolas,monospace}table{border-collapse:collapse;width:100%}td,th{border:1px solid #C9D2CF;padding:.4rem .6rem;text-align:left;vertical-align:top}img,svg{max-width:100%;height:auto}blockquote{border-left:3px solid #0B7A66;margin-left:0;padding-left:1rem}[data-callout]{background:#E6F3F0;border-radius:6px;padding:.6rem 1rem;margin:1rem 0}[data-embed]{margin:1rem 0;break-inside:avoid}ul[data-type=taskList]{list-style:none;padding-left:0}ul[data-type=taskList] li{display:flex;gap:.5rem}ul[data-type=taskList] p{margin:0}.sheet svg{width:100%;height:auto;max-height:95vh}.break{break-before:page}@media print{main{margin:0 auto}}`;
const TINTS = COLOR_NAMES.filter((n) => n !== 'ink').map((n) => `[data-c=${n}]{color:${ink(n, 'light').line}}`).join('');
const wrap = (body: string, title: string) => `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob: https: http:; style-src 'unsafe-inline'; font-src data:"><title>${title.replace(/[<&]/g, ' ')}</title><style>${PRINT}${TINTS}</style>${body}`;
export const pageHtml = async (s: Session, e: Engine) => wrap(await docBody(s, e), s.meta.title);
async function print(body: string, title: string) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  f.srcdoc = wrap(body, title);
  await new Promise((ok) => { f.onload = ok; document.body.append(f); });
  await f.contentDocument!.fonts.ready;
  f.contentWindow!.onafterprint = () => f.remove();
  f.contentWindow!.print();
}
