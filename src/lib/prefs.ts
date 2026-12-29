import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
export type Mode = 'doc' | 'both' | 'canvas';
interface Prefs { theme: 'system' | 'light' | 'dark'; docFont: 'sans' | 'serif' | 'mono'; docWidth: 'narrow' | 'wide' | 'full'; split: number; sidebar: boolean; mode: Mode; minimap: boolean; sort: 'updated' | 'title' | 'created'; codeWidth: number; open: string[] }
export const usePrefs = create<Prefs>()(persist(() => ({ theme: 'system', docFont: 'sans', docWidth: 'wide', split: 0.42, sidebar: true, mode: 'both', minimap: false, sort: 'updated', codeWidth: 400, open: [] }) as Prefs, { name: 'unlined' }));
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
