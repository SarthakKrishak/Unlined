// Pictures on an embedded board travel inside the item itself, so they are made small enough for that first.
const SIDE = 1600, KEEP = 150_000, MAX = 3_000_000;
const asUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(new Error('The picture could not be read')); r.readAsDataURL(b); });
const encode = (c: HTMLCanvasElement, type: string) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.85));

export async function shrink(f: Blob): Promise<string> {
  // Small ones stay as they are. So do drawings and animations, which would lose what they are.
  if (f.size <= KEEP || ((f.type === 'image/svg+xml' || f.type === 'image/gif') && f.size <= MAX)) return asUrl(f);
  const url = URL.createObjectURL(f), i = new Image();
  try {
    await new Promise<void>((ok, no) => { i.onload = () => ok(); i.onerror = () => no(new Error('The picture could not be read')); i.src = url; });
    const k = Math.min(1, SIDE / Math.max(i.naturalWidth, i.naturalHeight, 1)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((i.naturalWidth || SIDE) * k)); c.height = Math.max(1, Math.round((i.naturalHeight || SIDE) * k));
    const x = c.getContext('2d')!;
    x.drawImage(i, 0, 0, c.width, c.height);
    let best = await encode(c, 'image/webp');
    if (best?.type !== 'image/webp') { // Safari makes no WebP. JPEG has no see-through parts, so only use it without them.
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let solid = true;
      for (let n = 3; n < d.length; n += 4) if (d[n] < 250) { solid = false; break; }
      best = await encode(c, solid ? 'image/jpeg' : 'image/png');
    }
    const out = best && best.size < f.size ? best : f;
    if (out.size > MAX) throw new Error('This picture is too large for the board');
    return await asUrl(out);
  } finally { URL.revokeObjectURL(url); }
}
