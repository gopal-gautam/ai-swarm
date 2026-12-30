# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project
follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-30

First public release.

### Added

- **Grid of real terminals.** Every tile is a full ConPTY session running
  PowerShell, pwsh, cmd, Git Bash or WSL, rendered by xterm.js with WebGL,
  Unicode 11, search and web-link support.
- **Visual working directories.** Clickable breadcrumb path, folder picker, a
  dropdown of subfolders and recent folders, and drag-and-drop from File
  Explorer. Clicking a breadcrumb segment jumps to that ancestor.
- **A title per terminal**, defaulting to the folder name and editable inline,
  with the current git branch and running process shown as chips.
- **A command per terminal**, chosen from AI CLI presets (Claude Code, Codex,
  Gemini CLI, opencode, Aider, Cursor Agent, GitHub Copilot CLI, Qwen Code,
  Crush) or typed freehand. `Run all` starts every configured agent at once.
- **Broadcast bar** that sends one prompt to every terminal in the broadcast
  group.
- **Persistent workspace** - tiles, titles, folders, commands, grid shape, fonts
  and window size are restored on the next launch, with an option to auto-run
  the configured commands too.
- **`ai-swarm.bat` launcher** that installs dependencies on first run and then
  starts the app without leaving a console window behind.
- Distribution as a Windows installer and a portable executable.
- **Custom shells, and a shell per terminal.** Settings gained a *Custom shells* list: give a
  name and the command line that starts it (`wsl.exe -d Ubuntu`, `"C:\Program
  Files\Git\bin\bash.exe" -l -i`, `nu`) and it joins the detected shells everywhere one is
  picked. A bare executable name is looked up on `PATH`. Each tile also gained a ❯ button in
  its header for choosing its own shell, so one terminal can run PowerShell while the next runs
  a WSL distro; switching a live tile asks before restarting it, since that is the only way a
  shell can change.

### Changed

- **The grid stacks by column instead of flowing into rows.** A terminal past
  the first full row used to open a new row, which left that row mostly empty
  and shortened every tile above it - four terminals in three columns meant
  four half-height tiles and a gap. Now each column divides the height by the
  number of tiles it holds, on its own: the extra terminal splits the first
  column in half and the other columns stay full height.

### Fixed

- **Right-click paste no longer duplicates text.** Clipboard content was written
  straight to the PTY, which bypassed bracketed paste; programs that enable it
  (Claude Code, Codex and others) read every newline as Enter, so a multi-line
  paste was submitted line by line and echoed over itself. All paste paths -
  right-click, `Ctrl+Shift+V`, and multi-line broadcast - now go through
  `term.paste()`, which adds the `ESC[200~`/`ESC[201~` guards when the program
  asked for them and normalises CRLF when it did not.
- **Restarting a tile works.** A restarted shell could immediately fall back to
  the "session ended" placeholder, and clicking through it just showed the same
  screen. PTY sessions now carry a disposal flag and identity guards, so a dying
  session can no longer tear down the one that replaced it.
- **Entries saved in Settings now appear in a terminal's command dropdown**, in
  a *Saved in Settings* group beside the built-in CLI presets, as well as in the
  shell picker. Most of what people save there - `ssh …`, a wrapper around an
  agent - is a command to run in a terminal rather than a shell to replace one
  with, and running it as a command needs no restart and keeps the tile's
  folder. The Settings section is now *Custom shells & commands*.
- **A custom shell can be a line of script, not just a program.** Only an
  executable plus arguments would start; something like
  `$env:FOO="bar"; mytool --resume` was taken as a program named `$env:FOO=bar;`
  and could only fail to spawn. When the first word is not a program the whole
  line now runs inside a shell that stays open, so assignments, chains and
  aliases work as typed.
- **A custom shell added in Settings can now be found.** It was reaching the tile
  menu correctly, but nothing pointed at that menu: the picker was a bare `❯`
  glyph among three other glyph buttons, while the one control in a tile that
  looks like a dropdown - the command bar's - picks the command, not the shell,
  and even opens with a `❯ Shell only` entry. The picker now names the shell it
  runs and carries a caret (`❯ Windows PowerShell ▾`). The process chip beside
  it no longer repeats the shell's own name, so it shows what is actually
  running instead.
- **Right-click no longer pastes twice into an agent.** Programs that turn on
  mouse reporting - claude, codex, any full TUI - were sent the right button as
  an event of their own and pasted the clipboard themselves, and then the app
  pasted on top of that, so one right-click arrived as
  `TEXTTEXT`. (The earlier bracketed-paste fix was a different bug: multi-line
  pastes being submitted line by line.) The right button is now stopped before
  it reaches the terminal's mouse handlers; left-button selection and mouse
  reporting are untouched.
- **`Ctrl+V` pastes.** It was reaching the program as a literal `^V`: the app's
  menu has no Edit role to supply the accelerator, and xterm turns the chord
  into a control byte. Both `Ctrl+V` and `Ctrl+Shift+V` now paste, and both
  cancel the browser's own handling - `Ctrl+Shift+V` is Chromium's "paste as
  plain text", which had been pasting a second copy on top of the app's.

[Unreleased]: https://github.com/gopal-gautam/ai-swarm/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/gopal-gautam/ai-swarm/releases/tag/v1.0.0
