// npm run e2e                 runs every suite, several at a time
// npm run e2e canvas web:doc  runs just those
import { availableParallelism } from 'node:os';
// The longest ones first, so that none is left over at the end. More at once overloads the computer, and then tests fail for no reason.
const all = ['web:site', 'safety', 'web:embed', 'web:embed2', 'draw', 'web:draw', 'doc', 'web:doc', 'canvas', 'web:canvas', 'math', 'web:math', 'library', 'web:library', 'guards', 'web:guards', 'table', 'web:table'], pick = process.argv.slice(2), list = pick.length ? pick : all;
let failed = 0;
const next = async () => { for (let n; (n = list.shift());) failed += await (await import(`./e2e-${n.replace('web:', '')}.mjs`)).default(n.startsWith('web:')); };
await Promise.all(Array.from({ length: Math.min(4, Math.max(2, Math.floor(availableParallelism() / 3))) }, next));
process.exit(failed ? 1 : 0);
