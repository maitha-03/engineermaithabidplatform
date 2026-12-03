'use strict';
// Orchestrates a fetch run: builds searches (keywords x countries), calls each source,
// normalizes + de-duplicates jobs (also across sources), applies the job criteria
// (title keywords, US/Canada, fully remote, no Easy Apply, company-site links) and prunes old jobs.
const store = require('./store');
const SOURCES = require('./sources');
const { getSettings, titleMatches } = require('./settings');
const otherRoles = require('./other-roles');
const U = require('./sources/util');
const careers = require('./sources/careers');

let current = null;
const getCurrentRun = () => current;

const COUNTRY_NAME = { US: 'United States', CA: 'Canada' };
// Jobs POSTED in the last 7 days are taken in (by the company's own posting time). 2026-11-26: was 48h.
// How far back jobs are fetched = how long they stay (Settings > Job rules > Days of jobs; default 7).
const freshHours = () => getSettings().retentionHours || 168;

/** Resolve with the promise, or reject after ms (the slow promise is simply abandoned). */
function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message || `Timed out after ${ms / 1000}s`)), ms); }),
  ]);
}

function buildQueries(settings) {
  const out = [];
  const countries = settings.criteria.countries.length ? settings.criteria.countries : ['US'];
  for (const k of settings.searchKeywords) {
    for (const c of countries) out.push({ keywords: k, location: COUNTRY_NAME[c], country: c, remote: settings.criteria.remoteOnly });
  }
  return out.slice(0, settings.maxQueries);
}

/**
 * Hours to look back:
 *  - normally: back to the previous successful run (+30 min overlap), so nothing is missed. If the
 *    server/PC was off for a while, the first run after it comes back covers that whole gap, up to
 *    48h (how long jobs stay on the board);
 *  - the first run of each day (no 24h+ run in the past 20h) covers at least the past 24 hours.
 */
function lookbackHours() {
  const maxH = freshHours(); // only jobs posted within the Days-of-jobs window are ever fetched
  const ok = store.db.runs.filter((r) => (r.status === 'completed' || r.status === 'completed_with_errors') && !r.partial);
  if (!ok.length) return maxH;
  const sinceLast = Math.ceil((Date.now() - Date.parse(ok[0].startedAt)) / 36e5 + 0.5);
  // Once a day (and right away the first time) a full sweep of everything posted in the past 7 days.
  const lastFull = ok.find((r) => (r.lookbackHours || 0) >= maxH);
  const needDaily = !lastFull || Date.now() - Date.parse(lastFull.startedAt) > 20 * 36e5;
  return Math.min(maxH, Math.max(1, sinceLast, needDaily ? maxH : 1));
}

// Live mode: every minute LinkedIn and Jobright are checked for jobs posted in the last few minutes.
let lastLiveStart = 0;
let liveCursor = 0;
const LIVE_PER_MIN = 8;
const live = { runs: 0, lastAt: null, lastNew: 0, totalNew: 0, lastMs: 0, lastError: null };

/** A job link reduced to what identifies the posting (no tracking tags, case, trailing slash or #). */
function linkKey(url) {
  if (!url) return null;
  try {
    const u = new URL(U.canonicalJobUrl(url));
    u.hash = '';
    return (u.host.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + (u.search || '')).toLowerCase();
  } catch { return null; }
}

// Cached per job object (recomputed only if its link changes), so checking the pool stays fast.
const keyCache = new WeakMap();
function cachedKey(j) {
  const c = keyCache.get(j);
  if (c && c.url === j.applyUrl) return c.key;
  const key = linkKey(j.applyUrl);
  keyCache.set(j, { url: j.applyUrl, key });
  return key;
}

// Link -> jobs index (rebuilt when the job list changes, or every 5 s), so checking for the same link
// doesn't scan every job (that was 7,000 x 7,000 comparisons at start-up).
let linkIndex = { jobs: null, length: -1, at: 0, map: new Map() };
function indexFor() {
  const jobs = store.db.jobs;
  if (linkIndex.jobs !== jobs || linkIndex.length !== jobs.length || Date.now() - linkIndex.at > 5000) {
    const map = new Map();
    for (const j of jobs) { const k = cachedKey(j); if (k) { const a = map.get(k); if (a) a.push(j); else map.set(k, [j]); } }
    linkIndex = { jobs, length: jobs.length, at: Date.now(), map };
  }
  return linkIndex.map;
}

/** Another job in the pool with the same apply link (the same posting), or null. */
function sameLinkInPool(job) {
  const k = linkKey(job.applyUrl);
  if (!k || job.applyType !== 'external') return null;
  return (indexFor().get(k) || []).find((j) => j !== job && j.id !== job.id && j.applyType === 'external' && cachedKey(j) === k) || null;
}

const keyPart = (s) => String(s || '').toLowerCase().replace(/\b(inc|llc|ltd|corp|corporation|co)\b\.?/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

function normalize(raw, source) {
  const title = U.str(raw.title);
  const company = U.str(raw.company) || 'Unknown company';
  const rawDesc = raw.descriptionHtml || raw.description || '';
  const isHtml = /<[a-z][\s\S]*>/i.test(rawDesc);
  const descriptionHtml = isHtml ? U.sanitizeHtml(rawDesc) : U.textToHtml(rawDesc);
  const descriptionText = (isHtml ? U.stripHtml(rawDesc) : U.clean(rawDesc)).slice(0, 20000);
  const location = U.str(raw.location) || null;

  let salary = null;
  if (num(raw.salaryMin) || num(raw.salaryMax)) {
    salary = { min: num(raw.salaryMin) || num(raw.salaryMax), max: num(raw.salaryMax) || num(raw.salaryMin), currency: raw.salaryCurrency || 'USD', period: raw.salaryPeriod || 'year' };
  } else {
    salary = U.parseSalary(raw.salaryText) || U.parseSalary((descriptionText.match(/\$\s?\d[\d,.]*\s?[kK]?\s*(?:-|–|to)\s*\$\s?\d[\d,.]*\s?[kK]?(?:\s*(?:\/|per)\s*(?:hour|hr|year|yr))?/) || [])[0]);
  }

  const providedSkills = Array.isArray(raw.skills) ? raw.skills.map((s) => U.str(s)).filter(Boolean) : [];
  const seen = new Set();
  const skills = [...providedSkills, ...U.extractSkills(`${title} ${descriptionText}`)]
    .filter((s) => { const k = s.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 40);

  const url = typeof raw.url === 'string' && /^https?:\/\//.test(raw.url) ? raw.url : null;
  // Always the job's real posting page (description + Apply, scrolls normally), never a bare embedded form.
  const applyUrl = U.canonicalJobUrl(typeof raw.applyUrl === 'string' && /^https?:\/\//.test(raw.applyUrl) ? raw.applyUrl : url);
  // Apply link that points at a LinkedIn posting (e.g. from Jobright): the LinkedIn checker
  // will look up the company's own application link for it.
  const linkedinId = source !== 'linkedin' ? ((applyUrl || '').match(/linkedin\.com\/jobs\/view\/(?:[^/?]*-)?(\d{6,})/) || [])[1] || null : null;
  const workplace = U.normWorkplace(raw.workplace) || U.detectWorkplace(`${location || ''} ${title}`) || U.detectWorkplace(descriptionText.slice(0, 600)) || null;

  const now = new Date().toISOString();
  return {
    id: store.id(),
    source,
    externalId: String(raw.externalId || U.hash(`${source}|${title}|${company}|${raw.url || ''}`)),
    title,
    company,
    companyLogo: typeof raw.companyLogo === 'string' && /^https?:\/\//.test(raw.companyLogo) ? raw.companyLogo : null,
    location,
    country: null,
    workplace,
    employmentType: U.normEmploymentType(raw.employmentType) || U.normEmploymentType(/intern|contract/i.test(title) ? title : '') || null,
    seniority: U.str(raw.seniority) || null,
    industry: U.str(raw.industry) || null,
    salaryMin: salary?.min ?? null,
    salaryMax: salary?.max ?? null,
    salaryCurrency: salary?.currency ?? null,
    salaryPeriod: salary?.period ?? null,
    postedAt: U.toISO(raw.postedAt),
    url,
    applyUrl,
    // LinkedIn hides the company link from search results; the background checker resolves it.
    applyType: raw.applyType || (source === 'linkedin' || linkedinId ? 'pending' : U.applyTypeFor(applyUrl)),
    linkedinId,
    easyApply: Boolean(raw.easyApply),
    descriptionHtml,
    descriptionText,
    skills,
    alsoOn: [],
    dedupeKey: `${keyPart(title)}|${keyPart(company)}`,
    firstSeenAt: now,
    lastSeenAt: now,
  };
}

/**
 * Check a job against the criteria. Returns null if it passes, else a reason.
 * `hintCountry` is the country the search was for (used when the location doesn't say).
 */
function policyReason(job, settings, hintCountry) {
  const c = settings.criteria;
  if (!titleMatches(job.title, c.titleKeywords)) return 'title';
  // Every job is kept and labelled (2026-11-27): Remote / Hybrid / Onsite, and whether it mentions a
  // security clearance, a drug test or government work. The board filters on these labels.
  U.tagJob(job);
  // Settings > Job rules > "Fully remote only" (off by default) still drops hybrid / on-site jobs.
  if (c.remoteOnly && job.workplace !== 'Remote') return 'not_remote';
  const detected = U.detectCountry(job.location) || U.detectCountry(job.title);
  if (detected && detected !== 'OTHER') job.country = detected;
  else if (!job.country && hintCountry) job.country = hintCountry;
  if (c.countries.length && (detected === 'OTHER' || (job.country && !c.countries.includes(job.country)))) return 'country';
  if (c.excludeEasyApply && (job.easyApply || job.applyType === 'easy')) return 'easy_apply';
  // Clearance / drug test / government: labelled above (job.flags), filtered on the board, not dropped.
  if (U.isReposterCompany(job.company)) return 'reposter_site'; // re-poster listed as the company
  return null;
}

const FILL = ['descriptionHtml', 'descriptionText', 'employmentType', 'seniority', 'industry', 'salaryMin', 'salaryMax', 'salaryCurrency', 'salaryPeriod', 'companyLogo', 'workplace', 'location', 'postedAt'];

function fillMissing(target, src) {
  for (const f of FILL) if (!target[f] && src[f]) target[f] = src[f];
  if ((src.skills || []).length > (target.skills || []).length) target.skills = src.skills;
  // Prefer a real company-site link over a job-board / pending one.
  if (src.applyType === 'external' && target.applyType !== 'external') {
    target.applyUrl = src.applyUrl;
    target.applyType = 'external';
  }
}

/**
 * Real-time "still open" check. Every run re-reads the company boards; a job whose posting is no
 * longer listed on its own (successfully read) board has been closed or filled, so it is removed.
 * Works for any source whose apply link is a Greenhouse / Lever / Ashby / SmartRecruiters posting.
 */
function removeClosed(snapshot) {
  if (!snapshot || !snapshot.okBoards.size) return 0;
  const db = store.db;
  const keep = new Set(db.applications.filter((a) => a.status !== 'dismissed').map((a) => a.jobId));
  const ATS = { gh: 'greenhouse', lv: 'lever', ab: 'ashby', sr: 'smartrecruiters' };
  const boardOf = (j) => {
    const b = careers.parseBoard(j.applyUrl || '');
    if (b) return `${b.ats}:${b.slug.toLowerCase()}`;
    if (j.source !== 'careers') return null;
    const prefix = j.externalId.slice(0, 2);
    const slug = prefix === 'gh' || prefix === 'sr' ? j.externalId.slice(3, j.externalId.lastIndexOf('-')) : j.externalId.slice(3, -37);
    return ATS[prefix] ? `${ATS[prefix]}:${slug.toLowerCase()}` : null;
  };
  const before = db.jobs.length;
  db.jobs = db.jobs.filter((j) => {
    if (keep.has(j.id) || j.applyType !== 'external') return true;
    const key = careers.postingKey(j.applyUrl || '');
    const board = key && boardOf(j);
    if (!board || !snapshot.okBoards.has(board)) return true; // can't tell: keep
    return snapshot.openKeys.has(key);
  });
  return before - db.jobs.length;
}

/**
 * Remove jobs fetched more than `retentionHours` ago (default 7 days) or that no longer match the
 * criteria. Your application history keeps its own copy of every job you saved/applied to.
 */
function prune(settings) {
  try { otherRoles.prune(settings); } catch (e) { console.error('[other-roles]', e.message); }
  const db = store.db;
  const keep = new Set(db.applications.filter((a) => a.status !== 'dismissed').map((a) => a.jobId));
  // Jobs any laptop opened stay for 7 days after opening (like every job: 7 days on the board).
  for (const d of Object.values(db.devices || {})) {
    for (const o of Object.values(d.opened || {})) if (Date.now() - Date.parse(o.openedAt) < settings.retentionHours * 36e5) keep.add(o.id);
  }
  const cutoff = Date.now() - settings.retentionHours * 36e5;
  const before = db.jobs.length;
  db.jobs = db.jobs.filter((j) => {
    const fresh = (Date.parse(j.postedAt || j.firstSeenAt) || 0) >= cutoff; // posted in the past 7 days
    if (keep.has(j.id)) return true; // hidden from the board after 7 days, but history can still update it
    if (!fresh) return false;
    const why = policyReason(j, settings, j.country);
    // A job whose title now belongs in Other Roles moves there (if it passes Other Roles' own rules).
    if (why === 'title') { try { otherRoles.add(j, settings, j.country); } catch { /* ignore */ } }
    return !why;
  });
  db.applications = db.applications.filter((a) => a.status !== 'dismissed' || db.jobs.some((j) => j.id === a.jobId));
  const removed = before - db.jobs.length;
  if (removed) store.save();
  return removed;
}

async function runFetch({ trigger = 'manual', only, live: isLive = false, liveExtra = [], hours: forceHours } = {}) {
  if (current) {
    const e = new Error('A fetch is already running');
    e.status = 409;
    throw e;
  }
  const settings = getSettings();
  const db = store.db;
  if (isLive) only = ['linkedin', 'jobright', ...liveExtra];
  // Live: LinkedIn searches rotate, LIVE_PER_MIN per minute, so each title is searched again every
  // few minutes (fast without LinkedIn's bot check). The look-back covers a full rotation + overlap,
  // or the whole time since the last live check if that was longer (up to 1 hour).
  const allQueries = buildQueries(settings);
  const cycleMin = Math.ceil(allQueries.length / LIVE_PER_MIN);
  const hours = isLive
    ? Math.min(1, Math.max(cycleMin + 4, (Date.now() - (lastLiveStart || Date.now())) / 6e4 + cycleMin + 2) / 60)
    : (forceHours ? Math.min(freshHours(), Math.max(1, Number(forceHours))) : lookbackHours());
  if (isLive) lastLiveStart = Date.now();
  const run = {
    id: store.id(), trigger, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, lookbackHours: hours, partial: Boolean(only), live: isLive,
    queries: [], sources: {}, totals: { fetched: 0, new: 0, updated: 0, duplicates: 0, skippedOld: 0, filtered: 0, pruned: 0 }, filteredBy: {}, log: [], progress: null,
  };
  current = run;
  // Live checks (every minute) are not kept in the run history, so it stays readable.
  if (!isLive) {
    db.runs.unshift(run);
    db.runs = db.runs.slice(0, 100);
    store.save();
  }

  const log = (m) => {
    run.log.push(`${new Date().toISOString().slice(11, 19)}  ${m}`);
    if (run.log.length > 400) run.log.shift();
    if (!isLive || /new|failed|crash/i.test(m) && !/: 0 new|, 0 new/.test(m)) console.log(isLive ? '[live]' : '[fetch]', m);
  };

  const byExt = new Map();
  const byKey = new Map();
  for (const j of db.jobs) {
    byExt.set(`${j.source}:${j.externalId}`, j);
    for (const a of j.alsoOn || []) if (a.externalId) byExt.set(`${a.source}:${a.externalId}`, j);
    byKey.set(j.dedupeKey, j);
  }

  async function ingest(raws, sourceId, q) {
    const r = { new: 0, updated: 0, duplicates: 0, skippedOld: 0, filtered: 0 };
    // Strictly "just posted": posted within the last 24 hours (+15 min for clock rounding). Jobs whose
    // posting time is unknown are skipped, because their age can't be confirmed.
    const cutoff = Date.now() - (freshHours() * 60 + 15) * 6e4;
    let seenN = 0;
    for (const raw of raws) {
      // Pause every 300 postings so the platform keeps answering pages (company boards send ~34,000).
      if (++seenN % 300 === 0) await new Promise((res) => setImmediate(res));
      let job;
      try { job = normalize(raw, sourceId); } catch (e) { log(`normalize failed: ${e.message}`); continue; }
      if (!job.title) continue;
      if (job.applyType === 'external' && sourceId !== 'careers') {
        try { if (careers.discover(job.applyUrl, sourceId)) r.boardsAdded = (r.boardsAdded || 0) + 1; } catch { /* ignore */ }
      }
      const k = `${sourceId}:${job.externalId}`;
      const existing = byExt.get(k);
      // Keep stored jobs' posting time true to the source (e.g. older Greenhouse jobs that were stored
      // with their "last updated" date): the board's "posted" filter then shows only really new jobs.
      if (existing && existing.source === sourceId && job.postedAt && existing.postedAt !== job.postedAt) existing.postedAt = job.postedAt;
      const postedMs = Date.parse(job.postedAt || '');
      if (!postedMs || postedMs < cutoff) { r.skippedOld++; continue; } // older than 24h, or no posting time
      if (existing) {
        existing.lastSeenAt = job.lastSeenAt;
        fillMissing(existing, job);
        r.updated++;
        continue;
      }
      const reason = policyReason(job, settings, q?.country);
      if (reason) {
        // Not one of your roles: kept (slim) for the Other Roles tab, if it passes the other rules.
        if (reason === 'title') { try { if (otherRoles.add(job, settings, q?.country)) r.otherRoles = (r.otherRoles || 0) + 1; } catch { /* never block the fetch */ } }
        r.filtered++;
        run.filteredBy[reason] = (run.filteredBy[reason] || 0) + 1;
        byExt.set(k, { filtered: true }); // don't re-evaluate within this run
        continue;
      }
      // No link at all: skip. A job-site link (no direct company link) is stored for Bonus Links; it never
      // reaches the main board while "Company apply links only" is on.
      if (job.applyType === 'none' && !byKey.get(job.dedupeKey)) {
        r.filtered++;
        run.filteredBy.no_company_link = (run.filteredBy.no_company_link || 0) + 1;
        continue;
      }
      // The same link is already in the pool (from any platform): skip it.
      const sameLink = sameLinkInPool(job);
      if (sameLink) {
        if (sameLink.source !== sourceId) {
          sameLink.alsoOn = sameLink.alsoOn || [];
          if (!sameLink.alsoOn.some((a) => a.source === sourceId)) sameLink.alsoOn.push({ source: sourceId, externalId: job.externalId, url: job.url });
        }
        byExt.set(k, sameLink);
        r.duplicates++;
        continue;
      }
      const dup = byKey.get(job.dedupeKey);
      if (dup && dup.source !== sourceId) {
        dup.alsoOn = dup.alsoOn || [];
        if (!dup.alsoOn.some((a) => a.source === sourceId)) dup.alsoOn.push({ source: sourceId, externalId: job.externalId, url: job.applyUrl || job.url });
        fillMissing(dup, job);
        byExt.set(k, dup);
        r.duplicates++;
        continue;
      }
      db.jobs.push(job);
      byExt.set(k, job);
      byKey.set(job.dedupeKey, job);
      r.new++;
    }
    return r;
  }

  try {
    let queries = allQueries;
    if (isLive) {
      queries = Array.from({ length: Math.min(LIVE_PER_MIN, allQueries.length) }, (_, i) => allQueries[(liveCursor + i) % allQueries.length]);
      liveCursor = (liveCursor + LIVE_PER_MIN) % allQueries.length;
    }
    run.queries = queries.map((q) => `${q.keywords} · ${q.location}${q.remote ? ' · remote' : ''}`);
    log(`Starting ${trigger} fetch: ${queries.length} searches, looking back ${Math.round(hours * 60)} min`);

    const ctx = {
      live: isLive,
      maxPages: isLive ? 1 : settings.maxPagesPerQuery,
      lookbackHours: hours,
      isKnown: (s, id) => byExt.has(`${s}:${id}`),
      log,
    };

    // A whole run never takes longer than this; whatever is still waiting is skipped so the next
    // (hourly) run always starts on time.
    // A full 24h+ sweep (on start / daily) may take longer: LinkedIn only allows a steady pace, and
    // every search must finish. Jobs are added as each search completes, so they show up throughout.
    const RUN_LIMIT_MS = (hours > 48 ? 90 : hours >= 6 ? 45 : 20) * 60000; // the 7-day sweep reads far more
    const runStartedMs = Date.now();
    const runExpired = () => Date.now() - runStartedMs > RUN_LIMIT_MS;

    // Speed: every source runs AT THE SAME TIME (different websites), and a source with many searches
    // (LinkedIn) runs several searches in parallel. Ingesting is synchronous, so results never clash.
    const active = new Map(); // source name -> "step/of"
    const showProgress = () => {
      const names = [...active.keys()];
      run.progress = names.length ? { source: names.join(' + '), query: [...active.entries()].map(([n, s]) => `${n} ${s}`).join(' · '), step: active.size, of: active.size } : null;
    };

    async function runSource(id, src) {
      const stat = { status: 'ok', fetched: 0, new: 0, updated: 0, duplicates: 0, skippedOld: 0, filtered: 0, error: null, startedAt: new Date().toISOString(), finishedAt: null };
      run.sources[id] = stat;
      if (!settings.sources[id]) { stat.status = 'disabled'; return; }
      if (!src.configured()) { stat.status = 'not_configured'; stat.error = src.setupHint; log(`${src.name}: not connected, skipped`); return; }
      // LinkedIn is searched by the live checks (all titles every few minutes). Repeating all 46
      // searches in the hourly fetch only gets the app rate-limited, so the full LinkedIn search runs
      // only in the daily 48-hour sweep (or a manual fetch asking for LinkedIn).
      let srcCtx = ctx;
      if (id === 'linkedin' && !isLive && !(only && only.includes('linkedin'))) {
        if (hours < 6) {
          stat.status = 'ok'; stat.finishedAt = new Date().toISOString();
          log('LinkedIn: covered by the live checks (every few minutes), skipped in this fetch');
          return;
        }
        // A full LinkedIn sweep finished recently (e.g. the server was restarted again): only look
        // back to it, so repeated restarts don't get the app rate-limited by LinkedIn.
        const sinceSweep = (Date.now() - Date.parse(store.db.linkedinSweepAt || 0)) / 36e5;
        if (sinceSweep < hours - 1 && (store.db.linkedinSweepHours || 0) >= hours) {
          srcCtx = { ...ctx, lookbackHours: Math.max(1, Math.ceil(sinceSweep + 0.5)) };
          log(`LinkedIn: full sweep done ${Math.round(sinceSweep * 60)} min ago, looking back ${srcCtx.lookbackHours}h from then`);
        }
      }

      let qs = src.perQuery ? queries : [queries[0]];
      if (src.perQuery && src.queryKey) { // one search per keyword, not per country
        const seenKeys = new Set();
        qs = qs.filter((q) => { const key = src.queryKey(q); if (seenKeys.has(key)) return false; seenKeys.add(key); return true; });
      }
      const errors = [];
      let stop = false;
      let done = 0;
      let next = 0;
      active.set(src.name, `0/${qs.length}`);
      showProgress();
      const worker = async () => {
        while (!stop && next < qs.length && !runExpired()) {
          const q = qs[next++];
          try {
            // Hard deadline per search: a site that stops answering is skipped, never blocks the run.
            const raws = await withTimeout(src.fetch(q, srcCtx), src.timeoutMs || 90000, `${src.name}${src.perQuery ? ` "${q.keywords}"` : ''} took too long`);
            const r = await ingest(raws, id, src.perQuery && !src.queryKey ? q : null);
            stat.fetched += raws.length;
            for (const k of ['new', 'updated', 'duplicates', 'skippedOld', 'filtered']) stat[k] += r[k];
            log(`${src.name}${src.perQuery ? ` "${q.keywords}"${src.queryKey ? '' : ` (${q.location})`}` : ''}: ${raws.length} fetched, ${r.new} new, ${r.filtered} didn't match criteria, ${r.skippedOld} older than the window, ${r.duplicates} duplicates${r.boardsAdded ? `, ${r.boardsAdded} new company boards found` : ''}`);
          } catch (e) {
            errors.push(e.message);
            log(`${src.name}${src.perQuery ? ` "${q.keywords}"` : ''} failed: ${e.message}`);
            if (e.fatal && !stop) {
              stop = true;
              const hint = src.authHint ? ` ${src.authHint}` : '';
              errors[errors.length - 1] += hint;
              // Only a confirmed sign-out disconnects the account (one rejected request is not one).
              if (src.connect?.verify) {
                src.connect.verify().then((v) => { if (!v.connected) require('./connections').set(id, { connected: false, error: e.message, checkedAt: new Date().toISOString() }); }).catch(() => {});
              }
              log(`${src.name}: stopping this source for the rest of the run.${hint}`);
            }
          }
          done++;
          active.set(src.name, `${done}/${qs.length}`);
          showProgress();
          store.save();
        }
      };
      await Promise.all(Array.from({ length: Math.min(src.concurrency || 1, qs.length) }, worker));
      active.delete(src.name);
      showProgress();
      if (errors.length) {
        stat.error = errors[errors.length - 1];
        stat.status = stat.fetched > 0 ? 'partial' : 'error';
      }
      stat.finishedAt = new Date().toISOString();
      for (const k of ['fetched', 'new', 'updated', 'duplicates', 'skippedOld', 'filtered']) run.totals[k] += stat[k];
      // Remember a full LinkedIn sweep (most searches done) so a quick restart doesn't repeat it.
      if (id === 'linkedin' && !isLive && hours >= 6 && srcCtx === ctx && done - errors.length >= qs.length * 0.8) { store.db.linkedinSweepAt = run.startedAt; store.db.linkedinSweepHours = hours; }
    }

    // LinkedIn and Jobright start first (top priority); every other platform runs alongside them.
    const PRIORITY = ['linkedin', 'jobright'];
    const all = Promise.all(Object.entries(SOURCES)
      .filter(([id]) => !only || only.includes(id))
      .sort(([a], [b]) => (PRIORITY.indexOf(a) + 1 || 99) - (PRIORITY.indexOf(b) + 1 || 99))
      .map(([id, src]) => runSource(id, src).catch((e) => log(`${src.name} crashed: ${e.message}`))));
    try {
      await withTimeout(all, RUN_LIMIT_MS + 60000, 'Run time limit reached');
    } catch (e) {
      log(`${e.message}: finishing with what was fetched so far.`);
      for (const [id, st] of Object.entries(run.sources)) if (!st.finishedAt && st.status === 'ok') { st.status = 'partial'; st.error = 'time limit'; st.finishedAt = new Date().toISOString(); log(`${id}: stopped (time limit)`); }
    }

    if (ctx.careersSnapshot) {
      run.totals.closed = removeClosed(ctx.careersSnapshot);
      if (run.totals.closed) log(`Removed ${run.totals.closed} jobs that were closed or filled (no longer on the company's job board)`);
    }
    if (!isLive) run.totals.pruned = prune(settings);
    const states = Object.values(run.sources).map((s) => s.status);
    run.status = states.some((s) => s === 'error' || s === 'partial') ? 'completed_with_errors' : 'completed';
    log(`Done: ${run.totals.new} new jobs, ${run.totals.filtered} filtered out by your criteria, ${run.totals.pruned} old jobs pruned`);
  } catch (e) {
    run.status = 'failed';
    log(`Run failed: ${e.message}`);
  } finally {
    run.finishedAt = new Date().toISOString();
    run.progress = null;
    current = null;
    if (isLive) {
      live.runs++; live.lastAt = run.finishedAt; live.lastNew = run.totals.new; live.totalNew += run.totals.new;
      live.lastMs = Date.parse(run.finishedAt) - Date.parse(run.startedAt);
      live.lastError = Object.values(run.sources).map((s) => s.error).filter(Boolean)[0] || null;
    }
    store.save();
    // The live check runs every minute, so the background browser stays open between checks.
    if (!isLive) { try { await require('./browser').releaseAfterFetch(); } catch { /* ignore */ } }
    try { require('./linkedin-resolver').kick(); } catch (e) { console.error('[resolver]', e.message); }
    try { require('./link-verifier').kick(); } catch (e) { console.error('[verifier]', e.message); }
  }
  return run;
}

/**
 * Load a missing description for one job right now (used when you open a job in the UI).
 * Returns true if the job was updated. Tries each job at most once every 6 hours.
 */
async function enrichJob(job) {
  const src = SOURCES[job.source];
  if (!src?.fetchDetail || job.demo || job.descriptionHtml) return false;
  if (job.enrichTriedAt && Date.now() - Date.parse(job.enrichTriedAt) < 6 * 36e5) return false;
  let raw;
  try {
    raw = await src.fetchDetail(job.externalId);
  } catch (e) {
    if (e.status !== 429) job.enrichTriedAt = new Date().toISOString(); // rate limits: retry on next open
    throw e;
  }
  job.enrichTriedAt = new Date().toISOString();
  applyDetail(job, raw);
  return true;
}

/** Merge a LinkedIn-style detail result (description, criteria) into a stored job. */
function applyDetail(job, raw) {
  if (!raw || !Object.keys(raw).length) return;
  const n = normalize({ externalId: job.externalId, title: job.title, company: job.company, location: job.location, ...raw }, job.source);
  for (const f of FILL) if (!job[f] && n[f]) job[f] = n[f];
  if ((n.skills || []).length > (job.skills || []).length) job.skills = n.skills;
  store.save();
}

module.exports = { runFetch, getCurrentRun, buildQueries, normalize, enrichJob, applyDetail, prune, policyReason, sameLinkInPool, linkKey, liveStatus: () => ({ ...live }) };
