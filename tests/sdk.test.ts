import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import * as sdk from '../sdk/unlined-sdk.js';
// @ts-expect-error a plain script
import { sdkFiles } from '../scripts/sdk-files.mjs';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n'), { version } = JSON.parse(read('sdk/package.json'));
/** The files in a .tgz, which is a run of 512-byte headers that each have a file after them. */
function unpack(f: string) {
  const b = gunzipSync(readFileSync(new URL(`../${f}`, import.meta.url))), out: Record<string, string> = {};
  for (let at = 0; at + 512 <= b.length && b[at];) { const name = b.toString('utf8', at, at + 100).replace(/\0.*$/s, ''), size = parseInt(b.toString('utf8', at + 124, at + 136), 8); out[name] = b.toString('utf8', at + 512, at + 512 + size).replaceAll('\r\n', '\n'); at += 512 + Math.ceil(size / 512) * 512; }
  return out;
}
test('the package that apps install holds this source, under this version', () => {
  const f = `public/sdk/unlined-sdk-${version}.tgz`;
  expect(existsSync(new URL(`../${f}`, import.meta.url)), 'run npm run pack:sdk').toBe(true);
  const files = unpack(f);
  expect(Object.keys(files).sort()).toEqual(['package/README.md', 'package/package.json', 'package/unlined-sdk.d.ts', 'package/unlined-sdk.js']);
  for (const [name, text] of Object.entries(files)) expect(text === read(name.replace('package/', 'sdk/')), `${name} differs. Raise the version, then run npm run pack:sdk`).toBe(true);
  expect(sdk.VERSION).toBe(version); expect(JSON.parse(files['package/package.json']).version).toBe(version);
  expect(read('docs/index.html')).toContain(`/sdk/unlined-sdk-${version}.tgz`);
});
test('the plain script offers the same as the module', () => {
  const box: any = vm.createContext({}); vm.runInContext(sdkFiles()['unlined-sdk.global.js'], box);
  const names = vm.runInContext('Object.keys(Unlined)', box);
  expect([...names].sort()).toEqual(Object.keys(sdk).sort());
});
test('everything the types promise is there, and the guide explains it', () => {
  const types = read('sdk/unlined-sdk.d.ts'), guide = read('docs/index.html'), code = read('sdk/unlined-sdk.js');
  const told = types.split('\n').filter((l) => !l.includes('@internal')).join('\n');
  for (const [, name] of told.matchAll(/^export declare (?:function|const) (\w+)/gm)) { expect(Object.keys(sdk)).toContain(name); if (name !== 'VERSION') expect(guide, name).toContain(name); }
  const part = (n: string) => new RegExp(`export interface ${n} \\{([\\s\\S]*?)\\n\\}`).exec(told)![1];
  for (const [, name] of part('BoardOptions').matchAll(/^ {2}(\w+)\??[:(]/gm)) expect(guide, `option ${name}`).toMatch(new RegExp(`<td><code>${name}\\b`));
  for (const [, name] of part('Board').matchAll(/^ {2}(?:readonly )?(\w+)[:(]/gm)) { expect(code, name).toMatch(new RegExp(`\\b${name}\\b`)); if (name !== 'frame' && name !== 'receive') expect(guide, `method ${name}`).toMatch(new RegExp(`<code>${name}\\(`)); }
});
