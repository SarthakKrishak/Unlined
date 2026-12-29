// Everything that touches storage happens here, away from the page, so saving never slows down typing.
import { ASSET_NAME, HttpError, IMAGE_EXT } from '../../shared/page.ts';
import { answer } from '../../shared/routes.ts';
import { tx, whenOutdated } from './db.ts';
import { backup, FolderCopy, restore } from './folder.ts';
import { WebVault } from './vault.ts';

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
whenOutdated(() => post({ t: 'outdated' }));
const ready = WebVault.open().then((v) => {
  const folder = new FolderCopy(v, (s) => post({ t: 'folder', s }));
  v.on((e) => { post({ t: 'live', e }); if (e.t !== 'page') folder.soon(); });
  void folder.resume().catch((e) => console.error('Folder copy:', e));
  return { v, folder };
});
ready.then(() => post({ t: 'ready' }), (e) => post({ t: 'broken', error: e.message }));

const tools: Record<string, (a: any) => Promise<unknown>> = {
  api: async (a) => answer((await ready).v, a.method, a.url, a.body, a.client),
  async upload(f: Blob) {
    const ext = IMAGE_EXT[f.type.split(';')[0]];
    if (!ext) throw new HttpError(415, 'Only PNG, JPEG, GIF, WebP, AVIF and SVG images can be added');
    const src = `/assets/${await (await ready).v.saveAsset(f, ext)}`;
    (await ready).folder.soon();
    return src;
  },
  asset: async (name: string) => (ASSET_NAME.test(name) ? (await ready).v.asset(name) : undefined),
  connect: async (h) => (await ready).folder.connect(h),
  reconnect: async () => (await ready).folder.resume(),
  forget: async () => (await ready).folder.forget(),
  folderHandle: () => tx(['kv'], 'readonly', (t) => t.get('kv', 'folder')),
  backup: async () => backup((await ready).v, (done, total) => post({ t: 'progress', done, total })),
  restore: async (f: Blob) => restore((await ready).v, f, (done, total) => post({ t: 'progress', done, total })),
  lastBackup: async () => (await tx(['kv'], 'readonly', (t) => t.get<number>('kv', 'backup'))) ?? 0,
};
self.onmessage = async (m: MessageEvent<{ n: number; tool: string; a: unknown }>) => {
  const { n, tool, a } = m.data;
  try { post({ t: 'done', n, v: await tools[tool](a) }); } catch (e: any) {
    if (!(e instanceof HttpError)) console.error(e);
    post({ t: 'fail', n, status: e instanceof HttpError ? e.status : 500, error: e?.message ?? 'Something went wrong' });
  }
};
