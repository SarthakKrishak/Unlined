# Unlined

Documents, a canvas and diagrams from code on one page. No page limit and no account.

**Website:** https://unlined.imaginum.in

![A document next to a canvas with a diagram](public/og.png)

## Where your pages are

On the website, pages are stored in your own browser, on your own computer. They are not uploaded. That also means:

- Another browser or device does not show them. There is no sync.
- Clearing the site's data in the browser deletes them, unless you keep a copy.

There are two ways to keep a copy, both in Settings:

- **Copy in a folder** writes every page to a folder you choose while you work (Chrome and Edge). Inside OneDrive or Dropbox, that is a backup elsewhere. Choosing the same folder in a new browser brings the pages back.
- **Backup file** downloads all pages and images as one `.zip`, which can be restored in any browser.

After the first visit the site also opens and saves without an internet connection.

## Diagrams

Press `/` on the canvas, or use the + button. There are five kinds: flowchart, cloud architecture, entity relationship, sequence and process (swimlanes). The code panel has a guide for each. Diagram code written for Eraser uses the same syntax and can be pasted in.

```
Customer [icon: user] > Shop: orders
Backend [color: blue] {
  Shop > Queue > Worker
}
```

Press `?` anywhere for the keyboard shortcuts. Some useful ones on the canvas: `R` rectangle, `C` circle, `D` diamond, `B` table, `A` arrow, `L` line, `P` pen, `T` text, `M` equation, `.` and `,` to turn what is selected, and `Ctrl+Shift+>` or `Ctrl+Shift+<` for larger or smaller text, which also works in documents.

## Equations

In a document, write `$x^2$` in a sentence, type `$$` and Enter for an equation on its own line, or press `Ctrl+Alt+M`. On the canvas, press `M`, or select a text, shape or note and press the Σ button. The box that opens has buttons for fractions, roots, sums, matrices, Greek letters and ready-made formulas, and understands words such as `sqrt(x+1)`, `pi` and `<=`. Underneath it is LaTeX, with `\ce{…}` for chemistry, so formulas can be pasted from and copied to other programs.

## How edits are kept safe

1. Each edit is added to a journal and is on disk before the page says "Saved".
2. Shortly after, the journal is folded into the page in one all-or-nothing step.
3. If the tab, the browser or the computer stops in between, the journal and a draft are replayed the next time.
4. A version is kept when you start editing after a break, before a large deletion, and whenever you press Ctrl+S.
5. If two tabs change the same part of a page at the same moment, both versions are kept.

## The PC version

The same app can also run from a small local server, with every page as a file in `Documents\Unlined`. Double-click `Unlined.cmd`, or run `npm start`. It needs [Node.js](https://nodejs.org) 22.18 or newer.

| Path | What it is |
| --- | --- |
| `Any folder\Page title.unlined` | One page: its document and its canvas, as readable JSON |
| `_assets\` | Pasted and dropped images |
| `.unlined\history\` | Earlier versions of each page |
| `.unlined\trash\` | Deleted pages, until you empty the trash |
| `.unlined\journal\` | Edits from the last few seconds |

You can move, rename and back up these files in Explorer, and Unlined picks the changes up. To stop the server: Settings → Stop Unlined. Settings for a second copy: `UNLINED_VAULT`, `UNLINED_PORT`, `UNLINED_CONFIG`, `UNLINED_CACHE`.

## In your own app

The canvas also works as a live whiteboard inside other web apps, such as a meeting. Everybody in the room draws on the same board. Changes travel over the connection that app already has (WebSocket, Socket.IO, WebRTC and so on), so Unlined needs no server, account or key for it.

```js
import { createBoard } from 'https://unlined.imaginum.in/sdk/v1/unlined-sdk.js';

const board = await createBoard({
  container: '#whiteboard',
  user: { id: 'u42', name: 'Asha' },
  channel: {
    send: (text) => socket.emit('whiteboard', text),
    subscribe: (listener) => { socket.on('whiteboard', listener); },
  },
});
```

**Guide and live demo:** https://unlined.imaginum.in/docs/

## Working on it

```
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | The website, reloading on change, at http://localhost:5178 |
| `npm run dev:local` | The PC version, server and client |
| `npm run build:web` | Builds the website into `dist-web` |
| `npm run build` | Builds the PC version into `dist` |
| `npm run check` | Type check |
| `npm test` | Unit tests |
| `npm run e2e` | Drives both builds in Chrome, including closing tabs and killing the browser mid-typing. Build both first |
| `npm run bench web` | Speed on very large pages and libraries |
| `npm run images` | Redraws the icons and the share image |

`src/web/` stores pages in the browser and `server/` stores them as files; both answer the same requests, defined in `shared/`. `src/canvas/` is the renderer, `src/diagram/` the language and layout, `src/doc/` the editor.

`sdk/` is what other apps load. It puts `/embed/` (`src/embed/`) in a frame and passes messages through. To try it with an app on your computer, run `npm run dev` and pass `server: 'http://localhost:5178'` to `createBoard`.

After a change in `sdk/`, raise the version in `sdk/package.json` and `sdk/unlined-sdk.js`, run `npm run pack:sdk`, and put the new address in `docs/index.html`. Never change or remove a package in `public/sdk/` that has been released: apps check it against a stored checksum.

## Releasing an update

Push to `main`. Vercel builds it with the settings in `vercel.json`. Anyone opening the site gets the new version (on a slow connection the saved copy opens first and offers it), and open tabs notice within ten minutes and offer "Update now". To tell people what changed, add an entry at the top of `NEWS` in `src/web/updates.ts`.

## Credits

Icons: [Lucide](https://lucide.dev) (ISC), [Simple Icons](https://simpleicons.org) (CC0) and [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT). Brand names and logos belong to their owners.
