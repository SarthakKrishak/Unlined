// The SDK as it is served under /sdk/v1/: a module, the same for a plain <script> tag, and its types.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../sdk');
export function sdkFiles() {
  const source = readFileSync(path.join(dir, 'unlined-sdk.js'), 'utf8').replaceAll('\r\n', '\n'), names = [];
  const body = source.replace(/^export (?=(?:const|(?:async )?function) (\w+))/gm, (_all, name) => { names.push(name); return ''; });
  if (/^\s*(import|export)\b/m.test(body) || !names.includes('createBoard')) throw new Error('The SDK uses an import or export that the plain script cannot have');
  return {
    'unlined-sdk.js': source,
    'unlined-sdk.global.js': `var Unlined = (() => {\n${body}\nreturn { ${names.join(', ')} };\n})();\n`,
    'unlined-sdk.d.ts': readFileSync(path.join(dir, 'unlined-sdk.d.ts'), 'utf8').replaceAll('\r\n', '\n'),
  };
}
