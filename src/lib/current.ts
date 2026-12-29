// The page that is open right now, for the parts of the app that are there before the editor is.
import type { Engine } from '../canvas/engine.ts';
import { api } from './api.ts';
import type { Session } from './session.ts';

/** What the rest of the app can ask of the open page. */
export interface PageHandle { session: Session; engine: Engine; export(): void; history(): void; present(): void; version(): void }
let current: PageHandle | null = null;
export const currentPage = () => current;
export function setCurrent(h: PageHandle) { current = h; return () => { if (current === h) current = null; }; }
// Lets the tests and anyone curious look at the open page from the console.
(window as any).unlined = { page: currentPage, api };
