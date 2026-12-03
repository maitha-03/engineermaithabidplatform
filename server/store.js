'use strict';
// Tiny JSON-file datastore. Everything lives in memory and is flushed to data/db.json
// (atomic write via temp file + rename). Good for a single user / a few thousand jobs.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');
const EMPTY = { jobs: [], profiles: [], applications: [], runs: [], settings: {} };

let db = null;
let timer = null;

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  try {
    db = { ...structuredClone(EMPTY), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('[store] could not read db.json, starting empty:', e.message);
    db = structuredClone(EMPTY);
  }
  return db;
}

function flush() {
  if (!db) return;
  clearTimeout(timer);
  timer = null;
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
}

// At most one write every 3 seconds: the file is ~25 MB, and writing it after every small change
// (thousands of jobs being checked) kept the server too busy to answer pages.
function save() {
  if (timer) return; // a write is already scheduled and will include this change
  timer = setTimeout(() => {
    try { flush(); } catch (e) { console.error('[store] save failed:', e.message); }
  }, 3000);
}

module.exports = {
  get db() { return db || load(); },
  load,
  save,
  flush,
  id: () => crypto.randomUUID(),
  FILE,
};
