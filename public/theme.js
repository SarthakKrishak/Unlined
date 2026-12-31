// Loads the page again, but a few times at most, so that it can never go round in circles.
window.unlinedAgain = () => {
  try {
    const t = Date.now(), l = JSON.parse(sessionStorage.getItem('unlined-again') || '[]').filter((x) => t - x < 60000);
    if (l.length > 2) return false;
    sessionStorage.setItem('unlined-again', JSON.stringify([...l, t]));
  } catch { if (performance.getEntriesByType('navigation')[0]?.type === 'reload') return false; }
  location.reload();
  return true;
};
// A visit can begin just as a new version is released. The parts it still needs are then gone, and nothing would
// ever show. This file is always there, so it notices and starts over once the site answers.
addEventListener('error', (e) => {
  const t = e.target, from = t && (t.tagName === 'SCRIPT' ? t.src : t.rel === 'stylesheet' ? t.href : '');
  if (!from || !from.includes('/build/')) return;
  const retry = () => { if (!document.getElementById('root')?.childElementCount) fetch(location.pathname, { cache: 'no-store' }).then((r) => { if (r.ok) window.unlinedAgain(); else throw r; }).catch(() => setTimeout(retry, 2000)); };
  retry();
}, true);

// Sets the colours before the first paint, so the page never flashes. The same rules are in src/lib/prefs.ts.
(() => {
  const d = document.documentElement.dataset;
  d.theme = 'dark'; d.look = 'black';
  if (/^\/embed(\/|$)/.test(location.pathname)) { // the app around the board chooses, and nothing is read from this browser
    const o = new URLSearchParams(location.hash.slice(1)), t = o.get('theme');
    if (t === 'light' || (t === 'system' && !matchMedia('(prefers-color-scheme: dark)').matches)) d.theme = 'light';
    if (o.get('look')) d.look = o.get('look');
    return;
  }
  try {
    const p = JSON.parse(localStorage.getItem('unlined') || '{}'), s = p.state || {}, t = p.version ? s.theme : s.theme === 'light' ? 'light' : 'dark';
    if (t === 'light' || (t === 'system' && !matchMedia('(prefers-color-scheme: dark)').matches)) d.theme = 'light';
    if (s.look) d.look = s.look;
  } catch { /* the defaults stay */ }
})();
