'use strict';
// One-off fetch from the command line:  npm run fetch   (or: npm run fetch -- linkedin hiringcafe)
// Stop the server first: both processes write data/db.json.
require('dotenv').config();
const store = require('./store');
const { runFetch } = require('./fetcher');

store.load();
const only = process.argv.slice(2);

runFetch({ trigger: 'cli', only: only.length ? only : undefined })
  .then((run) => {
    store.flush();
    console.log('\nStatus:', run.status);
    console.table(Object.fromEntries(Object.entries(run.sources).map(([k, v]) => [k, { status: v.status, fetched: v.fetched, new: v.new, duplicates: v.duplicates, older: v.skippedOld, error: v.error || '' }])));
    process.exit(run.status === 'failed' ? 1 : 0);
  })
  .catch((e) => { console.error(e); process.exit(1); });
