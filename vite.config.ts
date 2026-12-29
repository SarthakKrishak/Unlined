import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { webExtras } from './scripts/web-extras.mjs';

// Two builds from one source: `web` is the website, the other is served by the local server.
const api = `http://127.0.0.1:${process.env.UNLINED_PORT ?? 4747}`;
const build = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 10) ?? process.env.UNLINED_BUILD ?? Date.now().toString(36);
export default defineConfig(({ mode, command }) => {
  // Some computers have NODE_ENV=development set everywhere, which would ship the slow build of React.
  if (command === 'build') process.env.NODE_ENV = 'production';
  return {
    plugins: [react(), ...(mode === 'web' ? [webExtras(build)] : [])],
    define: { __BUILD__: JSON.stringify(build) },
    worker: { format: 'es' as const },
    build: { target: 'es2023', outDir: mode === 'web' ? 'dist-web' : 'dist', assetsDir: 'build', chunkSizeWarningLimit: 2000, sourcemap: false },
    server: { port: 5178, proxy: mode === 'web' ? undefined : { '/api': api, '/assets': api } },
  };
});
