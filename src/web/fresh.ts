// A visit can begin just as a new version is released. The parts it still needs are then gone from the server.
import { WEB } from '../lib/api.ts';

declare const __BUILD__: string;
/** Whether the site now has another version than the one running here. */
export async function replaced(): Promise<boolean> {
  if (!WEB || !import.meta.env.PROD) return false;
  const r = await fetch('/version.json', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  return !!r?.build && r.build !== __BUILD__;
}
/** Starts again with the new version, if that is why a part is missing. Only for when nothing is open yet. False if it stays. */
export const startOver = async () => (await replaced()) && !!(window as { unlinedAgain?: () => boolean }).unlinedAgain?.();
