import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { El } from '../../shared/types.ts';
import type { Theme } from '../canvas/colors.ts';
import { Engine } from '../canvas/engine.ts';
import type { Scene } from '../canvas/scene.ts';
import { modelOf } from '../diagram/store.ts';
import { titleOf } from '../doc/embed.ts';
import { Btn } from './kit.tsx';

/** Reading order: rows from the top, each from the left. */
function inOrder(l: El[]): El[] {
  const rows: El[][] = [];
  for (const e of [...l].sort((a, b) => a.y - b.y)) { const r = rows.find((x) => e.y < x[0].y + x[0].h * 0.5); if (r) r.push(e); else rows.push([e]); }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}
export function Present({ scene, theme, title, close }: { scene: Scene; theme: Theme; title: string; close(): void }) {
  const box = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), [i, setI] = useState(0);
  const { engine, stops } = useMemo(() => {
    const e = new Engine(), all = [...scene.els.values()], figs = all.filter((x) => x.type === 'figure');
    e.model = modelOf; e.setTheme(theme); e.scene.load(all); e.scene.readonly = true;
    return { engine: e, stops: inOrder(figs.length ? figs : all.filter((x) => x.type === 'diagram')) };
  }, []);
  useEffect(() => {
    engine.mount(stage.current!); engine.setTool('hand'); stage.current!.focus();
    void box.current!.requestFullscreen?.().catch(() => {});
    const left = () => { if (!document.fullscreenElement) close(); };
    const t = setTimeout(() => document.addEventListener('fullscreenchange', left), 400);
    const ro = new ResizeObserver(() => show(0)); ro.observe(stage.current!);
    return () => { clearTimeout(t); ro.disconnect(); document.removeEventListener('fullscreenchange', left); engine.unmount(); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };
  }, []);
  const at = useRef(0);
  const show = (ms = 420) => { const e = stops[at.current]; if (e) engine.fly(e, { max: 3, pad: 36, ms }); else engine.fly(engine.scene.bounds(), { max: 2, ms }); };
  const step = (d: number) => { const n = Math.max(0, Math.min(stops.length - 1, at.current + d)); if (n !== at.current) { at.current = n; setI(n); show(); } };
  return <div className="present" ref={box} role="dialog" aria-label={`Presenting ${title}`} onKeyDownCapture={(e) => {
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) step(1); else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) step(-1); else if (e.key === 'Escape') close(); else return;
    e.preventDefault(); e.stopPropagation();
  }}>
    <div className="stage" ref={stage} tabIndex={0} />
    <div className="present-bar"><Btn icon={ChevronLeft} title="Previous" disabled={i === 0} run={() => step(-1)} /><span>{stops.length ? `${titleOf(stops[i], engine)}  ${i + 1} of ${stops.length}` : title}</span><Btn icon={ChevronRight} title="Next" disabled={i >= stops.length - 1} run={() => step(1)} /><Btn icon={X} title="Stop presenting (Esc)" run={close} /></div>
  </div>;
}
