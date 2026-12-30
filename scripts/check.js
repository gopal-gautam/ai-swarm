#!/usr/bin/env node
'use strict';

/**
 * `npm run check` - the whole test suite, and deliberately dependency-free.
 *
 * There is no unit-testable core here: the app is an Electron shell around a
 * PTY and xterm.js, and the bugs that actually happen (a shell that will not
 * restart, a paste that arrives twice) only show up against a real terminal.
 * So CI checks the things a machine can check honestly - every file parses,
 * nothing references a file that is missing, and the metadata a release
 * depends on is present - and leaves the rest to manual testing.
 */

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const failures = [];
const ok = (msg) => console.log('  ok   ' + msg);
const fail = (msg) => {
  failures.push(msg);
  console.log('  FAIL ' + msg);
};

const rel = (p) => path.relative(root, p).replace(/\\/g, '/');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

console.log('\nJavaScript parses');
const jsDirs = ['src', 'bin', 'scripts'].map((d) => path.join(root, d)).filter(fs.existsSync);
const jsFiles = jsDirs.flatMap((d) => walk(d)).filter((f) => f.endsWith('.js'));
if (!jsFiles.length) fail('no JavaScript found - is the checkout complete?');
for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    ok(rel(file));
  } catch (err) {
    fail(rel(file) + '\n       ' + String(err.stderr || err.message).trim().split('\n').slice(0, 3).join('\n       '));
  }
}

console.log('\nJSON parses');
for (const file of ['package.json'].map((f) => path.join(root, f))) {
  if (!fs.existsSync(file)) continue;
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'));
    ok(rel(file));
  } catch (err) {
    fail(rel(file) + ' - ' + err.message);
  }
}

console.log('\nRenderer assets resolve');
const htmlPath = path.join(root, 'src/renderer/index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
  .map((m) => m[1])
  .filter((h) => !/^(https?:|data:|#)/.test(h));
for (const ref of refs) {
  const target = path.resolve(path.dirname(htmlPath), ref.split(/[?#]/)[0]);
  if (fs.existsSync(target)) ok(ref);
  else fail('index.html references a missing file: ' + ref);
}

console.log('\nPackage metadata');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const field of ['name', 'version', 'description', 'license', 'repository', 'main', 'bin', 'files']) {
  if (pkg[field]) ok(field);
  else fail('package.json is missing "' + field + '"');
}
if (fs.existsSync(path.join(root, pkg.main))) ok('main -> ' + pkg.main);
else fail('package.json "main" points at a missing file: ' + pkg.main);
for (const target of Object.values(pkg.bin || {})) {
  if (fs.existsSync(path.join(root, target))) ok('bin -> ' + target);
  else fail('package.json "bin" points at a missing file: ' + target);
}
// Every path in "files" ships to npm; a typo here silently publishes an empty
// package, which you only notice after the version is burned.
for (const entry of pkg.files || []) {
  if (fs.existsSync(path.join(root, entry.replace(/\/$/, '')))) ok('files -> ' + entry);
  else fail('package.json "files" lists something that does not exist: ' + entry);
}
if (pkg.dependencies && pkg.dependencies.electron) {
  fail('electron must stay out of "dependencies" - electron-builder refuses to build otherwise');
} else {
  ok('electron is not in "dependencies"');
}

console.log('\nRepository hygiene');
for (const required of ['LICENSE', 'README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md']) {
  if (fs.existsSync(path.join(root, required))) ok(required);
  else fail('missing ' + required);
}

console.log('');
if (failures.length) {
  console.error(failures.length + ' check' + (failures.length === 1 ? '' : 's') + ' failed.\n');
  process.exit(1);
}
console.log('All checks passed.\n');
