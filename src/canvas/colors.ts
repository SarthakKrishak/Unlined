export type Theme = 'light' | 'dark';
export interface Ink { soft: string; line: string; solid: string; onSolid: string; text: string }

// name: [light soft, light line, light solid, dark soft, dark line, dark solid]
const P: Record<string, [string, string, string, string, string, string]> = {
  ink:    ['#F3F5F4', '#55625E', '#3F4B47', '#232A28', '#93A19C', '#56635F'],
  red:    ['#FBE4E1', '#C2412F', '#CF4B38', '#3A1F1C', '#EE8474', '#B8402F'],
  orange: ['#FCE8D5', '#BF6413', '#D77420', '#392614', '#EFA259', '#B4611A'],
  yellow: ['#FAF0C6', '#987806', '#C79C12', '#332C12', '#E3C04B', '#95760D'],
  green:  ['#DDF1DF', '#2F7D42', '#378F4C', '#1A2F20', '#79C68A', '#2F7D42'],
  teal:   ['#D5F0EA', '#0B7A66', '#0E8A73', '#122F2A', '#58C4AF', '#0C7462'],
  blue:   ['#DDEAFA', '#2B68B4', '#3576C8', '#1A2A3D', '#7FB2EE', '#2C65AD'],
  violet: ['#E9E3FA', '#6A4BB8', '#7857C9', '#281F3D', '#B09AEC', '#664AB0'],
  pink:   ['#FAE1EE', '#B43D7B', '#C74A8A', '#371D2B', '#EC8FBD', '#A83A73'],
};
export const COLOR_NAMES = Object.keys(P);
const ALIAS: Record<string, string> = {
  gray: 'ink', grey: 'ink', black: 'ink', slate: 'ink', silver: 'ink', amber: 'yellow', gold: 'yellow', lime: 'green', cyan: 'teal', aqua: 'teal',
  turquoise: 'teal', navy: 'blue', sky: 'blue', indigo: 'violet', purple: 'violet', lavender: 'violet', magenta: 'pink', rose: 'pink', brown: 'orange', maroon: 'red', crimson: 'red',
};
export const PAPER: Record<Theme, string> = { light: '#FCFDFC', dark: '#151A19' };
export const TEXT: Record<Theme, string> = { light: '#1D2624', dark: '#E6ECEA' };

export function hexToRgb(h: string): [number, number, number] | null {
  let s = h.replace('#', '');
  if (s.length === 3 || s.length === 4) s = [...s].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) return null;
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a) ?? [0, 0, 0], y = hexToRgb(b) ?? [0, 0, 0];
  return hex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
}
export function luma(h: string): number {
  const [r, g, b] = (hexToRgb(h) ?? [0, 0, 0]).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Nudges a colour until it can be read on the given paper. */
export function readable(c: string, theme: Theme, min = 3): string {
  const bg = luma(PAPER[theme]);
  let out = c;
  for (let i = 0; i < 10; i++) {
    const l = luma(out);
    if ((Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05) >= min) break;
    out = mix(out, theme === 'dark' ? '#ffffff' : '#000000', 0.15);
  }
  return out;
}

const cache = new Map<string, Ink>();
export function isColor(name: string): boolean {
  return name in P || name.toLowerCase() in ALIAS || name.toLowerCase() === 'white' || hexToRgb(name) !== null && name.startsWith('#');
}
export function ink(name: string | undefined, theme: Theme): Ink {
  const key = `${name}|${theme}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let n = (name || 'ink').toLowerCase();
  n = ALIAS[n] ?? n;
  let out: Ink;
  const p = P[n];
  if (p) {
    const [soft, line, solid] = theme === 'light' ? p.slice(0, 3) : p.slice(3);
    out = { soft, line, solid, onSolid: '#ffffff', text: n === 'ink' ? TEXT[theme] : mix(line, TEXT[theme], 0.35) };
  } else {
    const c = n === 'white' ? '#ffffff' : hexToRgb(n) ? hex(...hexToRgb(n)!) : '#808080';
    const line = readable(c, theme);
    out = { soft: mix(PAPER[theme], c, theme === 'light' ? 0.18 : 0.24), line, solid: c, onSolid: luma(c) > 0.4 ? '#14201D' : '#ffffff', text: mix(line, TEXT[theme], 0.35) };
  }
  cache.set(key, out);
  return out;
}
