import { defineConfig } from 'vitest/config';
import { MATHS_FONT } from './vite.config.ts';
export default defineConfig({ logLevel: 'error', resolve: { alias: MATHS_FONT }, test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000, server: { deps: { inline: [/@mathjax/] } } } });
