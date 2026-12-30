'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const listeners = { data: new Set(), exit: new Set() };

ipcRenderer.on('pty:data', (_e, payload) => listeners.data.forEach((fn) => fn(payload)));
ipcRenderer.on('pty:exit', (_e, payload) => listeners.exit.forEach((fn) => fn(payload)));

const MENU_CHANNELS = [
  'menu:new-pane',
  'menu:new-pane-folder',
  'menu:close-pane',
  'menu:restart-pane',
  'menu:zoom-pane',
  'menu:find',
  'menu:focus-broadcast',
  'menu:font-bigger',
  'menu:font-smaller'
];

contextBridge.exposeInMainWorld('swarm', {
  pty: {
    create: (opts) => ipcRenderer.invoke('pty:create', opts),
    write: (id, data) => ipcRenderer.send('pty:write', { id, data }),
    resize: (id, cols, rows) => ipcRenderer.send('pty:resize', { id, cols, rows }),
    kill: (id) => ipcRenderer.send('pty:kill', { id }),
    // These must not return the Set — a Set cannot cross the context bridge.
    onData: (fn) => {
      listeners.data.add(fn);
    },
    onExit: (fn) => {
      listeners.exit.add(fn);
    }
  },
  sys: {
    info: () => ipcRenderer.invoke('sys:info')
  },
  dialog: {
    pickFolder: (defaultPath, multi = false) => ipcRenderer.invoke('dialog:pickFolder', { defaultPath, multi })
  },
  fsx: {
    inspect: (p) => ipcRenderer.invoke('fs:inspect', p),
    subdirs: (p) => ipcRenderer.invoke('fs:subdirs', p)
  },
  os: {
    open: (p) => ipcRenderer.invoke('shell:open', p),
    reveal: (p) => ipcRenderer.invoke('shell:reveal', p)
  },
  store: {
    load: () => ipcRenderer.invoke('store:load'),
    save: (data) => ipcRenderer.invoke('store:save', data)
  },
  // Electron >= 32 removed File.path; this is the supported replacement.
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  onMenu: (fn) => {
    MENU_CHANNELS.forEach((ch) => ipcRenderer.on(ch, () => fn(ch.replace('menu:', ''))));
  }
});
