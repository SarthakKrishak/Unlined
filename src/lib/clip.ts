import type { El } from '../../shared/types.ts';

/** What a copy from the canvas is kept under. */
export const CLIP = 'application/x-unlined';
/** Items copied from a canvas. Any website can put something under the same name, so it may not be what it says. */
export function itemsIn(d: DataTransfer): { page: string; els: El[] } | null {
  const s = d.getData(CLIP);
  if (!s) return null;
  try {
    const j = JSON.parse(s), els = Array.isArray(j?.els) ? (j.els as El[]).filter((e) => !!e && typeof e === 'object' && typeof e.id === 'string') : [];
    return els.length ? { page: String(j.page), els } : null;
  } catch { return null; }
}
