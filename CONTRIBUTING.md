# Contributing to AI Swarm

Thanks for taking a look. Bug reports, agent presets, and small focused pull
requests are all welcome.

## Getting set up

You need Windows 10 1809+ or Windows 11 (the terminals are ConPTY-backed) and
Node.js 18 or newer.

```powershell
git clone https://github.com/gopal-gautam/ai-swarm.git
cd ai-swarm
npm install
npm run dev      # launches with DevTools attached
```

No Visual Studio build tools are needed - `node-pty` ships N-API prebuilds.

## Before you open a pull request

```powershell
npm run check
```

That is the whole automated suite, and it is deliberately dependency-free: it
parses every JavaScript file, resolves everything `index.html` references, and
validates the metadata a release depends on. It runs in CI on every push.

There are no unit tests, and that is a deliberate choice rather than an
oversight. The app is a thin Electron shell over a PTY and xterm.js; the bugs
that actually happen here - a shell that will not restart, a paste that arrives
twice because the program underneath turned on bracketed paste - only reproduce
against a real terminal. So please **test your change by hand** and say what you
did in the pull request. A useful manual pass:

- open two or three tiles, point them at different folders
- start an agent in one (`claude`, `codex`, whatever you have installed)
- resize the window, zoom a tile (`Ctrl+Shift+M`), restart a tile
  (`Ctrl+Shift+R`)
- copy and paste a **multi-line** block into a running agent
- close and reopen the app, confirm the workspace comes back

## House style

- Two-space indent, single quotes, semicolons. `.editorconfig` covers the rest.
- Match the surrounding code. Comments explain *why* something is the way it is,
  not what the line does - the ones already in the tree are the model.
- Keep the renderer free of Node APIs. `contextIsolation` is on and
  `nodeIntegration` is off; everything crossing the boundary goes through
  `src/main/preload.js`.
- No new runtime dependencies without a good reason. The dependency list is
  short on purpose.

## Adding an agent preset

This is the easiest contribution and usually the most useful one. Edit
`src/renderer/agents.js`:

```js
{ id: 'mytool', label: 'My Tool', icon: '★', color: '#7ee787', command: 'mytool' }
```

The `command` is typed into the tile's shell, so anything the shell understands
works. Please only add tools that are publicly available, and pick a colour that
is readable on the dark UI.

## Where things live

```
src/
  main/
    main.js         Electron main: window, menu, IPC, folder dialogs, git branch
    pty-manager.js  node-pty sessions, output batching, shell detection
    preload.js      contextBridge API
    store.js        atomic JSON workspace file in %APPDATA%\ai-swarm
  renderer/
    index.html      shell of the app
    styles.css      dark UI
    agents.js       AI CLI launch presets
    renderer.js     grid, panes, xterm wiring, broadcast, settings
    vendor/         generated - see below, do not commit
bin/ai-swarm.js     CLI entry point for the npm global install
scripts/check.js    the `npm run check` suite
scripts/vendor.js   copies the xterm.js bundles into src/renderer/vendor/
packaging/          chocolatey and winget manifests
```

### Why `src/renderer/vendor/` exists

The renderer loads xterm.js through plain `<script>` tags. Pointing those at
`../../node_modules/@xterm/...` works in a checkout and inside the packaged
asar, but not for `npm i -g`: npm hoists dependencies *next to* the package
rather than inside it, so the path does not exist and every terminal fails to
start.

So `scripts/vendor.js` copies the bundles into `src/renderer/vendor/` on
`postinstall`, giving one path that works in all three layouts. The directory is
generated and gitignored; `@xterm/*` is a devDependency because only the
vendored copies are loaded at runtime. If you bump an xterm version, delete the
directory and run `npm run vendor` to refresh it.

## The README screenshot

`npm run screenshot` regenerates `docs/screenshot.png`. Please use it instead of
grabbing your own screen - it builds a throwaway workspace in a temp directory
and captures over the DevTools protocol, so your folder names, home directory
and username never end up in a public image. (The original screenshot published
both a home directory and a username, which is exactly the mistake this avoids.)

## Commits and releases

Commit messages: a short imperative subject line, and a body explaining why if
the change is not obvious.

Releases are cut by pushing a tag - see [RELEASING.md](RELEASING.md). Only
maintainers need to read that one.

## Nothing personal in the repo

Please keep machine-specific paths, tokens, `.env` files, and local AI-tool
config out of your commits. `.gitignore` catches the usual suspects, but check
your diff before pushing.

## Code of conduct

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).
