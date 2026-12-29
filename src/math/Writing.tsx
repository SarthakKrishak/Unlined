// The box to write a formula in, fetched when it is first needed. What is typed until it is there is not lost.
import { Suspense, useLayoutEffect, useRef } from 'react';
import { late } from '../ui/late.tsx';
import type { MathBoxProps } from './MathBox.tsx';
import { assist } from './typing.ts';

const Box = late(() => import('./MathBox.tsx').then((m) => m.MathBox));
export const Writing = (p: MathBoxProps) => <Suspense fallback={<Early {...p} />}><Box {...p} /></Suspense>;

function Early({ value, change, close }: MathBoxProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const f = ref.current!; f.focus({ preventScroll: true }); f.setSelectionRange(f.value.length, f.value.length); }, []);
  return <textarea ref={ref} value={value} aria-label="Formula" spellCheck={false} style={{ position: 'fixed', left: 0, bottom: 0, width: 1, height: 1, opacity: 0, padding: 0, border: 0 }}
    onChange={(e) => { change(e.target.value); assist(e); }} onBlur={() => requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }))}
    onKeyDown={(e) => { e.stopPropagation(); if (!e.nativeEvent.isComposing && (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey))) { e.preventDefault(); close(); } }} />;
}
