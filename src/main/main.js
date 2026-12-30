'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { PtyManager, detectShells, defaultShell } = require('./pty-manager');
const { Store } = require('./store');

const isDev = process.argv.includes('--dev');

/** @type {BrowserWindow|null} */
let win = null;
/** @type {PtyManager|null} */
let ptys = null;
/** @type {Store|null} */
let store = null;

function createWindow() {
  const saved = (store && store.read({}).window) || {};
  win = new BrowserWindow({
    width: saved.width || 1600,
    height: saved.height || 980,
    x: Number.isInteger(saved.x) ? saved.x : undefined,
    y: Number.isInteger(saved.y) ? saved.y : undefined,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#0d1117',
    title: 'AI Swarm',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  });

  win.once('ready-to-show', () => {
    if (saved.maximized) win.maximize();
    win.show();
    if (isDev) win.webContents.openDevTools({ mode: 'detach' });
  });

  // The renderer owns the rest of the file, so merge rather than overwrite.
  win.on('close', () => {
    const bounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
    const data = store.read({});
    data.window = { ...bounds, maximized: win.isMaximized() };
    store.write(data);
  });

  win.on('closed', () => {
    win = null;
  });

  // Never let the terminal navigate away or spawn extra windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  if (isDev) {
    win.webContents.on('console-message', (e) => {
      // eslint-disable-next-line no-console
      console.log(`[renderer:${e.level}] ${e.message} (${e.sourceId}:${e.lineNumber})`);
    });
  }

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

function buildMenu() {
  const send = (channel) => () => win && win.webContents.send(channel);
  const template = [
    {
      label: 'Swarm',
      submenu: [
        { label: 'New Terminal', accelerator: 'CmdOrCtrl+Shift+T', click: send('menu:new-pane') },
        { label: 'New Terminal from Folder…', accelerator: 'CmdOrCtrl+Shift+O', click: send('menu:new-pane-folder') },
        { label: 'Close Terminal', accelerator: 'CmdOrCtrl+Shift+W', click: send('menu:close-pane') },
        { type: 'separator' },
        { label: 'Restart Terminal', accelerator: 'CmdOrCtrl+Shift+R', click: send('menu:restart-pane') },
        { label: 'Zoom Terminal', accelerator: 'CmdOrCtrl+Shift+M', click: send('menu:zoom-pane') },
        { label: 'Find in Terminal', accelerator: 'CmdOrCtrl+Shift+F', click: send('menu:find') },
        { type: 'separator' },
        { label: 'Focus Broadcast Bar', accelerator: 'CmdOrCtrl+Shift+B', click: send('menu:focus-broadcast') },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Bigger Text', accelerator: 'CmdOrCtrl+=', click: send('menu:font-bigger') },
        { label: 'Smaller Text', accelerator: 'CmdOrCtrl+-', click: send('menu:font-smaller') },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { role: 'togglefullscreen' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function gitBranch(dir) {
  try {
    let head = path.join(dir, '.git', 'HEAD');
    if (!fs.existsSync(head)) {
      // Worktrees / submodules use a `.git` file pointing at the real gitdir.
      const dotGit = path.join(dir, '.git');
      if (fs.existsSync(dotGit) && fs.statSync(dotGit).isFile()) {
        const m = /gitdir:\s*(.+)/.exec(fs.readFileSync(dotGit, 'utf8'));
        if (m) head = path.join(path.resolve(dir, m[1].trim()), 'HEAD');
      }
    }
    if (!fs.existsSync(head)) return null;
    const raw = fs.readFileSync(head, 'utf8').trim();
    const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(raw);
    return ref ? ref[1] : raw.slice(0, 7);
  } catch {
    return null;
  }
}

function inspectDir(p) {
  const out = { path: p, exists: false, isDir: false, name: '', branch: null };
  try {
    const st = fs.statSync(p);
    out.exists = true;
    out.isDir = st.isDirectory();
    out.name = path.basename(p) || p;
    if (out.isDir) out.branch = gitBranch(p);
  } catch {
    /* path is gone or unreadable */
  }
  return out;
}

app.whenReady().then(() => {
  store = new Store(app.getPath('userData'));
  createWindow();
  buildMenu();

  ptys = new PtyManager((channel, payload) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (ptys) ptys.killAll();
  app.quit();
});

app.on('before-quit', () => {
  if (ptys) ptys.killAll();
});

/* ------------------------------- IPC: pty -------------------------------- */

ipcMain.handle('pty:create', (_e, opts) => {
  try {
    return ptys.create(opts);
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
});
ipcMain.on('pty:write', (_e, { id, data }) => ptys && ptys.write(id, data));
ipcMain.on('pty:resize', (_e, { id, cols, rows }) => ptys && ptys.resize(id, cols, rows));
ipcMain.on('pty:kill', (_e, { id }) => ptys && ptys.kill(id));

/* ------------------------------ IPC: system ------------------------------ */

ipcMain.handle('sys:info', () => ({
  home: os.homedir(),
  platform: process.platform,
  shells: detectShells(),
  defaultShell: defaultShell(),
  versions: { electron: process.versions.electron, node: process.versions.node, app: app.getVersion() },
  userData: app.getPath('userData')
}));

ipcMain.handle('dialog:pickFolder', async (_e, { defaultPath, multi } = {}) => {
  const props = ['openDirectory', 'createDirectory'];
  if (multi) props.push('multiSelections');
  const res = await dialog.showOpenDialog(win, {
    title: 'Choose working directory',
    defaultPath: defaultPath && fs.existsSync(defaultPath) ? defaultPath : os.homedir(),
    properties: props
  });
  if (res.canceled) return [];
  return res.filePaths;
});

ipcMain.handle('fs:inspect', (_e, p) => inspectDir(p));

ipcMain.handle('fs:subdirs', (_e, p) => {
  try {
    return fs
      .readdirSync(p, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
      .map((d) => path.join(p, d.name))
      .slice(0, 200);
  } catch {
    return [];
  }
});

ipcMain.handle('shell:open', (_e, p) => shell.openPath(p));
ipcMain.handle('shell:reveal', (_e, p) => shell.showItemInFolder(p));

/* ------------------------------- IPC: store ------------------------------ */

ipcMain.handle('store:load', () => store.read({}));
ipcMain.handle('store:save', (_e, data) => store.write(data));
