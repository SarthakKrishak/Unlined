import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { diffList, applyHunks } from '../shared/content.ts';
import type { El, Patch } from '../shared/types.ts';
import { Vault } from '../server/vault.ts';
import { safeFolder, safeName } from '../shared/page.ts';

let dir = '';
let v: Vault;
const open = () => Vault.open(path.join(dir, 'vault'), path.join(dir, 'cache'));
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const shape = (id: string, text = ''): El => ({ id, type: 'shape', shape: 'rectangle', x: 0, y: 0, w: 10, h: 10, z: 1, color: 'blue', fill: 'soft', sw: 1, dash: 'solid', text });
const read = async (id: string) => JSON.parse(await v.readRaw(id));
let n = 0;
const patch = (base: number, p: Partial<Patch>): Patch => ({ pid: `p${n++}`, base, ...p });

beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'unlined-')); v = await open(); });
afterEach(async () => { await v.close(); await fs.rm(dir, { recursive: true, force: true }); });

test('names are safe on Windows and folders cannot escape', () => {
  expect(safeName('a/b: "c"?')).toBe('a b c');
  expect(safeName('CON')).toBe('CON_');
  expect(safeName('...')).toBe('Untitled');
  expect(() => safeFolder('../x')).toThrow();
  expect(() => safeFolder('a/.unlined')).toThrow();
  expect(safeFolder('Work\\Design')).toBe('Work/Design');
});

test('diff and apply are inverse for random edits', () => {
  const ser = (b: any) => b;
  let cur = Array.from({ length: 60 }, (_, i) => ({ type: 'p', text: String(i) }));
  let stored: any[] = [...cur];
  for (let i = 0; i < 400; i++) {
    const next = [...cur];
    for (let k = 0; k < 1 + (i % 4); k++) {
      const at = Math.floor(Math.random() * (next.length + 1));
      const what = Math.random();
      if (what < 0.4) next.splice(at, 0, { type: 'p', text: `n${i}.${k}` });
      else if (what < 0.7 && next.length) next.splice(Math.min(at, next.length - 1), 1);
      else if (next.length) next[Math.min(at, next.length - 1)] = { type: 'p', text: `e${i}.${k}` };
    }
    stored = applyHunks(stored, diffList(cur, next, ser), (b) => b as any);
    expect(stored).toEqual(next);
    cur = next;
  }
});

test('create, patch, reopen: content survives and is a readable file', async () => {
  const p = await v.create({ title: 'Plan: Q1?', folder: 'Work/Design' });
  const r1 = await v.patch(p.id, patch(0, { doc: [{ at: 0, del: 0, ins: [para('hello'), para('world')] }], put: [shape('a', 'box')] }), 't');
  await v.patch(p.id, patch(r1.rev, { doc: [{ at: 1, del: 1, ins: [para('there')] }] }), 't');
  await v.close();
  const onDisk = JSON.parse(await fs.readFile(path.join(dir, 'vault', 'Work', 'Design', 'Plan Q1.unlined'), 'utf8'));
  expect(onDisk.doc.map((b: any) => b.content[0].text)).toEqual(['hello', 'there']);
  v = await open();
  expect(v.library().pages[0].title).toBe('Plan: Q1?');
  expect((await read(p.id)).canvas[0].text).toBe('box');
  expect((await v.search('ther'))[0].id).toBe(p.id);
  expect((await v.search('box'))[0].id).toBe(p.id);
});

test('an acknowledged edit survives losing the process before the file is written', async () => {
  const p = await v.create({ title: 'Crash' });
  await v.patch(p.id, patch(0, { doc: [{ at: 0, del: 0, ins: [para('one')] }] }), 't');
  await v.patch(p.id, patch(1, { doc: [{ at: 1, del: 0, ins: [para('two')] }] }), 't');
  // Copy the vault as it is on disk right now, with a half-written journal line, and open the copy.
  const twin = path.join(dir, 'twin');
  await fs.cp(path.join(dir, 'vault'), twin, { recursive: true });
  await fs.appendFile(path.join(twin, '.unlined', 'journal', `${p.id}.jsonl`), '{"rev":3,"p":{"do');
  const w = await Vault.open(twin, path.join(dir, 'cache2'));
  const got = JSON.parse(await w.readRaw(p.id));
  expect(got.doc.map((b: any) => b.content[0].text)).toEqual(['one', 'two']);
  expect(got.rev).toBe(2);
  await w.close();
});

test('stale edits are refused, retries are recognised', async () => {
  const p = await v.create({ title: 'Conflict' });
  const first = patch(0, { put: [shape('a')] });
  expect((await v.patch(p.id, first, 't')).rev).toBe(1);
  expect((await v.patch(p.id, first, 't')).rev).toBe(1);
  await expect(v.patch(p.id, patch(0, { put: [shape('b')] }), 't')).rejects.toMatchObject({ status: 409 });
  await expect(v.patch(p.id, patch(1, { doc: [{ at: 9, del: 1, ins: [] }] }), 't')).rejects.toMatchObject({ status: 409 });
});

test('rename, move, same names, duplicate, trash and restore', async () => {
  const a = await v.create({ title: 'Same' });
  const b = await v.create({ title: 'Same' });
  await v.patch(a.id, patch(0, { doc: [{ at: 0, del: 0, ins: [para('keep me')] }] }), 't');
  const moved = await v.setMeta(a.id, { title: 'Renamed', folder: 'X/Y', favorite: true });
  expect(moved).toMatchObject({ title: 'Renamed', folder: 'X/Y', favorite: true });
  expect((await read(a.id)).doc.length).toBe(1);
  const d = await v.duplicate(a.id);
  expect(d).toMatchObject({ title: 'Renamed copy', folder: 'X/Y' });
  await v.moveFolder('X', 'Z');
  expect(v.library().pages.find((x) => x.id === a.id)!.folder).toBe('Z/Y');
  expect(v.library().folders).toEqual(['Z', 'Z/Y']);
  await v.deleteFolder('Z');
  expect(v.library().pages.map((x) => x.id)).toEqual([b.id]);
  expect((await v.trashList()).length).toBe(2);
  await v.restoreTrash(a.id);
  expect((await read(a.id)).doc[0].content[0].text).toBe('keep me');
  expect(v.library().pages.find((x) => x.id === a.id)).toMatchObject({ title: 'Renamed', folder: 'Z/Y', favorite: true });
});

test('changes made outside the app are picked up', async () => {
  const p = await v.create({ title: 'Outside' });
  await v.readRaw(p.id);
  const file = path.join(dir, 'vault', 'Outside.unlined');
  await fs.rename(file, path.join(dir, 'vault', 'Renamed in Explorer.unlined'));
  await fs.copyFile(path.join(dir, 'vault', 'Renamed in Explorer.unlined'), path.join(dir, 'vault', 'Copy.unlined'));
  await fs.writeFile(path.join(dir, 'vault', 'broken.unlined'), '{oops');
  await v.scan();
  const lib = v.library();
  expect(lib.pages.map((x) => x.title).sort()).toEqual(['Copy', 'Renamed in Explorer']);
  expect(new Set(lib.pages.map((x) => x.id)).size).toBe(2);
  expect(lib.problems.map((x) => x.file)).toEqual(['broken.unlined']);
  await fs.rm(path.join(dir, 'vault', 'Copy.unlined'));
  await v.scan();
  expect(v.library().pages.length).toBe(1);
});

test('versions: a large deletion keeps the full page, and restore brings it back', async () => {
  const p = await v.create({ title: 'History' });
  const lots = Array.from({ length: 80 }, (_, i) => para(`line ${i} with some words in it`));
  await v.patch(p.id, patch(0, { doc: [{ at: 0, del: 0, ins: lots }] }), 't');
  await v.patch(p.id, patch(1, { doc: [{ at: 0, del: 79, ins: [] }] }), 't');
  const kept = (await v.versions(p.id)).find((x) => x.name === 'Before a large deletion')!;
  await v.restoreVersion(p.id, kept.id);
  expect((await read(p.id)).doc.length).toBe(80);
  expect((await v.versions(p.id)).some((x) => x.name === 'Before restoring')).toBe(true);
});

test('backlinks follow page links', async () => {
  const a = await v.create({ title: 'Target' });
  const b = await v.create({ title: 'Source', doc: [{ type: 'paragraph', content: [{ type: 'pageLink', attrs: { page: a.id, label: 'Target' } }] }] });
  expect((await v.backlinks(a.id)).map((x) => x.id)).toEqual([b.id]);
});
