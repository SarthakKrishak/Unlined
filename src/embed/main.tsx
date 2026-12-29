// The board that other apps put in a frame. It keeps everything in memory: nothing is read from or written
// to this browser's storage, and the visitor's own Unlined pages are out of its reach.
import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import '@fontsource/patrick-hand/400.css';
import '../styles.css';
import './embed.css';
import elkUrl from 'elkjs/lib/elk-worker.min.js?url';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { Room, setTheme, type Start } from './room.ts';

const hash = new URLSearchParams(location.hash.slice(1)), app = hash.has('sdk') && window.parent !== window ? window.parent : null;
/** Parts that open on request. A call can outlast a release, after which the old parts are gone from the site, so they are fetched now. */
const ahead = () => { const go = () => { for (const part of [import('../canvas/CodePanel.tsx'), import('../diagram/sequence.ts')]) part.catch(() => {}); void fetch(elkUrl).catch(() => {}); }; if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 4000 }); else setTimeout(go, 1500); };

function begin(o: Start, port: MessagePort | null) {
  const room = new Room(o, (m) => port?.postMessage(m));
  if (port) port.onmessage = async ({ data: m }) => {
    if (m.t === 'in') room.sync.receive(m.text);
    else if (m.t === 'channel') room.sync.link(!!m.on);
    else if (m.t === 'again') room.sync.hello();
    else if (m.t === 'uploaded') room.uploaded(m);
    else if (m.t === 'call') { try { port.postMessage({ t: 'done', id: m.id, value: await room.call(m.name, m.args) }); } catch (e: any) { port.postMessage({ t: 'fail', id: m.id, message: String(e?.message ?? e) }); } }
  };
  document.addEventListener('visibilitychange', () => room.sync.setHidden(document.hidden));
  if (port) window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); room.sync.flush(); port.postMessage({ t: 'save' }); } }, true);
  createRoot(document.getElementById('root')!).render(<App room={room} connected={!!o.connected} started={() => { port?.postMessage({ t: 'started', me: room.board.me }); ahead(); }} />);
}

if (app) {
  // Any site may embed a board, so there is nothing to check about who asks. Only the first answer counts.
  const hear = (e: MessageEvent) => {
    if (e.source !== app || e.data?.unlined !== 'start' || !e.ports[0]) return;
    window.removeEventListener('message', hear);
    begin(e.data.options ?? {}, e.ports[0]);
  };
  window.addEventListener('message', hear);
  setTheme(hash.get('theme'), hash.get('look'));
  app.postMessage({ unlined: 'ready' }, '*');
} else begin({ theme: hash.get('theme') ?? 'dark', look: hash.get('look') ?? 'black', readOnly: hash.has('readonly') }, null);
