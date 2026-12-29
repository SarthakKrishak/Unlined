import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import '@fontsource-variable/source-serif-4/index.css';
import '@fontsource/patrick-hand/400.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { loadEditor } from './lib/editor.ts';
import { uiFace } from './lib/faces.ts';
import { startLibrary } from './lib/library.ts';

startLibrary();
if (location.hash.startsWith('#/p/')) void loadEditor().catch(() => {}); // the page view says so if this fails
// A moment's wait saves most people from seeing the letters change shape. On a slow connection they show right away.
await Promise.race([uiFace(), new Promise((ok) => setTimeout(ok, 150))]);
createRoot(document.getElementById('root')!).render(<App />);
