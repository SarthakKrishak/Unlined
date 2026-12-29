// Edits that were not confirmed as stored before a tab closed or crashed, and how they are brought back.
import { applyHunks } from '../../shared/content.ts';
import type { Block, PageData, Patch } from '../../shared/types.ts';
import { api, type ApiError } from './api.ts';
import { idb } from './idb.ts';

/** `next` holds what was typed while `patch` was still on its way, if the window closed right then. */
export interface Draft { patch: Patch; next?: Patch; title: string; at: number }

/** Pages that are open, and pages that are still saving after they were closed. */
export const opened = new Map<string, number>(), closing = new Map<string, Promise<void>>();

const busy = new Map<string, Promise<string | null>>();
/** Sends edits left over from a closed tab or a crash. If the page has moved on, they become a copy.
 *  Opening the app and opening the page can both ask for this. It happens once, and only the first is told. */
export function recoverDraft(id: string): Promise<string | null> {
  const now = busy.get(id);
  if (now) return now.then(() => null, () => null);
  const p = recover(id).finally(() => busy.delete(id));
  busy.set(id, p);
  return p;
}
async function recover(id: string): Promise<string | null> {
  const d = (await idb.get('drafts', id).catch(() => null)) as Draft | null;
  if (!d) return null;
  try {
    const r = await api<{ rev: number }>('POST', `/pages/${id}/patch`, d.patch);
    if (d.next) await api('POST', `/pages/${id}/patch`, { ...d.next, base: r.rev });
    await idb.del('drafts', id);
    return 'Edits that had not been saved last time were recovered.';
  } catch (e) {
    const status = (e as ApiError).status;
    if (status !== 409 && status !== 404) return null; // try again next time
    const p = await api<PageData>('GET', `/pages/${id}`).catch(() => null);
    const steps = d.next ? [d.patch, d.next] : [d.patch], m = new Map(p?.canvas.map((x) => [x.id, x]));
    let doc: Block[] = p?.doc ?? [];
    try { for (const s of steps) doc = applyHunks(doc, s.doc ?? [], (b) => b); } catch { doc = steps.flatMap((s) => s.doc?.flatMap((h) => h.ins) ?? []); /* keep just the edited part */ }
    for (const s of steps) { for (const x of s.del ?? []) m.delete(x); for (const x of s.put ?? []) m.set(x.id, x); }
    const canvas = [...m.values()];
    await api('POST', '/pages', { title: `${d.title} (recovered edits)`, folder: p?.folder ?? '', doc, canvas });
    await idb.del('drafts', id);
    return `Unsaved edits from last time no longer fit this page, so they were kept as "${d.title} (recovered edits)".`;
  }
}
/** On start, rescue drafts of pages that were never reopened. */
export async function recoverAll(): Promise<string[]> {
  const out: string[] = [];
  for (const k of await idb.keys('drafts').catch(() => [])) { if (opened.has(String(k)) || closing.has(String(k))) continue; const n = await recoverDraft(String(k)).catch(() => null); if (n) out.push(n); }
  return out;
}
