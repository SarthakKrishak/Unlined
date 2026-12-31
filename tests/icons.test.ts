import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { DRAWN, plain, TILE_NAMES, TILES } from '../src/canvas/catalog.ts';
import { clean } from '../src/embed/clean.ts';
import { opsToSvg } from '../src/canvas/ops.ts';
import { findIcon, iconArt, iconsReady, loadAll, searchIcons } from '../src/canvas/icons.ts';

const file = (n: string) => JSON.parse(readFileSync(new URL(`../public/icons/${n}.json`, import.meta.url), 'utf8'));
const line = file('line'), brands = file('brands'), ai = file('ai');
beforeAll(async () => { vi.stubGlobal('fetch', async (u: string) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(`../public${u}`, import.meta.url), 'utf8')) })); await loadAll(); });
const names = (q: string, n = 5) => searchIcons(q).slice(0, n).map((h) => h.name);

describe('the icons for AI and system design', () => {
  test('each has a symbol and a name of its own', () => {
    expect(TILES.size).toBeGreaterThan(400);
    for (const t of TILES.values()) {
      expect(t.glyph in DRAWN || t.glyph in line, `${t.name} is drawn as ${t.glyph}`).toBe(true);
      expect(findIcon(t.name), t.name).toEqual({ kind: 'tile', name: t.name });
      expect(clean({ id: 'a', type: 'icon', icon: t.name, x: 0, y: 0, w: 72, h: 94, z: 1 }), t.name).toMatchObject({ icon: t.name });
    }
  });
  test('none takes over a name that already stood for something', () => {
    for (const t of TILES.values()) expect(t.name in line || plain(t.name) in brands, t.name).toBe(false);
    for (const n of ['database', 'server', 'cache', 'queue', 'lb', 'ai', 'robot', 'api', 'firewall', 'aws']) expect(findIcon(n)?.kind, n).toBe('line');
    for (const n of ['claude', 'redis', 'kafka', 'ollama', 'langchain']) expect(findIcon(n)?.kind, n).toBe('brand');
    expect(findIcon('aws-lambda')).toEqual({ kind: 'cloud', glyph: 'square-function', cat: 'compute' });
  });
  test('other ways to write a name work in diagram code', () => {
    for (const [n, is] of [['agent', 'ai-agent'], ['Load Balancer', 'load-balancer'], ['loadbalancer', 'load-balancer'], ['vectordb', 'vector-database'], ['vector_db', 'vector-database'], ['CDC', 'change-data-capture']]) expect(findIcon(n), n).toEqual({ kind: 'tile', name: is });
    for (const n of TILE_NAMES.values()) expect(TILES.has(n)).toBe(true);
    expect(findIcon('openai')).toEqual({ kind: 'ai', name: 'openai' });
    expect(findIcon('logo-aws')).toEqual({ kind: 'ai', name: 'aws' });
    expect(findIcon('no such thing')).toBeNull();
  });
  test('a tile takes a chosen colour, and logos with several parts are drawn whole', async () => {
    const [back] = iconArt('ai-agent', '#000000', 'light')!, [red] = iconArt('ai-agent', '#000000', 'light', '#ff0000')!;
    expect(back.fill).not.toBe('#ff0000'); expect(red.fill).toBe('#ff0000');
    await iconsReady(['azure', 'openai', 'redis']);
    expect(iconArt('azure', '#000000', 'light')).toHaveLength(ai.azure[2].length);
    const svg = opsToSvg([{ k: 3, icon: 'openai', x: 0, y: 0, s: 24, color: '#000000', theme: 'light' }], new Map());
    expect(svg).toContain('fill-rule="evenodd"');
  });
});

describe('finding icons', () => {
  test.each([
    ['agent', 'ai-agent'], ['agents', 'ai-agent'], ['ai agent', 'ai-agent'], ['llm', 'llm'], ['rag', 'rag'], ['mcp', 'mcp-server'], ['vector db', 'vector-database'], ['load balancer', 'load-balancer'], ['loadbalancer', 'load-balancer'], ['lb', 'load-balancer'],
    ['message queue', 'message-queue'], ['api gateway', 'api-gateway'], ['microservice', 'microservice'], ['rate limit', 'rate-limiter'], ['cdn', 'cdn'], ['kafka', 'kafka-topic'], ['cache', 'cache-layer'], ['openai', 'openai'], ['chatgpt', 'openai'], ['gemini', 'googlegemini'],
    ['aws lambda', 'aws-lambda'], ['s3', 'aws-s3'], ['azure openai', 'azure-openai'], ['database', 'database'], ['user', 'user'], ['logo google', 'google'], ['kubernetes', 'kubernetes'], ['postgres', 'postgresql'],
  ])('%s', (q, first) => { expect(names(q)).toContain(first); });
  test('short words are not found in the middle of others', () => { for (const h of searchIcons('ai')) expect(['mail', 'train-front', 'container', 'chain']).not.toContain(h.name); });
  test('without a question, the most used of each kind come up', () => {
    const l = searchIcons('');
    expect(l[0].name).toBe('ai-agent');
    expect(new Set(l.map((h) => h.group)).size).toBeGreaterThan(8);
  });
  test('every one that is offered can be drawn', async () => {
    const all = [...new Set(['a', 'e', 'i', 'o', 's', 'aws', 'azure', 'gcp', 'ai', 'system'].flatMap((q) => searchIcons(q, 9999)).map((h) => h.name))];
    expect(all.length).toBeGreaterThan(2000);
    for (const n of all) expect(findIcon(n), n).not.toBeNull();
  });
  test('nothing matches nonsense', () => { expect(searchIcons('zzqxj')).toEqual([]); });
});
