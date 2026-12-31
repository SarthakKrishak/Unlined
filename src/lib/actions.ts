import { uid } from '../../shared/content.ts';
import type { Block, DiagramKind, El, PageRow } from '../../shared/types.ts';
import { askText, attempt, confirmDo, toast } from '../ui/kit.tsx';
import { protect } from '../web/client.ts';
import { api, WEB } from './api.ts';
import { setPrefs, usePrefs } from './prefs.ts';
import { putPage, refreshLibrary, useLib } from './library.ts';
import { folderIn } from './route.ts';
import type { Template } from '../templates.ts';

export const go = (hash: string) => { location.hash = hash; };
export async function newPage(o: { title?: string; folder?: string; doc?: Block[]; canvas?: El[] } = {}, open = true) {
  return attempt(async () => { const p = await api<PageRow>('POST', '/pages', o); putPage(p); if (WEB) void protect(); /* asks the browser never to clear pages on its own */ if (open) go(`#/p/${p.id}`); return p; });
}
/** Lays the template's diagrams out first, so they are placed by their real size and never overlap. */
export async function fromTemplate(t: Template, folder = '') {
  const p = t.make();
  if (p.canvas.length) {
    const parts = await attempt(() => Promise.all([import('../diagram/store.ts'), import('../canvas/picture.ts')]));
    if (!parts) return;
    const [{ ensure }, { ensureFormula, fit, isFormula }] = parts;
    await Promise.all(p.canvas.map((e) => (e.type === 'diagram' ? ensure(e) : isFormula(e) ? ensureFormula(e) : null)));
    let y = 0;
    p.canvas = p.canvas.map((e) => { const n = { ...fit(e), y }; y += n.h + 90; return n; });
  }
  return newPage({ ...p, folder });
}
export const setMeta = (id: string, m: Partial<Pick<PageRow, 'title' | 'folder' | 'favorite' | 'archived'>>) => attempt(async () => { const p = await api<PageRow>('POST', `/pages/${id}/meta`, m); putPage(p); return p; });
export const reveal = (id?: string) => attempt(() => api('POST', '/reveal', id ? { id } : {}));
export const duplicate = (id: string) => attempt(async () => { const p = await api<PageRow>('POST', `/pages/${id}/duplicate`); putPage(p); toast('Page duplicated', 'ok', { label: 'Open', run: () => go(`#/p/${p.id}`) }); return p; });
export async function trashPages(ids: string[]) {
  await attempt(async () => { for (const id of ids) await api('DELETE', `/pages/${id}`); await refreshLibrary(); toast(ids.length > 1 ? `${ids.length} pages moved to Trash` : 'Moved to Trash', 'ok', { label: 'Undo', run: () => void attempt(async () => { for (const id of ids) await api('POST', `/trash/${id}/restore`); }) }); });
}
export async function renamePage(p: PageRow) { const t = await askText('Rename page', p.title, 'Rename'); if (t) await setMeta(p.id, { title: t }); }
export async function newFolder(parent = '') { const n = await askText(parent ? `New folder in ${parent.split('/').pop()}` : 'New folder', '', 'Create'); if (n) await attempt(() => api('POST', '/folders', { path: parent ? `${parent}/${n}` : n })); }
export async function renameFolder(f: string) { const cur = f.split('/').pop()!, n = await askText('Rename folder', cur, 'Rename'); if (n && n !== cur) await moveFolder(f, [...f.split('/').slice(0, -1), n].join('/')); }
export const moveFolder = (from: string, to: string) => attempt(async () => { await api('POST', '/folders/move', { from, to }); setPrefs({ open: usePrefs.getState().open.map((f) => (f === from || f.startsWith(`${from}/`) ? to + f.slice(from.length) : f)) }); if (folderIn(location.hash) === from) go(`#/f/${encodeURIComponent(to)}`); });
export async function deleteFolder(f: string) {
  const n = [...useLib.getState().pages.values()].filter((p) => p.folder === f || p.folder.startsWith(`${f}/`)).length;
  if (!(await confirmDo(`Delete “${f.split('/').pop()}”?`, n ? `Its ${n === 1 ? 'page moves' : `${n} pages move`} to Trash, where you can restore ${n === 1 ? 'it' : 'them'}.` : 'The folder is empty.', 'Delete folder'))) return;
  await attempt(async () => { const r = await api('POST', '/folders/delete', { path: f }); if (r.kept) toast('The folder still holds other files, so it was left on disk.'); go('#/'); });
}
/** Diagrams leave as code in Markdown. This turns that code back into diagrams. */
function diagramsIn(doc: Block[]): { doc: Block[]; canvas: El[] } {
  const canvas: El[] = [];
  const out = doc.map((b): Block => {
    const kind = b.type === 'codeBlock' && /^unlined-(flow|cloud|erd|sequence|bpmn)$/.exec(b.attrs?.language ?? '')?.[1];
    if (!kind) return b;
    const e: El = { id: uid(), type: 'diagram', kind: kind as DiagramKind, code: b.content?.map((c) => c.text ?? '').join('') ?? '', x: 0, y: canvas.length * 700, w: 520, h: 320, z: canvas.length + 1 };
    canvas.push(e);
    return { type: 'embed', attrs: { ref: e.id, open: true, label: null } };
  });
  return { doc: out, canvas };
}
/** The page in an .unlined file. Fails if it is something else. */
function pageIn(text: string, name: string): { title: string; doc: Block[]; canvas: El[] } {
  const j = JSON.parse(text), list = (v: unknown) => { if (v && !Array.isArray(v)) throw new Error('Not a page'); return (v || []) as any[]; };
  const doc = list(j?.doc), canvas = list(j?.canvas);
  if (!j || (!j.doc && !j.canvas) || doc.some((b) => typeof b?.type !== 'string') || canvas.some((e) => typeof e?.id !== 'string' || typeof e.type !== 'string')) throw new Error('Not a page');
  return { title: typeof j.meta?.title === 'string' && j.meta.title.trim() ? j.meta.title : name, doc, canvas };
}
/** Brings in Markdown files, or pages copied from another Unlined folder. */
export async function importFiles(files: File[], folder = '') {
  let n = 0;
  const { parseMarkdown } = await import('../doc/markdown.ts');
  for (const f of files) {
    if (WEB && /\.zip$/i.test(f.name)) { await (await import('../ui/Storage.tsx')).restoreBackup(f); continue; }
    try {
      const text = await f.text(), title = f.name.replace(/\.(md|markdown|txt|unlined)$/i, '');
      if (/\.unlined$/i.test(f.name)) { if (await newPage({ ...pageIn(text, title), folder }, false)) n++; }
      else if (/\.(md|markdown|txt)$/i.test(f.name)) { if (await newPage({ title, folder, ...diagramsIn(parseMarkdown(text)) }, false)) n++; }
      else toast(`${f.name} is not a Markdown or Unlined file`, 'bad');
    } catch (e) { console.error(f.name, e); toast(`${f.name} is damaged and could not be read`, 'bad'); }
  }
  if (n) toast(n === 1 ? 'Imported 1 page' : `Imported ${n} pages`);
}
