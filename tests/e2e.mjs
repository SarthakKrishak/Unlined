// npm run e2e                 runs every suite: first the local app, then the website, four at a time
// npm run e2e canvas web:doc  runs just those
const all = ['doc', 'canvas', 'library', 'safety', 'web:doc', 'web:canvas', 'web:library', 'web:site'], pick = process.argv.slice(2), list = pick.length ? pick : all;
let failed = 0;
const next = async () => { for (let n; (n = list.shift());) failed += await (await import(`./e2e-${n.replace('web:', '')}.mjs`)).default(n.startsWith('web:')); };
await Promise.all([next(), next(), next(), next()]);
process.exit(failed ? 1 : 0);
