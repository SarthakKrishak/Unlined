// The letters MathJax draws with. It asks for `#default-font`, which vite.config.ts points here.
import { MathJaxMhchemFontExtension } from '@mathjax/mathjax-mhchem-font-extension/js/svg.js';
import { MathJaxTexFont } from '@mathjax/mathjax-tex-font/js/svg.js';

MathJaxTexFont.addExtension(MathJaxMhchemFontExtension as any); // the arrows of chemical reactions
export const Font = { fontName: 'mathjax-tex', DefaultFont: MathJaxTexFont };
