import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CanvasPane } from '../canvas/CanvasPane.tsx';
import { luma, type Look } from '../canvas/colors.ts';
import { usePrefs, useTheme } from '../lib/prefs.ts';
import type { Session } from '../lib/session.ts';
import { Overlays } from '../ui/kit.tsx';
import type { Room } from './room.ts';

const nothing = () => {};
export function App({ room, connected, started }: { room: Room; connected: boolean; started(): void }) {
  useSyncExternalStore(room.subscribe, room.version);
  const theme = useTheme(), look: Look = usePrefs((s) => s.look), [codeId, setCodeId] = useState<string | null>(null);
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; document.documentElement.dataset.look = look; room.engine.setTheme(theme); }, [theme, look, room]);
  // The canvas is on the screen by now, so its size is known.
  useEffect(() => { void room.open(connected).then(started); }, [room]);
  // Moving the view by hand ends following.
  useEffect(() => {
    const f = (e: Event) => { if (room.following && (e.target as HTMLElement).closest?.('.stage, .zoom, .minimap')) room.follow(null); };
    document.addEventListener('pointerdown', f, true); document.addEventListener('wheel', f, { capture: true, passive: true });
    return () => { document.removeEventListener('pointerdown', f, true); document.removeEventListener('wheel', f, { capture: true }); };
  }, [room]);
  const session = useMemo(() => ({ id: 'board', initial: [], touch: nothing, say: nothing }) as unknown as Session, []);
  const led = room.people.find((p) => p.id === room.following);
  return (
    <div className="board" style={{ '--lead': led?.color } as React.CSSProperties} data-led={led ? '' : undefined}>
      <CanvasPane session={session} engine={room.engine} codeId={codeId} setCodeId={setCodeId} readOnly={room.readOnly} />
      <People room={room} />
      {led && <div className="led" role="status"><span>Following {led.name}</span><button onClick={() => room.follow(null)}>Stop</button></div>}
      <Overlays />
    </div>
  );
}
/** Everybody on the board. Choosing somebody shows what they look at. */
function People({ room }: { room: Room }) {
  const others = room.people.filter((p) => !p.me), shown = others.slice(0, others.length > 6 ? 5 : 6);
  if (!others.length) return null;
  return (
    <div className="people" role="group" aria-label="People on this board">
      {shown.map((p) => <button key={p.id} title={room.following === p.id ? `Stop following ${p.name}` : `Follow ${p.name}`} aria-label={`Follow ${p.name}`} aria-pressed={room.following === p.id} style={{ background: p.color, color: luma(p.color) > 0.45 ? '#111' : '#fff' }} onClick={() => room.follow(room.following === p.id ? null : p.id)}>{initials(p.name)}</button>)}
      {others.length > shown.length && <span title={others.slice(shown.length).map((p) => p.name).join(', ')}>+{others.length - shown.length}</span>}
    </div>
  );
}
const initials = (s: string) => { const w = s.trim().split(/\s+/); return ([...w[0]][0] + (w.length > 1 ? [...w[w.length - 1]][0] : '')).toUpperCase(); };
