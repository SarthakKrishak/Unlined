import { lazy, useEffect, type ComponentType } from 'react';
import { toast } from './kit.tsx';

/** A part that is fetched when it is first shown. Without a connection it says so instead of taking the page down. */
export const late = <P extends { close(): void }>(get: () => Promise<ComponentType<P>>) => lazy(() => get().catch(() => Missing).then((c) => ({ default: c as ComponentType<P> })));
function Missing({ close }: { close(): void }) {
  useEffect(() => { toast('That did not load. Check your connection, then reload the page.', 'bad'); close(); }, []);
  return null;
}
