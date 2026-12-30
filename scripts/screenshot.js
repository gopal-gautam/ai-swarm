#!/usr/bin/env node
'use strict';

/**
 * Regenerate `docs/screenshot.png` from a synthetic workspace.
 *
 * Taking the README shot by hand means photographing whatever happens to be on
 * your screen, which is how the first one ended up publishing a home directory
 * and a username. This drives a throwaway profile instead: demo folders under
 * a scratch directory, a workspace file written into a temporary
 * `--user-data-dir`, and a capture over the DevTools protocol. Nothing about
 * the machine it runs on ends up in the image.
 *
 *     npm run screenshot
 *
 * The capture goes through CDP rather than a desktop screen grab so it also
 * works over RDP, in a locked session, and from CI.
 */

const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const electron = require(path.join(root, 'node_modules/electron'));
const PORT = Number(process.env.SCREENSHOT_PORT || 9222);
const scratch = path.join(os.tmpdir(), 'ai-swarm-screenshot');
const profile = path.join(scratch, 'profile');
const out = path.join(root, 'docs', 'screenshot.png');

/**
 * The demo folders show up in the shot twice over - in each tile's breadcrumb
 * and in its shell prompt - so they cannot live under the temp directory, whose
 * path on Windows starts with the username. The drive root is the one neutral
 * place; fall back to temp with a warning if it is not writable.
 */
function pickDemoRoot() {
  const preferred = path.join(path.parse(root).root, 'ai-swarm-demo');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    console.warn(
      'Warning: cannot write to ' + preferred + ', falling back to the temp directory.\n' +
        '         The screenshot will contain your username - do not commit it.'
    );
    return path.join(scratch, 'demo');
  }
}

const demoRoot = pickDemoRoot();

// Four projects, four different agents - the thing the app is for.
const PANES = [
  { dir: 'api-service', agent: 'claude', command: 'claude', branch: 'main' },
  { dir: 'web-app', agent: 'codex', command: 'codex', branch: 'feature/checkout' },
  { dir: 'mobile-client', agent: 'gemini', command: 'gemini', branch: null },
  { dir: 'docs-site', agent: 'opencode', command: 'opencode', branch: 'main' }
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = { stdio: 'ignore' };

function makeDemoFolders() {
  fs.rmSync(demoRoot, { recursive: true, force: true });
  for (const pane of PANES) {
    const dir = path.join(demoRoot, pane.dir);
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'README.md'), '# ' + pane.dir + '\n');
    if (!pane.branch) continue;
    // `git init -b` needs git 2.28+; this spelling works on every version.
    execFileSync('git', ['init', '--quiet'], { cwd: dir, ...quiet });
    execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/' + pane.branch], { cwd: dir, ...quiet });
  }
}

function writeWorkspace() {
  fs.rmSync(profile, { recursive: true, force: true });
  fs.mkdirSync(profile, { recursive: true });
  const cwdOf = (pane) => path.join(demoRoot, pane.dir);
  fs.writeFileSync(
    path.join(profile, 'workspace.json'),
    JSON.stringify(
      {
        version: 1,
        gridCols: '2',
        fontSize: 13,
        fontFamily: '"Cascadia Mono", "JetBrains Mono", Consolas, monospace',
        scrollback: 10000,
        shellId: null,
        autoRunOnStart: false,
        confirmClose: true,
        window: { width: 1600, height: 980 },
        recentDirs: PANES.map(cwdOf),
        panes: PANES.map((pane, i) => ({
          id: 'demo' + (i + 1),
          title: pane.dir,
          titleLocked: false,
          cwd: cwdOf(pane),
          agent: pane.agent,
          command: pane.command,
          shellId: null,
          broadcast: true
        }))
      },
      null,
      2
    )
  );
}

async function waitForRenderer() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      const page = list.find((t) => t.type === 'page' && /index\.html/.test(t.url));
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      /* the port is not listening yet */
    }
    await sleep(500);
  }
  throw new Error('the DevTools protocol never came up on port ' + PORT);
}

function cdp(wsUrl, method, params = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(method + ' timed out'));
    }, 30000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== 1) return;
      clearTimeout(timer);
      ws.close();
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('could not talk to the renderer on port ' + PORT));
    };
  });
}

(async () => {
  makeDemoFolders();
  writeWorkspace();
  console.log('demo workspace prepared in ' + scratch);

  const child = spawn(electron, [root, '--user-data-dir=' + profile, '--remote-debugging-port=' + PORT], quiet);

  try {
    const ws = await waitForRenderer();
    // Let all four PTYs spawn and draw their first prompt.
    await sleep(9000);

    // Fill the tiles with real output by using the broadcast bar rather than
    // running each pane's command: the point of the shot is that those boxes
    // are holding claude / codex / gemini / opencode.
    await cdp(ws, 'Runtime.evaluate', {
      expression: `(() => {
        const box = document.querySelector('#bcInput');
        box.value = 'ls';
        box.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#bcSend').click();
      })()`
    });
    await sleep(3500);

    const { data } = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(data, 'base64'));
    console.log('wrote ' + path.relative(root, out) + ' (' + fs.statSync(out).size + ' bytes)');
  } finally {
    try {
      child.kill();
    } catch {
      /* already gone */
    }
    await sleep(500);
    fs.rmSync(scratch, { recursive: true, force: true });
    fs.rmSync(demoRoot, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error('Screenshot failed: ' + err.message);
  process.exit(1);
});
