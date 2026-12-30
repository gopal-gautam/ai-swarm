'use strict';

const os = require('os');
const fs = require('fs');
const path = require('path');
const pty = require('node-pty');

// Batch pty output before pushing it over IPC. A chatty TUI (claude, codex...)
// can emit hundreds of tiny chunks per second; forwarding each one individually
// makes the renderer the bottleneck.
const FLUSH_MS = 6;
const MAX_BUFFER = 256 * 1024;

class PtyManager {
  constructor(send) {
    /** @type {Map<string, {proc: any, buf: string[], timer: any, alive: boolean}>} */
    this.sessions = new Map();
    this.send = send; // (channel, payload) => void
  }

  create({ id, shell, shellArgs, shellCommand, cwd, cols, rows, env }) {
    this.kill(id);

    const home = os.homedir();
    let workdir = cwd && fs.existsSync(cwd) ? cwd : home;
    try {
      if (!fs.statSync(workdir).isDirectory()) workdir = home;
    } catch {
      workdir = home;
    }

    // A custom shell arrives as one command line the user typed, so it carries
    // its own arguments and never falls back to the defaults for the exe.
    const custom = shellCommand ? parseCommandLine(shellCommand) : null;
    const file = (custom && custom.file) || shell || defaultShell();
    const args = custom ? custom.args : Array.isArray(shellArgs) ? shellArgs : defaultShellArgs(file);

    const proc = pty.spawn(file, args, {
      name: 'xterm-256color',
      cols: Math.max(20, cols || 80),
      rows: Math.max(5, rows || 24),
      cwd: workdir,
      useConpty: true,
      env: {
        ...process.env,
        ...(env || {}),
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        AI_SWARM: '1',
        AI_SWARM_PANE: id
      }
    });

    const session = { proc, buf: [], timer: null, alive: true, bytes: 0, disposed: false };
    this.sessions.set(id, session);

    // Handlers close over `session`, never over the id alone: a restart replaces
    // the session under the same id while the old process is still winding down,
    // and its late data/exit must not be attributed to the new one.
    proc.onData((data) => {
      if (session.disposed) return;
      session.buf.push(data);
      session.bytes += data.length;
      if (session.bytes >= MAX_BUFFER) return this._flush(id, session);
      if (!session.timer) {
        session.timer = setTimeout(() => this._flush(id, session), FLUSH_MS);
      }
    });

    proc.onExit(({ exitCode, signal }) => {
      this._flush(id, session);
      session.alive = false;
      if (session.disposed || this.sessions.get(id) !== session) return;
      this.send('pty:exit', { id, exitCode, signal });
    });

    return { ok: true, pid: proc.pid, cwd: workdir, shell: file };
  }

  _flush(id, session) {
    const s = session || this.sessions.get(id);
    if (!s) return;
    if (s.timer) {
      clearTimeout(s.timer);
      s.timer = null;
    }
    if (!s.buf.length) return;
    const data = s.buf.join('');
    s.buf.length = 0;
    s.bytes = 0;
    if (s.disposed || this.sessions.get(id) !== s) return;
    this.send('pty:data', { id, data });
  }

  write(id, data) {
    const s = this.sessions.get(id);
    if (s && s.alive) s.proc.write(data);
  }

  resize(id, cols, rows) {
    const s = this.sessions.get(id);
    if (!s || !s.alive) return;
    try {
      s.proc.resize(Math.max(20, cols | 0), Math.max(5, rows | 0));
    } catch {
      /* pty may have died between checks */
    }
  }

  kill(id) {
    const s = this.sessions.get(id);
    if (!s) return;
    s.disposed = true;
    if (s.timer) clearTimeout(s.timer);
    try {
      if (s.alive) s.proc.kill();
    } catch {
      /* already gone */
    }
    this.sessions.delete(id);
  }

  killAll() {
    for (const id of [...this.sessions.keys()]) this.kill(id);
  }
}

function exists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

function whichOnPath(exe) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  for (const d of dirs) {
    if (!d) continue;
    const candidate = path.join(d, exe);
    if (exists(candidate)) return candidate;
  }
  return null;
}

function defaultShell() {
  if (process.platform !== 'win32') return process.env.SHELL || '/bin/bash';
  return (
    whichOnPath('pwsh.exe') ||
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  );
}

function defaultShellArgs(file) {
  const base = path.basename(String(file)).toLowerCase();
  if (base === 'pwsh.exe' || base === 'powershell.exe') return ['-NoLogo'];
  if (base === 'bash.exe' || base === 'bash') return ['-l', '-i'];
  return [];
}

/**
 * A bare name typed without a path is looked up on PATH, and on Windows also
 * with `.exe` appended, so `nu` or `wsl.exe -d Ubuntu` works without spelling
 * out the full path. Returns null when nothing by that name is a program, which
 * is how the caller tells an executable from a line of shell script.
 */
function resolveExe(name) {
  if (name.includes('/') || name.includes('\\')) {
    if (exists(name)) return name;
    return process.platform === 'win32' && !/\.\w+$/.test(name) && exists(name + '.exe') ? name + '.exe' : null;
  }
  if (process.platform !== 'win32') return whichOnPath(name);
  return whichOnPath(name) || (/\.\w+$/.test(name) ? null : whichOnPath(name + '.exe'));
}

/**
 * Run a whole command line inside a shell, staying interactive afterwards. This
 * is what a custom "shell" whose first word is not a program actually needs:
 * `$env:FOO="bar"; claude --resume` is a line of PowerShell, not an exe called
 * `$env:FOO=bar;`, and spawning it directly could only ever fail.
 */
function shellWrapped(text) {
  const file = defaultShell();
  const base = path.basename(String(file)).toLowerCase();
  if (base === 'pwsh.exe' || base === 'powershell.exe') return { file, args: ['-NoLogo', '-NoExit', '-Command', text] };
  if (base === 'cmd.exe') return { file, args: ['/k', text] };
  return { file, args: ['-i', '-c', `${text}; exec "${file}" -i`] };
}

/**
 * Split a shell command line the way the user typed it - the executable, then
 * its arguments, with double quotes protecting spaces on either side:
 * `"C:\Program Files\Git\bin\bash.exe" -l -i` gives that exe and ['-l', '-i'].
 * When the first word is not a program the line is script rather than a command
 * - an assignment, a chain, a function - and runs inside a shell instead.
 * Returns null for a blank line so the caller can fall back to a normal shell.
 */
function parseCommandLine(line) {
  const tokens = [];
  let cur = '';
  let quoted = false;
  let started = false; // tells an empty quoted token apart from a gap
  for (const ch of String(line == null ? '' : line)) {
    if (ch === '"') {
      quoted = !quoted;
      started = true;
    } else if (!quoted && /\s/.test(ch)) {
      if (started) tokens.push(cur);
      cur = '';
      started = false;
    } else {
      cur += ch;
      started = true;
    }
  }
  if (started) tokens.push(cur);
  if (!tokens.length) return null;
  const file = resolveExe(tokens[0]);
  return file ? { file, args: tokens.slice(1) } : shellWrapped(String(line).trim());
}

/** Shells we can offer in the pane dropdown, filtered to what is actually installed. */
function detectShells() {
  const found = [];
  const push = (id, label, file, args) => {
    if (file && exists(file)) found.push({ id, label, file, args });
  };

  if (process.platform === 'win32') {
    const sysRoot = process.env.SystemRoot || 'C:\\Windows';
    push('pwsh', 'PowerShell 7', whichOnPath('pwsh.exe'), ['-NoLogo']);
    push('powershell', 'Windows PowerShell', path.join(sysRoot, 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoLogo']);
    push('cmd', 'Command Prompt', path.join(sysRoot, 'System32\\cmd.exe'), []);
    const gitBash = ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'].find(exists);
    push('gitbash', 'Git Bash', gitBash, ['-l', '-i']);
    push('wsl', 'WSL', path.join(sysRoot, 'System32\\wsl.exe'), []);
  } else {
    push('bash', 'bash', '/bin/bash', ['-l', '-i']);
    push('zsh', 'zsh', '/bin/zsh', ['-l', '-i']);
  }

  return found;
}

module.exports = { PtyManager, detectShells, defaultShell, parseCommandLine };
