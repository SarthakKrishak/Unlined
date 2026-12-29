/** Unlined whiteboard for other apps. Guide: https://unlined.imaginum.in/docs/ */

export declare const VERSION: string;

export interface User {
  /** Your own id for this person. Lets you call `personLeft(id)` and `follow(id)`. */
  id?: string;
  /** Shown next to their pointer. */
  name?: string;
  /** Any CSS hex colour, such as `#E5484D`. Picked for you when left out. */
  color?: string;
}
export interface Person { id: string; name: string; color: string; me: boolean }

/** Everything on a board, as plain JSON. Store it as it is. */
export interface Content {
  format: 'unlined-board/1';
  elements: BoardElement[];
  /** When each element was last changed. Lets copies of the same board be put together. */
  versions: Record<string, string>;
  deleted: Record<string, string>;
}
export interface BoardElement { id: string; type: 'shape' | 'text' | 'note' | 'draw' | 'line' | 'figure' | 'diagram' | 'icon' | 'image' | 'code' | 'device'; x: number; y: number; w: number; h: number; z: number; [more: string]: unknown }

/** The connection between the people on a board. It only has to carry text to everybody else. */
export interface Channel {
  /** `kind` is `change` or `state` for what must arrive, and `presence`, `hello` or `bye` for the rest. */
  send(text: string, info: { kind: MessageKind }): void;
  /** Calls `listener` with each text that arrives. Call `again` whenever the connection is back. May return a function that stops it. */
  subscribe(listener: (text: string) => void, again: () => void): (() => void) | void;
}
export type MessageKind = 'change' | 'state' | 'presence' | 'hello' | 'bye';

export interface BoardOptions {
  /** The element to fill, or a selector for it. Give it a height. */
  container: HTMLElement | string;
  /** The person using this board. */
  user?: User;
  /** Content saved earlier. A string of JSON works too. */
  content?: Content | string | null;
  /** The connection to the other people. Without it the board is for one person. */
  channel?: Channel;
  /** Look around, but change nothing. */
  readOnly?: boolean;
  theme?: 'dark' | 'light' | 'system';
  look?: 'black' | 'midnight' | 'violet' | 'rose' | 'sand' | 'green';
  /** Called shortly after this person changed something, at most once a second. Failed saves are tried again. */
  save?(content: Content): void | Promise<unknown>;
  /** Also call `save` for what others change. For when only one participant, such as the host, saves the board. */
  saveOthers?: boolean;
  /** Stores a picture and returns its https address. Without it, pictures are made smaller and kept in the content. */
  uploadImage?(file: File): Promise<string>;
  /** The longest message the channel can carry, in bytes. Longer ones are split. Default 14000. */
  maxMessage?: number;
  /** The accessible name of the frame. Default "Whiteboard". */
  title?: string;
  /** How long to wait for the board to load, in milliseconds. Default 30000. */
  timeout?: number;
  /** Where the board is served from, if you host Unlined yourself. */
  server?: string;
  onChange?(e: { by: 'me' | 'others'; ids: string[] }): void;
  onPeople?(people: Person[]): void;
  onFollow?(id: string | null): void;
  onError?(e: Error): void;
}

export interface Board {
  /** The frame the board is in. */
  readonly frame: HTMLIFrameElement;
  /** What is on the board now. */
  getContent(): Content;
  /** Replaces what is on the board, for everybody. */
  setContent(content: Content | string): Promise<void>;
  /** Adds saved content to what is there, keeping the newest of every item. */
  addContent(content: Content | string): Promise<void>;
  clear(): Promise<void>;
  /** Calls `save` right away. */
  save(): Promise<void>;
  on(event: 'change', f: (e: { by: 'me' | 'others'; ids: string[] }) => void): () => void;
  on(event: 'people', f: (people: Person[]) => void): () => void;
  on(event: 'follow', f: (id: string | null) => void): () => void;
  on(event: 'error', f: (e: Error) => void): () => void;
  /** Everybody on the board, you included. */
  people(): Person[];
  /** Tell the board that somebody left your room, so that their pointer goes at once. */
  personLeft(id: string): Promise<void>;
  /** Keeps showing what this person looks at, until `null` or until the board is moved by hand. */
  follow(id: string | null): Promise<void>;
  connect(channel: Channel | null): void;
  /** Passes a message in by hand, instead of through `channel.subscribe`. */
  receive(text: string): void;
  /** Compares with the others now. Useful after a lost connection. */
  sync(): void;
  setReadOnly(readOnly: boolean): Promise<void>;
  setTheme(theme?: BoardOptions['theme'], look?: BoardOptions['look']): Promise<void>;
  setUser(user: User): Promise<void>;
  exportImage(options?: { type?: 'png' | 'svg'; scale?: number; background?: boolean; theme?: 'dark' | 'light' }): Promise<Blob>;
  /** A file that Unlined can import as a page. */
  exportFile(name?: string): Promise<Blob>;
  zoomToFit(): Promise<void>;
  undo(): Promise<void>;
  redo(): Promise<void>;
  focus(): Promise<void>;
  /** Says goodbye to the others, saves what is left to save, and removes the board from the page. */
  destroy(): Promise<void>;
}

export declare function createBoard(options: BoardOptions): Promise<Board>;
/** Puts two saved copies of the same board together, keeping the newest of every item. Also runs in Node.js. */
export declare function mergeContent(a: Content | string | null | undefined, b: Content | string | null | undefined): Content;
/** True if a message can alter the board, so a server can refuse it from people who may only watch. */
export declare function isChange(message: unknown): boolean;

/** A WebSocket whose server passes every text message on to the others in the room. */
export declare function webSocketChannel(socket: WebSocket): Channel;
/** Other tabs of the same browser. Good for trying things out. */
export declare function broadcastChannel(name: string): Channel;
/** WebRTC data channels, one for each other person. Add each as you create or receive it. */
export declare function dataChannels(first?: RTCDataChannel[]): Channel & { add(channel: RTCDataChannel): void; remove(channel: RTCDataChannel): void };

/** @internal */ export type Version = [number, string];
/** @internal */ export type Entry = [string, Version, any];
/** @internal */ export declare function newer(a: Version, b?: Version): boolean;
/** @internal */ export declare function entriesOf(content: Content | string | null | undefined): Entry[];
/** @internal */ export declare function contentOf(entries: Iterable<Entry>): Content;
