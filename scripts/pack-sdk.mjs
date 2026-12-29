// npm run pack:sdk   writes public/sdk/unlined-sdk-<version>.tgz, which apps install by its address.
// Their lock files hold a checksum of it, so a version that has been released must never change again.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), to = path.join(root, 'public/sdk');
const { version } = JSON.parse(readFileSync(path.join(root, 'sdk/package.json'), 'utf8')), code = readFileSync(path.join(root, 'sdk/unlined-sdk.js'), 'utf8');
if (!code.includes(`VERSION = '${version}'`)) { console.error(`sdk/package.json says ${version}, but VERSION in sdk/unlined-sdk.js is different`); process.exit(1); }
const file = path.join(to, `unlined-sdk-${version}.tgz`);
if (existsSync(file) && !process.argv.includes('--again')) { console.error(`${path.basename(file)} exists. Raise the version in sdk/package.json and sdk/unlined-sdk.js. If ${version} was never pushed, use --again to replace it.`); process.exit(1); }
mkdirSync(to, { recursive: true });
execSync(`npm pack ./sdk --pack-destination "${to}"`, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
console.log(`public/sdk/unlined-sdk-${version}.tgz`);
