// The page's side of the website version: asks the worker for everything, and shows images it holds.
import { create } from 'zustand';
import type { LiveEvent } from '../../shared/types.ts';
import { startOver } from './fresh.ts';
import type { FolderState } from './folder.ts';

export const useStorage = create<{ folder: FolderState; safe: boolean | null; lastBackup: number; busy: string; outdated: boolean }>(() => ({ folder: { state: 'none', name: '', done: 0, total: 0, error: '' }, safe: null, lastBackup: Date.now(), busy: '', outdated: false }));

let worker: Worker | null = null, n = 0;
const waiting = new Map<number, { ok(v: any): void; no(e: { status: number; message: string }): void }>();
/** Whether the worker got as far as running. A mistake in it later on is no reason to take the page away. */
let runs = false;
let heard: { live(e: LiveEvent): void; ready(): void; broken(error: string): void } | null = null;
export const listen = (h: NonNullable<typeof heard>) => { heard = h; start(); };
function start(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data: m }) => {
    runs = true;
    if (m.t === 'done') { waiting.get(m.n)?.ok(m.v); waiting.delete(m.n); }
    else if (m.t === 'fail') { waiting.get(m.n)?.no({ status: m.status, message: m.error }); waiting.delete(m.n); }
    else if (m.t === 'live') heard?.live(m.e);
    else if (m.t === 'folder') useStorage.setState({ folder: m.s });
    else if (m.t === 'progress') useStorage.setState({ busy: `${m.done.toLocaleString()} of ${m.total.toLocaleString()} pages` });
    else if (m.t === 'outdated') useStorage.setState({ outdated: true });
    else if (m.t === 'ready') heard?.ready();
    else if (m.t === 'broken') heard?.broken(m.error);
  };
  worker.onerror = async (e) => { e.preventDefault(); if (runs) return console.error('Storage worker:', e.message); if (!document.querySelector('.page') && (await startOver())) return; heard?.broken('The part of the app that stores pages did not load. Check your connection and reload.'); };
  return worker;
}
export function ask<T = any>(tool: string, a?: unknown): Promise<T> {
  return new Promise<T>((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); start().postMessage({ n: id, tool, a }); });
}

// ---------------------------------------------------------------- images

const urls = new Map<string, Promise<string>>();
/** An address the browser can show. Stored images are handed over by the worker. */
export function showable(src: string): Promise<string> {
  let u = urls.get(src);
  if (!u) { u = ask<Blob | undefined>('asset', src.slice(8)).then((b) => { if (!b) { urls.delete(src); return ''; } return URL.createObjectURL(b); }); urls.set(src, u); u.catch(() => urls.delete(src)); }
  return u;
}

// ---------------------------------------------------------------- keeping pages safe

type Handle = FileSystemDirectoryHandle & { requestPermission(o: { mode: string }): Promise<PermissionState> };
export const canUseFolder = () => 'showDirectoryPicker' in window;
/** Asks the browser not to clear this site's data when the disk fills up. */
export async function protect(): Promise<boolean> {
  const s = navigator.storage, ok = !!(await s?.persisted?.().catch(() => false)) || !!(await s?.persist?.().catch(() => false));
  useStorage.setState({ safe: ok });
  return ok;
}
export async function lookAtStorage() { useStorage.setState({ safe: !!(await navigator.storage?.persisted?.().catch(() => false)), lastBackup: await ask<number>('lastBackup') }); }
export async function chooseFolder(): Promise<{ added: number; kept: number } | null> {
  let h: Handle;
  try { h = await (window as any).showDirectoryPicker({ id: 'unlined', mode: 'readwrite', startIn: 'documents' }); } catch (e: any) { if (e?.name === 'AbortError') return null; throw e; }
  return ask('connect', h);
}
export async function reconnectFolder() {
  const h = await ask<Handle | undefined>('folderHandle');
  if (h && (await h.requestPermission({ mode: 'readwrite' })) === 'granted') await ask('reconnect');
}
export async function working<T>(what: string, fn: () => Promise<T>): Promise<T> { useStorage.setState({ busy: what }); try { return await fn(); } finally { useStorage.setState({ busy: '' }); } }
