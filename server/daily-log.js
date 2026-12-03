// Jobs per day: a permanent record of every job that appeared on the job board (passed all the checks),
// grouped by the US Eastern date it was POSTED on the site. Jobs leave the board 7 days after they were added, but this
// log keeps them, so each day's count and list stay available ("25/11/2026 - 200 jobs").
const store = require('./store');
const verifier = require('./link-verifier');
const { getSettings } = require('./settings');
const { isReposter } = require('./sources/util');

const KEEP_DAYS = 120; // job lists kept this long; the per-day counts are kept forever

const db = () => store.db;
const norm = (s) => String(s || '').toLowerCase().replace(/\W+/g, ' ').trim();
// One posting = one apply link; job-site links (no company link) = the same title at the same company.
const linkKey = (j) => (j.applyType !== 'external'
  ? `site|${norm(j.title)}|${norm(j.company)}`
  : String(j.applyUrl || j.id).replace(/#careers$/, '').replace(/\/+$/, '').toLowerCase());
const onBoard = (j) => (j.applyType === 'external' || verifier.isJobSiteLink(j)) && !j.easyApply && verifier.isVerified(j) && !isReposter(j.applyUrl || j.url);

function dayOf(iso) {
  const tz = getSettings().timezone || 'America/New_York';
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

function state() {
  const d = db();
  if (!Array.isArray(d.addedLog)) d.addedLog = [];
  if (!d.addedDaily || typeof d.addedDaily !== 'object') d.addedDaily = {};
  return d;
}

/** Record every job that is on the board and not logged yet. Cheap; safe to call often. */
function record() {
  const d = state();
  // Once: file every logged job under the date it was POSTED on the site (was: the date it was fetched).
  if (!d.addedByPosted) {
    const byId = new Map(d.jobs.map((j) => [j.id, j]));
    for (const e of d.addedLog) {
      const p = e.postedAt || byId.get(e.id)?.postedAt;
      if (p) e.postedAt = p;
      e.day = dayOf(e.postedAt || e.at);
    }
    d.addedDaily = {};
    for (const e of d.addedLog) d.addedDaily[e.day] = (d.addedDaily[e.day] || 0) + 1;
    d.addedByPosted = true;
    store.save();
  }
  const first = !d.addedLogInit;
  const keys = new Set(d.addedLog.map((e) => e.key));
  let n = 0;
  for (const j of d.jobs) {
    if (j.boardAt || !onBoard(j)) continue;
    // First run: jobs already on the board get the time they got there (best known), not "now".
    const at = first
      ? [j.pageCheckedAt, j.resolvedAt, j.firstSeenAt].filter(Boolean).sort().pop() || new Date().toISOString()
      : new Date().toISOString();
    j.boardAt = at;
    const key = linkKey(j);
    if (keys.has(key)) continue; // same posting already counted (re-fetched or re-checked)
    keys.add(key);
    // Filed under the day the job was posted on the site: a job LinkedIn posted 6 days ago that was
    // fetched just now goes to that day, not today.
    const day = dayOf(j.postedAt || at);
    d.addedDaily[day] = (d.addedDaily[day] || 0) + 1;
    d.addedLog.push({
      id: j.id, key, at, day, postedAt: j.postedAt || undefined,
      title: j.title, company: j.company, companyLogo: j.companyLogo, location: j.location,
      country: j.country, source: j.source, manual: j.manual || undefined, applyUrl: j.applyUrl || j.url,
    });
    n++;
  }
  if (first) d.addedLogInit = new Date().toISOString();
  if (n || first) {
    const cutoff = Date.now() - KEEP_DAYS * 864e5;
    if (d.addedLog.length && Date.parse(d.addedLog[0].at) < cutoff) d.addedLog = d.addedLog.filter((e) => Date.parse(e.at) >= cutoff);
    store.save();
  }
  return n;
}

/** Per-day counts, newest first. */
function days() {
  record();
  const d = state();
  const out = Object.entries(d.addedDaily).map(([date, count]) => ({ date, count })).sort((a, b) => (a.date < b.date ? 1 : -1));
  return { today: dayOf(new Date().toISOString()), total: out.reduce((s, x) => s + x.count, 0), days: out, keepDays: KEEP_DAYS };
}

/** The jobs added on one date (YYYY-MM-DD), newest first, with whether each is still on the board. */
function jobsOn(date) {
  record();
  const live = new Map(db().jobs.filter(onBoard).map((j) => [j.id, j]));
  const rows = state().addedLog.filter((e) => e.day === date)
    .sort((a, b) => ((a.postedAt || a.at) < (b.postedAt || b.at) ? 1 : -1))
    .map((e) => ({ ...e, onBoard: live.has(e.id) }));
  return { date, count: state().addedDaily[date] || 0, jobs: rows };
}

/** A job turned out not to meet the requirements after all: take it out of the log and the counts. */
function forget(ids) {
  const d = state();
  const set = new Set(ids);
  d.addedLog = d.addedLog.filter((e) => {
    if (!set.has(e.id)) return true;
    if (d.addedDaily[e.day] > 0) d.addedDaily[e.day]--;
    return false;
  });
}

/** One logged job (for the Apply button on a job that has since left the pool). */
const entry = (id) => state().addedLog.find((e) => e.id === id) || null;

module.exports = { record, days, jobsOn, forget, entry };
