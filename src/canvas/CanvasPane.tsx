import { memo, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, AlignHorizontalSpaceAround, AlignVerticalSpaceAround, ArrowUpRight, Bold, ChevronDown, Circle, Code, Copy, Diamond, Ellipsis, Eraser, Frame, Hand, ImageDown, Link2, Lock, Map as MapIcon, Maximize, Minus, MousePointer2, Pencil, Plus, Redo2, RotateCw, Sigma, Slash, Square, StickyNote, Trash, Type, Undo2, LockOpen } from 'lucide-react';
import type { El, FillMode, LineEl, ShapeEl } from '../../shared/types.ts';
import { SHAPES } from '../diagram/parse.ts';
import { download } from '../lib/download.ts';
import { LANGS } from '../lib/highlight.ts';
import { usePrefs, setPrefs } from '../lib/prefs.ts';
import type { Session } from '../lib/session.ts';
import { Colors } from '../ui/Colors.tsx';
import { askText, attempt, Btn, Menu, MenuList, toast, type Item } from '../ui/kit.tsx';
import { late } from '../ui/late.tsx';
import { ink, PAPER, PICK } from './colors.ts';
import type { Engine, Tool } from './engine.ts';
import { toPng, toSvg } from './export.ts';
import { addImages, InsertMenu } from './InsertMenu.tsx';
import { looksLikeMaths } from '../math/words.ts';
import { CanvasMath } from './CanvasMath.tsx';
import { fsOf, isFormula, labelBox, lineLabelBox } from './picture.ts';
import { fontOf, LINE } from './text.ts';
import { boxOf, middle } from './turn.ts';
/** Only diagrams need the code editor, so pages open without it. */
const CodePanel = late(() => import('./CodePanel.tsx').then((m) => m.CodePanel));
/** Pasted text that is marked as a formula, such as $$x^2$$. */
const pastedMaths = (t: string) => /^\$\$[^$]+\$\$$|^\\\[[^]+\\\]$|^\\\([^]+\\\)$/.test(t) || (/^\$[^$\n]+\$$/.test(t) && looksLikeMaths(t.slice(1, -1)));

const useEngine = (e: Engine) => useSyncExternalStore(e.subscribe, e.version);
const TOOLS: [Tool, any, string, string][] = [['select', MousePointer2, 'Select', 'V'], ['hand', Hand, 'Pan', 'H'], ['rectangle', Square, 'Rectangle', 'R'], ['ellipse', Circle, 'Circle', 'C'], ['diamond', Diamond, 'Diamond', 'D'], ['arrow', ArrowUpRight, 'Arrow', 'A'], ['line', Slash, 'Line', 'L'], ['pen', Pencil, 'Pen', 'P'], ['text', Type, 'Text', 'T'], ['math', Sigma, 'Equation', 'M'], ['note', StickyNote, 'Sticky note', 'N'], ['figure', Frame, 'Figure', 'F'], ['eraser', Eraser, 'Eraser', 'E']];

/** What the inside of a shape can look like. */
const FILLS: [FillMode, string, string][] = [['none', 'No fill', ''], ['soft', 'Soft', 'M2 2h12v12H2Z'], ['solid', 'Solid', 'M2 2h12v12H2Z'], ['hatch', 'Hatched', 'M2 6L6 2M2 10L10 2M2 14L14 2M6 14L14 6M10 14L14 10'], ['cross', 'Cross-hatched', 'M2 8L8 2M2 14L14 2M8 14L14 8M8 2L14 8M2 2L14 14M2 8L8 14'], ['dots', 'Dotted', 'M5 5h.01M8 5h.01M11 5h.01M5 8h.01M8 8h.01M11 8h.01M5 11h.01M8 11h.01M11 11h.01']];
const FILL_ICON = Object.fromEntries(FILLS.map(([f, , d]) => [f, ({ size = 15 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden><rect x="2" y="2" width="12" height="12" rx="2" strokeWidth="1.3" />{d && <path d={d} strokeWidth={f === 'dots' ? 1.7 : 1} {...(f === 'soft' || f === 'solid' ? { fill: 'currentColor', stroke: 'none', opacity: f === 'soft' ? 0.3 : 1 } : {})} />}</svg>])) as Record<FillMode, (p: { size?: number }) => React.ReactElement>;

export const CanvasPane = memo(function CanvasPane({ session, engine, codeId, setCodeId, readOnly }: { session: Session; engine: Engine; codeId: string | null; setCodeId(id: string | null): void; readOnly?: boolean }) {
  const root = useRef<HTMLDivElement>(null), [insert, setInsert] = useState(false), [menu, setMenu] = useState<{ x: number; y: number } | null>(null), [over, setOver] = useState(false);
  const { minimap, codeWidth } = usePrefs();
  useLayoutEffect(() => { engine.mount(root.current!); return () => engine.unmount(); }, [engine]);
  // With nothing else holding the keyboard, as after a page opens, the shortcuts work without clicking the canvas first.
  useEffect(() => {
    if (readOnly) return;
    const k = (e: KeyboardEvent) => { if (e.target !== document.body || e.defaultPrevented || ['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || !root.current?.offsetParent || document.querySelector('dialog[open], .menu, .present')) return; engine.focus(); engine.key(e); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [engine, readOnly]);
  useEffect(() => { engine.onInsert = () => setInsert(true); engine.onMenu = (x, y) => setMenu({ x, y }); engine.onCode = (id) => setCodeId(id); }, [engine]);

  useEffect(() => {
    const mine = () => document.activeElement === root.current;
    const copy = (e: ClipboardEvent, cut = false) => {
      if (!mine() || !engine.sel.size || !e.clipboardData) return;
      e.preventDefault();
      const els = [...engine.scene.expand(engine.sel, true)].map((i) => engine.scene.get(i)!);
      e.clipboardData.setData('application/x-unlined', JSON.stringify({ page: session.id, els }));
      e.clipboardData.setData('text/plain', els.map((x) => (x.type === 'diagram' || x.type === 'code' ? x.code : 'text' in x ? x.text : 'name' in x ? x.name : 'label' in x ? x.label : '')).filter(Boolean).join('\n\n'));
      if (cut && !readOnly) engine.remove();
    };
    const onCut = (e: ClipboardEvent) => copy(e, true);
    const paste = (e: ClipboardEvent) => {
      if (!mine() || readOnly || !e.clipboardData) return;
      const own = e.clipboardData.getData('application/x-unlined'), files = [...e.clipboardData.files], text = e.clipboardData.getData('text/plain');
      e.preventDefault();
      if (own) engine.paste((JSON.parse(own) as { els: El[] }).els);
      else if (files.length) void addImages(engine, files);
      else if (text.trim()) { const [x, y] = engine.spot(280, 40), long = text.length > 60; engine.paste([{ id: 'p', type: 'text', x, y, w: long ? 420 : 10, h: 20, z: 0, text: text.trimEnd().slice(0, 20_000), face: engine.style.face, fs: 18, ...(pastedMaths(text.trim()) ? { auto: true, tex: true } : { auto: !long }) }]); }
    };
    document.addEventListener('copy', copy); document.addEventListener('cut', onCut); document.addEventListener('paste', paste);
    return () => { document.removeEventListener('copy', copy); document.removeEventListener('cut', onCut); document.removeEventListener('paste', paste); };
  }, [engine, session, readOnly]);

  // Keep what is being edited out from under the code panel.
  const covered = codeId && !readOnly ? codeWidth : 0;
  useEffect(() => { const w = engine.size().w; engine.inset = covered < w * 0.72 ? covered : 0; const e = codeId && engine.scene.get(codeId); if (e && engine.toScreen(e.x + e.w, 0)[0] > w - engine.inset) engine.fly(e); }, [codeId, covered > 0]);

  return (
    <section className="canvas" aria-label="Canvas pane" data-cover={covered > 0 || undefined} style={{ '--cover': `${covered}px` } as React.CSSProperties}>
      <div ref={root} className={over ? 'stage over' : 'stage'} tabIndex={0} role="application" aria-label="Canvas. Press / to insert, V to select, H to pan."
        onDragOver={(e) => { if (!readOnly && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const r = root.current!.getBoundingClientRect(); if (!readOnly) void addImages(engine, [...e.dataTransfer.files], engine.toWorld(e.clientX - r.left, e.clientY - r.top)); }}>
        <TextEditor engine={engine} />
      </div>
      <Empty engine={engine} readOnly={readOnly} open={() => setInsert(true)} />
      {!readOnly && <ToolDock engine={engine} openInsert={() => setInsert(!insert)} inserting={insert} />}
      {!readOnly && insert && <InsertMenu engine={engine} close={() => { setInsert(false); root.current?.focus({ preventScroll: true }); }} />}
      {!readOnly && <PropBar engine={engine} openCode={setCodeId} />}
      <ZoomBar engine={engine} readOnly={readOnly} />
      {minimap && <MiniMap engine={engine} />}
      {codeId && !readOnly && <><div className="codewrap" style={{ width: codeWidth }}><div className="codegrip" onPointerDown={(e) => { const x0 = e.clientX, w0 = codeWidth, t = e.currentTarget; t.setPointerCapture(e.pointerId); t.onpointermove = (m) => setPrefs({ codeWidth: Math.max(280, Math.min(820, w0 + x0 - m.clientX)) }); t.onpointerup = () => { t.onpointermove = t.onpointerup = null; }; }} /><Suspense><CodePanel key={codeId} engine={engine} id={codeId} close={() => { setCodeId(null); root.current?.focus({ preventScroll: true }); }} /></Suspense></div></>}
      {menu && <MenuList at={menu} close={() => setMenu(null)} items={contextItems(engine, setCodeId, readOnly)} />}
    </section>
  );
});

function Empty({ engine, readOnly, open }: { engine: Engine; readOnly?: boolean; open(): void }) {
  useEngine(engine);
  if (engine.scene.els.size || readOnly || engine.tool !== 'select') return null;
  return <div className="empty-canvas"><p>Press <kbd>/</kbd> for diagrams, shapes and icons, or pick a tool below and draw.</p><button className="plain" onClick={open}>Insert something</button></div>;
}

function ToolDock({ engine, openInsert, inserting }: { engine: Engine; openInsert(): void; inserting: boolean }) {
  useEngine(engine);
  return (
    <div className="dock" role="toolbar" aria-label="Canvas tools">
      <Btn icon={Plus} title="Insert (/)" className="accent" on={inserting} run={openInsert} /><i />
      {TOOLS.map(([t, I, n, k]) => <Btn key={t} icon={I} title={`${n} (${k})`} on={engine.tool === t} run={() => { engine.setTool(t); engine.focus(); }} />)}
      {(engine.tool === 'text' || engine.tool === 'math') && <><i /><Colors text title="Text colour" value={engine.style.tc} theme={engine.theme} pick={(c) => { engine.style.tc = c; engine.notify(); }} /><Menu label={<>{engine.style.fs}<ChevronDown size={12} /></>} title="Text size" items={TEXT_SIZES.map((n) => ({ label: String(n), on: engine.style.fs === n, run: () => { engine.style.fs = n; engine.notify(); } }))} /></>}
      {engine.tool === 'pen' && <><i /><Colors value={engine.style.pen} theme={engine.theme} pick={(c) => { engine.style.pen = c; engine.notify(); }} />{[2, 3, 6].map((w) => <Btn key={w} title={`${w === 2 ? 'Thin' : w === 3 ? 'Medium' : 'Thick'} pen`} on={engine.style.penSw === w} run={() => { engine.style.penSw = w; engine.notify(); }}><span className="dot" style={{ width: w * 2 + 2, height: w * 2 + 2 }} /></Btn>)}</>}
    </div>
  );
}

const TEXT_SIZES = [12, 14, 16, 18, 20, 24, 32, 48, 64, 96];
/** What the Turn button offers, besides the round handle above a selection. */
const turns = (engine: Engine): Item[] => [{ label: 'Turn right', keys: '.', run: () => engine.rotate(15) }, { label: 'Turn left', keys: ',', run: () => engine.rotate(-15) }, { label: 'Quarter turn', run: () => engine.rotate(90) }, { label: 'Half turn', run: () => engine.rotate(180) }, ...(engine.selected().some((e) => e.rot) ? [{ label: 'Set straight', run: () => engine.rotate('upright') }] : [])];

function PropBar({ engine, openCode }: { engine: Engine; openCode(id: string): void }) {
  useEngine(engine);
  const s = engine.selected();
  if (!s.length || engine.tool !== 'select') return null;
  const t = engine.theme, one = s.length === 1 ? s[0] : null;
  const set = (patch: any, only?: (e: El) => boolean) => engine.update((e) => (!e.locked && (!only || only(e)) ? ({ ...e, ...patch } as El) : null), { merge: `prop${Object.keys(patch)}` });
  const shapes = s.filter((e): e is ShapeEl => e.type === 'shape'), lines = s.filter((e): e is LineEl => e.type === 'line');
  const colored = s.filter((e) => ['shape', 'note', 'line', 'draw', 'icon', 'figure'].includes(e.type));
  const texty = s.filter((e) => e.type === 'shape' || e.type === 'text' || e.type === 'note');
  const locked = s.every((e) => e.locked);
  const sh = shapes[0], ln = lines[0], tx = texty[0] as ShapeEl | undefined;
  const sizable = s.filter(fsOf), fs = sizable.length ? fsOf(sizable[0]) : 0;
  const sizes = fs > 0 && <Menu label={<>{Math.round(fs)}<ChevronDown size={12} /></>} title="Text size" items={[{ label: 'Larger', keys: 'Ctrl Shift >', run: () => engine.resizeText(1) }, { label: 'Smaller', keys: 'Ctrl Shift <', run: () => engine.resizeText(-1) }, { line: true }, ...TEXT_SIZES.map((n) => ({ label: String(n), on: fs === n, run: () => engine.setTextSize(n) }))]} />;
  if (locked) return <div className="propbar"><Btn icon={LockOpen} title="Unlock" run={() => engine.lock(false)}>Unlock</Btn></div>;
  return (
    <div className="propbar" role="toolbar" aria-label="Selected item">
      {one?.type === 'diagram' && <Btn icon={Code} title="Edit code (Enter)" className="wide accent" run={() => openCode(one.id)}>Edit code</Btn>}
      {one?.type === 'code' && <select className="mini" aria-label="Language" value={one.lang} onChange={(e) => set({ lang: e.target.value })}>{LANGS.map((l) => <option key={l}>{l}</option>)}</select>}
      {colored.length > 0 && <Colors value={(colored[0] as any).color} theme={t} pick={(c) => { set({ color: c }, (e) => colored.includes(e as any)); if (sh) engine.style.color = c; if (one?.type === 'note') engine.style.note = c; }} />}
      {sh && <Menu label={<>{FILLS.find(([f]) => f === sh.fill)?.[1] ?? 'Soft'}<ChevronDown size={12} /></>} title="Fill" items={FILLS.map(([f, label]) => ({ label, icon: FILL_ICON[f], on: sh.fill === f, run: () => { set({ fill: f }, (e) => e.type === 'shape'); engine.style.fill = f; } }))} />}
      {sh && <Menu label={<Square size={15} />} title="Shape" items={SHAPES.map((k) => ({ label: k[0].toUpperCase() + k.slice(1), on: sh.shape === k, run: () => set({ shape: k }, (e) => e.type === 'shape') }))} />}
      {(sh || ln || one?.type === 'draw') && <Menu label={<Minus size={16} />} title="Line style" items={[...([1, 1.5, 3, 5] as const).map((w) => ({ label: { 1: 'Hairline', 1.5: 'Normal', 3: 'Bold', 5: 'Heavy' }[w], on: (sh ?? ln ?? (one as any)).sw === w, run: () => { set({ sw: w }, (e) => e.type === 'shape' || e.type === 'line' || e.type === 'draw'); if (sh) engine.style.sw = w; } })), ...(sh || ln ? [{ line: true }, ...(['solid', 'dashed', 'dotted'] as const).map((d) => ({ label: d[0].toUpperCase() + d.slice(1), on: (sh ?? ln).dash === d, run: () => set({ dash: d }, (e) => e.type === 'shape' || e.type === 'line') }))] : [])]} />}
      {ln && <><Menu label={<>{ln.route[0].toUpperCase() + ln.route.slice(1)}<ChevronDown size={12} /></>} title="Path" items={(['elbow', 'straight', 'arc'] as const).map((r) => ({ label: { elbow: 'Elbow', straight: 'Straight', arc: 'Arc' }[r], on: ln.route === r, run: () => { set({ route: r, bend: undefined }, (e) => e.type === 'line'); if (ln.h1 !== 'none' || ln.h2 !== 'none') engine.style.route = r; } }))} />
        <Menu label={<ArrowUpRight size={16} />} title="Ends" items={[{ head: 'Start' }, ...heads(ln.h1, (h) => set({ h1: h }, (e) => e.type === 'line')), { head: 'End' }, ...heads(ln.h2, (h) => { set({ h2: h }, (e) => e.type === 'line'); })]} /></>}
      {tx && <><i /><Colors text title="Text colour" value={tx.tc} theme={t} pick={(c) => { set({ tc: c === 'ink' ? undefined : c }, (e) => texty.includes(e as any)); if (tx.type as string === 'text') engine.style.tc = c; }} />{!tx.tex && <Menu label={<>{{ hand: 'Hand', sans: 'Sans', mono: 'Mono' }[tx.face ?? (tx.type as string === 'note' ? 'hand' : 'sans')]}<ChevronDown size={12} /></>} title="Typeface" items={(['sans', 'hand', 'mono'] as const).map((f) => ({ label: { hand: 'Hand', sans: 'Sans', mono: 'Mono' }[f], on: tx.face === f, run: () => { set({ face: f }, (e) => texty.includes(e as any)); engine.style.face = f; } }))} />}
        {sizes}
        {!tx.tex && <Btn icon={Bold} title="Bold" on={!!tx.bold} run={() => set({ bold: !tx.bold }, (e) => texty.includes(e as any))} />}
        <Btn icon={Sigma} title={tx.tex ? 'Show as plain text' : 'Show as an equation'} on={!!tx.tex} run={() => engine.setTex(!tx.tex)} />
        <Menu label={<AlignCenterVertical size={15} />} title="Text alignment" items={(['left', 'center', 'right'] as const).map((a) => ({ label: a[0].toUpperCase() + a.slice(1), on: tx.align === a, run: () => set({ align: a }, (e) => texty.includes(e as any)) }))} /></>}
      {!tx && sizes}
      {s.length > 1 && <><i /><Menu label={<AlignStartVertical size={15} />} title="Line up" items={[{ label: 'Left', icon: AlignStartVertical, run: () => engine.align('left') }, { label: 'Centre', icon: AlignCenterVertical, run: () => engine.align('center') }, { label: 'Right', icon: AlignEndVertical, run: () => engine.align('right') }, { label: 'Top', icon: AlignStartHorizontal, run: () => engine.align('top') }, { label: 'Middle', icon: AlignCenterHorizontal, run: () => engine.align('middle') }, { label: 'Bottom', icon: AlignEndHorizontal, run: () => engine.align('bottom') }, { line: true }, { label: 'Space across', icon: AlignHorizontalSpaceAround, run: () => engine.align('across') }, { label: 'Space down', icon: AlignVerticalSpaceAround, run: () => engine.align('down') }]} /></>}
      <i />
      {engine.canRotate() && <Menu label={<RotateCw size={15} />} title="Turn" items={() => turns(engine)} />}
      <Btn icon={Copy} title="Duplicate (Ctrl+D)" run={() => engine.duplicate()} />
      <Btn icon={Trash} title="Delete" run={() => engine.remove()} />
      <Menu label={<Ellipsis size={16} />} title="More" items={() => contextItems(engine, openCode)} />
    </div>
  );
}
const heads = (cur: string, run: (h: any) => void): Item[] => (['none', 'arrow', 'triangle', 'dot', 'bar'] as const).map((h) => ({ label: { none: 'None', arrow: 'Open arrow', triangle: 'Arrow', dot: 'Dot', bar: 'Bar' }[h], on: cur === h, run: () => run(h) }));

export async function copyPng(engine: Engine, list: El[]) {
  // The promise form keeps the browser's permission to write while the picture is still being made.
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(list, { theme: engine.theme, background: true, scale: 2 }) })]);
  toast('Picture copied');
}
function contextItems(engine: Engine, openCode: (id: string) => void, readOnly?: boolean): Item[] {
  const s = engine.selected(), one = s.length === 1 ? s[0] : null;
  const list = () => [...engine.scene.expand(engine.sel, true)].map((i) => engine.scene.get(i)!).sort((a, b) => a.z - b.z);
  if (!s.length) return [{ label: 'Select everything', keys: 'Ctrl A', run: () => engine.select([...engine.scene.els.keys()]) }, { label: 'Zoom to fit', keys: 'Shift 1', run: () => engine.fitAll() }, ...(readOnly ? [] : [{ label: 'Insert…', keys: '/', run: () => engine.onInsert() }])];
  const pics: Item[] = [{ label: 'Copy as PNG', icon: ImageDown, run: () => void attempt(() => copyPng(engine, list())) }, { label: 'Copy as SVG', run: () => void attempt(async () => { const r = await toSvg(list(), { theme: engine.theme, background: false }); await navigator.clipboard.writeText(r.svg); toast('SVG copied'); }) }, { label: 'Save as PNG', run: () => void attempt(async () => download(await toPng(list(), { theme: engine.theme, background: true, scale: 2 }), 'selection.png')) }];
  if (readOnly) return pics;
  return [
    ...(one?.type === 'diagram' ? [{ label: 'Edit code', icon: Code, keys: 'Enter', run: () => openCode(one.id) }, ...(one.kind === 'flow' || one.kind === 'cloud' ? [{ label: 'Copy as separate shapes', run: () => { const l = engine.toShapes(one); engine.scene.change(new Map(l.map((e) => [e.id, e]))); engine.select(l.map((e) => e.id)); engine.fly(engine.scene.bounds(engine.sel)); } }] : []), ...(one.moved ? [{ label: 'Reset layout', run: () => engine.update((e) => { const n = { ...e } as any; delete n.moved; return n; }) }] : []), { line: true }] : []),
    { label: 'Duplicate', keys: 'Ctrl D', run: () => engine.duplicate() }, { label: 'Bring to front', keys: 'Shift ]', run: () => engine.order('front') }, { label: 'Send to back', keys: 'Shift [', run: () => engine.order('back') },
    ...(s.length > 1 ? [{ label: 'Group', keys: 'Ctrl G', run: () => engine.group() }] : []), ...(s.some((e) => e.group) ? [{ label: 'Ungroup', keys: 'Ctrl Shift G', run: () => engine.ungroup() }] : []),
    { label: 'Put in a figure', icon: Frame, run: () => engine.figureFromSelection() },
    s.every((e) => e.locked) ? { label: 'Unlock', icon: LockOpen, run: () => engine.lock(false) } : { label: 'Lock', icon: Lock, keys: 'Ctrl Shift L', run: () => engine.lock(true) },
    ...(one ? [{ label: one.link ? 'Change link' : 'Add link', icon: Link2, run: () => void askText('Link this item to', one.link ?? 'https://', 'Save').then((v) => { if (v !== null) engine.update((e) => { const n = { ...e }; if (v && v !== 'https://') n.link = v; else delete n.link; return n; }); }) }] : []),
    ...(one?.link ? [{ label: 'Open link', keys: 'Ctrl click', run: () => engine.onLink(one.link!) }] : []),
    { line: true }, ...pics, { line: true }, { label: 'Delete', icon: Trash, danger: true, keys: 'Del', run: () => engine.remove() },
  ];
}

function ZoomBar({ engine, readOnly }: { engine: Engine; readOnly?: boolean }) {
  useEngine(engine);
  const { minimap } = usePrefs();
  return (
    <div className="zoom" role="toolbar" aria-label="Zoom">
      {!readOnly && <><Btn icon={Undo2} title="Undo (Ctrl+Z)" disabled={!engine.scene.canUndo()} run={() => engine.undo()} /><Btn icon={Redo2} title="Redo (Ctrl+Shift+Z)" disabled={!engine.scene.canRedo()} run={() => engine.redo()} /><i /></>}
      <Btn icon={Minus} title="Zoom out (Ctrl+-)" run={() => engine.zoomAt(engine.view.k / 1.25)} />
      <button className="btn pct" title="Reset to 100% (Ctrl+0)" onClick={() => engine.zoomAt(1)}>{Math.round(engine.view.k * 100)}%</button>
      <Btn icon={Plus} title="Zoom in (Ctrl++)" run={() => engine.zoomAt(engine.view.k * 1.25)} />
      <Btn icon={Maximize} title="Fit everything (Shift+1)" run={() => engine.fitAll()} />
      <Btn icon={MapIcon} title="Mini map" on={minimap} run={() => setPrefs({ minimap: !minimap })} />
    </div>
  );
}

function MiniMap({ engine }: { engine: Engine }) {
  const ref = useRef<HTMLCanvasElement>(null), map = useRef({ x: 0, y: 0, k: 1 });
  useEffect(() => {
    let t = 0;
    const draw = () => {
      t = 0;
      const c = ref.current;
      if (!c) return;
      const W = 190, H = 124, d = devicePixelRatio || 1, x = c.getContext('2d')!;
      c.width = W * d; c.height = H * d;
      const b = engine.scene.bounds() ?? { x: 0, y: 0, w: 1000, h: 700 }, s = engine.size(), v = engine.view, vw = s.w / v.k, vh = s.h / v.k;
      const x0 = Math.min(b.x, v.x), y0 = Math.min(b.y, v.y), k = Math.min(W / (Math.max(b.x + b.w, v.x + vw) - x0), H / (Math.max(b.y + b.h, v.y + vh) - y0)) * 0.94;
      map.current = { x: x0, y: y0, k };
      x.setTransform(k * d, 0, 0, k * d, -x0 * k * d + 5, -y0 * k * d + 4);
      const list = engine.scene.list, step = Math.max(1, Math.floor(list.length / 6000));
      for (let i = 0; i < list.length; i += step) { const e = list[i]; const col = ink((e as any).color, engine.theme); x.fillStyle = e.type === 'figure' ? PAPER[engine.theme] : col.line; x.globalAlpha = e.type === 'line' ? 0.25 : 0.55; if (e.type === 'line') continue; const b = boxOf(e); x.fillRect(b.x, b.y, Math.max(b.w, 1 / k), Math.max(b.h, 1 / k)); }
      x.globalAlpha = 1; x.strokeStyle = PICK[engine.theme]; x.lineWidth = 1.5 / k; x.strokeRect(v.x, v.y, vw, vh);
    };
    const later = () => { if (!t) t = window.setTimeout(draw, 120); };
    draw();
    const off = engine.subscribe(later);
    return () => { off(); clearTimeout(t); };
  }, [engine]);
  const go = (e: React.PointerEvent) => { if (!e.buttons) return; const r = ref.current!.getBoundingClientRect(), m = map.current, s = engine.size(), v = engine.view; engine.setView({ k: v.k, x: m.x + (e.clientX - r.left - 5) / m.k - s.w / v.k / 2, y: m.y + (e.clientY - r.top - 4) / m.k - s.h / v.k / 2 }); };
  return <canvas ref={ref} className="minimap" aria-label="Mini map" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(e); }} onPointerMove={go} />;
}

/** The box you type in, laid exactly over the text it edits. */
function TextEditor({ engine }: { engine: Engine }) {
  useEngine(engine);
  const ed = engine.editing, el = ed && engine.scene.get(ed.id), ref = useRef<HTMLTextAreaElement>(null);
  const math = !!el && ed!.what === 'text' && isFormula(el), key = ed ? `${ed.id}${ed.what}${math}` : '';
  useLayoutEffect(() => { const t = ref.current; if (t) { t.focus({ preventScroll: true }); t.select(); } }, [key]);
  if (!ed || !el) return null;
  if (math) return <CanvasMath key={ed.id} engine={engine} id={ed.id} close={() => { if (engine.editing?.id === ed.id) engine.stopEditing(); }} />;
  const k = engine.view.k, prop = ed.what === 'name' ? 'name' : ed.what === 'label' ? 'label' : ed.what === 'code' ? 'code' : 'text';
  const value = String((el as any)[prop] ?? '');
  let x = el.x, y = el.y, w = el.w, fs = 16, face: any = 'sans', align: any = 'center', bold = false, color = '', pad = 0, h: number | undefined, mid = false;
  if ('tc' in el && el.tc) color = ink(el.tc, engine.theme).line;
  if (el.type === 'text') { fs = fsOf(el); face = el.face; align = el.align ?? 'left'; bold = !!el.bold; h = el.h; if (el.auto !== false) w = Math.max(el.w + fs, 40); if (el.auto !== false && align === 'center') x -= fs / 2; }
  else if (el.type === 'shape' || el.type === 'note') { const b = labelBox(el); fs = fsOf(el); face = el.face ?? (el.type === 'note' ? 'hand' : 'sans'); align = el.align ?? (el.type === 'note' ? 'left' : 'center'); bold = !!el.bold; w = b.w; x += (el.w - b.w) / 2; if (el.type === 'note') y += b.pad; else { y += b.cy; mid = true; } if (el.type === 'shape' && el.fill === 'solid' && !el.tc) color = ink(el.color, engine.theme).onSolid; }
  else if (el.type === 'line') { const b = lineLabelBox({ ...el, label: value || ' ' })!; fs = el.fs ?? 14; w = Math.max(b.w + 30, 90); x = b.x + b.w / 2 - w / 2; y = b.y; pad = 2; }
  else if (el.type === 'icon') { fs = 14; w = Math.max(el.w + 80, 140); x = el.x + el.w / 2 - w / 2; y = el.y + el.h - 19; }
  else if (el.type === 'figure') { fs = 13; bold = true; align = 'left'; w = Math.max(200, value.length * 9); y -= 22; }
  else if (el.type === 'code') { fs = 14; face = 'mono'; align = 'left'; pad = 16; h = el.h; w = Math.max(el.w, 320); }
  const [sx, sy] = engine.toScreen(x, y), rows = value.split('\n').length, code = ed.what === 'code';
  const end = () => { if (engine.editing?.id === ed.id) engine.stopEditing(); };
  // Turned about the middle of the item, like the drawing underneath.
  const rot = el.type === 'figure' ? 0 : el.rot ?? 0, [cx, cy] = engine.toScreen(...middle(el)), spin = rot ? `rotate(${rot}deg) ` : '';
  return (
    <textarea ref={ref} className={`inline ${ed.what}`} data-scroll aria-label="Edit text" spellCheck={!code} value={value} rows={1} wrap={code || (el.type === 'text' && el.auto !== false) || ed.what !== 'text' ? 'off' : 'soft'}
      style={{ left: sx, top: sy, width: w * k, height: h ? h * k + (code ? 8 : 4) : undefined, transform: spin + (mid ? 'translateY(-50%)' : '') || undefined, transformOrigin: `${cx - sx}px ${cy - sy}px`, font: fontOf(face, fs * k, bold), lineHeight: code ? `${21 * k}px` : LINE, textAlign: align, padding: pad * k, color: color || undefined, ...(h ? {} : { fieldSizing: 'content', minHeight: rows * fs * k * LINE + pad * 2 * k } as any), ...(ed.what === 'name' || ed.what === 'label' ? { height: rows * fs * k * LINE + pad * 2 * k + 2, minHeight: 0 } : {}) }}
      onChange={(e) => engine.scene.change(new Map([[ed.id, { ...engine.scene.get(ed.id)!, [prop]: ed.what === 'name' ? e.target.value.replace(/\n/g, ' ') : e.target.value } as El]]), { merge: `edit${ed.id}` })}
      onBlur={(e) => { if (!(e.relatedTarget as HTMLElement | null)?.closest('.propbar, .swatches, .menu')) end(); /* choosing a colour or size is part of writing */ }} onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === 'Period' || e.code === 'Comma')) { e.preventDefault(); engine.resizeText(e.code === 'Period' ? 1 : -1); } else if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (!e.shiftKey && ed.what !== 'text' && !code)))) { e.preventDefault(); end(); } else if (e.key === 'Tab' && code) { e.preventDefault(); document.execCommand('insertText', false, '  '); } }} />
  );
}
