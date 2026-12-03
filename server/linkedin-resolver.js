'use strict';
// Background checker for LinkedIn jobs. For each new LinkedIn job it opens the public job page
// (slowly, to respect rate limits) to learn: Easy Apply or company site? If company site and
// LinkedIn is connected, it reads the real company / ATS link through your signed-in session.
const store = require('./store');
const connections = require('./connections');
const { applyTypeFor, blockedRequirement, notRemoteSignal, canonicalJobUrl, resolveShortLink, isReposter } = require('./sources/util');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = { running: false, processed: 0, resolved: 0, easy: 0, pausedUntil: 0, lastError: null };
let loopPromise = null;

// LinkedIn jobs, plus jobs from other sources whose apply link was a LinkedIn posting.
const liId = (j) => j.linkedinId || (j.source === 'linkedin' ? j.externalId : null);
const byNewest = (a, b) => Date.parse(b.postedAt || b.firstSeenAt) - Date.parse(a.postedAt || a.firstSeenAt);
const pendingJobs = () => store.db.jobs.filter((j) => j.applyType === 'pending' && liId(j) && !j.demo).sort(byNewest);
// Already on the board but not fully screened yet (no description, or LinkedIn's Remote/Hybrid/On-site
// field never read): check remote-only, clearance and drug test.
const unscreenedJobs = () => store.db.jobs
  .filter((j) => j.applyType === 'external' && liId(j) && !j.workplaceCheckedAt && !j.demo)
  .sort(byNewest);

/** Hide the job if it isn't fully remote, or asks for a security clearance or a drug test. */
function screen(job, workplaceTypes) {
  job.screenedAt = new Date().toISOString();
  job.workplaceCheckedAt = job.screenedAt;
  if (workplaceTypes) job.linkedinWorkplace = workplaceTypes.map((t) => ({ 1: 'On-site', 2: 'Remote', 3: 'Hybrid' }[t] || t));
  // LinkedIn's own workplace field: 1 = On-site, 2 = Remote, 3 = Hybrid.
  // Label instead of reject (2026-11-27): Remote / Hybrid / Onsite from LinkedIn's own field, plus the
  // clearance / drug test / government flags. Only "Fully remote only" (Settings) still drops non-remote.
  require('./sources/util').tagJob(job, '', { linkedin: job.linkedinWorkplace });
  if (require('./settings').getSettings().criteria.remoteOnly && job.workplace !== 'Remote') {
    job.applyType = 'blocked'; job.blockedReason = 'not_remote'; state.blocked = (state.blocked || 0) + 1;
  }
}

/** Description only (job already has its company link): one call via your LinkedIn session, else the public page. */
async function screenOne(job) {
  const li = require('./sources/linkedin');
  const { applyDetail } = require('./fetcher');
  let description = null;
  let workplaceTypes = null;
  if (connections.get('linkedin').connected) {
    try { ({ description, workplaceTypes } = await li.resolveExternal(liId(job))); } catch (e) { if (e.status === 429) throw e; }
  }
  if (description) applyDetail(job, { description });
  else applyDetail(job, await li.fetchDetail(liId(job)));
  screen(job, workplaceTypes);
  store.save();
}

async function resolveOne(job) {
  const li = require('./sources/linkedin');
  const { applyDetail } = require('./fetcher');
  // Signed in: one call through your LinkedIn session gives the apply method, company link and description.
  if (connections.get('linkedin').connected) {
    try {
      let r = await li.resolveExternal(liId(job));
      // The "company link" is sometimes just another LinkedIn posting (a re-post): follow it once.
      const other = (r.url || '').match(/linkedin\.com\/jobs\/view\/(\d+)/);
      if (other && other[1] !== String(liId(job))) {
        const r2 = await li.resolveExternal(other[1]);
        r = { ...r2, description: r2.description || r.description, workplaceTypes: r2.workplaceTypes?.length ? r2.workplaceTypes : r.workplaceTypes };
      }
      if (r.description) applyDetail(job, { description: r.description });
      if (r.url && applyTypeFor(r.url) === 'external') { job.applyUrl = await resolveShortLink(canonicalJobUrl(r.url)); job.applyType = 'external'; state.resolved++; dropIfDuplicate(job); }
      else if (r.easy) { job.easyApply = true; job.applyType = 'easy'; state.easy++; }
      else if (r.url && isReposter(r.url)) { job.applyUrl = r.url; job.applyType = 'blocked'; job.blockedReason = 'reposter_site'; }
      if (job.applyType !== 'pending') {
        job.resolvedAt = new Date().toISOString();
        if (job.applyType === 'external') {
          screen(job, r.workplaceTypes);
          if (job.applyType === 'external') { try { require('./sources/careers').discover(job.applyUrl, 'linkedin'); } catch { /* ignore */ } }
        }
        store.save();
        return;
      }
      // Signed in but LinkedIn shows neither a company link nor Easy Apply (closed, or applies by
      // email): done with it. LinkedIn's public pages are not used, so they stay free for searching.
      job.applyType = 'unknown';
      job.resolvedAt = new Date().toISOString();
      store.save();
      return;
    } catch (e) {
      if (e.fatal) await confirmSignedOut();
      if (e.status === 429) throw e;
      if (connections.get('linkedin').connected) throw e; // a hiccup: counted as an error, not sent to the public pages
    }
  }
  const d = await li.fetchDetail(liId(job));
  applyDetail(job, d);
  if (d.externalUrl && applyTypeFor(d.externalUrl) === 'external') {
    job.applyUrl = await resolveShortLink(canonicalJobUrl(d.externalUrl));
    job.applyType = 'external';
    dropIfDuplicate(job);
  } else if (d.externalUrl && isReposter(d.externalUrl)) {
    job.applyUrl = d.externalUrl;
    job.applyType = 'blocked';
    job.blockedReason = 'reposter_site';
  } else if (d.applyMode === 'onsite') {
    job.easyApply = true;
    job.applyType = 'easy';
    state.easy++;
  } else if (d.applyMode === 'offsite') {
    job.applyType = 'offsite_unresolved';
    if (connections.get('linkedin').connected) {
      try {
        const r = await li.resolveExternal(liId(job));
        if (r.url && applyTypeFor(r.url) === 'external') { job.applyUrl = await resolveShortLink(canonicalJobUrl(r.url)); job.applyType = 'external'; state.resolved++; dropIfDuplicate(job); }
        else if (r.easy) { job.easyApply = true; job.applyType = 'easy'; }
      } catch (e) {
        if (e.fatal) await confirmSignedOut();
        if (e.status === 429) throw e;
      }
    }
  } else {
    job.applyType = d.applyMode === 'closed' ? 'closed' : 'unknown';
  }
  job.resolvedAt = new Date().toISOString();
  if (job.applyType === 'external') {
    if (job.descriptionText) screen(job);
    if (job.applyType === 'external') { try { require('./sources/careers').discover(job.applyUrl, 'linkedin'); } catch { /* ignore */ } }
  }
  store.save();
}

/** Only mark LinkedIn signed out if a fresh check confirms it (a one-off error is not a sign-out). */
async function confirmSignedOut() {
  try {
    const r = await require('./sources/linkedin').connect.verify();
    if (!r.connected) connections.set('linkedin', { connected: false, error: 'LinkedIn sign-in expired. Ask the admin to connect again.', checkedAt: new Date().toISOString() });
  } catch { /* couldn't check: keep the connection */ }
}

/** The same company link is already in the pool (e.g. one LinkedIn job listed once per city): skip it. */
function dropIfDuplicate(job) {
  const other = require('./fetcher').sameLinkInPool(job);
  if (!other) return;
  job.applyType = 'duplicate';
  job.duplicateOf = other.id;
  state.duplicates = (state.duplicates || 0) + 1;
}

const WORKERS = 3; // jobs looked up at the same time (a LinkedIn rate limit pauses all of them)

async function loop() {
  state.running = true;
  const inFlight = new Set();
  const worker = async () => {
    for (;;) {
      // New jobs first (find the company link), then screen board jobs that have no description yet.
      const pending = pendingJobs().find((j) => !inFlight.has(j.id));
      const job = pending || unscreenedJobs().find((j) => !inFlight.has(j.id));
      if (!job) break;
      const wait = state.pausedUntil - Date.now();
      if (wait > 0) { await sleep(Math.min(wait, 30000)); continue; }
      inFlight.add(job.id);
      try {
        if (pending) await resolveOne(job); else await screenOne(job);
        state.processed++;
      } catch (e) {
        if (e.status === 429) {
          state.pausedUntil = Date.now() + 60000;
          state.lastError = 'LinkedIn rate limit, pausing 60s';
          inFlight.delete(job.id);
          continue;
        }
        if (pending) job.applyType = 'unknown';
        else job.screenedAt = job.workplaceCheckedAt = new Date().toISOString(); // couldn't load it: don't retry forever
        job.resolveError = e.message;
        state.lastError = e.message;
        store.save();
      }
      inFlight.delete(job.id);
      // Signed-in lookups are one light request each; LinkedIn's rate limit (429) still pauses the loop.
      await sleep(connections.get('linkedin').connected ? 1000 + Math.random() * 700 : 2200 + Math.random() * 1200);
    }
  };
  try {
    await Promise.all(Array.from({ length: WORKERS }, worker));
  } finally {
    state.running = false;
    loopPromise = null;
    try { await require('./browser').releaseAfterFetch(); } catch { /* ignore */ }
  }
}

/** Start the checker if there's work and it isn't already running. */
function kick() {
  if (!loopPromise && (pendingJobs().length || unscreenedJobs().length)) loopPromise = loop().catch((e) => { console.error('[resolver]', e.message); });
}

/** After connecting LinkedIn: retry jobs whose company link we couldn't see before. */
function requeueUnresolved() {
  let n = 0;
  for (const j of store.db.jobs) if (liId(j) && j.applyType === 'offsite_unresolved') { j.applyType = 'pending'; n++; }
  if (n) { store.save(); kick(); }
  return n;
}

const status = () => {
  let pending = 0;
  let unresolved = 0;
  for (const j of store.db.jobs) {
    if (!liId(j)) continue;
    if (j.applyType === 'pending') pending++;
    else if (j.applyType === 'offsite_unresolved') unresolved++;
  }
  return { ...state, pending, unresolved, paused: state.pausedUntil > Date.now() };
};

module.exports = { kick, requeueUnresolved, status };
