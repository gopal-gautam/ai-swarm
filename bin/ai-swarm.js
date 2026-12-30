#!/usr/bin/env node
'use strict';

/**
 * CLI entry point for the globally installed package (`npm i -g ai-swarm`).
 *
 * Electron is a peerDependency rather than a dependency: electron-builder
 * refuses to build when it sits in `dependencies`, but npm 7+ installs peers
 * automatically, so a global install still ends up with a usable binary.
 */

const { spawn } = require('node:child_process');
const path = require('node:path');

const appRoot = path.join(__dirname, '..');
const argv = process.argv.slice(2);

if (argv.includes('--version') || argv.includes('-v')) {
  console.log(require(path.join(appRoot, 'package.json')).version);
  process.exit(0);
}

if (argv.includes('--help') || argv.includes('-h')) {
  console.log(
    [
      'ai-swarm - a grid of real terminals for running AI coding CLIs side by side',
      '',
      'Usage: ai-swarm [options]',
      '',
      '  --dev        open with DevTools attached (stays in the foreground)',
      '  --wait       keep this console attached to the app',
      '  -v, --version',
      '  -h, --help',
      '',
      'Everything else is forwarded to Electron.'
    ].join('\n')
  );
  process.exit(0);
}

if (process.platform !== 'win32') {
  console.error('ai-swarm needs Windows: the terminals are backed by ConPTY.');
  process.exit(1);
}

let electron;
try {
  electron = require('electron');
} catch {
  electron = null;
}

if (typeof electron !== 'string') {
  console.error(
    [
      'Electron was not found next to ai-swarm.',
      '',
      'Your npm is probably older than 7, which does not install peer',
      'dependencies. Install it alongside and try again:',
      '',
      '    npm i -g electron',
      ''
    ].join('\n')
  );
  process.exit(1);
}

// Staying attached is only useful when you want the logs; otherwise hand the
// prompt straight back and let the window live on its own.
const attached = argv.includes('--dev') || argv.includes('--wait');
const args = [appRoot, ...argv.filter((a) => a !== '--wait')];

const child = spawn(electron, args, {
  stdio: attached ? 'inherit' : 'ignore',
  detached: !attached,
  windowsHide: false
});

if (attached) {
  child.on('exit', (code) => process.exit(code === null ? 1 : code));
} else {
  child.unref();
}
