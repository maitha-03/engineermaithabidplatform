'use strict';
const cron = require('node-cron');
const store = require('./store');
const { getSettings } = require('./settings');
const { runFetch, getCurrentRun } = require('./fetcher');

let task = null;
let nextCache = { at: 0, value: null, key: '' };

function plan(s = getSettings()) {
  const [h, m] = s.fetchTime.split(':').map(Number);
  const step = { daily: 24, '12h': 12, '6h': 6, '1h': 1 }[s.frequency] || 24;
  const hours = [];
  for (let x = h % step; x < 24; x += step) hours.push(x);
  return { hours, minute: m, expr: `${m} ${hours.join(',')} * * *`, timezone: s.timezone };
}

function describe() {
  const s = getSettings();
  const p = plan(s);
  const label = s.frequency === 'daily' ? `Daily at ${s.fetchTime}`
    : s.frequency === '1h' ? `Every hour at :${s.fetchTime.split(':')[1]}`
      : `Every ${s.frequency.replace('h', ' hours')} from ${s.fetchTime}`;
  return { ...p, frequency: s.frequency, fetchTime: s.fetchTime, label: `${label} (${s.timezone})` };
}

/** Next run time as ISO string, computed in the configured timezone. */
function nextRun() {
  const p = plan();
  const key = `${p.expr}|${p.timezone}`;
  if (nextCache.key === key && Date.now() - nextCache.at < 30000 && nextCache.value && Date.parse(nextCache.value) > Date.now()) return nextCache.value;
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: p.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  let t = Math.ceil((Date.now() + 1000) / 60000) * 60000;
  let value = null;
  for (let i = 0; i < 1500; i++, t += 60000) {
    const parts = fmt.formatToParts(t);
    const hh = Number(parts.find((x) => x.type === 'hour').value) % 24;
    const mm = Number(parts.find((x) => x.type === 'minute').value);
    if (mm === p.minute && p.hours.includes(hh)) { value = new Date(t).toISOString(); break; }
  }
  nextCache = { at: Date.now(), value, key };
  return value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function trigger(kind, opts = {}) {
  // A quick live check finishes within a minute or so: wait for it instead of skipping the full fetch.
  for (let i = 0; i < 360 && getCurrentRun()?.live; i++) await sleep(1000);
  if (getCurrentRun()) return console.log('[scheduler] skipped: a fetch is already running');
  runFetch({ trigger: kind, ...opts }).catch((e) => console.error('[scheduler]', e.message));
}

// Live: every minute, LinkedIn and Jobright are checked for jobs posted in the last few minutes.
let liveTimer = null;
let liveCount = 0;
function liveTick() {
  if (getCurrentRun()) return; // a full fetch is running and covers it
  liveCount++;
  // RemoteYeah joins every 5th live check; the company job boards (Greenhouse, Lever, Workday ...)
  // and the other job sites every 10th, so every platform is checked within 10 minutes.
  const liveExtra = [
    ...(liveCount % 5 === 0 ? ['remoteyeah', 'workable', 'smartrecruiters', 'careers'] : []),
    ...(liveCount % 10 === 0 ? ['jobicy', 'jobspresso', 'himalayas', 'remoteok', 'weworkremotely', 'remotive', 'workingnomads', 'ycombinator', 'mygreenhouse'] : []),
  ];
  runFetch({ trigger: 'live', live: true, liveExtra }).catch((e) => console.error('[live]', e.message));
}

function start() {
  stop();
  const p = plan();
  task = cron.schedule(p.expr, () => trigger('scheduled'), { timezone: p.timezone });
  if ((process.env.LIVE_FETCH || 'on').toLowerCase() !== 'off') liveTimer = setInterval(liveTick, 60000);
  nextCache.key = '';
  console.log(`[scheduler] ${describe().label} → cron "${p.expr}"; next run ${nextRun()}`);
}

function stop() {
  if (task) { task.stop(); task = null; }
  if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
}

/**
 * On server start: fetch right away (default). The run looks back over the whole time the server was
 * off (since the last successful fetch, up to 48h), so jobs posted meanwhile are picked up.
 * RUN_ON_START=never disables it (e.g. while testing).
 */
function catchUpOnStart() {
  const mode = (process.env.RUN_ON_START || 'always').toLowerCase();
  if (mode === 'never') return;
  const last = store.db.runs.find((r) => (r.status === 'completed' || r.status === 'completed_with_errors') && !r.partial);
  const offFor = last ? Math.round((Date.now() - Date.parse(last.startedAt)) / 60000) : null;
  // Every start: sweep ALL platforms for everything posted in the past 24 hours (or the whole time the
  // system was off, up to 48h). Jobs already in the pool are skipped; new ones are added as each search
  // finishes, then checked (company link, fully remote, page opens/scrolls) and shown as they pass.
  // LinkedIn protects itself: if it was fully swept recently, it only looks back to that sweep.
  // Jobs posted in the past 7 days are taken in: if no 7-day sweep ran in the last 20 hours, this one is it.
  const lastWeek = store.db.runs.find((r) => (r.status === 'completed' || r.status === 'completed_with_errors') && !r.partial && (r.lookbackHours || 0) >= require("./settings").getSettings().retentionHours);
  const weekDue = !lastWeek || Date.now() - Date.parse(lastWeek.startedAt) > 20 * 36e5;
  const win = require("./settings").getSettings().retentionHours || 168;
  const hours = weekDue ? win : Math.min(win, Math.max(24, offFor != null ? Math.ceil(offFor / 60 + 0.5) : 24));
  console.log(`[scheduler] server started: sweeping all platforms for jobs posted in the past ${hours}h${offFor != null ? ` (last fetch ${offFor} min ago)` : ''}`);
  setTimeout(() => trigger('startup', { hours }), 3000);
}

module.exports = { start, stop, describe, nextRun, catchUpOnStart };
