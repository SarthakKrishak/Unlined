import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import '../styles.css';
import './docs.css';
import { createBoard, type Board, type Channel } from '../../sdk/unlined-sdk.js';

// ---------------------------------------------------------------- code samples
const TOKENS = /(\/\/[^\n]*|<!--[\s\S]*?-->|^#[^\n]*)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")|\b(import|from|export|const|let|new|await|async|return|if|for|of|throw|function|interface|void|string|true|false|null)\b/gm;
for (const pre of document.querySelectorAll('pre')) {
  const text = pre.textContent!, box = document.createElement('div'), copy = document.createElement('button'), out = document.createDocumentFragment();
  let at = 0;
  // An address in a string is no comment, so strings that hold one are found first.
  for (const m of text.matchAll(TOKENS)) {
    if (m[1]?.startsWith('//') && text[m.index - 1] === ':') continue;
    out.append(text.slice(at, m.index));
    const s = document.createElement('span'); s.className = m[1] ? 't-c' : m[2] ? 't-s' : 't-k'; s.textContent = m[0]; out.append(s); at = m.index + m[0].length;
  }
  out.append(text.slice(at)); pre.replaceChildren(out); pre.tabIndex = 0;
  box.className = 'snip'; pre.replaceWith(box); box.append(pre, copy);
  copy.type = 'button'; copy.className = 'copy'; copy.textContent = 'Copy';
  copy.onclick = async () => { try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; } catch { copy.textContent = 'Select and copy it'; } setTimeout(() => { copy.textContent = 'Copy'; }, 1600); };
}

// ---------------------------------------------------------------- tabs and contents
const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role=tab]')], show = (t: HTMLButtonElement) => { for (const x of tabs) { const on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; document.getElementById(x.getAttribute('aria-controls')!)!.hidden = !on; } };
tabs.forEach((t, i) => { t.onclick = () => show(t); t.onkeydown = (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; show(n); n.focus(); } }; });
show(tabs[0]);
const links = [...document.querySelectorAll<HTMLAnchorElement>('.toc a')], heads = links.map((a) => document.getElementById(a.hash.slice(1))!);
const mark = () => { let n = -1; heads.forEach((h, i) => { if (h.getBoundingClientRect().top < 130) n = i; }); links.forEach((a, i) => { if (i === n) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }); };
addEventListener('scroll', mark, { passive: true }); mark();

// ---------------------------------------------------------------- the demo
/** Two ends of a connection inside this page. */
function pair(): [Channel, Channel] {
  const ends: ((t: string) => void)[] = [];
  const end = (i: number): Channel => ({ send: (t) => setTimeout(() => ends[1 - i]?.(t), 40), subscribe: (f) => { ends[i] = f; return () => { delete ends[i]; }; } });
  return [end(0), end(1)];
}
const START = { elements: [
  { id: 'demo-flow', type: 'diagram', kind: 'flow', x: 0, y: 0, w: 420, h: 130, z: 1, code: 'Idea [color: blue] > Sketch [color: yellow] > Build [color: green]' },
  { id: 'demo-note', type: 'note', x: 170, y: 60, w: 170, h: 120, z: 2, color: 'yellow', text: 'Move me and watch the other side' },
] };
async function demo() {
  const [a, b] = pair(), { theme, look } = document.documentElement.dataset as any, common = { server: location.origin, theme, look }, note = document.getElementById('demo-note')!;
  let boards: Board[];
  try {
    boards = await Promise.all([
      createBoard({ ...common, container: '#one', title: 'Asha’s whiteboard', user: { id: 'asha', name: 'Asha', color: '#E5484D' }, channel: a, content: JSON.stringify(START) }),
      createBoard({ ...common, container: '#two', title: 'Ben’s whiteboard', user: { id: 'ben', name: 'Ben', color: '#2F7DE1' }, channel: b }),
    ]);
  } catch (e: any) { note.textContent = `The demo could not start. ${e.message}`; return; }
  const wire = document.getElementById('wire') as HTMLButtonElement, png = document.getElementById('png') as HTMLButtonElement;
  wire.onclick = () => { const on = wire.getAttribute('aria-pressed') !== 'true'; wire.setAttribute('aria-pressed', String(on)); wire.textContent = on ? 'Connected' : 'Disconnected'; boards[0].connect(on ? a : null); boards[1].connect(on ? b : null); };
  png.onclick = async () => { try { const url = URL.createObjectURL(await boards[0].exportImage()), l = document.createElement('a'); l.href = url; l.download = 'whiteboard.png'; l.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000); } catch (e: any) { note.textContent = e.message; } };
}
// The boards are the heaviest part of this page, so they come after the text.
if (document.readyState === 'complete') void demo(); else addEventListener('load', () => void demo());
