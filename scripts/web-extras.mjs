// Vite plugin for the website build: writes the offline worker and the file that announces new versions.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
/** @returns {import('vite').Plugin} */
export function webExtras(build) {
  return {
    name: 'unlined-web', apply: 'build',
    generateBundle: { order: 'post', handler(_o, bundle) {
      const files = ['/', '/theme.js', '/icon.svg', '/app.webmanifest', ...Object.keys(bundle).filter((f) => f.startsWith('build/')).map((f) => `/${f}`)];
      const sw = readFileSync(path.join(here, 'sw.js'), 'utf8').replace("'__BUILD__'", JSON.stringify(`${Date.now()}-${build}`)).replace("['__FILES__']", JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw });
      // The page list comes from the storage worker, which would otherwise only be found once the app runs.
      const page = bundle['index.html'], worker = Object.keys(bundle).find((f) => /^build\/worker-[^/]+\.js$/.test(f));
      if (!page || !worker) this.error('The page or the storage worker is missing from the build');
      page.source = String(page.source).replace('  </head>', `  <link rel="modulepreload" crossorigin href="/${worker}">\n  </head>`);
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) });
    } },
  };
}
