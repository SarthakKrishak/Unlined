// Types shared by the server and the browser. Keep this file free of runtime dependencies.

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** A top-level block of the document (ProseMirror JSON). */
export interface Block {
  type: string;
  attrs?: Record<string, any>;
  content?: Block[];
  marks?: { type: string; attrs?: Record<string, any> }[];
  text?: string;
}

export interface PageMeta {
  id: string;
  title: string;
  created: number;
  updated: number;
  favorite?: boolean;
  archived?: boolean;
}

export interface PageRow extends PageMeta {
  folder: string;
  size: number;
}

export interface PageData {
  meta: PageMeta;
  folder: string;
  rev: number;
  doc: Block[];
  canvas: El[];
}

/** One run of replaced document blocks. Hunks are applied last-to-first so indexes stay valid. */
export interface DocHunk { at: number; del: number; ins: Block[] }

export interface Patch {
  /** Unique id of this patch, so a retry after a lost reply is recognised as already applied. */
  pid: string;
  base: number;
  doc?: DocHunk[];
  put?: El[];
  del?: string[];
}

export interface VersionInfo { id: string; at: number; name?: string; size: number }
export interface TrashInfo { id: string; title: string; folder: string; deletedAt: number }
export interface SearchHit { id: string; title: string; folder: string; snippet: string; updated: number }

// ---------------------------------------------------------------- canvas elements

export type ShapeKind =
  | 'rectangle' | 'ellipse' | 'circle' | 'oval' | 'diamond' | 'cylinder' | 'document' | 'hexagon'
  | 'parallelogram' | 'star' | 'trapezoid' | 'triangle' | 'cloud';
export type Dash = 'solid' | 'dashed' | 'dotted';
export type Face = 'hand' | 'sans' | 'mono';
export type Align = 'left' | 'center' | 'right';
export type Head = 'none' | 'arrow' | 'triangle' | 'dot' | 'bar';
export type Route = 'elbow' | 'straight' | 'arc';
export type FillMode = 'none' | 'soft' | 'solid' | 'hatch' | 'cross' | 'dots';

export interface Base {
  id: string;
  x: number; y: number; w: number; h: number;
  /** Paint order. Larger is nearer the viewer. */
  z: number;
  group?: string;
  locked?: boolean;
  opacity?: number;
  link?: string;
  /** Turned clockwise about its middle, in degrees. The box above is the one before turning. */
  rot?: number;
}
export interface TextStyle {
  text?: string; face?: Face; fs?: number; align?: Align; bold?: boolean; tc?: string;
  /** The text is LaTeX and shown as a formula. Versions that do not know this show the text itself. */
  tex?: boolean;
}

export interface ShapeEl extends Base, TextStyle {
  type: 'shape'; shape: ShapeKind; color: string; fill: FillMode; sw: number; dash: Dash; round?: boolean;
}
export interface TextEl extends Base, TextStyle { type: 'text'; text: string; auto?: boolean }
export interface NoteEl extends Base, TextStyle { type: 'note'; color: string }
export interface DrawEl extends Base { type: 'draw'; pts: number[]; color: string; sw: number }
export interface Anchor { id: string; fx: number; fy: number }
export interface LineEl extends Base {
  type: 'line';
  /** Absolute points: start, optional mid control, end. */
  a: [number, number]; b: [number, number]; bend?: [number, number];
  from?: Anchor; to?: Anchor;
  /** Stored right-angled route, so opening a page needs no routing work. */
  path?: [number, number][];
  route: Route; h1: Head; h2: Head; color: string; sw: number; dash: Dash;
  label?: string; face?: Face; fs?: number;
}
export interface FigureEl extends Base { type: 'figure'; name: string; color?: string }
export type DiagramKind = 'flow' | 'cloud' | 'erd' | 'sequence' | 'bpmn';
export interface DiagramEl extends Base {
  type: 'diagram'; kind: DiagramKind; code: string; name?: string;
  /** Manual offsets from the automatic layout, by node name. */
  moved?: Record<string, [number, number]>;
  /** Drawing scale, 1 when unset. */
  k?: number;
}
export interface IconEl extends Base { type: 'icon'; icon: string; color?: string; label?: string; face?: Face }
export interface ImageEl extends Base { type: 'image'; src: string; alt?: string }
export interface CodeEl extends Base { type: 'code'; code: string; lang: string }
export type DeviceKind = 'phone' | 'tablet' | 'browser' | 'laptop';
export interface DeviceEl extends Base { type: 'device'; device: DeviceKind }
export type TableLook = 'clean' | 'bold' | 'lines';
export interface TableEl extends Base {
  type: 'table';
  /** Row by row, all equally long. */
  cells: string[][];
  cols: number[];
  /** The least height of each row. It grows with what is written in it. */
  rows: number[];
  look: TableLook; color: string;
  /** Whether the first row, and the first column, are headings. */
  head: boolean; side?: boolean;
  face?: Face; fs?: number; align?: Align; tc?: string;
}

export type El =
  | ShapeEl | TextEl | NoteEl | DrawEl | LineEl | FigureEl | DiagramEl | IconEl | ImageEl | CodeEl | DeviceEl | TableEl;

// ---------------------------------------------------------------- live events (server to browser)

export type LiveEvent =
  | { t: 'pages'; put: PageRow[]; del: string[] }
  | { t: 'folders'; folders: string[] }
  | { t: 'page'; id: string; rev: number; by: string }
  | { t: 'reset'; format?: number };
