// Unlined whiteboard for other apps. https://unlined.imaginum.in/docs/
//
// The board itself runs in a frame served by Unlined. This file puts the frame on your page, carries
// messages between it and the connection your app already has, and keeps a copy of what is on the board.
// Nothing is sent to Unlined: the board has no server.

export const VERSION = '1.0.0';
const HOME = 'https://unlined.imaginum.in';
const WAIT = 30_000;

/** Puts a whiteboard into an element of your page. Resolves once it can be used. */
export async function createBoard(options) {
  const o = options ?? {}, box = typeof o.container === 'string' ? document.querySelector(o.container) : o.container;
  if (!box || typeof box.append !== 'function') throw new Error(`Unlined: there is no element for the board (container: ${String(o.container)})`);
  const home = new URL(o.server ?? HOME).origin, on = new Map(), calls = new Map(), items = new Map(entriesOf(o.content).map((e) => [e[0], e]));
  let port = null, me = '', n = 0, offChannel = null, offPage = () => {}, people = [], ended = false, dirty = false, saving = false, saveTimer = 0, firstChange = 0, retry = 1000;
  const state = { user: o.user ?? {}, readOnly: !!o.readOnly, theme: o.theme ?? 'dark', look: o.look ?? 'black', maxMessage: o.maxMessage, uploads: typeof o.uploadImage === 'function' };
  const emit = (name, data) => { for (const f of [...(on.get(name) ?? [])]) try { f(data); } catch (e) { console.error(e); } };
  const listen = (name, f) => { if (!on.has(name)) on.set(name, new Set()); on.get(name).add(f); return () => { on.get(name).delete(f); }; };
  for (const [k, name] of [['onChange', 'change'], ['onPeople', 'people'], ['onFollow', 'follow'], ['onError', 'error']]) if (typeof o[k] === 'function') listen(name, o[k]);

  const frame = document.createElement('iframe');
  frame.title = o.title ?? 'Whiteboard';
  frame.allow = 'clipboard-read; clipboard-write; fullscreen';
  frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
  frame.src = `${home}/embed/#sdk&theme=${encodeURIComponent(state.theme)}&look=${encodeURIComponent(state.look)}`;

  // ---- saving
  const saveNow = async () => {
    clearTimeout(saveTimer); saveTimer = 0;
    if (!dirty || saving || typeof o.save !== 'function') return;
    dirty = false; firstChange = 0; saving = true;
    try { await o.save(board.getContent()); retry = 1000; }
    catch (e) {
      const err = new Error(`Unlined: the board could not be saved (${e?.message ?? e})`);
      if (ended) { dirty = false; console.error(err); } else { dirty = true; emit('error', err); clearTimeout(saveTimer); saveTimer = setTimeout(() => void saveNow(), retry); retry = Math.min(retry * 2, 30_000); }
    }
    // Something changed while this was being saved, perhaps just before the board was removed.
    saving = false;
    if (dirty && ended) void saveNow(); else if (dirty && !saveTimer) later();
  };
  const later = () => { firstChange ||= Date.now(); clearTimeout(saveTimer); saveTimer = setTimeout(() => void saveNow(), Math.max(0, Math.min(1000, firstChange + 5000 - Date.now()))); };

  // ---- the frame
  const call = (name, ...args) => new Promise((ok, no) => { if (ended || !port) return no(new Error('Unlined: this board has been removed')); const id = ++n; calls.set(id, { ok, no }); port.postMessage({ t: 'call', id, name, args }); });
  const hear = async ({ data: m }) => {
    if (m.t === 'items') {
      for (const e of m.list) items.set(e[0], e);
      if (m.by === 'layout') return; // sizes of diagrams, which are nobody's change
      if (m.list.length && (m.by === 'me' || o.saveOthers)) dirty = true;
      if (dirty && typeof o.save === 'function') later();
      emit('change', { by: m.by, ids: m.list.map((e) => e[0]) });
    } else if (m.t === 'out') { try { channel?.send(m.text, { kind: m.kind }); } catch (e) { emit('error', e); } }
    else if (m.t === 'people') emit('people', (people = m.list));
    else if (m.t === 'follow') emit('follow', m.id);
    else if (m.t === 'save') { dirty = true; void saveNow(); }
    else if (m.t === 'error') emit('error', new Error(m.message));
    else if (m.t === 'done') { calls.get(m.id)?.ok(m.value); calls.delete(m.id); }
    else if (m.t === 'fail') { calls.get(m.id)?.no(new Error(m.message)); calls.delete(m.id); }
    else if (m.t === 'upload') {
      const p = port;
      try { p?.postMessage({ t: 'uploaded', id: m.id, src: String(await o.uploadImage(m.file)) }); } catch (e) { p?.postMessage({ t: 'uploaded', id: m.id, error: String(e?.message ?? e) }); }
    }
  };
  let channel = null;
  const connect = (c) => {
    offChannel?.(); offChannel = null; channel = c ?? null;
    if (port) port.postMessage({ t: 'channel', on: !!channel });
    if (!channel) return;
    if (typeof channel.send !== 'function' || typeof channel.subscribe !== 'function') { channel = null; throw new Error('Unlined: a channel needs send(text) and subscribe(listener)'); }
    const off = channel.subscribe((text) => { if (typeof text === 'string' && port) port.postMessage({ t: 'in', text }); }, () => port?.postMessage({ t: 'again' }));
    offChannel = typeof off === 'function' ? off : null;
  };
  const board = {
    frame,
    getContent: () => contentOf(items.values()),
    setContent: (c) => call('replace', entriesOf(c).map((e) => e[2]).filter(Boolean)),
    addContent: (c) => call('merge', entriesOf(c)),
    clear: () => call('replace', []),
    on: listen,
    people: () => people,
    personLeft: (id) => call('left', String(id)),
    follow: (id) => call('follow', id ?? null),
    connect, sync: () => { port?.postMessage({ t: 'again' }); },
    receive: (text) => { if (typeof text === 'string') port?.postMessage({ t: 'in', text }); },
    setReadOnly: (v) => { state.readOnly = !!v; return call('readOnly', state.readOnly); },
    setTheme: (theme, look) => { state.theme = theme ?? state.theme; state.look = look ?? state.look; return call('theme', state.theme, state.look); },
    setUser: (user) => { state.user = user ?? {}; return call('user', state.user); },
    exportImage: (e = {}) => call('picture', e),
    exportFile: (name) => call('file', name),
    zoomToFit: () => call('fit'), undo: () => call('undo'), redo: () => call('redo'),
    focus: () => { frame.focus(); return call('focus'); },
    save: () => { dirty = true; return saveNow(); },
    destroy: async () => {
      if (ended) return;
      // Frameworks take the element off the page before they tell us. The frame is gone then, and cannot say goodbye itself.
      const last = frame.isConnected ? Promise.race([call('bye').catch(() => {}), new Promise((r) => setTimeout(r, 400))]) : null;
      window.removeEventListener('pagehide', leave); clearTimeout(saveTimer);
      await last; leave(); ended = true; offPage(); offChannel?.(); port?.close(); port = null; frame.remove();
      for (const c of calls.values()) c.no(new Error('Unlined: this board has been removed')); calls.clear(); on.clear();
    },
  };
  // When the tab closes, the goodbye comes from here, as the frame no longer gets to it.
  const leave = () => { void saveNow(); try { if (me) channel?.send(JSON.stringify({ unlined: 1, kind: 'bye', from: me }), { kind: 'bye' }); } catch { /* the connection went first */ } };

  await new Promise((ok, no) => {
    const slow = setTimeout(() => { offPage(); frame.remove(); no(new Error(`Unlined: the whiteboard did not load from ${home}. Check the connection, and that your page's Content-Security-Policy allows frame-src ${home}`)); }, o.timeout ?? WAIT);
    // The frame says when it is there. It does so again if it is moved to another place in the page, which
    // makes browsers load it anew. It then gets back everything that was on the board.
    const page = (e) => {
      if (e.source !== frame.contentWindow || e.origin !== home || e.data?.unlined !== 'ready') return;
      const c = new MessageChannel(), again = !!port;
      port?.close(); for (const x of calls.values()) x.no(new Error('Unlined: the board was loaded again')); calls.clear();
      port = c.port1;
      port.onmessage = (ev) => { if (ev.data.t === 'started') { me = ev.data.me; clearTimeout(slow); ok(); } else void hear(ev); };
      frame.contentWindow.postMessage({ unlined: 'start', sdk: VERSION, options: { ...state, items: [...items.values()], connected: again && !!channel } }, home, [c.port2]);
      if (!again && o.channel) try { connect(o.channel); } catch (err) { clearTimeout(slow); offPage(); frame.remove(); no(err); }
    };
    window.addEventListener('message', page); offPage = () => window.removeEventListener('message', page);
    box.append(frame);
  });
  window.addEventListener('pagehide', leave);
  return board;
}

// ---------------------------------------------------------------- content

/** Of two versions of an item the higher one counts, wherever and whenever it arrives. */
export const newer = (a, b) => !b || a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
const versionOf = (s) => { const m = /^(\d{1,15})\.([\w-]{1,40})$/.exec(s ?? ''); return m ? [+m[1], m[2]] : [0, '']; };
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
/** Content as a list of [id, version, item or null if deleted]. Also reads .unlined files. */
export function entriesOf(content) {
  const c = typeof content === 'string' ? JSON.parse(content) : content;
  if (!c) return [];
  const list = c.elements ?? c.canvas;
  if (!Array.isArray(list)) throw new Error('Unlined: this is not the content of a board');
  const out = list.filter((e) => e && typeof e.id === 'string').map((e) => [e.id, versionOf(has(c.versions, e.id) ? c.versions[e.id] : ''), e]), here = new Set(out.map((e) => e[0]));
  for (const id of Object.keys(c.deleted ?? {})) if (!here.has(id)) out.push([id, versionOf(c.deleted[id]), null]);
  return out;
}
export function contentOf(entries) {
  const c = { format: 'unlined-board/1', elements: [], versions: {}, deleted: {} };
  for (const [id, v, e] of entries) { const s = `${v[0]}.${v[1] || '-'}`; if (e) { c.elements.push(e); if (v[0]) c.versions[id] = s; } else c.deleted[id] = s; }
  c.elements.sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
  return c;
}
/** Puts two saved copies of the same board together, keeping the newest of every item. Also runs in Node.js. */
export function mergeContent(a, b) {
  const all = new Map(entriesOf(a).map((e) => [e[0], e]));
  for (const e of entriesOf(b)) if (newer(e[1], all.get(e[0])?.[1])) all.set(e[0], e);
  return contentOf(all.values());
}
/** True if a message can alter the board, so a server can refuse it from people who may only watch. */
export function isChange(message) {
  try { const m = typeof message === 'string' ? JSON.parse(message) : message; return m?.unlined === 1 && (m.kind === 'change' || m.kind === 'state'); } catch { return false; }
}

// ---------------------------------------------------------------- ready-made channels

/** A WebSocket whose server passes every text message on to the others in the room. */
export function webSocketChannel(socket) {
  return {
    send(text) { if (socket.readyState === 1) socket.send(text); },
    subscribe(listener, again) {
      // Some servers pass text on as binary.
      const f = async ({ data: d }) => { if (typeof d === 'string') listener(d); else if (d instanceof Blob) listener(await d.text()); else if (d instanceof ArrayBuffer) listener(new TextDecoder().decode(d)); };
      socket.addEventListener('message', f); socket.addEventListener('open', again);
      return () => { socket.removeEventListener('message', f); socket.removeEventListener('open', again); };
    },
  };
}
/** Other tabs of the same browser. Good for trying things out. */
export function broadcastChannel(name) {
  const open = new Set();
  return {
    send(text) { for (const c of open) { c.postMessage(text); break; } },
    subscribe(listener) { const c = new BroadcastChannel(name); open.add(c); c.onmessage = (e) => listener(e.data); return () => { open.delete(c); c.close(); }; },
  };
}
/** WebRTC data channels, one for each other person. Add each as you create or receive it. */
export function dataChannels(first = []) {
  const all = new Map(), hear = new Set(), back = new Set();
  const add = (dc) => {
    if (all.has(dc)) return;
    const message = (e) => { if (typeof e.data === 'string') for (const f of hear) f(e.data); }, open = () => { for (const f of back) f(); }, close = () => remove(dc);
    dc.addEventListener('message', message); dc.addEventListener('open', open); dc.addEventListener('close', close); all.set(dc, { message, open, close });
    if (dc.readyState === 'open') open();
  };
  const remove = (dc) => { const f = all.get(dc); if (f) for (const k of ['message', 'open', 'close']) dc.removeEventListener(k, f[k]); all.delete(dc); };
  for (const dc of first) add(dc);
  return {
    add, remove,
    send(text) { for (const dc of all.keys()) if (dc.readyState === 'open') dc.send(text); },
    subscribe(listener, again) { hear.add(listener); back.add(again); return () => { hear.delete(listener); back.delete(again); }; },
  };
}
