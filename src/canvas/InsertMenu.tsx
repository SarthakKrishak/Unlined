import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { uid } from '../../shared/content.ts';
import type { DeviceKind, El, ShapeKind } from '../../shared/types.ts';
import { imageSize, isImage, uploadImage } from '../lib/api.ts';
import { toast } from '../ui/kit.tsx';
import { SHAPES } from '../diagram/parse.ts';
import { KINDS, STARTERS } from '../diagram/starters.ts';
import { ensure } from '../diagram/store.ts';
import { ink } from './colors.ts';
import type { Engine } from './engine.ts';
import { iconArt, iconsLoaded, loadAll, searchIcons, whenIconsLoad } from './icons.ts';
import { paint, type Op } from './ops.ts';
import { DEVICE_SIZE, fit } from './picture.ts';
import { shapePath } from './shapes.ts';

/** Draws a tiny preview with the same painter the canvas uses, again while parts of it are still on their way. */
export function Swatch({ engine, ops, size = 22 }: { engine: Engine; ops: Op[]; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let whole = false;
    const go = () => { const c = ref.current; if (!c || whole) return; whole = ops.every((o) => o.k !== 3 || !!iconArt(o.icon, o.color, o.theme, o.tint)); const d = devicePixelRatio || 1; c.width = c.height = size * d; const x = c.getContext('2d')!; x.scale((size * d) / 24, (size * d) / 24); x.lineCap = 'round'; x.lineJoin = 'round'; paint(x, ops, (size * d) / 24); };
    go();
    return engine.onArt(go);
  }, [ops, size, engine.theme]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden />;
}
interface Entry { key: string; label: string; hint?: string; group: string; ops: Op[]; run(): void; words?: string }

export async function addImages(engine: Engine, files: File[], at?: [number, number]) {
  let k = 0;
  for (const f of files.filter(isImage)) {
    try {
      const src = await uploadImage(f), s = await imageSize(src), z = Math.min(1, 640 / s.w, 640 / s.h), w = Math.round(s.w * z), h = Math.round(s.h * z);
      const [x, y] = at ? [at[0] - w / 2 + k, at[1] - h / 2 + k] : engine.spot(w, h);
      engine.add({ id: uid(), type: 'image', src, alt: f.name, x, y, w, h, z: engine.scene.topZ() });
      k += 24;
    } catch (e: any) { toast(e.message, 'bad'); }
  }
}

export const InsertMenu = memo(function InsertMenu({ engine, close }: { engine: Engine; close(): void }) {
  const [q, setQ] = useState(''), [i, setI] = useState(0), [icons, more] = useState(iconsLoaded), list = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null), box = useRef<HTMLDivElement>(null);
  const t = engine.theme, c = ink('ink', t), line = ink('ink', t).line;
  useEffect(() => { void loadAll(); return whenIconsLoad(() => more(iconsLoaded())); }, []);
  useEffect(() => { const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close(); }; window.addEventListener('pointerdown', out, true); return () => window.removeEventListener('pointerdown', out, true); }, []);
  const add = (w: number, h: number, make: (b: { id: string; x: number; y: number; w: number; h: number; z: number }) => El, edit = false) => { const [x, y] = engine.spot(w, h); close(); engine.add(make({ id: uid(), x, y, w, h, z: engine.scene.topZ() }), { edit }); };
  const glyph = (icon: string): Op[] => [{ k: 3, icon, x: 2, y: 2, s: 20, color: line, theme: t }];

  const fixed = useMemo<Entry[]>(() => [
    ...KINDS.map((d): Entry => ({ key: d.kind, label: d.name, hint: d.about, group: 'Diagram from code', ops: glyph(d.icon), words: `diagram code ${{ flow: 'flow chart', cloud: 'cloud aws azure gcp system', erd: 'erd entity relationship database schema', sequence: 'sequence uml', bpmn: 'bpmn swimlane pool lane' }[d.kind]}`, run: () => {
      // Lay it out first: its real size decides where it fits.
      const e: El = { id: uid(), type: 'diagram', kind: d.kind, code: STARTERS[d.kind], x: 0, y: 0, w: 520, h: 320, z: engine.scene.topZ() };
      close();
      void ensure(e).then(() => { const f = fit(e), [x, y] = engine.spot(f.w, f.h); engine.add({ ...f, x, y }, { edit: true }); });
    } })),
    { key: 'figure', label: 'Figure', hint: 'A frame you can show in the document', group: 'Blocks', ops: glyph('frame'), words: 'frame container', run: () => { close(); engine.setTool('figure'); } },
    { key: 'equation', label: 'Equation', hint: 'M', group: 'Blocks', ops: glyph('sigma'), words: 'formula maths math latex tex fraction integral chemistry', run: () => { const [x, y] = engine.spot(120, 40); close(); engine.addText(x + 50, y + 20, true); } },
    { key: 'table', label: 'Table', hint: 'B', group: 'Blocks', ops: glyph('table'), words: 'grid rows columns cells spreadsheet sheet header', run: () => { close(); engine.addTable(); } },
    { key: 'code', label: 'Code block', group: 'Blocks', ops: glyph('code-xml'), words: 'snippet', run: () => add(320, 60, (b) => ({ ...b, type: 'code', code: '', lang: 'typescript' }), true) },
    { key: 'image', label: 'Image', group: 'Blocks', ops: glyph('image'), words: 'picture photo upload', run: () => file.current?.click() },
    { key: 'note', label: 'Sticky note', group: 'Blocks', ops: glyph('sticky-note'), words: 'comment', run: () => add(190, 190, (b) => ({ ...b, type: 'note', color: engine.style.note, text: '' }), true) },
    ...SHAPES.map((s): Entry => ({ key: s, label: s[0].toUpperCase() + s.slice(1), group: 'Shape', words: 'shape', ops: [{ k: 0, d: shapePath(s, 2, s === 'circle' ? 3 : 5, 20, s === 'circle' ? 18 : 14, true), fill: c.soft, stroke: c.line, sw: 1.4 }], run: () => { const sz: [number, number] = s === 'circle' || s === 'star' ? [130, 130] : [160, 100]; add(...sz, (b) => ({ ...b, type: 'shape', shape: s as ShapeKind, color: engine.style.color, fill: engine.style.fill, sw: engine.style.sw, dash: 'solid', face: engine.style.face })); } })),
    ...(['phone', 'tablet', 'browser', 'laptop'] as DeviceKind[]).map((d): Entry => ({ key: d, label: `${d[0].toUpperCase() + d.slice(1)} frame`, group: 'Device', words: 'device mockup wireframe', ops: glyph({ phone: 'smartphone', tablet: 'tablet', browser: 'app-window', laptop: 'laptop' }[d]), run: () => add(...DEVICE_SIZE[d], (b) => ({ ...b, type: 'device', device: d })) })),
  ], [t]);
  const s = q.toLowerCase().trim();
  const items = useMemo(() => {
    // By the start of each word, or a longer part of one, so that "ai" does not bring up a container.
    const asked = s.split(/\s+/), a = fixed.filter((e) => { const all = `${e.label} ${e.words ?? ''} ${e.group}`.toLowerCase(), words = all.split(/[^a-z0-9]+/); return !s || asked.every((q) => words.some((w) => w.startsWith(q)) || (q.length > 2 && all.includes(q))); });
    const found = searchIcons(s).map((h): Entry => ({ key: `i:${h.name}`, label: h.title.replace(/^\w/, (x) => x.toUpperCase()), hint: s ? h.group : undefined, group: s ? 'Icon' : h.group, ops: [{ k: 3, icon: h.name, x: 2, y: 2, s: 20, color: line, theme: t }], run: () => add(72, 94, (b) => ({ ...b, type: 'icon', icon: h.name, face: engine.style.face, label: h.title.replace(/^(AWS|GCP|Azure) (?!AI$)/, '').replace(/^\w/, (x) => x.toUpperCase()) })) }));
    return [...a, ...found];
  }, [s, fixed, icons]);
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [i]);
  let group = '';
  return (
    <div ref={box} className="pop insert" data-scroll role="dialog" aria-label="Insert" onKeyDown={(e) => {
      e.stopPropagation();
      if (e.key === 'Escape') close(); else if (e.key === 'ArrowDown') setI(Math.min(items.length - 1, i + 1)); else if (e.key === 'ArrowUp') setI(Math.max(0, i - 1)); else if (e.key === 'Enter') items[i]?.run(); else return;
      e.preventDefault();
    }}>
      <input autoFocus value={q} placeholder="Diagrams, shapes, icons, images…" aria-label="Search things to insert" onChange={(e) => { setQ(e.target.value); setI(0); }} />
      <div className="insert-list" ref={list} role="listbox">
        {items.map((e, n) => { const head = e.group !== group; group = e.group; return <div key={e.group + e.key} className="ent">{head && <h5>{e.group}</h5>}<button role="option" aria-selected={n === i} onMouseMove={() => n !== i && setI(n)} onClick={e.run}><Swatch engine={engine} ops={e.ops} /><span>{e.label}</span>{e.hint && <small>{e.hint}</small>}</button></div>; })}
        {!items.length && <p className="none">Nothing matches “{q}”.</p>}
      </div>
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; close(); void addImages(engine, f); }} />
    </div>
  );
});
