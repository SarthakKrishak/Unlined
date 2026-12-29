// The editor and the canvas are most of the app's size, and the page list needs neither. So they come
// after the list is on screen, or at once when a page is asked for.
import { faces } from './faces.ts';

type Editor = typeof import('../PageView.tsx');
let job: Promise<Editor> | null = null, here: Editor | null = null;
export const editorNow = () => here;
export function loadEditor(): Promise<Editor> {
  const drawn = Promise.race([faces(), new Promise((ok) => setTimeout(ok, 2500))]);
  return (job ??= import('../PageView.tsx').then(async (m) => { await drawn; return (here = m); }).catch((e) => { job = null; throw e; }));
}
/** The parts of the editor that open on request, fetched ahead so that they open at once. */
export const loadRest = () => Promise.allSettled([import('../canvas/CodePanel.tsx'), import('../ui/History.tsx'), import('../ui/Present.tsx')]);
