/** Addresses are typed, cut short and passed around, so what is in them may not be well formed. */
export const decoded = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
/** The folder an address shows, or null if it shows something else. */
export const folderIn = (hash: string) => (hash.startsWith('#/f/') ? decoded(hash.slice(4)) : null);
