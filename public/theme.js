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
