import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import '@fontsource-variable/source-serif-4/index.css';
import '@fontsource/patrick-hand/400.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { FAMILY, forgetWidths } from './canvas/text.ts';
import { startLibrary } from './lib/library.ts';

startLibrary();
// Text is measured to lay out diagrams and shapes, so the faces have to be there before anything is drawn.
const faces = Promise.all(Object.values(FAMILY).flatMap((f) => [450, 650].map((w) => document.fonts.load(`${w} 16px ${f}`))));
await Promise.race([faces, new Promise((ok) => setTimeout(ok, 2500))]);
forgetWidths();
document.fonts.addEventListener('loadingdone', forgetWidths);
createRoot(document.getElementById('root')!).render(<App />);
