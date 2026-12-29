// Where pages are kept on the website, what protects them, and news about updates.
import { useEffect, useRef, useState } from 'react';
import { refreshLibrary, useLib } from '../lib/library.ts';
import { ask, canUseFolder, chooseFolder, lookAtStorage, protect, reconnectFolder, useStorage, working } from '../web/client.ts';
import { NEWS, updateNow, useUpdate } from '../web/updates.ts';
import { download } from '../lib/download.ts';
import { attempt, Dialog, toast } from './kit.tsx';

const pagesOf = (n: number) => (n === 1 ? '1 page' : `${n.toLocaleString()} pages`);
export const pickFolder = () => attempt(async () => {
  const r = await chooseFolder();
  if (!r) return;
  void protect();
  toast(r.added ? `${pagesOf(r.added)} found in the folder and added` : 'Pages are now copied to your folder');
});
export const reconnect = () => attempt(reconnectFolder);
export const makeBackup = () => attempt(async () => {
  const zip = await working('Reading your pages', () => ask<Blob>('backup')), d = new Date();
  download(zip, `Unlined backup ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`);
  void lookAtStorage();
  toast('Backup downloaded');
});
export async function restoreBackup(f: File) {
  const r = await working('Reading the backup', () => ask<{ added: number; kept: number }>('restore', f));
  await refreshLibrary();
  toast(r.added ? `${pagesOf(r.added)} restored` : 'Everything in that backup is already here');
}

export function StorageSettings() {
  const { folder, safe, busy } = useStorage(), file = useRef<HTMLInputElement>(null), [used, setUsed] = useState('');
  useEffect(() => { void lookAtStorage(); void navigator.storage?.estimate?.().then((e) => setUsed(e.usage ? `${(e.usage / 1048576).toFixed(e.usage > 1e8 ? 0 : 1)} MB used` : '')); }, []);
  const on = folder.state !== 'none';
  return <>
    <fieldset className="pick"><legend>Where your pages are</legend>
      <p>In this browser, on this computer. They are not sent anywhere, so other browsers and devices don’t show them. {used && `${used}.`}</p>
      {safe === false && <><p>Your browser may clear them if the disk gets very full. You can ask it not to.</p><div className="row"><button className="plain" onClick={() => void protect().then((ok) => toast(ok ? 'Your pages are protected' : 'The browser said no for now. Keep a copy in a folder or a backup instead.', ok ? 'ok' : 'bad'))}>Protect my pages</button></div></>}
      {safe && <p>Protected: the browser won’t clear them on its own.</p>}
    </fieldset>
    {canUseFolder() && <fieldset className="pick"><legend>Copy in a folder</legend>
      <p>{!on ? <>Writes every page to a folder you choose, as you work. Put it inside OneDrive or Dropbox for a backup elsewhere. Choosing a folder that already holds <code>.unlined</code> pages adds them here.</> : folder.state === 'ask' ? <>The browser needs your permission again to write to “{folder.name}”.</> : folder.state === 'failed' ? <>“{folder.name}” can’t be written to. {folder.error} It is tried again every minute.</> : folder.state === 'copying' ? <>Copying to “{folder.name}”{folder.total ? `: ${folder.done.toLocaleString()} of ${folder.total.toLocaleString()}` : ''}…</> : <>“{folder.name}” is up to date.</>}</p>
      <div className="row">{on && folder.state === 'ask' && <button className="main" onClick={() => void reconnect()}>Allow</button>}<button className={on ? 'plain' : 'main'} onClick={() => void pickFolder()}>{on ? 'Use another folder' : 'Choose a folder'}</button>{on && <button className="plain" onClick={() => void attempt(() => ask('forget')).then(() => toast('Copying stopped. The files stay where they are.'))}>Stop copying</button>}</div>
    </fieldset>}
    <fieldset className="pick"><legend>Backup file</legend><p>{busy || 'All pages and images in one .zip file. Restoring adds what is missing and never replaces a page.'}</p>
      <div className="row"><button className="plain" disabled={!!busy} onClick={() => void makeBackup()}>Download backup</button><button className="plain" disabled={!!busy} onClick={() => file.current?.click()}>Restore from backup</button></div>
      <input ref={file} type="file" hidden accept=".zip" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void attempt(() => restoreBackup(f)); }} />
    </fieldset>
    <fieldset className="pick"><legend>Updates</legend><p>New versions arrive by themselves.</p><div className="row"><button className="plain" onClick={() => useUpdate.setState({ news: true })}>What’s new</button></div></fieldset>
    <fieldset className="pick"><legend>For developers</legend><p>The canvas also works as a live whiteboard inside your own app, for example in a meeting.</p><div className="row"><a className="plain" href="/docs/" target="_blank" rel="noopener">Read the guide</a></div></fieldset>
  </>;
}

const SNOOZE = 'unlined-backup-later', DAY = 86400_000;
/** One line over the page list when pages could use a second home. */
export function SafetyNotice() {
  const { folder, lastBackup } = useStorage(), n = useLib((s) => s.pages.size), [later, setLater] = useState(() => +(localStorage.getItem(SNOOZE) ?? 0));
  useEffect(() => { void lookAtStorage(); }, []);
  if (folder.state === 'ask') return <div className="tell" role="status"><span>Copying to “{folder.name}” is paused until you allow it again.</span><button className="plain" onClick={() => void reconnect()}>Allow</button></div>;
  if (folder.state === 'failed') return <div className="tell" role="status"><span>Pages are not being copied to “{folder.name}”. {folder.error}</span></div>;
  if (folder.state !== 'none' || n < 3 || Date.now() - lastBackup < 14 * DAY || Date.now() < later) return null;
  return <div className="tell" role="status"><span>Your pages are only in this browser. {canUseFolder() ? 'Keep a copy in a folder too, in case its data is ever cleared.' : 'Download a backup, in case its data is ever cleared.'}</span>
    {canUseFolder() ? <button className="plain" onClick={() => void pickFolder()}>Choose a folder</button> : <button className="plain" onClick={() => void makeBackup()}>Download backup</button>}
    <button className="plain" onClick={() => { const t = Date.now() + 14 * DAY; localStorage.setItem(SNOOZE, String(t)); setLater(t); }}>Later</button></div>;
}
/** A short word on storage at the foot of the sidebar. */
export function StorageLine({ settings }: { settings(): void }) {
  const f = useStorage((s) => s.folder), bad = f.state === 'ask' || f.state === 'failed';
  return <button className={bad ? 'net off' : 'net'} title="Where your pages are" onClick={f.state === 'ask' ? () => void reconnect() : settings}>{f.state === 'none' ? 'Saved in this browser' : f.state === 'ask' ? 'Folder copy paused' : f.state === 'failed' ? 'Folder copy stopped' : f.state === 'copying' && f.total > 20 ? `Copying ${f.done} of ${f.total}` : `Copied to ${f.name}`}</button>;
}

export function UpdateBar() {
  const { ready, news } = useUpdate(), outdated = useStorage((s) => s.outdated), close = () => useUpdate.setState({ news: false });
  return <>
    {(ready || outdated) && <div className="notice" role="status"><span>A new version of Unlined is ready.</span><button className="plain" onClick={() => void updateNow()}>Update now</button></div>}
    {news && <Dialog title="What’s new" close={close}>{NEWS.slice(0, 5).map((x) => <section className="news" key={x.id}><h3>{x.date}</h3><ul>{x.items.map((i) => <li key={i}>{i}</li>)}</ul></section>)}</Dialog>}
  </>;
}
