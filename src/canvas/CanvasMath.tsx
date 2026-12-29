// Writing a formula on the canvas: the box from the documents, under the item it changes.
import type { El } from '../../shared/types.ts';
import { Writing } from '../math/Writing.tsx';
import type { Engine } from './engine.ts';
import { boxOf } from './turn.ts';

export function CanvasMath({ engine, id, close }: { engine: Engine; id: string; close(): void }) {
  const el = engine.scene.get(id) as (El & { text?: string }) | undefined;
  if (!el) return null;
  return <Writing value={el.text ?? ''} display place={() => { const e = engine.scene.get(id); return e ? engine.inWindow(boxOf(e)) : null; }} follow={engine.subscribe} close={close} resize={(d) => engine.resizeText(d)}
    change={(text) => engine.scene.change(new Map([[id, { ...engine.scene.get(id)!, text } as El]]), { hold: engine.hold })} />;
}
