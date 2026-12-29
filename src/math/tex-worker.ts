// Turns formulas into outlines, away from the page, so that nothing waits for it.
import { convert, type Side } from './tex.ts';

export interface Job { src: string; display: boolean; side: Side }
self.onmessage = ({ data }: MessageEvent<{ n: number; jobs: Job[] }>) => { self.postMessage({ n: data.n, out: data.jobs.map((j) => convert(j.src, j.display, j.side)) }); };
