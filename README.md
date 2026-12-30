# AI Swarm

[![CI](https://github.com/gopal-gautam/ai-swarm/actions/workflows/ci.yml/badge.svg)](https://github.com/gopal-gautam/ai-swarm/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/gopal-gautam/ai-swarm)](https://github.com/gopal-gautam/ai-swarm/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A Windows desktop app that puts many terminals on one screen — built for running AI coding
CLIs (Claude Code, Codex, Gemini CLI, opencode, Aider, Cursor Agent…) side by side, each in its
own project folder.

![grid of terminals](docs/screenshot.png)

## What it does

- **Grid of real terminals.** Each tile is a full PTY (ConPTY) running PowerShell / pwsh / cmd /
  Git Bash / WSL — full colour, resize, mouse and TUI support via xterm.js.
- **A shell per terminal.** Each tile's header names the shell it runs (`❯ Windows PowerShell ▾`);
  click it to switch between the detected shells and any custom ones you defined — so one tile
  can run PowerShell while its neighbour runs a WSL distro.
- **Set the working directory visually.** Every tile has a clickable breadcrumb path, a folder
  picker, a dropdown of subfolders + recent folders, and accepts a folder dropped from File
  Explorer. Click any breadcrumb segment to jump to that ancestor.
- **A title per terminal**, defaulting to the folder name and editable inline. The current git
  branch and the running process are shown as chips next to it.
- **A command per terminal.** Pick an AI CLI from the dropdown (or type any command) and hit ▶.
  `Run all` starts every configured agent at once.
- **Broadcast bar.** Type a prompt once and send it to every terminal in the broadcast group —
  the point of a "swarm": the same task handed to several agents, or the same command run in
  several repos.
- **Persistent workspace.** Tiles, titles, folders, commands, grid shape, fonts and window size
  are restored on the next launch.

## Requirements

- Windows 10 1809+ / Windows 11 (ConPTY), x64.
- Node.js 18+ only if you run from source; the downloads below are self-contained.
- The AI CLIs themselves must already be installed and on `PATH` (`claude`, `codex`, `gemini`,
  `opencode`, `aider`, …). AI Swarm only launches them.

## Install

Download from the [latest release](https://github.com/gopal-gautam/ai-swarm/releases/latest):

- **`ai-swarm-<version>-x64-setup.exe`** — installer, with Start menu and desktop shortcuts.
- **`ai-swarm-<version>-x64-portable.exe`** — no install, just run it.

Every release ships a `SHA256SUMS.txt`; verify a download with
`Get-FileHash .\ai-swarm-<version>-x64-setup.exe`.

winget, Chocolatey and npm packages are planned but **not published yet**. Until this section
says otherwise, a package called `ai-swarm` on any of them is not from this project.

> The binaries are not code-signed yet, so SmartScreen will warn the first time. *More info →
> Run anyway*, or build from source below.

## Run from source

```powershell
git clone https://github.com/gopal-gautam/ai-swarm.git
cd ai-swarm
npm install
npm start
```

Or just double-click **`ai-swarm.bat`** — it installs dependencies on first run, then launches
the app and closes its console window. Pin it to the taskbar and that is the whole install
story.

`ai-swarm.bat --dev` (or `npm run dev`) opens with DevTools attached.

Build a Windows installer + portable exe into `dist/`:

```powershell
npm run dist
```

No Visual Studio build tools are needed — `node-pty` ships N-API prebuilds.

## Keyboard

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+T` | New terminal |
| `Ctrl+Shift+O` | New terminal from a folder |
| `Ctrl+Shift+W` | Close focused terminal |
| `Ctrl+Shift+R` | Restart focused terminal |
| `Ctrl+Shift+M` | Zoom / unzoom focused terminal |
| `Ctrl+Shift+Enter` | Run the focused terminal's command |
| `Ctrl+Shift+F` | Find in the focused terminal |
| `Ctrl+Shift+B` | Focus the broadcast bar |
| `Ctrl+Shift+C` | Copy the selection |
| `Ctrl+V` / `Ctrl+Shift+V` | Paste |
| Right-click | Copy when text is selected, otherwise paste |
| `Alt+1` … `Alt+9` | Focus terminal N |
| `Ctrl+=` / `Ctrl+-` | Font size |

## Layout

```
src/
  main/
    main.js         Electron main: window, menu, IPC, folder dialogs, git-branch lookup
    pty-manager.js  node-pty sessions, output batching, shell detection
    preload.js      contextBridge API (no node integration in the renderer)
    store.js        atomic JSON workspace file in %APPDATA%\ai-swarm
  renderer/
    index.html      shell of the app
    styles.css      dark UI
    agents.js       AI CLI launch presets — add your own here
    renderer.js     grid, panes, xterm wiring, broadcast, settings
    vendor/         xterm.js bundles, generated on postinstall (gitignored)
bin/ai-swarm.js     CLI entry point for the npm global install
scripts/            `npm run check`, the vendor step, the screenshot generator
packaging/          chocolatey and winget manifests
```

### Adding your own agent preset

Edit `src/renderer/agents.js`:

```js
{ id: 'mytool', label: 'My Tool', icon: '★', color: '#7ee787', command: 'mytool --flag' }
```

The command is typed into the tile's shell, so anything the shell understands works
(`npx …`, `uv run …`, a `.cmd` shim, a chained command).

### Adding your own shell or command

Settings (⚙) → **Custom shells & commands** → ＋ Add custom shell. Give it a name and the
command line, exactly as you would type it yourself:

```
wsl.exe -d Ubuntu
"C:\Program Files\Git\bin\bash.exe" -l -i
nu
$env:CLAUDE_CONFIG_DIR="C:\work\.claude"; claude --resume
```

A bare name with no path is looked up on `PATH` (with `.exe` appended on Windows), so `nu` and
`pwsh` work without spelling the path out. Custom shells then appear anywhere a shell is
picked. Each entry shows up in two places, and you choose which one you meant:

- **The command dropdown** in a tile, under *Saved in Settings* — runs the line in that
  terminal as a command. No restart, and the tile keeps its folder. This is usually what you
  want for things like `ssh …` or a wrapper around an agent.
- **The shell picker** in the tile's header (the button naming the current shell, next to the ◎
  broadcast toggle) and the **Default shell** dropdown — replaces what the terminal *is*.
  Switching a live tile asks first, because that can only happen by restarting it.

The entry does not have to be a program. If the first word is not an executable the whole line
is run inside your default shell, which then stays open — so environment assignments, `;`
chains and aliases work exactly as you would type them at a prompt.

## Notes

- Changing a folder on a live tile asks whether to `cd` in place, restart the shell there, or
  just remember it — restarting kills whatever agent is running in that tile.
- `Stop all` sends `Ctrl+C`; it does not kill the shells.
- Terminal state is not restored across restarts (the processes are gone), only the tile
  configuration. Enable *Auto-run commands on launch* in Settings to relaunch the agents too.

## Contributing

Bug reports, agent presets and focused pull requests are all welcome — see
[CONTRIBUTING.md](CONTRIBUTING.md). `npm run check` is the whole automated suite; the
interesting bugs here only reproduce against a real terminal, so please test by hand and say
what you did.

For a security problem, please use
[private reporting](https://github.com/gopal-gautam/ai-swarm/security/advisories/new) rather
than a public issue — [SECURITY.md](SECURITY.md) has the details.

Maintainers cutting a release: [RELEASING.md](RELEASING.md).

## License

[MIT](LICENSE) © Gopal Gautam.

Built on [Electron](https://www.electronjs.org/), [xterm.js](https://xtermjs.org/) and
[node-pty](https://github.com/microsoft/node-pty). The AI CLIs it launches are separate
projects with their own licenses and are not bundled.
