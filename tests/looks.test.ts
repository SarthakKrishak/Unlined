import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ink, LOOKS, luma, PAPER, PICK, setLook, TEXT, COLOR_NAMES, type Look, type Theme } from '../src/canvas/colors.ts';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, '');
const block = (sel: string) => { const i = css.indexOf(`${sel} {`); return i < 0 ? {} : Object.fromEntries([...css.slice(i, css.indexOf('}', i)).matchAll(/(--[\w-]+): (#[0-9A-Fa-f]{6})\b/g)].map((m) => [m[1], m[2]])) as Record<string, string>; };
const colours = (l: Look, t: Theme) => ({ ...block(t === 'light' ? ':root, [data-theme=light]' : '[data-theme=dark]'), ...block(`[data-look=${l}]${t === 'dark' ? '[data-theme=dark]' : ''}`) });
const contrast = (a: string, b: string) => { const [x, y] = [luma(a), luma(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe.each(Object.keys(LOOKS) as Look[])('theme %s', (l) => {
  it.each(['light', 'dark'] as const)('can be read in %s, and the canvas matches the page', (t) => {
    const c = colours(l, t);
    for (const [fg, bg, min] of [['text', 'paper', 10], ['text', 'wash', 10], ['muted', 'paper', 4.5], ['muted', 'wash', 4.5], ['on-accent', 'accent', 4.5], ['accent', 'accent-soft', 4.5], ['accent', 'paper', 4.5], ['text', 'accent-soft', 7], ['pick', 'paper', 4.5], ['danger', 'raise', 4.5], ['text', 'mark', 4.5], ['c-teal', 'code', 4.5]] as const)
      expect(contrast(c[`--${fg}`], c[`--${bg}`]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
    setLook(l);
    expect([PAPER[t], TEXT[t], PICK[t]]).toEqual([c['--paper'], c['--text'], c['--pick']]);
    expect(ink('ink', t).line).toBe(TEXT[t]);
    for (const n of COLOR_NAMES) if (n !== 'ink') expect(c[`--i-${n}`], `${n} in a document`).toBe(ink(n, t).line);
    for (const n of COLOR_NAMES) { const k = ink(n, t); expect(contrast(k.line, PAPER[t]), `${n} line`).toBeGreaterThanOrEqual(3); expect(contrast(TEXT[t], k.soft), `text on ${n}`).toBeGreaterThanOrEqual(7); }
  });
  it('replaces the same colours in light and dark', () => expect(Object.keys(block(`[data-look=${l}][data-theme=dark]`)).sort()).toEqual(Object.keys(block(`[data-look=${l}]`)).sort()));
});
