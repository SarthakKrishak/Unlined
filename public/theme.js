// Sets light or dark before the first paint, so the page never flashes.
try { const t = JSON.parse(localStorage.getItem('unlined') || '{}').state?.theme; document.documentElement.dataset.theme = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; } catch { document.documentElement.dataset.theme = 'light'; }
