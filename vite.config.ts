import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { webExtras } from './scripts/web-extras.mjs';

// Three builds from one source: `web` is the website, `embed` adds the board for other apps and its guide to it,
// and the last is served by the local server. `embed` is apart so that it does not cut the app itself into more files.
const api = `http://127.0.0.1:${process.env.UNLINED_PORT ?? 4747}`;
const build = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 10) ?? process.env.UNLINED_BUILD ?? Date.now().toString(36);
export default defineConfig(({ mode, command }) => {
  // Some computers have NODE_ENV=development set everywhere, which would ship the slow build of React.
  if (command === 'build') process.env.NODE_ENV = 'production';
  return {
    plugins: [react(), ...(mode === 'web' ? [webExtras(build)] : [])],
    define: { __BUILD__: JSON.stringify(build) },
    worker: { format: 'es' as const },
    build: { target: 'es2023', outDir: mode === 'web' || mode === 'embed' ? 'dist-web' : 'dist', emptyOutDir: mode !== 'embed', copyPublicDir: mode !== 'embed', assetsDir: 'build', chunkSizeWarningLimit: 2000, sourcemap: false, ...(mode === 'embed' ? { rolldownOptions: { input: { embed: 'embed/index.html', docs: 'docs/index.html' } } } : {}) },
    server: { port: 5178, proxy: mode === 'web' ? undefined : { '/api': api, '/assets': api } },
  };
});
