// Gets new versions of the website to people who already have it open.
import { create } from 'zustand';
import { WEB } from '../lib/api.ts';

declare const __BUILD__: string;
/** Newest first. Shown once to everyone after they get the update. Add an entry when something is worth telling. */
export const NEWS: { id: string; date: string; items: string[] }[] = [
  { id: '4', date: '29 December 2026', items: ['Equations, in documents and on the canvas. Press the Σ button, type / and choose Equation, or write $x^2$ in a sentence. On the canvas, press M.', 'You do not need to know LaTeX: there are buttons for fractions, roots, sums, matrices and signs, ready-made formulas, and words like sqrt or pi turn into what they mean. Chemistry works too.', 'Equations stay sharp at any zoom and in every export, and pasted LaTeX and formulas from other sites are recognised.'] },
  { id: '3', date: '29 December 2026', items: ['Text can have a colour and any size, in documents and on the canvas. Ctrl+Shift+> and Ctrl+Shift+< make it larger and smaller.', 'Everything on the canvas can be turned: drag the round handle above it, or press . and ,', 'Shapes start as a plain outline, white on dark and black on light, and can be hatched, cross-hatched or dotted. C draws a circle.', 'Lines go exactly where you draw them, also across a shape. Only arrows hold on to shapes.', 'For developers: the canvas can be put into other apps as a live whiteboard, for example in a meeting. The guide is linked at the end of Settings.', 'Fixed: words typed at the moment a page was also changed in another tab could go missing.'] },
  { id: '2', date: '29 December 2026', items: ['Unlined is black now. There are five more themes, each in dark and light: open Settings to choose one.', 'New shapes start out neutral instead of green.'] },
  { id: '1', date: '29 December 2026', items: ['First public version: documents, a canvas and diagrams from code, with no account and no page limit.', 'Keep a copy of every page in a folder on your computer, or download everything as one backup file.', 'It works without an internet connection once you have opened it.'] },
];

export const useUpdate = create<{ ready: boolean; news: boolean }>(() => ({ ready: false, news: false }));
/** Set by the app: true if every edit on screen is stored. */
let settled: () => boolean = () => true, save: () => Promise<void> = async () => {};
export function beforeUpdate(isSettled: () => boolean, finish: () => Promise<void>) { settled = isSettled; save = finish; }
export async function updateNow() { await save(); location.reload(); }

let last = 0, hidden = 0;
async function check() {
  last = Date.now();
  if (useUpdate.getState().ready) return;
  const r = await fetch('/version.json', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  if (r?.build && r.build !== __BUILD__) useUpdate.setState({ ready: true });
}
/** The copy for offline use is several times the size of the app on screen, so it waits until `first` is done. */
export function watchForUpdates(first: Promise<unknown>) {
  first.catch(() => {});
  if (!WEB || !import.meta.env.PROD) return;
  const keep = () => void navigator.serviceWorker?.register('/sw.js', { updateViaCache: 'none' }).catch((e) => console.warn('Working offline is not available here:', e));
  first.then(keep, keep);
  try {
    const seen = localStorage.getItem('unlined-news');
    if (seen && seen !== NEWS[0].id) useUpdate.setState({ news: true });
    localStorage.setItem('unlined-news', NEWS[0].id);
  } catch { /* not essential */ }
  void check();
  setInterval(() => void check(), 10 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hidden = Date.now(); return; }
    const away = hidden ? Date.now() - hidden : 0;
    // After a long break nobody is in the middle of something, so the update can simply happen.
    if (useUpdate.getState().ready && away > 30 * 60_000 && settled()) return location.reload();
    if (Date.now() - last > 60_000) void check();
  });
  // A part of the app that is loaded on demand is missing: perhaps a newer version has replaced it.
  window.addEventListener('vite:preloadError', () => void check());
}
