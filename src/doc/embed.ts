// Shows part of the canvas inside the document. Drawn only while on screen, and redrawn when it changes.
import type { NodeViewRenderer } from '@tiptap/core';
import type { El } from '../../shared/types.ts';
import { onLaidOut } from '../diagram/store.ts';
import { onMaths } from '../math/store.ts';
import type { Engine } from '../canvas/engine.ts';
import { paint } from '../canvas/ops.ts';
import { isFormula, pictureOf } from '../canvas/picture.ts';
import { outer } from '../canvas/scene.ts';
import { grow, union, type Box } from '../canvas/shapes.ts';
import { place } from '../canvas/turn.ts';
import type { DocContext } from './extensions.ts';

export function titleOf(e: El | undefined, engine: Engine): string {
  if (!e) return 'Missing figure';
  if (e.type === 'figure') return e.name;
  if (e.type === 'diagram') return e.name || engine.model(e).title || { flow: 'Flowchart', cloud: 'Architecture diagram', erd: 'Data model', sequence: 'Sequence diagram', bpmn: 'Process diagram' }[e.kind];
  if (e.type === 'table') return e.cells[0]?.filter(Boolean).join(', ').slice(0, 80) || 'Table';
  return ('text' in e && e.text) || ('label' in e && e.label) || 'Canvas item';
}
/** What an embed covers: a figure's contents, or a single element. */
export function embedParts(engine: Engine, e: El): { list: El[]; box: Box } {
  if (e.type === 'figure') { const list = engine.scene.within(e).filter((x) => x.id !== e.id).sort((a, b) => a.z - b.z); return { list, box: { x: e.x, y: e.y, w: e.w, h: e.h } }; }
  let box: Box = e;
  if (e.type !== 'diagram') box = union(null, grow(outer(e), 4));
  return { list: [e], box };
}

export function embedView(ctx: DocContext): NodeViewRenderer {
  return ({ node, editor, getPos }) => {
    let cur = node, seen = false, stale = true, raf = 0;
    const { engine } = ctx;
    const dom = document.createElement('div'), head = document.createElement('div'), name = document.createElement('a'), fold = document.createElement('button'), body = document.createElement('div'), canvas = document.createElement('canvas');
    dom.className = 'embed'; head.className = 'embed-head'; body.className = 'embed-body'; dom.contentEditable = 'false';
    name.href = '#'; fold.type = 'button'; body.append(canvas); head.append(name, fold); dom.append(head, body);
    name.onclick = (e) => { e.preventDefault(); ctx.showOnCanvas(cur.attrs.ref); };
    body.ondblclick = () => ctx.showOnCanvas(cur.attrs.ref);
    fold.onclick = () => { const p = getPos(); if (p !== undefined) editor.view.dispatch(editor.state.tr.setNodeAttribute(p, 'open', !cur.attrs.open)); };
    const draw = () => {
      raf = 0;
      const e = engine.scene.get(cur.attrs.ref);
      name.textContent = cur.attrs.label || titleOf(e, engine);
      fold.textContent = cur.attrs.open ? 'Collapse' : 'Expand';
      dom.classList.toggle('gone', !e);
      body.hidden = !cur.attrs.open || !e;
      if (body.hidden || !e) return;
      const { list, box } = embedParts(engine, e), w = Math.max(1, body.clientWidth || 640), k = Math.min(w / Math.max(box.w, 1), 1.25), h = Math.max(24, Math.min(box.h * k, 900)), z = Math.min(k, h / Math.max(box.h, 1));
      body.style.height = `${h}px`;
      if (!seen) return;
      stale = false;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      const c = canvas.getContext('2d')!, ox = (w / z - box.w) / 2;
      c.lineCap = 'round'; c.lineJoin = 'round';
      for (const x of list) {
        const s = z * dpr * (x.type === 'diagram' ? (x.k ?? 1) : 1);
        place(c, x, (x.x - box.x + ox) * z * dpr, (x.y - box.y) * z * dpr, s);
        c.globalAlpha = x.opacity ?? 1;
        try { paint(c, pictureOf(x, engine.theme), s); } catch (err) { console.error('This item could not be drawn:', x.id, err); }
      }
    };
    const later = () => { stale = true; if (!raf) raf = requestAnimationFrame(draw); };
    const io = new IntersectionObserver((en) => { seen = en[en.length - 1].isIntersecting; if (seen && stale) later(); if (!seen && canvas.width) { canvas.width = 0; stale = true; } }, { rootMargin: '400px' });
    io.observe(dom);
    let width = 0;
    const ro = new ResizeObserver(() => { if (Math.abs(body.clientWidth - width) > 1) { width = body.clientWidth; later(); } });
    ro.observe(dom);
    let theme = engine.theme, look = engine.look;
    const offs = [
      engine.scene.subscribe((ch) => { const e = engine.scene.get(cur.attrs.ref); if (ch.has(cur.attrs.ref) || e?.type === 'figure') later(); }),
      onLaidOut(later), onMaths(() => { for (const e of engine.scene.els.values()) if (isFormula(e)) return later(); }), engine.subscribe(() => { if (engine.theme !== theme || engine.look !== look) { theme = engine.theme; look = engine.look; later(); } }), engine.onArt(later),
    ];
    draw();
    return {
      dom, update: (n) => { if (n.type !== cur.type) return false; cur = n; later(); return true; }, ignoreMutation: () => true, stopEvent: (e) => e.type !== 'dragstart' && head.contains(e.target as Node) && e.type !== 'mousedown',
      selectNode: () => dom.classList.add('picked'), deselectNode: () => dom.classList.remove('picked'),
      destroy: () => { io.disconnect(); ro.disconnect(); cancelAnimationFrame(raf); for (const f of offs) f(); },
    };
  };
}
