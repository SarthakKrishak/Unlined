import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { setLook, type Look, type Theme } from '../canvas/colors.ts';
import { EMBED } from './where.ts';
export type Mode = 'doc' | 'both' | 'canvas';
interface Prefs { look: Look; theme: 'system' | 'light' | 'dark'; docFont: 'sans' | 'serif' | 'mono'; docWidth: 'narrow' | 'wide' | 'full'; split: number; sidebar: boolean; mode: Mode; minimap: boolean; sort: 'updated' | 'title' | 'created'; codeWidth: number; open: string[] }
export const usePrefs = create<Prefs>()(persist(() => ({ look: 'black', theme: 'dark', docFont: 'sans', docWidth: 'wide', split: 0.42, sidebar: true, mode: 'both', minimap: false, sort: 'updated', codeWidth: 400, open: [] }) as Prefs, {
  name: 'unlined', version: 1,
  ...(EMBED ? { storage: { getItem: () => null, setItem() {}, removeItem() {} } } : {}),
  // Before version 1 the app followed the system unless told otherwise. Dark is the starting point now.
  migrate: (old: any) => ({ ...old, theme: old?.theme === 'light' ? 'light' : 'dark' }),
}));
// Before anything is drawn, and before the screen hears of a change.
setLook(usePrefs.getState().look);
usePrefs.subscribe((s) => setLook(s.look));
export const setPrefs = usePrefs.setState;

// On a narrow window the sidebar is a drawer over the page: closed at first, and closed again once you go somewhere.
const small = matchMedia('(max-width: 760px)'), useDrawer = create(() => ({ open: false }));
const shut = () => useDrawer.setState({ open: false });
small.addEventListener('change', shut); window.addEventListener('hashchange', shut);
const onSmall = (f: () => void) => { small.addEventListener('change', f); return () => small.removeEventListener('change', f); };
export function useSidebar(): { open: boolean; over: boolean } {
  const over = useSyncExternalStore(onSmall, () => small.matches), drawer = useDrawer((s) => s.open), side = usePrefs((s) => s.sidebar);
  return { open: over ? drawer : side, over };
}
export function toggleSidebar() { if (small.matches) useDrawer.setState((s) => ({ open: !s.open })); else setPrefs({ sidebar: !usePrefs.getState().sidebar }); }

const night = matchMedia('(prefers-color-scheme: dark)');
const onNight = (f: () => void) => { night.addEventListener('change', f); return () => night.removeEventListener('change', f); };
/** Light or dark, after asking the system if that was chosen. */
export function useTheme(): Theme {
  const system = useSyncExternalStore(onNight, () => night.matches), t = usePrefs((s) => s.theme);
  return t === 'system' ? (system ? 'dark' : 'light') : t;
}
