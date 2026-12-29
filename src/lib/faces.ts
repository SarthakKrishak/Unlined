// The typefaces that are measured and drawn on the canvas.
import { FAMILY, forgetWidths } from '../canvas/text.ts';

/** Fetches only the alphabets that `text` needs. A face that cannot be fetched is replaced by a similar one. */
async function load(families: string[], text = '') {
  // Every alphabet's file also claims the space, so spaces would fetch them all.
  const fonts = families.flatMap((f) => [450, 650].map((w) => `${w} 16px ${f}`)), t = [...new Set(`Ag${text.replace(/\s+/g, '')}`)].join('');
  if (fonts.every((f) => document.fonts.check(f, t))) return;
  await Promise.all(fonts.map((f) => document.fonts.load(f, t))).catch(() => {});
  forgetWidths();
}
/** Text is measured to lay out diagrams and shapes, so its faces have to be here before that. */
export const faces = (text?: string) => load(Object.values(FAMILY), text);
/** The face of the app itself, which is all the page list needs. */
export const uiFace = () => load([FAMILY.sans]);
if (typeof document !== 'undefined') document.fonts.addEventListener('loadingdone', forgetWidths);
