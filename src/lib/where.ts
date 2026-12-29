/** True inside the board that other apps embed. It must leave the visitor's own Unlined pages and settings alone. */
export const EMBED = typeof location !== 'undefined' && /^\/embed(\/|$)/.test(location.pathname);
