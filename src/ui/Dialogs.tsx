import { useState } from 'react';
import { api, WEB } from '../lib/api.ts';
import { reveal } from '../lib/actions.ts';
import { useLib } from '../lib/library.ts';
import { LOOKS, type Look } from '../canvas/colors.ts';
import { setPrefs, usePrefs, useTheme } from '../lib/prefs.ts';
import { attempt, Dialog, keys, toast } from './kit.tsx';
import { StorageSettings } from './Storage.tsx';

export function Pick<T extends string>({ name, value, set, opts }: { name: string; value: T; set(v: NoInfer<T>): void; opts: [NoInfer<T>, string][] }) {
  return <fieldset className="pick"><legend>{name}</legend><div>{opts.map(([v, l]) => <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => set(v)} /><span>{l}</span></label>)}</div></fieldset>;
}
export function SettingsDialog({ close }: { close(): void }) {
  const p = usePrefs(), tone = useTheme(), root = useLib((s) => s.root), [path, setPath] = useState(root);
  return <Dialog title="Settings" close={close}>
    <fieldset className="pick"><legend>Theme</legend><div>{(Object.keys(LOOKS) as Look[]).map((l) => <label key={l}><input type="radio" name="look" checked={p.look === l} onChange={() => setPrefs({ look: l })} /><span className="look" data-look={l} data-theme={tone}><i />{LOOKS[l].name}</span></label>)}</div></fieldset>
    <Pick name="Appearance" value={p.theme} set={(theme) => setPrefs({ theme })} opts={[['dark', 'Dark'], ['light', 'Light'], ['system', 'Match system']]} />
    <Pick name="Document typeface" value={p.docFont} set={(docFont) => setPrefs({ docFont })} opts={[['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono']]} />
    <Pick name="Document width" value={p.docWidth} set={(docWidth) => setPrefs({ docWidth })} opts={[['narrow', 'Narrow'], ['wide', 'Wide'], ['full', 'Full']]} />
    {WEB ? <StorageSettings /> : <><fieldset className="pick"><legend>Where pages are stored</legend><input className="field" value={path} aria-label="Pages folder" spellCheck={false} onChange={(e) => setPath(e.target.value)} />
      <p>Each page is one <code>.unlined</code> file in this folder. Put it inside OneDrive, Dropbox or a git repository to back it up. Changing it opens the other folder and leaves this one as it is.</p>
      <div className="row"><button className="plain" onClick={() => void reveal()}>Open folder</button><button className="main" disabled={!path.trim() || path === root} onClick={() => void attempt(() => api('POST', '/vault', { path }))}>Use this folder</button></div></fieldset>
    <fieldset className="pick"><legend>Background server</legend><p>Unlined keeps a small local server running so pages open at once. Only this computer can reach it.</p><div className="row"><button className="plain" onClick={() => void attempt(async () => { await api('POST', '/quit'); close(); toast('Unlined has stopped. Start it again with Unlined.cmd.'); })}>Stop Unlined</button></div></fieldset></>}
  </Dialog>;
}
const KEYS: [string, [string, string][]][] = [
  ['Anywhere', [['Ctrl K', 'Search and commands'], ['Ctrl \\', 'Show or hide the sidebar'], ['Ctrl Alt N', 'New page'], ['Ctrl S', 'Save a named version'], ['Alt 1 / 2 / 3', 'Document, both, canvas'], ['Ctrl Shift E', 'Export'], ['?', 'This list, from the canvas']]],
  ['Document', [['/', 'Insert a block'], ['+ or [[', 'Link to a page, heading or figure'], ['Ctrl Alt 1–3', 'Headings'], ['Ctrl Shift < >', 'Smaller or larger text'], ['Ctrl Alt T', 'Table'], ['Ctrl Alt C', 'Code block'], ['Ctrl Alt M', 'Equation'], ['$x^2$', 'Equation while you type'], ['$$ Enter', 'Equation on its own line'], ['Alt ↑ ↓', 'Move a block'], ['Ctrl click', 'Open a link']]],
  ['Canvas', [['/', 'Insert menu'], ['V H R C D B', 'Select, pan, rectangle, circle, diamond, table'], ['A L P T M', 'Arrow, line, pen, text, equation'], ['N F E', 'Note, figure, eraser'], ['Space drag', 'Pan'], ['Ctrl wheel', 'Zoom'], ['Shift 1 / Shift 2', 'Fit all, fit selection'], ['Alt drag', 'Drag out a copy'], ['Ctrl while dragging', 'No snapping or attaching'], ['Ctrl D', 'Duplicate'], ['Ctrl G', 'Group'], ['[ ]', 'Move back or forward'], [', .', 'Turn left or right, by 1° with Shift'], ['Ctrl Shift < >', 'Smaller or larger text'], ['Enter', 'Edit text or code'], ['Tab', 'Next cell of a table'], ['Shift Enter', 'New line in a cell']]],
];
export const ShortcutsDialog = ({ close }: { close(): void }) => <Dialog title="Keyboard shortcuts" close={close} wide><div className="keys">{KEYS.map(([t, l]) => <section key={t}><h3>{t}</h3><dl>{l.map(([k, d]) => <div key={k}><dt><kbd>{keys(k)}</kbd></dt><dd>{d}</dd></div>)}</dl></section>)}</div></Dialog>;
