'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Tiny JSON file store in the Electron userData folder.
 * Writes are atomic-ish (temp file + rename) so a crash mid-save cannot leave
 * a truncated workspace behind.
 */
class Store {
  constructor(dir, filename = 'workspace.json') {
    this.file = path.join(dir, filename);
    this.dir = dir;
  }

  read(fallback = {}) {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  write(data) {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
      return true;
    } catch (err) {
      return { error: String(err && err.message ? err.message : err) };
    }
  }
}

module.exports = { Store };
