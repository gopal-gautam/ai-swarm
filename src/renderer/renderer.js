/* global Terminal, FitAddon, WebLinksAddon, SearchAddon, Unicode11Addon, WebglAddon */
'use strict';

// `swarm` is a non-configurable global installed by the preload bridge, so the
// local alias must use a different name.
const api = window.swarm;
const AGENTS = window.AGENTS;
const builtinAgentById = window.agentById;

/* ------------------------------ small utils ------------------------------ */

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const uid = () => 'p' + Math.random().toString(36).slice(2, 9);
const sepOf = (p) => (p.includes('\\') ? '\\' : '/');
const baseName = (p) => {
  const s = String(p || '').replace(/[\\/]+$/, '');
  const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  return i >= 0 ? s.slice(i + 1) || s : s;
};
const dirName = (p) => {
  const s = String(p || '').replace(/[\\/]+$/, '');
  const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
  return i > 0 ? s.slice(0, i) : s;
};
/**
 * Values handed back across the context bridge are proxies of objects that live
 * in the isolated world; structured-cloning them over IPC later fails. Anything
 * we intend to store and send back has to be flattened first.
 */
const plain = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

function toast(msg, ms = 2400) {
  const layer = $('#toastLayer');
  const t = el('div', 'toast', msg);
  layer.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

/** Popup menu anchored to an element. items: {label, sub, onClick} | 'sep' | {head} */
function showMenu(anchor, items) {
  const layer = $('#menuLayer');
  layer.innerHTML = '';
  layer.classList.remove('hidden');

  const menu = el('div', 'menu');
  for (const item of items) {
    if (item === 'sep') {
      menu.appendChild(el('div', 'menu-sep'));
    } else if (item.head) {
      menu.appendChild(el('div', 'menu-head', item.head));
    } else {
      const b = el('button', 'menu-item');
      b.appendChild(el('span', null, item.label));
      if (item.sub) b.appendChild(el('span', 'sub', item.sub));
      b.onclick = () => {
        closeMenu();
        item.onClick && item.onClick();
      };
      menu.appendChild(b);
    }
  }
  layer.appendChild(menu);

  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  menu.style.left = Math.max(6, Math.min(r.left, window.innerWidth - mw - 6)) + 'px';
  menu.style.top = (r.bottom + mh + 6 > window.innerHeight ? Math.max(6, r.top - mh - 4) : r.bottom + 4) + 'px';

  layer.onmousedown = (e) => {
    if (!menu.contains(e.target)) closeMenu();
  };
}

function closeMenu() {
  const layer = $('#menuLayer');
  layer.classList.add('hidden');
  layer.innerHTML = '';
}

/** Modal with custom buttons. Returns the chosen button's value. */
function showModal({ title, body, buttons }) {
  return new Promise((resolve) => {
    const layer = $('#modalLayer');
    layer.innerHTML = '';
    layer.classList.remove('hidden');

    const m = el('div', 'modal');
    m.appendChild(el('h2', null, title));
    if (typeof body === 'string') m.appendChild(el('p', null, body));
    else if (body) m.appendChild(body);

    const actions = el('div', 'modal-actions');
    for (const b of buttons) {
      const btn = el('button', 'tb-btn' + (b.accent ? ' accent' : ''), b.label);
      btn.onclick = () => {
        layer.classList.add('hidden');
        layer.innerHTML = '';
        resolve(b.value);
      };
      actions.appendChild(btn);
    }
    m.appendChild(actions);
    layer.appendChild(m);

    layer.onmousedown = (e) => {
      if (e.target === layer) {
        layer.classList.add('hidden');
        layer.innerHTML = '';
        resolve(null);
      }
    };
  });
}

/* --------------------------------- state --------------------------------- */

const DEFAULTS = {
  version: 1,
  gridCols: 'auto',
  fontSize: 13,
  fontFamily: '"Cascadia Mono", "JetBrains Mono", Consolas, monospace',
  scrollback: 10000,
  shellId: null,
  customShells: [],
  autoRunOnStart: false,
  confirmClose: true,
  recentDirs: [],
  panes: []
};

let state = { ...DEFAULTS };
let sys = { home: '', shells: [], platform: 'win32' };
/** @type {Map<string, Pane>} */
const panes = new Map();
let activeId = null;
let zoomedId = null;

const persist = debounce(() => {
  state.panes = [...panes.values()].map((p) => p.serialize());
  state.gridCols = $('#gridCols').value;
  api.store.save(state);
}, 400);

/* --------------------------------- shells -------------------------------- */

/**
 * The shells a terminal can run: the ones detected on this PC, then whatever
 * the user added in Settings. A custom entry carries the command line as typed
 * rather than an exe plus arguments - it is split in the main process, next to
 * the spawn, where PATH lookups belong.
 */
function allShells() {
  const custom = (state.customShells || [])
    .filter((s) => s && typeof s.command === 'string' && s.command.trim())
    .map((s) => ({ id: s.id, label: s.label || shellLabelFor(s.command), command: s.command.trim(), custom: true }));
  return [...sys.shells, ...custom];
}

/** The chosen shell, falling back to the default when a custom one was deleted. */
function shellById(id) {
  const list = allShells();
  return list.find((s) => s.id === id) || list.find((s) => s.id === state.shellId) || list[0] || null;
}

/** The executable a shell entry runs, lowercased, for quirks like cmd's `cd /d`. */
function shellExe(shell) {
  if (!shell) return '';
  let raw = shell.file;
  if (shell.custom) {
    const cmd = String(shell.command).trim();
    const quoted = cmd.match(/^"([^"]*)"/);
    raw = quoted ? quoted[1] : cmd.split(/\s+/)[0];
  }
  return baseName(String(raw || '')).toLowerCase();
}

/** Name to show for a custom shell the user did not bother to name. */
function shellLabelFor(command) {
  return shellExe({ custom: true, command }) || 'Custom shell';
}

/**
 * The Settings entries, shaped like a launch preset. A saved line is a command
 * to run in a terminal at least as often as it is a shell to replace one with -
 * `$env:FOO="bar"; mytool --resume` is really a command - so the same list
 * feeds the command dropdown as well as the shell picker. Running it as a
 * command needs no restart and keeps the terminal's folder.
 */
function customCommands() {
  return (state.customShells || [])
    .filter((s) => s && typeof s.command === 'string' && s.command.trim())
    .map((s) => ({
      id: 'cmd:' + s.id,
      label: s.label || shellLabelFor(s.command),
      icon: '⌘',
      color: '#79c0ff',
      command: s.command.trim(),
      custom: true
    }));
}

/** Everything the command dropdown offers: the built-in CLIs, then the user's. */
function allAgents() {
  return [...AGENTS, ...customCommands()];
}

function agentById(id) {
  return allAgents().find((a) => a.id === id) || builtinAgentById(id);
}

function rememberDir(dir) {
  if (!dir) return;
  state.recentDirs = [dir, ...state.recentDirs.filter((d) => d.toLowerCase() !== dir.toLowerCase())].slice(0, 15);
  persist();
}

const TERM_THEME = {
  background: '#0b0e14',
  foreground: '#d6dbe5',
  cursor: '#d97757',
  cursorAccent: '#0b0e14',
  selectionBackground: '#2b4a63',
  black: '#11151f',
  red: '#f85149',
  green: '#3fb950',
  yellow: '#d29922',
  blue: '#58a6ff',
  magenta: '#bc8cff',
  cyan: '#39c5cf',
  white: '#b1bac4',
  brightBlack: '#6e7681',
  brightRed: '#ff7b72',
  brightGreen: '#56d364',
  brightYellow: '#e3b341',
  brightBlue: '#79c0ff',
  brightMagenta: '#d2a8ff',
  brightCyan: '#56d4dd',
  brightWhite: '#f0f6fc'
};

/* ---------------------------------- Pane --------------------------------- */

class Pane {
  constructor(cfg = {}) {
    this.id = cfg.id || uid();
    this.cwd = cfg.cwd || sys.home;
    this.title = cfg.title || baseName(this.cwd);
    this.titleLocked = !!cfg.titleLocked;
    this.agent = cfg.agent || 'shell';
    this.command = cfg.command != null ? cfg.command : agentById(this.agent).command;
    this.shellId = cfg.shellId || state.shellId || (allShells()[0] && allShells()[0].id);
    this.broadcast = cfg.broadcast !== false;
    this.branch = null;
    this.alive = false;
    this.pendingCommand = null;
    this.sawFirstData = false;

    this.build();
  }

  /* ------------------------------ DOM build ------------------------------ */

  build() {
    const root = el('section', 'pane');
    root.dataset.id = this.id;
    this.root = root;

    /* header */
    const head = el('div', 'pane-head');
    this.dot = el('span', 'dot');
    this.titleInput = el('input', 'pane-title');
    this.titleInput.value = this.title;
    this.titleInput.spellcheck = false;
    this.titleInput.title = 'Terminal name (defaults to the folder name)';
    this.titleInput.oninput = () => {
      this.title = this.titleInput.value;
      this.titleLocked = this.title.trim() !== '' && this.title !== baseName(this.cwd);
      persist();
    };

    this.branchChip = el('span', 'chip branch');
    this.branchChip.style.display = 'none';

    const actions = el('div', 'head-actions');
    // The shell picker names the shell it runs and carries a caret. As a bare
    // ❯ glyph it was indistinguishable from the buttons beside it, and the only
    // thing in a tile that looks like a dropdown is the command one - so a
    // custom shell added in Settings looked like it had never arrived.
    this.shellBtn = this.mkBtn('❯', 'Shell', (e) => this.showShellMenu(e.currentTarget));
    this.shellBtn.classList.add('shell-pick');
    this.shellName = el('span', 'shell-pick-name');
    this.shellBtn.append(this.shellName, el('span', 'shell-pick-caret', '▾'));
    this.bcastBtn = this.mkBtn('◎', 'Include in broadcast', () => {
      this.broadcast = !this.broadcast;
      this.syncBroadcastBtn();
      updateBroadcastCount();
      persist();
    });
    const zoomBtn = this.mkBtn('⤢', 'Zoom this terminal (Ctrl+Shift+M)', () => toggleZoom(this.id));
    const closeBtn = this.mkBtn('✕', 'Close terminal', () => closePane(this.id));
    closeBtn.classList.add('danger');
    actions.append(this.shellBtn, this.bcastBtn, zoomBtn, closeBtn);

    head.append(this.dot, this.titleInput, this.branchChip, actions);

    /* directory bar */
    const cwdBar = el('div', 'pane-cwd');
    const pickBtn = this.mkBtn('📁', 'Choose folder…', () => this.pickFolder());
    this.crumbs = el('div', 'crumbs');
    this.crumbsInner = el('div', 'crumbs-inner');
    this.crumbs.appendChild(this.crumbsInner);
    const navBtn = this.mkBtn('▾', 'Recent folders and subfolders', (e) => this.showDirMenu(e.currentTarget));
    const revealBtn = this.mkBtn('⧉', 'Reveal in File Explorer', () => api.os.open(this.cwd));
    cwdBar.append(pickBtn, this.crumbs, navBtn, revealBtn);

    /* command bar */
    const cmdBar = el('div', 'pane-cmd');
    this.agentSelect = el('select', 'agent-select');
    this.syncAgentOptions();
    this.agentSelect.onchange = () => {
      this.agent = this.agentSelect.value;
      const preset = agentById(this.agent);
      if (this.agent !== 'custom') this.command = preset.command;
      this.cmdInput.value = this.command;
      this.applyAccent();
      persist();
    };

    this.cmdInput = el('input', 'cmd-input');
    this.cmdInput.value = this.command;
    this.cmdInput.spellcheck = false;
    this.cmdInput.placeholder = 'command to run in this terminal (e.g. claude --continue)';
    this.cmdInput.oninput = () => {
      this.command = this.cmdInput.value;
      const match = allAgents().find((a) => a.command && a.command === this.command.trim());
      this.agent = match ? match.id : 'custom';
      this.agentSelect.value = this.agent;
      persist();
    };
    this.cmdInput.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.run();
      }
    };

    const runBtn = this.mkBtn('▶', 'Run command (Ctrl+Shift+Enter)', () => this.run());
    const stopBtn = this.mkBtn('■', 'Send Ctrl+C', () => this.stop());
    const restartBtn = this.mkBtn('⟳', 'Restart this shell (Ctrl+Shift+R)', () => this.restart());
    cmdBar.append(this.agentSelect, this.cmdInput, runBtn, stopBtn, restartBtn);

    /* terminal */
    this.termWrap = el('div', 'term-wrap');

    this.findBar = el('div', 'find-bar');
    this.findInput = el('input');
    this.findInput.placeholder = 'find…';
    this.findInput.onkeydown = (e) => {
      if (e.key === 'Enter') this.search.findNext(this.findInput.value, { incremental: false });
      if (e.key === 'Escape') this.toggleFind(false);
      e.stopPropagation();
    };
    const findNext = this.mkBtn('↓', 'Next match', () => this.search.findNext(this.findInput.value));
    const findPrev = this.mkBtn('↑', 'Previous match', () => this.search.findPrevious(this.findInput.value));
    const findClose = this.mkBtn('✕', 'Close find', () => this.toggleFind(false));
    this.findBar.append(this.findInput, findPrev, findNext, findClose);

    this.overlay = el('div', 'pane-overlay');
    this.overlay.append(el('div', null, 'Session ended'), el('div', null, 'Click to start a new shell here'));
    this.overlay.onclick = () => this.restart();

    this.termWrap.append(this.findBar, this.overlay);

    root.append(head, cwdBar, cmdBar, this.termWrap);

    root.addEventListener('mousedown', () => setActive(this.id));
    this.setupDrop(root);

    this.renderCrumbs();
    this.applyAccent();
    this.syncBroadcastBtn();
    this.syncShellBtn();
  }

  /**
   * Rebuilt whenever the Settings list changes, so an entry saved there shows
   * up in every open terminal without reopening anything.
   */
  syncAgentOptions() {
    const sel = this.agentSelect;
    sel.innerHTML = '';
    const addTo = (parent, a) => {
      const o = el('option', null, `${a.icon}  ${a.label}`);
      o.value = a.id;
      if (a.custom) o.title = a.command;
      parent.appendChild(o);
    };
    for (const a of AGENTS) addTo(sel, a);
    const mine = customCommands();
    if (mine.length) {
      const grp = el('optgroup');
      grp.label = 'Saved in Settings';
      for (const a of mine) addTo(grp, a);
      sel.appendChild(grp);
    }
    sel.value = this.agent;
    // An entry the user deleted leaves the tile on its own command line.
    if (sel.value !== this.agent) {
      this.agent = 'custom';
      sel.value = 'custom';
    }
  }

  /* ------------------------------- shell --------------------------------- */

  syncShellBtn() {
    const shell = shellById(this.shellId);
    const label = shell ? shell.label : 'none detected';
    this.shellName.textContent = label;
    this.shellBtn.title = shell && shell.custom
      ? `Shell: ${label} (${shell.command}) — click to change`
      : `Shell: ${label} — click to change`;
  }

  showShellMenu(anchor) {
    const items = [{ head: 'Shell for this terminal' }];
    for (const s of allShells()) {
      items.push({
        label: (s.id === this.shellId ? '●  ' : '○  ') + s.label,
        sub: s.custom ? s.command : undefined,
        onClick: () => this.setShell(s.id)
      });
    }
    items.push('sep', { label: '⚙  Manage shells…', onClick: () => openSettings() });
    showMenu(anchor, items);
  }

  /** A running shell cannot be swapped underneath itself, so offer the restart. */
  async setShell(id) {
    if (id === this.shellId) return;
    this.shellId = id;
    this.syncShellBtn();
    persist();
    const label = (shellById(id) || {}).label || 'that shell';
    if (!this.alive) return this.start();
    const now = await showModal({
      title: `Switch to ${label}?`,
      body: 'This terminal has to restart to change its shell. Anything running in it will be stopped.',
      buttons: [
        { label: 'Restart now', value: true, accent: true },
        { label: 'Later', value: false }
      ]
    });
    if (now) this.restart();
    else toast(`${label} applies the next time this terminal restarts`);
  }

  mkBtn(label, title, onClick) {
    const b = el('button', 'pbtn', label);
    b.type = 'button';
    // Keep icon buttons out of the tab order so keystrokes meant for the
    // terminal can never activate one.
    b.tabIndex = -1;
    b.title = title;
    b.onclick = (e) => {
      e.stopPropagation();
      onClick(e);
    };
    return b;
  }

  applyAccent() {
    const a = agentById(this.agent);
    this.root.style.setProperty('--pane-accent', a.color);
    this.dot.style.boxShadow = this.alive ? `0 0 6px ${a.color}` : '';
    this.titleInput.style.color = this.agent === 'shell' ? '' : a.color;
  }

  syncBroadcastBtn() {
    this.bcastBtn.classList.toggle('on', this.broadcast);
    this.bcastBtn.title = this.broadcast ? 'In broadcast group (click to exclude)' : 'Excluded from broadcast (click to include)';
  }

  /* ------------------------------ terminal ------------------------------- */

  mountTerminal() {
    const term = new Terminal({
      fontFamily: state.fontFamily,
      fontSize: state.fontSize,
      lineHeight: 1.15,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: state.scrollback,
      allowProposedApi: true,
      theme: TERM_THEME,
      windowsPty: { backend: 'conpty' }
    });
    this.term = term;

    this.fit = new FitAddon.FitAddon();
    term.loadAddon(this.fit);
    this.search = new SearchAddon.SearchAddon();
    term.loadAddon(this.search);
    term.loadAddon(new WebLinksAddon.WebLinksAddon());
    try {
      const u11 = new Unicode11Addon.Unicode11Addon();
      term.loadAddon(u11);
      term.unicode.activeVersion = '11';
    } catch {
      /* optional */
    }

    term.open(this.termWrap);

    try {
      term.loadAddon(new WebglAddon.WebglAddon());
    } catch {
      /* falls back to the DOM renderer on older GPUs */
    }

    term.onData((d) => api.pty.write(this.id, d));
    term.onResize(({ cols, rows }) => api.pty.resize(this.id, cols, rows));
    term.onTitleChange((t) => {
      if (!t) return;
      const short = baseName(t.split(/[-–—]/)[0].trim()) || t;
      this.setProcChip(short.slice(0, 24));
    });

    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true;
      const key = e.key.toUpperCase();

      // Paste on Ctrl+V as well as Ctrl+Shift+V, and cancel the browser's own
      // handling of both. Returning false only stops xterm: without
      // preventDefault, Ctrl+V still reaches the terminal as ^V, and Chromium
      // answers Ctrl+Shift+V with its "paste as plain text", which pasted a
      // second copy on top of this one.
      if (e.ctrlKey && !e.altKey && key === 'V') {
        e.preventDefault();
        this.pasteFromClipboard();
        return false;
      }

      // App-level chords must not be swallowed by the terminal.
      if (e.ctrlKey && e.shiftKey && ['C', 'F'].includes(key)) {
        if (key === 'C') {
          const sel = term.getSelection();
          if (sel) navigator.clipboard.writeText(sel);
          return false;
        }
        this.toggleFind(true);
        return false;
      }
      if (e.altKey && /^[1-9]$/.test(e.key)) return false;
      return true;
    });

    // The right button belongs to the app, not to the program in the terminal.
    // Anything that turns on mouse reporting - claude, codex, any full TUI -
    // is sent a right-click as an event of its own and pastes the clipboard
    // itself, so the paste below landed a second time. Stopping the button in
    // the capture phase keeps it away from xterm's mouse handlers while
    // leaving the contextmenu event, and left-button selection, untouched.
    for (const type of ['mousedown', 'mouseup', 'auxclick']) {
      this.termWrap.addEventListener(type, (e) => e.button === 2 && e.stopPropagation(), true);
    }

    this.termWrap.addEventListener('contextmenu', async (e) => {
      e.preventDefault();
      const sel = this.term.getSelection();
      if (sel) {
        await navigator.clipboard.writeText(sel);
        this.term.clearSelection();
        toast('Copied selection');
      } else {
        this.pasteFromClipboard();
      }
    });

    this.ro = new ResizeObserver(() => this.refit());
    this.ro.observe(this.termWrap);
  }

  refit() {
    if (!this.term || this.termWrap.clientHeight < 20 || this.termWrap.clientWidth < 20) return;
    cancelAnimationFrame(this._raf);
    this._raf = requestAnimationFrame(() => {
      try {
        this.fit.fit();
      } catch {
        /* pane not laid out yet */
      }
    });
  }

  focus() {
    if (this.term) this.term.focus();
  }

  toggleFind(on) {
    this.root.classList.toggle('finding', on);
    if (on) this.findInput.focus();
    else this.focus();
  }

  setProcChip(text) {
    // While the shell itself is the foreground process the chip only repeats
    // what the shell picker beside it already says, and the two together
    // crowd a narrow tile. Show it for what is actually running instead.
    if (text && shellExe(shellById(this.shellId)).replace(/\.exe$/, '') === baseName(text).toLowerCase().replace(/\.exe$/, '')) {
      text = '';
    }
    if (!this.procChip) {
      this.procChip = el('span', 'chip');
      this.branchChip.after(this.procChip);
    }
    this.procChip.textContent = text;
    this.procChip.style.display = text ? '' : 'none';
  }

  /* -------------------------------- pty ---------------------------------- */

  async start({ runCommand = false } = {}) {
    if (!this.term) this.mountTerminal();
    const shell = shellById(this.shellId);
    // A custom shell the user deleted resolves to the default instead; keep the
    // pane pointing at what it actually runs.
    if (shell && shell.id !== this.shellId) {
      this.shellId = shell.id;
      this.syncShellBtn();
      persist();
    }
    this.refit();

    const res = await api.pty.create({
      id: this.id,
      shell: shell && !shell.custom ? shell.file : undefined,
      shellArgs: shell && !shell.custom ? shell.args : undefined,
      shellCommand: shell && shell.custom ? shell.command : undefined,
      cwd: this.cwd,
      cols: this.term.cols,
      rows: this.term.rows
    });

    if (!res || !res.ok) {
      this.term.writeln(`\r\n\x1b[31mFailed to start shell: ${(res && res.error) || 'unknown error'}\x1b[0m`);
      this.setAlive(false);
      return;
    }

    this.sawFirstData = false;
    this.setAlive(true);
    this.root.classList.remove('exited');
    if (runCommand && this.command.trim()) this.pendingCommand = this.command.trim();
  }

  setAlive(v) {
    this.alive = v;
    this.dot.classList.toggle('live', v);
    this.dot.classList.toggle('dead', !v);
    this.applyAccent();
    updateStats();
  }

  onData(data) {
    if (!this.term) return;
    this.term.write(data);
    if (!this.sawFirstData) {
      this.sawFirstData = true;
      // Give the shell profile a beat to finish printing before typing into it.
      if (this.pendingCommand) {
        const cmd = this.pendingCommand;
        this.pendingCommand = null;
        setTimeout(() => api.pty.write(this.id, cmd + '\r'), 450);
      }
    }
  }

  onExit(code) {
    this.setAlive(false);
    this.root.classList.add('exited');
    this.setProcChip('');
    if (this.term) this.term.writeln(`\r\n\x1b[90m— session ended (exit ${code}) —\x1b[0m`);
  }

  async run() {
    const cmd = this.command.trim();
    if (!this.alive) {
      await this.start({ runCommand: true });
      if (!cmd) toast('Shell started');
      return;
    }
    if (!cmd) {
      this.focus();
      return;
    }
    api.pty.write(this.id, cmd + '\r');
    this.focus();
  }

  stop() {
    if (this.alive) api.pty.write(this.id, '\x03');
  }

  async restart() {
    this.root.classList.remove('exited');
    api.pty.kill(this.id);
    if (this.term) this.term.reset();
    await this.start({ runCommand: state.autoRunOnStart });
    this.focus();
  }

  /**
   * Hand clipboard text to the program the way a terminal is supposed to.
   *
   * Writing the raw string to the pty is wrong whenever the program has turned
   * on bracketed paste (`ESC [ ? 2004 h`) — claude, codex and friends all do.
   * Without the ESC[200~ / ESC[201~ guards they see the text as keystrokes, so
   * every newline reads as Enter: a four-line paste is submitted as four
   * separate prompts and echoes back over itself. term.paste() adds the guards
   * when the mode is on, and normalises CRLF to CR when it is off.
   */
  paste(text) {
    if (!text || !this.term) return;
    this.term.paste(text);
  }

  /** The one place the clipboard is read, shared by Ctrl+V and right-click. */
  async pasteFromClipboard() {
    try {
      this.paste(await navigator.clipboard.readText());
    } catch {
      toast('Could not read the clipboard');
    }
  }

  sendText(text, withEnter = true) {
    if (!this.alive) return false;
    // Multi-line broadcasts hit the same bracketed-paste problem as a manual
    // paste; the trailing Enter still has to be a real keypress.
    if (/[\r\n]/.test(text)) this.paste(text);
    else api.pty.write(this.id, text);
    if (withEnter) api.pty.write(this.id, '\r');
    return true;
  }

  /* ------------------------------ directory ------------------------------ */

  renderCrumbs() {
    this.crumbsInner.innerHTML = '';
    const sep = sepOf(this.cwd);
    const parts = String(this.cwd).split(/[\\/]/).filter(Boolean);
    let acc = this.cwd.startsWith('/') ? '' : '';

    parts.forEach((part, i) => {
      acc = i === 0 ? (this.cwd.startsWith('/') ? sep + part : part) : acc + sep + part;
      const target = acc;
      const b = el('button', 'crumb' + (i === parts.length - 1 ? ' last' : ''), part);
      b.title = target;
      b.onclick = (e) => {
        e.stopPropagation();
        this.setCwd(target);
      };
      this.crumbsInner.appendChild(b);
      if (i < parts.length - 1) this.crumbsInner.appendChild(el('span', 'crumb-sep', sep));
    });

    // Deep paths matter most at the tail, so keep the current folder in view.
    requestAnimationFrame(() => {
      this.crumbs.scrollLeft = this.crumbs.scrollWidth;
    });
  }

  async refreshDirInfo() {
    const info = await api.fsx.inspect(this.cwd);
    this.branch = info.branch;
    this.branchChip.textContent = info.branch || '';
    this.branchChip.style.display = info.branch ? '' : 'none';
    this.branchChip.title = info.branch ? `git branch: ${info.branch}` : '';
  }

  async pickFolder() {
    const picked = await api.dialog.pickFolder(this.cwd);
    if (picked && picked[0]) this.setCwd(picked[0]);
  }

  async showDirMenu(anchor) {
    const parent = dirName(this.cwd);
    const subs = await api.fsx.subdirs(this.cwd);
    const items = [];

    items.push({ label: '📁 Browse…', onClick: () => this.pickFolder() });
    if (parent && parent !== this.cwd) {
      items.push({ label: '⬆ Parent folder', sub: baseName(parent), onClick: () => this.setCwd(parent) });
    }

    if (subs.length) {
      items.push('sep', { head: 'Subfolders' });
      for (const s of subs.slice(0, 40)) items.push({ label: '📂 ' + baseName(s), onClick: () => this.setCwd(s) });
    }

    const recents = state.recentDirs.filter((d) => d.toLowerCase() !== this.cwd.toLowerCase());
    if (recents.length) {
      items.push('sep', { head: 'Recent' });
      for (const d of recents.slice(0, 10)) items.push({ label: '🕘 ' + baseName(d), sub: d, onClick: () => this.setCwd(d) });
    }

    showMenu(anchor, items);
  }

  cdCommandFor(dir) {
    const exe = shellExe(shellById(this.shellId));
    const isCmd = exe === 'cmd.exe' || exe === 'cmd';
    return isCmd ? `cd /d "${dir}"` : `cd "${dir}"`;
  }

  /**
   * @param {string} dir
   * @param {'ask'|'cd'|'restart'|'set'} mode  how to apply the change to a live shell
   */
  async setCwd(dir, mode = 'ask') {
    const info = await api.fsx.inspect(dir);
    if (!info.exists) return toast(`Folder not found: ${dir}`);
    const target = info.isDir ? dir : dirName(dir);

    this.cwd = target;
    if (!this.titleLocked) {
      this.title = baseName(target);
      this.titleInput.value = this.title;
    }
    this.renderCrumbs();
    this.refreshDirInfo();
    rememberDir(target);
    persist();

    if (!this.alive) return;

    let choice = mode;
    if (mode === 'ask') {
      choice = await showModal({
        title: 'Apply new folder to the running shell?',
        body: `${target}\n\n"cd" keeps the session (do this when a prompt is idle). "Restart" kills whatever is running and opens a fresh shell in the folder.`,
        buttons: [
          { label: 'cd in place', value: 'cd', accent: true },
          { label: 'Restart here', value: 'restart' },
          { label: 'Just remember it', value: 'set' }
        ]
      });
    }

    if (choice === 'cd') api.pty.write(this.id, this.cdCommandFor(target) + '\r');
    else if (choice === 'restart') await this.restart();
  }

  setupDrop(root) {
    root.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      root.classList.add('drop');
    });
    root.addEventListener('dragleave', () => root.classList.remove('drop'));
    root.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      root.classList.remove('drop');
      const file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      const p = api.pathForFile(file);
      if (p) this.setCwd(p);
    });
  }

  /* ------------------------------ lifecycle ------------------------------ */

  dispose() {
    api.pty.kill(this.id);
    if (this.ro) this.ro.disconnect();
    if (this.term) this.term.dispose();
    this.root.remove();
  }

  serialize() {
    return {
      id: this.id,
      title: this.title,
      titleLocked: this.titleLocked,
      cwd: this.cwd,
      agent: this.agent,
      command: this.command,
      shellId: this.shellId,
      broadcast: this.broadcast
    };
  }
}

/* ------------------------------ app plumbing ----------------------------- */

const grid = () => $('#grid');

function setActive(id) {
  if (activeId === id) return;
  activeId = id;
  for (const [pid, p] of panes) p.root.classList.toggle('active', pid === id);
}

async function addPane(cfg = {}, { start = true, run = false } = {}) {
  const pane = new Pane(cfg);
  panes.set(pane.id, pane);
  grid().appendChild(pane.root);
  applyGrid();
  pane.refreshDirInfo();
  if (start) await pane.start({ runCommand: run });
  setActive(pane.id);
  pane.focus();
  updateStats();
  updateBroadcastCount();
  persist();
  return pane;
}

async function closePane(id) {
  const pane = panes.get(id);
  if (!pane) return;
  if (state.confirmClose && pane.alive) {
    const ok = await showModal({
      title: `Close "${pane.title}"?`,
      body: 'The shell and anything running in it will be terminated.',
      buttons: [
        { label: 'Close terminal', value: true, accent: true },
        { label: 'Cancel', value: false }
      ]
    });
    if (!ok) return;
  }
  pane.dispose();
  panes.delete(id);
  if (zoomedId === id) zoomedId = null;
  if (activeId === id) {
    const next = panes.keys().next();
    activeId = null;
    if (!next.done) setActive(next.value);
  }
  applyGrid();
  updateStats();
  updateBroadcastCount();
  persist();
}

function toggleZoom(id) {
  zoomedId = zoomedId === id ? null : id;
  applyGrid();
  const p = panes.get(zoomedId || activeId);
  if (p) {
    p.refit();
    p.focus();
  }
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/**
 * Place the panes column by column instead of letting the grid flow them into
 * rows.
 *
 * Pane `i` lives in column `i % cols`, stacked below the one before it, and
 * every column divides the full height by however many panes it holds -
 * independently of its neighbours. So the terminal after the first full row
 * splits one column in half rather than opening a new row, which under plain
 * auto-flow would shorten every other tile to make space for one that is
 * mostly empty. Three columns and four terminals: the first column is two
 * half-height tiles, the other two stay full height.
 */
function placePanes(g, cols, n) {
  // How many panes each column ends up holding, left to right.
  const counts = [];
  for (let c = 0; c < cols; c++) counts.push(Math.max(0, Math.ceil((n - c) / cols)));

  // One row track per unit that every column's share divides evenly, so each
  // column can span its own fraction of the height without fractional tracks.
  const rows = counts.filter(Boolean).reduce((a, b) => (a * b) / gcd(a, b), 1);
  g.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;

  let i = 0;
  for (const p of panes.values()) {
    const col = i % cols;
    const span = rows / counts[col];
    const start = Math.floor(i / cols) * span;
    // A zoomed pane covers the whole grid. The stylesheet says so too, but an
    // inline style would beat it, so it has to be written here as well.
    const zoomed = p.root.classList.contains('zoomed');
    p.root.style.gridColumn = zoomed ? '1 / -1' : String(col + 1);
    p.root.style.gridRow = zoomed ? '1 / -1' : `${start + 1} / span ${span}`;
    i++;
  }
}

function applyGrid() {
  const g = grid();
  const n = panes.size;
  const pref = $('#gridCols').value;
  const cols =
    pref === 'auto'
      ? Math.max(1, Math.min(4, Math.ceil(Math.sqrt(Math.max(1, n)))))
      : Math.max(1, parseInt(pref, 10) || 1);
  g.style.setProperty('--cols', cols);

  g.classList.toggle('has-zoom', !!zoomedId);
  for (const [id, p] of panes) p.root.classList.toggle('zoomed', id === zoomedId);

  placePanes(g, cols, n);

  const hint = $('.empty-hint', g);
  if (!n && !hint) {
    const h = el('div', 'empty-hint');
    h.append(
      el('b', null, 'No terminals yet'),
      el('div', null, 'Click “＋ Terminal”, or drop a folder here to open one in it.')
    );
    g.appendChild(h);
  } else if (n && hint) {
    hint.remove();
  }

  requestAnimationFrame(() => {
    for (const p of panes.values()) p.refit();
  });
}

function updateStats() {
  const total = panes.size;
  const live = [...panes.values()].filter((p) => p.alive).length;
  $('#stats').textContent = `${total} terminal${total === 1 ? '' : 's'} · ${live} live`;
}

function updateBroadcastCount() {
  const n = [...panes.values()].filter((p) => p.broadcast).length;
  $('#bcCount').textContent = `${n} target${n === 1 ? '' : 's'}`;
}

function activePane() {
  return panes.get(activeId) || panes.values().next().value;
}

/* ------------------------------ toolbar wiring --------------------------- */

function wireToolbar() {
  $('#addPane').onclick = () => {
    const from = activePane();
    addPane({ cwd: from ? from.cwd : sys.home });
  };

  $('#addFolder').onclick = async () => {
    const picked = await api.dialog.pickFolder(activePane() ? activePane().cwd : sys.home, true);
    for (const dir of picked || []) {
      rememberDir(dir);
      await addPane({ cwd: dir, title: baseName(dir) });
    }
  };

  $('#addSubfolders').onclick = async () => {
    const picked = await api.dialog.pickFolder(activePane() ? activePane().cwd : sys.home);
    if (!picked || !picked[0]) return;
    const subs = await api.fsx.subdirs(picked[0]);
    if (!subs.length) return toast('No subfolders found');

    const list = el('div');
    list.style.maxHeight = '40vh';
    list.style.overflowY = 'auto';
    const boxes = subs.map((s) => {
      const row = el('label', 'row');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = subs.length <= 6;
      row.append(el('span', null, baseName(s)), cb);
      list.appendChild(row);
      return { path: s, cb };
    });

    const ok = await showModal({
      title: 'Open a terminal per subfolder',
      body: list,
      buttons: [
        { label: 'Create terminals', value: true, accent: true },
        { label: 'Cancel', value: false }
      ]
    });
    if (!ok) return;
    for (const b of boxes.filter((b) => b.cb.checked)) {
      rememberDir(b.path);
      await addPane({ cwd: b.path, title: baseName(b.path) });
    }
  };

  $('#gridCols').onchange = () => {
    applyGrid();
    persist();
  };

  $('#runAll').onclick = () => {
    let n = 0;
    for (const p of panes.values()) {
      if (p.command.trim()) {
        p.run();
        n++;
      }
    }
    toast(n ? `Ran ${n} command${n === 1 ? '' : 's'}` : 'No commands configured');
  };

  $('#stopAll').onclick = () => {
    for (const p of panes.values()) p.stop();
    toast('Sent Ctrl+C to all terminals');
  };

  $('#setAllDir').onclick = async () => {
    const picked = await api.dialog.pickFolder(activePane() ? activePane().cwd : sys.home);
    if (!picked || !picked[0]) return;
    const dir = picked[0];
    const mode = await showModal({
      title: 'Point every terminal at this folder?',
      body: dir,
      buttons: [
        { label: 'cd in place', value: 'cd', accent: true },
        { label: 'Restart all here', value: 'restart' },
        { label: 'Cancel', value: null }
      ]
    });
    if (!mode) return;
    for (const p of panes.values()) await p.setCwd(dir, mode);
    toast('All terminals now point at ' + baseName(dir));
  };

  $('#settingsBtn').onclick = openSettings;

  /* broadcast bar */
  const input = $('#bcInput');
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(120, input.scrollHeight) + 'px';
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendBroadcast();
    }
  });
  $('#bcSend').onclick = sendBroadcast;
}

function sendBroadcast() {
  const input = $('#bcInput');
  const text = input.value;
  if (!text.trim()) return;
  const withEnter = $('#bcEnter').checked;
  const targets = [...panes.values()].filter((p) => p.broadcast && p.alive);
  if (!targets.length) return toast('No live terminals in the broadcast group');
  targets.forEach((p) => p.sendText(text, withEnter));
  input.value = '';
  input.style.height = 'auto';
  toast(`Sent to ${targets.length} terminal${targets.length === 1 ? '' : 's'}`);
}

/* -------------------------------- settings ------------------------------- */

async function openSettings() {
  const body = el('div');

  // `stack` puts a wide control under its label instead of beside it.
  const mkRow = (label, hint, control, stack = false) => {
    const row = el('div', 'row' + (stack ? ' stack' : ''));
    const left = el('div');
    left.append(el('label', null, label));
    if (hint) left.append(el('span', 'hint', hint));
    row.append(left, control);
    body.appendChild(row);
    return control;
  };

  /* custom shells */
  const shellsBox = el('div', 'shell-list');
  /** @type {{id: string, name: HTMLInputElement, cmd: HTMLInputElement, removed: boolean}[]} */
  const shellRows = [];

  // Read straight off the inputs rather than mirroring them into state as the
  // user types - the dialog can still be cancelled.
  const readCustomShells = () =>
    shellRows
      .filter((r) => !r.removed && r.cmd.value.trim())
      .map((r) => ({
        id: r.id,
        label: r.name.value.trim() || shellLabelFor(r.cmd.value),
        command: r.cmd.value.trim()
      }));

  const shellSel = el('select');
  // Rebuilt as the rows change, so a shell added here can be made the default
  // without closing and reopening the dialog.
  const syncShellSel = () => {
    const prev = shellSel.value || state.shellId;
    const list = [...sys.shells, ...readCustomShells()];
    shellSel.innerHTML = '';
    for (const s of list) {
      const o = el('option', null, s.label);
      o.value = s.id;
      shellSel.appendChild(o);
    }
    shellSel.value = list.some((s) => s.id === prev) ? prev : (list[0] && list[0].id) || '';
  };

  const addShellBtn = el('button', 'tb-btn', '＋ Add custom shell');
  shellsBox.appendChild(addShellBtn);

  const addShellRow = (s = {}) => {
    const row = el('div', 'shell-row');
    const name = el('input', 'shell-name');
    name.placeholder = 'Name';
    name.spellcheck = false;
    name.value = s.label || '';
    const cmd = el('input', 'shell-cmd');
    cmd.placeholder = 'wsl.exe -d Ubuntu';
    cmd.spellcheck = false;
    cmd.value = s.command || '';
    const entry = { id: s.id || 'custom:' + uid(), name, cmd, removed: false };
    const del = el('button', 'tb-btn danger', '✕');
    del.title = 'Remove this shell';
    del.onclick = () => {
      entry.removed = true;
      row.remove();
      syncShellSel();
    };
    name.oninput = syncShellSel;
    cmd.oninput = syncShellSel;
    row.append(name, cmd, del);
    shellsBox.insertBefore(row, addShellBtn);
    shellRows.push(entry);
    return entry;
  };

  addShellBtn.onclick = () => addShellRow().name.focus();
  for (const s of state.customShells || []) addShellRow(s);
  syncShellSel();
  mkRow(
    'Custom shells & commands',
    'Each one appears in both places a terminal offers: the command dropdown, and the shell picker in its header',
    shellsBox,
    true
  );

  mkRow('Default shell', 'Used by new terminals', shellSel);

  const fontSize = el('input');
  fontSize.type = 'number';
  fontSize.min = '8';
  fontSize.max = '28';
  fontSize.value = state.fontSize;
  fontSize.style.width = '70px';
  mkRow('Font size', 'Ctrl+= / Ctrl+- also work', fontSize);

  const fontFamily = el('input');
  fontFamily.value = state.fontFamily;
  fontFamily.style.width = '240px';
  mkRow('Font family', 'Any monospace font installed on this PC', fontFamily);

  const scrollback = el('input');
  scrollback.type = 'number';
  scrollback.min = '1000';
  scrollback.max = '200000';
  scrollback.step = '1000';
  scrollback.value = state.scrollback;
  scrollback.style.width = '90px';
  mkRow('Scrollback lines', 'Applies to new terminals', scrollback);

  const autoRun = el('input');
  autoRun.type = 'checkbox';
  autoRun.checked = state.autoRunOnStart;
  mkRow('Auto-run commands on launch', 'Start each saved agent when the app opens', autoRun);

  const confirmClose = el('input');
  confirmClose.type = 'checkbox';
  confirmClose.checked = state.confirmClose;
  mkRow('Confirm before closing a live terminal', '', confirmClose);

  const ok = await showModal({
    title: 'Settings',
    body,
    buttons: [
      { label: 'Save', value: true, accent: true },
      { label: 'Cancel', value: false }
    ]
  });
  if (!ok) return;

  state.customShells = readCustomShells();
  state.shellId = shellSel.value;
  // A default pointing at a shell that was just removed falls back to the first.
  if (!allShells().some((s) => s.id === state.shellId)) {
    state.shellId = (allShells()[0] || {}).id || null;
  }
  for (const p of panes.values()) {
    p.syncShellBtn();
    p.syncAgentOptions();
  }
  state.fontSize = Math.max(8, Math.min(28, parseInt(fontSize.value, 10) || 13));
  state.fontFamily = fontFamily.value.trim() || DEFAULTS.fontFamily;
  state.scrollback = Math.max(1000, parseInt(scrollback.value, 10) || 10000);
  state.autoRunOnStart = autoRun.checked;
  state.confirmClose = confirmClose.checked;
  applyFont();
  persist();
  toast('Settings saved');
}

function applyFont() {
  for (const p of panes.values()) {
    if (!p.term) continue;
    p.term.options.fontSize = state.fontSize;
    p.term.options.fontFamily = state.fontFamily;
    p.refit();
  }
}

function bumpFont(delta) {
  state.fontSize = Math.max(8, Math.min(28, state.fontSize + delta));
  applyFont();
  persist();
}

/* ------------------------------- shortcuts ------------------------------- */

function wireShortcuts() {
  window.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && /^[1-9]$/.test(e.key)) {
      const list = [...panes.values()];
      const p = list[parseInt(e.key, 10) - 1];
      if (p) {
        e.preventDefault();
        setActive(p.id);
        p.focus();
      }
      return;
    }
    if (e.ctrlKey && e.shiftKey && e.key === 'Enter') {
      e.preventDefault();
      const p = activePane();
      if (p) p.run();
    }
    if (e.key === 'Escape') closeMenu();
  });

  api.onMenu((action) => {
    const p = activePane();
    switch (action) {
      case 'new-pane':
        return void addPane({ cwd: p ? p.cwd : sys.home });
      case 'new-pane-folder':
        return void $('#addFolder').click();
      case 'close-pane':
        return void (p && closePane(p.id));
      case 'restart-pane':
        return void (p && p.restart());
      case 'zoom-pane':
        return void (p && toggleZoom(p.id));
      case 'find':
        return void (p && p.toggleFind(true));
      case 'focus-broadcast':
        return void $('#bcInput').focus();
      case 'font-bigger':
        return bumpFont(1);
      case 'font-smaller':
        return bumpFont(-1);
    }
  });

  window.addEventListener('resize', debounce(() => {
    for (const p of panes.values()) p.refit();
  }, 80));

  // Dropping a folder on empty grid space opens a new terminal there.
  const g = grid();
  g.addEventListener('dragover', (e) => {
    e.preventDefault();
    g.classList.add('drop-target');
  });
  g.addEventListener('dragleave', () => g.classList.remove('drop-target'));
  g.addEventListener('drop', async (e) => {
    e.preventDefault();
    g.classList.remove('drop-target');
    if (e.target.closest('.pane')) return;
    for (const file of e.dataTransfer.files) {
      const p = api.pathForFile(file);
      if (!p) continue;
      const info = await api.fsx.inspect(p);
      const dir = info.isDir ? p : dirName(p);
      rememberDir(dir);
      await addPane({ cwd: dir, title: baseName(dir) });
    }
  });
}

/* --------------------------------- boot ---------------------------------- */

async function boot() {
  sys = plain(await api.sys.info());

  const saved = plain(await api.store.load());
  state = { ...DEFAULTS, ...(saved || {}) };
  if (!Array.isArray(state.panes)) state.panes = [];
  if (!Array.isArray(state.customShells)) state.customShells = [];
  if (!state.shellId && allShells()[0]) state.shellId = allShells()[0].id;

  $('#gridCols').value = state.gridCols || 'auto';

  api.pty.onData(({ id, data }) => {
    const p = panes.get(id);
    if (p) p.onData(data);
  });
  api.pty.onExit(({ id, exitCode }) => {
    const p = panes.get(id);
    if (p) p.onExit(exitCode);
  });

  wireToolbar();
  wireShortcuts();

  if (state.panes.length) {
    for (const cfg of state.panes) await addPane(cfg, { start: true, run: state.autoRunOnStart });
  } else {
    await addPane({ cwd: sys.home, agent: 'claude' });
    await addPane({ cwd: sys.home, agent: 'shell' });
  }

  applyGrid();
  updateStats();
  updateBroadcastCount();
}

boot().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('AI Swarm startup failed:', err && err.stack ? err.stack : err);
  document.body.innerHTML = `<pre style="padding:20px;color:#f85149;white-space:pre-wrap">Startup failed:\n${
    err && err.stack ? err.stack : err
  }</pre>`;
});
