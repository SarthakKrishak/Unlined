// Writing an equation in a document.
import type { Editor } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Writing } from '../math/Writing.tsx';
import { begunWith, leaveMath, mathAt, moveMath } from './math.ts';

export function DocMath({ editor, close }: { editor: Editor; close(): void }) {
  const [v, setV] = useState(() => String(mathAt(editor.state)?.node.attrs.latex ?? '')), [own, setOwn] = useState(() => mathAt(editor.state)?.node.type.name === 'blockMath'), first = useRef<Transaction | null>(begunWith(editor));
  useEffect(() => {
    // Somebody else's change, or a step back, may take the equation away.
    const look = () => { const m = mathAt(editor.state); if (!m) close(); else { setOwn(m.node.type.name === 'blockMath'); setV(String(m.node.attrs.latex)); } };
    editor.on('transaction', look);
    return () => { editor.off('transaction', look); };
  }, [editor]);
  useEffect(() => { document.body.classList.add('writing-math'); return () => document.body.classList.remove('writing-math'); }, []);
  const done = useCallback(() => { close(); leaveMath(editor, first.current); }, [editor]);
  return <Writing value={v} display={own} own={own} close={done} setOwn={(on) => moveMath(editor, on)}
    place={() => { const m = mathAt(editor.state), d = m && editor.view.nodeDOM(m.pos); return d instanceof HTMLElement ? (d.querySelector('svg') ?? d).getBoundingClientRect() : null; }}
    change={(latex) => {
      setV(latex);
      const m = mathAt(editor.state);
      if (!m) return;
      const tr = editor.state.tr.setNodeAttribute(m.pos, 'latex', latex);
      if (first.current) tr.setMeta('appendedTransaction', first.current); else first.current = tr; // all of it is one step back
      editor.view.dispatch(tr);
    }} />;
}
