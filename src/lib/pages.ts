// Opens and closes pages. A page that is still saving is always finished before it is opened again.
import { Session } from './session.ts';
const closing = new Map<string, Promise<void>>();
const count = new Map<string, number>();
export const openIds = () => new Set([...count.keys(), ...closing.keys()]);
export async function openPage(id: string): Promise<Session> {
  await closing.get(id);
  const s = await Session.open(id);
  count.set(id, (count.get(id) ?? 0) + 1);
  return s;
}
export function closePage(s: Session) {
  const n = (count.get(s.id) ?? 1) - 1;
  if (n > 0) count.set(s.id, n); else count.delete(s.id);
  const p = s.close().catch(() => {}).finally(() => { if (closing.get(s.id) === p) closing.delete(s.id); });
  closing.set(s.id, p);
}

/** Where you were on each page: canvas position and document scroll. */
interface Place { x?: number; y?: number; k?: number; top?: number }
const KEY = 'unlined-places';
let places: Record<string, Place> | null = null;
let timer = 0;
const all = () => { if (!places) { try { places = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { places = {}; } } return places!; };
export const placeOf = (id: string): Place => all()[id] ?? {};
export function keepPlace(id: string, p: Place) {
  const a = all(), next = { ...a[id], ...p };
  delete a[id]; a[id] = next; // most recent last
  const ids = Object.keys(a);
  if (ids.length > 400) delete a[ids[0]];
  clearTimeout(timer);
  timer = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* not essential */ } }, 400);
}
