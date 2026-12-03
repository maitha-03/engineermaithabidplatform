'use strict';
require('dotenv').config();
const path = require('path');
const express = require('express');
const store = require('./store');

store.load();

const { getSettings, updateSettings, badRequest, titleMatches, isDataTitle, hasExcludedWord } = require('./settings');
const fetcher = require('./fetcher');
const scheduler = require('./scheduler');
const profiles = require('./profiles');
const SOURCES = require('./sources');
const browser = require('./browser');
const connections = require('./connections');
const resolver = require('./linkedin-resolver');
const admin = require('./admin');
const devices = require('./devices');
const verifier = require('./link-verifier');
const pageChecker = require('./page-checker');
const { applyTypeFor, isReposter } = require('./sources/util');

admin.init();

// ---------- start-up housekeeping ----------
const db = () => store.db;
for (const r of db().runs) if (r.status === 'running') { r.status = 'interrupted'; r.progress = null; }
for (const j of db().jobs) {
  // Older versions stored empty descriptions as "<p></p>"; clear them so they can be loaded on demand.
  if (!j.descriptionText && j.descriptionHtml && !j.descriptionHtml.replace(/<[^>]*>/g, '').trim()) j.descriptionHtml = '';
  if (!j.applyType) j.applyType = j.source === 'linkedin' ? 'pending' : applyTypeFor(j.applyUrl || j.url);
}
// The UI has no profile pages: keep exactly one internal profile that owns your application history.
if (!db().profiles.length || db().profiles.some((p) => /@example\.com$/.test(p.email || ''))) {
  const keepId = db().profiles.find((p) => db().applications.some((a) => a.profileId === p.id))?.id;
  db().profiles = db().profiles.filter((p) => p.id === keepId);
  if (!db().profiles.length) profiles.create({ name: 'Job Bid Platform' });
}
// Links already stored: convert to the real job posting page (description + Apply, normal scrolling).
{
  const { canonicalJobUrl } = require('./sources/util');
  let fixed = 0;
  for (const j of db().jobs) {
    if (!j.applyUrl) continue;
    const c = canonicalJobUrl(j.applyUrl);
    if (c !== j.applyUrl) { j.applyUrl = c; fixed++; }
  }
  for (const d of Object.values(db().devices || {})) for (const o of Object.values(d.opened || {})) if (o.url) o.url = canonicalJobUrl(o.url);
  if (fixed) console.log(`[startup] ${fixed} apply links now open the job posting page (were embedded forms / tracker links)`);
}
// Short tracker links (grnh.se…): follow them to the real job page, in the background.
setTimeout(async () => {
  const { resolveShortLink } = require('./sources/util');
  const short = db().jobs.filter((j) => /^https?:\/\/(grnh\.se|lnkd\.in|bit\.ly|t\.co|ow\.ly|tinyurl\.com|click\.appcast\.io)\//i.test(j.applyUrl || ''));
  let n = 0;
  for (const j of short) {
    const real = await resolveShortLink(j.applyUrl);
    if (real !== j.applyUrl) { j.applyUrl = real; n++; }
  }
  if (n) { store.save(); console.log(`[startup] followed ${n} short tracker links to the real job page`); }
}, 5000);
const internalProfile = () => db().profiles[0];
const pruned = fetcher.prune(getSettings());
if (pruned) console.log(`[startup] removed ${pruned} stored jobs that don't match the job criteria`);
store.save();

const app = express();
app.use(express.json({ limit: '15mb' })); // pasted link lists / bookmarks files can be large
// Every browser gets a private ID cookie on its first request (the page itself), so visitors who come
// through the Cloudflare tunnel each get their OWN "Applied" list instead of sharing this laptop's.
app.use(devices.deviceCookie);
app.use(express.static(path.join(__dirname, '..', 'public')));

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
const lc = (x) => String(x || '').toLowerCase();
const jobTime = (j) => Date.parse(j.postedAt || j.firstSeenAt) || 0;
const annual = (j) => {
  const v = j.salaryMax || j.salaryMin || 0;
  return j.salaryPeriod === 'hour' ? v * 2080 : v;
};
const summary = (j, extra) => {
  const { descriptionHtml, descriptionText, dedupeKey, ...rest } = j;
  return { ...rest, companyKey: devices.companyKey(j.company), ...extra };
};
const APPLIED_LIKE = ['applied', 'interviewing', 'offer', 'rejected'];
const STATUSES = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'dismissed'];

function appsFor(profileId) {
  const m = new Map();
  for (const a of db().applications) if (a.profileId === profileId) m.set(a.jobId, a);
  return m;
}

function facets(rows) {
  const f = { sources: {}, countries: {}, types: {}, workplace: {}, clearance: {}, drugTest: {}, government: {} };
  for (const j of rows) {
    const wp = j.workplace || 'Onsite';
    f.workplace[wp] = (f.workplace[wp] || 0) + 1;
    for (const k of ['clearance', 'drugTest', 'government']) { const v = j.flags?.[k] ? 'yes' : 'no'; f[k][v] = (f[k][v] || 0) + 1; }
    for (const s of new Set([j.source, ...(j.alsoOn || []).map((a) => a.source)])) f.sources[s] = (f.sources[s] || 0) + 1;
    if (j.country) f.countries[j.country] = (f.countries[j.country] || 0) + 1;
    if (j.employmentType) f.types[j.employmentType] = (f.types[j.employmentType] || 0) + 1;
  }
  return f;
}

// ---------------- Jobs ----------------
// GET with query params, or POST /api/jobs/query with the same params as JSON.
// Jobs this laptop (identified by its MAC address) already opened are left out.
app.get('/api/jobs', wrap(async (req, res) => {
  const device = await devices.deviceFor(req);
  res.json(queryJobs(req.query, devices.excludedIds(device), devices.view(device).companies, keptOpened(device)));
}));
app.post('/api/jobs/query', wrap(async (req, res) => {
  const body = req.body || {};
  const device = await devices.deviceFor(req);
  const extra = Array.isArray(body.exclude) ? body.exclude.filter((x) => typeof x === 'string').slice(0, 5000) : [];
  res.json(queryJobs(body, [...devices.excludedIds(device), ...extra], devices.view(device).companies, keptOpened(device)));
}));

// ---------------- This laptop's "Jobs Opened" (keyed by MAC address) ----------------
app.get('/api/device', wrap(async (req, res) => res.json(devices.view(await devices.deviceFor(req)))));
// The browser sends its laptop's hardware profile so a different browser on the same laptop gets the same list.
app.post('/api/device/identify', wrap(async (req, res) => res.json(devices.view(await devices.linkBrowser(req, req.body || {})))));

app.post('/api/device/opened', wrap(async (req, res) => {
  const device = await devices.deviceFor(req);
  let job = db().jobs.find((j) => j.id === req.body?.jobId);
  // A job listed in "Jobs Per Day" may have left the pool already: use what the log kept.
  if (!job) { const e = require('./daily-log').entry(req.body?.jobId); if (e) job = { ...e, applyUrl: e.applyUrl }; }
  if (!job) job = require('./other-roles').find(req.body?.jobId); // Other Roles tab
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const prev = device.opened[job.id];
  device.opened[job.id] = {
    id: job.id, title: job.title, company: job.company, companyLogo: job.companyLogo || null, location: job.location || null,
    country: job.country || null, url: job.applyUrl || null, openedAt: new Date().toISOString(), times: (prev?.times || 0) + 1,
  };
  delete device.hidden[job.id];
  devices.rememberCompany(device, job.company);
  store.save();
  // How many other jobs from this company are still on this laptop's board (for the reminder alert).
  const key = devices.companyKey(job.company);
  const board = queryJobs({ hours: 0, pageSize: 100000 }, devices.excludedIds(device), {}, keptOpened(device)).jobs;
  const sameCompanyOnBoard = board.filter((j) => j.companyKey === key).length;
  res.json({ ...devices.view(device), justOpened: { company: job.company, key, sameCompanyOnBoard } });
}));

// One-time move of a browser's older local list onto this laptop's MAC-based list.
app.post('/api/device/opened/import', wrap(async (req, res) => {
  const device = await devices.deviceFor(req);
  const str = (v, n = 300) => (typeof v === 'string' ? v.slice(0, n) : null);
  for (const o of (Array.isArray(req.body?.items) ? req.body.items : []).slice(0, 2000)) {
    const id = str(o?.id, 80);
    if (!id || device.opened[id] || !Date.parse(o.openedAt)) continue;
    device.opened[id] = {
      id, title: str(o.title), company: str(o.company), companyLogo: str(o.companyLogo, 600), location: str(o.location), country: str(o.country, 4),
      url: /^https?:\/\//.test(o.url || '') ? str(o.url, 2000) : null, openedAt: new Date(Date.parse(o.openedAt)).toISOString(), times: Number(o.times) || 1,
    };
    devices.rememberCompany(device, device.opened[id].company, device.opened[id].openedAt);
  }
  for (const id of (Array.isArray(req.body?.hidden) ? req.body.hidden : []).slice(0, 2000)) {
    if (typeof id === 'string' && !device.opened[id]) device.hidden[id] = new Date().toISOString();
  }
  store.save();
  res.json(devices.view(device));
}));

app.delete('/api/device/opened/:id', wrap(async (req, res) => {
  const device = await devices.deviceFor(req);
  const o = device.opened[req.params.id];
  if (o && req.query.keepHidden === '1') device.hidden[o.id] = o.openedAt;
  if (req.query.keepHidden !== '1') delete device.hidden[req.params.id];
  delete device.opened[req.params.id];
  // Undo / "Back to board": the company reminder is withdrawn unless another job from it was opened.
  if (o && req.query.keepHidden !== '1' && device.companies) {
    const key = devices.companyKey(o.company);
    const others = Object.values(device.opened).filter((x) => devices.companyKey(x.company) === key);
    if (!others.length) delete device.companies[key];
    else device.companies[key] = { name: o.company, lastOpenedAt: others.map((x) => x.openedAt).sort().pop(), count: others.length };
  }
  store.save();
  res.json(devices.view(device));
}));

app.post('/api/device/opened/clear', wrap(async (req, res) => {
  const device = await devices.deviceFor(req);
  for (const o of Object.values(device.opened)) device.hidden[o.id] = o.openedAt;
  device.opened = {};
  store.save();
  res.json(devices.view(device));
}));

/**
 * Board-wide clean-up: drop links to re-poster sites (not the employer's original page) and show each
 * real posting once. LinkedIn lists one job once per city (Autodesk "Senior DevOps Engineer" x14), all
 * pointing to the same company link; the first one fetched is kept.
 */
function onePerPosting(rows) {
  const seen = new Set();
  return rows
    .filter((j) => !isReposter(j.applyUrl))
    .sort((a, b) => Date.parse(a.firstSeenAt || a.postedAt) - Date.parse(b.firstSeenAt || b.postedAt))
    .filter((j) => {
      const key = String(j.applyUrl || j.id).replace(/#careers$/, '').replace(/\/+$/, '').toLowerCase();
      // Job-site links (no company link) can't be matched by link: LinkedIn's per-city copies of one job
      // each have their own page, so the same title at the same company counts as one posting.
      const site = j.applyType !== 'external' ? `site|${lc(j.title).replace(/\W+/g, ' ').trim()}|${lc(j.company).replace(/\W+/g, ' ').trim()}` : null;
      if (seen.has(key) || (site && seen.has(site))) return false;
      seen.add(key);
      if (site) seen.add(site);
      return true;
    });
}

/** cooldown: this laptop's companies inside their 14-day reminder ({ companyKey: {...} }). */
/** Jobs this laptop opened in the last 7 days: { jobId: openedAt ms }. They stay on its board until then. */
const OPENED_KEEP_MS = 7 * 864e5; // 7 days, like every job on the board
function keptOpened(device) {
  const out = {};
  for (const o of Object.values(device?.opened || {})) {
    const t = Date.parse(o.openedAt);
    if (t && Date.now() - t < OPENED_KEEP_MS) out[o.id] = t;
  }
  return out;
}

/** Midnight today in the given time zone (US Eastern), as epoch ms. */
function startOfToday(tz = 'America/New_York') {
  const now = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(now).map((x) => [x.type, x.value]));
  return now.getTime() - ((Number(p.hour) % 24) * 3600 + Number(p.minute) * 60 + Number(p.second)) * 1000 - now.getMilliseconds();
}

/**
 * Bonus Links: jobs with your titles, posted within the Days-of-jobs window, that were fetched but did
 * not make it onto the board (no direct company link, the page check failed, still waiting...).
 * Never Easy Apply, never a LinkedIn job page (it can show Easy Apply), never a re-poster, a closed
 * posting, a job outside the US / Canada, or a link that is already on the board.
 */
const BONUS_SKIP = ['easy', 'duplicate', 'closed'];
const BONUS_SKIP_REASON = ['reposter_site', 'closed', 'country', 'easy_apply', 'too_old'];
function bonusReason(j) {
  if (['unknown', 'offsite_unresolved', 'internal', 'none'].includes(j.applyType)) return 'No direct company apply link (the job site\'s own page)';
  if (j.applyType === 'pending') return 'Waiting for its company link';
  if (j.applyType === 'blocked') return ({ not_remote: 'Not remote (Settings: fully remote only)', not_remote_unconfirmed: 'Workplace not confirmed', security_clearance: 'Mentions a security clearance', drug_test: 'Mentions a drug test', government: 'Government work' })[j.blockedReason] || `Not added: ${String(j.blockedReason || 'other reason').replace(/_/g, ' ')}`;
  if (j.pageOk === false) return `Page check failed: ${String(j.pageCheck || '').replace(/^page_/, '').replace(/_/g, ' ') || 'did not open properly'}`;
  if (j.source !== 'careers' && j.remoteVerified !== true) return 'Waiting to be checked';
  return 'Waiting for the page check';
}
// The Bonus list changes slowly: reuse it for 20 s (working it out takes a few seconds with ~7,000 jobs).
let bonusCache = { at: 0, len: -1, rows: [] };
// Always answer from the last result; when it is over 20 s old, work out a fresh one in the background
// (it takes several seconds, longer while a sweep is running). Only the very first time waits.
let bonusRefreshing = false;
function bonusPool(boardFn, expiry, settings) {
  const fresh = () => {
    const t0 = Date.now();
    bonusCache = { at: Date.now(), len: db().jobs.length, rows: bonusPoolNow(boardFn(), expiry, settings) };
    if (Date.now() - t0 > 1500) console.log(`[bonus] list worked out in ${((Date.now() - t0) / 1000).toFixed(1)}s (${bonusCache.rows.length} jobs)`);
  };
  if (!bonusCache.at) { fresh(); return bonusCache.rows; }
  if (Date.now() - bonusCache.at > 90000 && !bonusRefreshing) { // every 90 s: each refresh holds the server ~2 s
    bonusRefreshing = true;
    setTimeout(() => { try { fresh(); } catch (e) { console.error('[bonus]', e.message); } finally { bonusRefreshing = false; } }, 0);
  }
  return bonusCache.rows;
}
function bonusPoolNow(board, expiry, settings) {
  const { titleMatches: tm } = require('./settings');
  const kw = settings.criteria.titleKeywords;
  const onBoard = new Set(board.map((j) => j.id));
  const boardLinks = new Set(board.map((j) => fetcher.linkKey(j.applyUrl)).filter(Boolean));
  const out = db().jobs.filter((j) => {
    if (onBoard.has(j.id) || jobTime(j) < expiry || BONUS_SKIP.includes(j.applyType) || j.easyApply) return false;
    if (j.workplace !== 'Remote') return false; // Bonus Links: remote jobs only (user, 2026-11-27)
    // Only jobs with the employer's own apply link (user, 2026-11-27): no job-site pages.
    if (['unknown', 'offsite_unresolved', 'internal', 'none', 'pending'].includes(j.applyType)) return false;
    if (require('./sources/util').applyTypeFor(j.applyUrl) !== 'external') return false;
    if (j.applyType === 'blocked' && BONUS_SKIP_REASON.includes(j.blockedReason)) return false;
    const url = j.applyUrl || j.url;
    if (!url || isReposter(url) || /^https?:\/\/([a-z]+\.)?linkedin\.com\//i.test(url)) return false;
    if (boardLinks.has(fetcher.linkKey(url))) return false;
    if (require('./sources/util').detectCountry(j.location) === 'OTHER' || require('./sources/util').detectCountry(j.title) === 'OTHER') return false;
    return tm(j.title, kw);
  });
  // (The reason is worked out per request for Bonus Links only, never stored on the job: a job that
  // later passes its checks must not carry a "waiting" label onto the main board.)
  return onePerPosting(out);
}

const ADDED_WINDOWS = ['all', 'today', '1', '3', '12', '24', '48', '72', '96', '120', '144', '168'];
function queryJobs(q, exclude, cooldown = {}, kept = {}) {
  const settings = getSettings();
  const apps = appsFor(internalProfile().id);
  const hours = Number(q.hours ?? 0);
  const now = Date.now();
  const skip = new Set(exclude);

  // Jobs disappear from the board 7 days after they were added. A job this laptop opened stays for 7 days
  // after it was opened (even if it would otherwise expire or is being re-checked), then disappears.
  const expiry = now - settings.retentionHours * 36e5;
  // Only jobs verified as fully remote (company-board data, or the apply link was opened and checked).
  // Real time: a job is on the board only while its posting (the time the company posted it on the
  // site) is within the past 7 days; it drops off the moment it gets older.
  // Opened jobs stay on the main board only if they are board jobs (passed every check): a job opened
  // from Bonus Links goes to Jobs Opened and stays (marked Applied) in Bonus Links, never the main board.
  const boardRows = () => onePerPosting(db().jobs.filter((j) => verifier.isVerified(j) && (kept[j.id] || jobTime(j) >= expiry)));
  // Other Roles: jobs whose title is not one of yours (any workplace), kept separately and slim.
  const otherRows = () => require('./other-roles').all().filter((j) => jobTime(j) >= expiry);
  let rows = (q.other ? otherRows() : q.bonus ? bonusPool(boardRows, expiry, settings) : boardRows()).filter((j) => !skip.has(j.id))
    // Never the excluded roles in any section (even jobs opened earlier, which stay in Jobs Opened).
    .filter((j) => !hasExcludedWord(j.title))
    // Job Board: only your roles (Other Roles types go to that tab, even jobs opened earlier).
    .filter((j) => q.other || q.bonus || titleMatches(j.title, settings.criteria.titleKeywords));
  // "Added" filter: when the job was added to the board (not when the company posted it).
  // "Today" = added since midnight US Eastern today; otherwise the past N hours.
  // "Posted" filter, in real time by the time the job was posted on the site: "Past 7 days" = posted in
  // the 7 days up to now, "Today" = posted since midnight US Eastern. Applied last (below), so each
  // option can show how many jobs it has with the other filters.
  const addedAt = jobTime; // posted on the site
  // Every option, "Today" included, goes by the date the job was posted on the site (a job LinkedIn posted
  // 6 days ago and fetched just now is under "Past 6 days", not "Today").
  const boardTime = (j) => Date.parse(j.boardAt || j.firstSeenAt || j.postedAt) || 0;
  const todayFrom = startOfToday(settings.timezone);
  const inWindow = (j, h) => (h === 'today' ? addedAt(j) >= todayFrom : !(Number(h) > 0) || now - addedAt(j) <= Number(h) * 36e5);
  // Only jobs whose apply link goes to the company / ATS site (unless "All links" is chosen; Bonus Links
  // is exactly the jobs that didn't make it, so it isn't narrowed here).
  if (settings.criteria.externalOnly && q.links !== 'all' && !q.bonus) rows = rows.filter((j) => j.applyType === 'external');
  if (settings.criteria.excludeEasyApply) rows = rows.filter((j) => !j.easyApply && j.applyType !== 'easy');
  // "Data Engineer" chip: only the Data & AI titles. Without it, the board (not See Links) shows only the OTHER jobs
  // (user, 2026-12-02: data jobs appear only when Data Engineer is clicked).
  if (q.focus === 'data') rows = rows.filter((j) => isDataTitle(j.title));
  else if (!q.other && !q.linksOnly) rows = rows.filter((j) => !isDataTitle(j.title));
  const fac = facets(rows.filter((j) => inWindow(j, q.hours === 'today' ? 'today' : hours)));

  const terms = lc(q.q).split(/\s+/).filter(Boolean);
  if (terms.length) rows = rows.filter((j) => {
    const hay = lc(`${j.title} ${j.company} ${(j.skills || []).join(' ')} ${j.location || ''}`);
    return terms.every((t) => hay.includes(t));
  });
  // "Applied" / "Not applied" chips: jobs this laptop clicked Apply on (kept on its board for 7 days).
  if (q.applied === 'yes') rows = rows.filter((j) => kept[j.id]);
  else if (q.applied === 'no') rows = rows.filter((j) => !kept[j.id]);
  // "Not applied (14d)" chip: only companies this laptop hasn't opened a job at in the past 14 days.
  if (q.fresh === '1' || q.fresh === true) rows = rows.filter((j) => !cooldown[devices.companyKey(j.company)]);
  const srcs = list(q.sources);
  if (srcs.length) rows = rows.filter((j) => srcs.includes(j.source) || (j.alsoOn || []).some((a) => srcs.includes(a.source)));
  const countries = list(q.countries);
  if (countries.length) rows = rows.filter((j) => countries.includes(j.country));
  const types = list(q.types);
  if (types.length) rows = rows.filter((j) => types.includes(j.employmentType));
  const smin = Number(q.salaryMin) || 0;
  if (smin) rows = rows.filter((j) => annual(j) >= smin);
  if (q.company) rows = rows.filter((j) => lc(j.company).includes(lc(q.company)));
  // Workplace (Remote / Hybrid / Onsite) and the Yes / No filters: clearance, drug test, government job.
  const wps = list(q.workplace);
  if (wps.length) rows = rows.filter((j) => wps.includes(j.workplace || 'Onsite'));
  for (const [param, key] of [['clearance', 'clearance'], ['drug', 'drugTest'], ['gov', 'government']]) {
    if (q[param] === 'yes') rows = rows.filter((j) => j.flags?.[key] === true);
    else if (q[param] === 'no') rows = rows.filter((j) => !j.flags?.[key]);
  }

  const status = q.status || 'active';
  rows = rows.filter((j) => {
    const st = apps.get(j.id)?.status;
    if (status === 'all') return true;
    if (status === 'active') return st !== 'dismissed';
    if (status === 'new') return !st;
    if (status === 'applied') return APPLIED_LIKE.includes(st);
    return st === status;
  });

  // Number of jobs for each "Added" option, e.g. "Today (162)".
  const addedCounts = {};
  for (const h of ADDED_WINDOWS) addedCounts[h] = rows.filter((j) => inWindow(j, h)).length;
  rows = rows.filter((j) => inWindow(j, q.hours === 'today' ? 'today' : hours));

  const out = rows.map((j) => ({ j, status: apps.get(j.id)?.status || null }));
  if (q.sort === 'salary') out.sort((a, b) => annual(b.j) - annual(a.j) || jobTime(b.j) - jobTime(a.j));
  else out.sort((a, b) => jobTime(b.j) - jobTime(a.j));

  // Bonus Links > See links: every matching link (newest first) with its posting time.
  if (q.linksOnly) return { total: out.length, links: out.map(({ j }) => ({ url: j.applyUrl || j.url, postedAt: j.postedAt || j.firstSeenAt, title: j.title, company: j.company })) };
  const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 30));
  const page = Math.max(1, Number(q.page) || 1);
  return {
    total: out.length,
    page,
    pageSize,
    facets: fac,
    addedCounts,
    linkedin: resolver.status(),
    verifier: verifier.status(),
    pageCheck: pageChecker.status(),
    jobs: out.slice((page - 1) * pageSize, page * pageSize).map(({ j, status: st }) => summary(j, { status: st, bonusReason: q.bonus ? bonusReason(j) : undefined, applyUrl: j.applyUrl || j.url })),
  };
}

app.get('/api/jobs/:id', wrap(async (req, res) => {
  const j = db().jobs.find((x) => x.id === req.params.id);
  if (!j) return res.status(404).json({ error: 'Job not found' });
  if (!j.descriptionHtml) {
    try { await fetcher.enrichJob(j); } catch (e) { console.log(`[detail] ${j.source} ${j.externalId}: ${e.message}`); }
  }
  const appRec = db().applications.find((a) => a.profileId === internalProfile().id && a.jobId === j.id);
  const { dedupeKey, descriptionText, ...rest } = j;
  res.json({ ...rest, status: appRec?.status || null, application: appRec || null });
}));

app.post('/api/jobs/:id/status', (req, res) => {
  const { status, note } = req.body || {};
  const profile = internalProfile();
  const job = db().jobs.find((x) => x.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const apps = db().applications;
  const idx = apps.findIndex((a) => a.profileId === profile.id && a.jobId === job.id);
  if (!status || status === 'none') {
    if (idx >= 0) apps.splice(idx, 1);
    store.save();
    return res.json({ status: null });
  }
  if (!STATUSES.includes(status)) throw badRequest(`status must be one of ${STATUSES.join(', ')}`);
  const now = new Date().toISOString();
  const rec = idx >= 0 ? apps[idx] : { id: store.id(), profileId: profile.id, jobId: job.id, createdAt: now, appliedAt: null };
  rec.status = status;
  rec.updatedAt = now;
  if (note !== undefined) rec.note = String(note).slice(0, 2000);
  if (APPLIED_LIKE.includes(status) && !rec.appliedAt) rec.appliedAt = now;
  rec.job = { title: job.title, company: job.company, location: job.location, source: job.source, url: job.applyUrl || job.url, postedAt: job.postedAt, companyLogo: job.companyLogo };
  if (idx < 0) apps.push(rec);
  store.save();
  res.json({ status: rec.status, application: rec });
});

app.get('/api/applications', (req, res) => {
  const { status } = req.query;
  let rows = db().applications.filter((a) => a.profileId === internalProfile().id);
  if (status === 'applied') rows = rows.filter((a) => APPLIED_LIKE.includes(a.status));
  else if (status && status !== 'all') rows = rows.filter((a) => a.status === status);
  rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  res.json(rows);
});

// ---------------- Status & fetching ----------------
const runSummary = (r) => r && ({ ...r, log: undefined, logLines: r.log?.length || 0 });

app.get('/api/status', wrap(async (req, res) => {
  const now = Date.now();
  const lastRun = db().runs.find((r) => r.status !== 'running') || null;
  const expiry = now - getSettings().retentionHours * 36e5;
  const visible = onePerPosting(db().jobs.filter((j) => (j.applyType === 'external' || verifier.isJobSiteLink(j)) && !j.easyApply && verifier.isVerified(j) && jobTime(j) >= expiry));
  // Exactly what this laptop's job board shows with the default view (all jobs of the past 7 days, minus jobs
  // this laptop already opened), so the sidebar number matches the board.
  const device = await devices.deviceFor(req);
  const boardCount = queryJobs({ hours: 'today', pageSize: 1 }, devices.excludedIds(device), {}, keptOpened(device)).total;
  res.json({
    boardCount,
    running: runSummary(fetcher.getCurrentRun()?.live ? null : fetcher.getCurrentRun()),
    live: fetcher.liveStatus(),
    lastRun: runSummary(lastRun),
    nextRun: scheduler.nextRun(),
    schedule: scheduler.describe(),
    jobs24h: visible.filter((j) => now - jobTime(j) <= 864e5).length,
    totalJobs: visible.length,
    // Changes whenever a job becomes visible (new fetch, or the LinkedIn checker found its company link).
    newestJobAt: visible.reduce((m, j) => {
      const t = j.resolvedAt || j.firstSeenAt || '';
      return t > m ? t : m;
    }, ''),
    linkedin: resolver.status(),
    verifier: verifier.status(),
  });
}));

app.get('/api/runs', (_req, res) => res.json(db().runs.slice(0, 30)));
app.post('/api/runs', wrap(async (req, res) => {
  // A quick live check (every minute) is let finish first.
  for (let i = 0; i < 90 && fetcher.getCurrentRun()?.live; i++) await new Promise((r) => setTimeout(r, 1000));
  if (fetcher.getCurrentRun()) return res.status(409).json({ error: 'A fetch is already running' });
  const only = Array.isArray(req.body?.sources) && req.body.sources.length ? req.body.sources : undefined;
  const hours = Number(req.body?.hours) || undefined;
  fetcher.runFetch({ trigger: 'manual', only, hours }).catch((e) => console.error('[fetch]', e.message));
  res.status(202).json({ started: true, run: runSummary(fetcher.getCurrentRun()) });
}));

app.get('/api/settings', (_req, res) => res.json(getSettings()));
// Every title the user said is a good fit, each checked against the current rules (Settings > Searches).
app.get('/api/settings/titles', (_req, res) => {
  const kw = getSettings().criteria.titleKeywords;
  // Words like "Java" or "AI" in the first list are keywords: they count with a role ("Java Engineer").
  res.json([
    ...require('./job-titles').map((g) => ({
      name: g.name,
      titles: g.titles.map((t) => (titleMatches(t, kw) ? { t, ok: true } : titleMatches(`${t} Engineer`, kw) ? { t, ok: true, keyword: true } : { t, ok: false })),
    })),
  ]);
});
app.put('/api/settings', admin.requireAdmin, (req, res) => {
  // Saving any setting needs the admin password typed again (not just a signed-in session).
  admin.confirmPassword(req.ip, req.body?.password);
  const { password, ...patch } = req.body || {};
  const s = updateSettings(patch);
  scheduler.start();
  fetcher.prune(s);
  res.json(s);
});

// ---------------- Admin lock ----------------
app.get('/api/admin', (req, res) => res.json({ passwordSet: admin.passwordSet(), loggedIn: admin.isAdmin(req) }));
app.post('/api/admin/setup', (req, res) => res.json({ token: admin.setup(req.ip, req.body?.code, req.body?.password) }));
app.post('/api/admin/login', (req, res) => res.json({ token: admin.login(req.ip, req.body?.password) }));
app.post('/api/admin/password', admin.requireAdmin, (req, res) => res.json({ token: admin.changePassword(req.ip, req.body?.current, req.body?.next) }));
app.post('/api/admin/logout', (req, res) => { admin.logout(req); res.json({ ok: true }); });

// ---------------- Platform name + theme (admin settings, shown to everyone) ----------------
const BRAND_DEFAULT = { name: 'ENGINEER MAITHA JOB BID PLATFORM', mode: 'light', primary: '#0f766e' };
const branding = () => ({ ...BRAND_DEFAULT, ...(db().branding || {}) });
app.get('/api/branding', (_req, res) => res.json(branding()));
// Saving needs the admin to be signed in AND to type the admin password again.
app.post('/api/admin/branding', admin.requireAdmin, (req, res) => {
  const b = req.body || {};
  admin.confirmPassword(req.ip, b.password);
  const next = branding();
  if (b.name !== undefined) {
    const name = String(b.name).replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) throw badRequest('The platform name cannot be empty');
    next.name = name;
  }
  if (b.mode !== undefined) {
    if (!['light', 'dark'].includes(b.mode)) throw badRequest('Mode must be light or dark');
    next.mode = b.mode;
  }
  // Every colour can be set on its own; '' = back to the theme's default for that part.
  for (const k of ['primary', 'accent', 'applied', 'sidebar', 'page', 'card', 'text']) {
    if (b[k] === undefined) continue;
    if (b[k] === '' && k !== 'primary') { delete next[k]; continue; }
    if (!/^#[0-9a-f]{6}$/i.test(String(b[k]))) throw badRequest(`Pick a colour for ${k}`);
    next[k] = String(b[k]).toLowerCase();
  }
  if (b.font !== undefined) {
    if (!['Inter', 'Roboto', 'Poppins', 'Montserrat', 'Open Sans', 'Lato', 'Nunito', 'Source Sans 3', 'Segoe UI', 'Georgia'].includes(b.font)) throw badRequest('Unknown font');
    next.font = b.font;
  }
  if (b.fontScale !== undefined) next.fontScale = Math.max(85, Math.min(125, Math.round(Number(b.fontScale) || 100)));
  if (b.radius !== undefined) next.radius = Math.max(0, Math.min(22, Math.round(Number(b.radius) || 0)));
  // Platform picture (logo): a small image, kept as a data URL. '' removes it.
  if (b.logo !== undefined) {
    if (b.logo === '') delete next.logo;
    else {
      const s = String(b.logo);
      if (!/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(s)) throw badRequest('The picture must be a PNG, JPG, WebP, GIF or SVG image');
      if (s.length > 700000) throw badRequest('The picture is too big (keep it under about 500 KB)');
      next.logo = s;
    }
  }
  db().branding = next;
  store.save();
  res.json(next);
});

// ---------------- Connected accounts (sign in with Google in the app browser) ----------------
const connectable = () => Object.values(SOURCES).filter((s) => s.connect);
function connectionView(s) {
  const c = s.connect;
  const st = connections.get(s.id);
  const envAuth = (s.id === 'jobright' && process.env.JOBRIGHT_COOKIE) || (s.id === 'hiringcafe' && process.env.HIRINGCAFE_COOKIE);
  return {
    id: s.id, name: s.name, needsLogin: c.needsLogin, optional: Boolean(c.optional), instructions: c.instructions, loginUrl: c.loginUrl,
    enabled: getSettings().sources[s.id], connected: Boolean(st.connected || envAuth), viaEnv: Boolean(envAuth),
    detail: st.detail || null, error: st.connected ? null : (st.error || null), checkedAt: st.checkedAt || null,
    lockedNote: st.connected ? (st.lockedNote || null) : null,
  };
}
const findConnectable = (id) => {
  const s = connectable().find((x) => x.id === id);
  if (!s) { const e = new Error('This source has no account to connect'); e.status = 404; throw e; }
  return s;
};

app.get('/api/connections', wrap(async (_req, res) => {
  res.json({
    browser: { available: Boolean(browser.findBrowser()), running: await browser.isRunning() },
    accounts: connectable().map(connectionView),
    locked: connections.isLocked(),
  });
}));

// Lock connections: nothing automatic can sign an account out; only the admin's Sign out does.
app.post('/api/connections/lock', admin.requireAdmin, (req, res) => {
  res.json({ locked: connections.setLocked(req.body?.locked !== false) });
});
// Admin signs one account out: its saved sign-in is removed from the app browser and it shows not connected.
app.post('/api/connections/:id/signout', admin.requireAdmin, wrap(async (req, res) => {
  const s = findConnectable(req.params.id);
  let removed = 0;
  try { removed = await browser.clearSite(new URL(s.connect.origin || s.connect.loginUrl).hostname); } catch (e) { console.error('[accounts] sign-out:', e.message); }
  connections.set(s.id, { connected: false, everConnected: false, detail: null, error: 'Signed out by the admin', checkedAt: new Date().toISOString() }, { byAdmin: true });
  console.log('[accounts] ' + s.name + ': signed out by the admin (' + removed + ' saved cookies removed)');
  res.json(connectionView(s));
}));

app.post('/api/connections/:id/open', admin.requireAdmin, wrap(async (req, res) => {
  const s = findConnectable(req.params.id);
  await browser.openLogin(s.connect.loginUrl);
  watchSignIn(s);
  res.json({ ok: true, instructions: s.connect.instructions });
}));

/**
 * After "Connect": watch the sign-in window. As soon as the account is signed in, save it as connected,
 * close the window and carry on in the background. No "Check connection" click needed. The sign-in
 * stays saved in the app's browser profile, so it never has to be done again.
 */
const watching = new Set();
function watchSignIn(s) {
  if (watching.has(s.id)) return;
  watching.add(s.id);
  const started = Date.now();
  (async () => {
    await new Promise((r) => setTimeout(r, 8000));
    while (Date.now() - started < 15 * 60000) {
      try {
        const r = await s.connect.verify();
        if (r.connected) {
          connections.set(s.id, { connected: true, everConnected: true, detail: r.detail || null, error: null, checkedAt: new Date().toISOString() });
          console.log(`[accounts] ${s.name}: signed in, saved permanently`);
          await browser.finishLogin().catch(() => {});
          if (s.id === 'linkedin') resolver.requeueUnresolved();
          return;
        }
      } catch { /* window still loading / user still typing */ }
      await new Promise((r) => setTimeout(r, 8000));
    }
  })().finally(() => watching.delete(s.id));
}

app.post('/api/connections/:id/verify', admin.requireAdmin, wrap(async (req, res) => {
  const s = findConnectable(req.params.id);
  const now = new Date().toISOString();
  try {
    const r = await s.connect.verify();
    connections.set(s.id, { connected: r.connected, detail: r.detail || null, error: r.error || null, checkedAt: now, ...(r.connected ? { everConnected: true } : {}) });
    if (r.connected) {
      browser.finishLogin().catch(() => {}); // close the sign-in window; the session stays saved
      if (s.id === 'linkedin') resolver.requeueUnresolved();
    }
  } catch (e) {
    // A hiccup (browser restarting, timeout) is not a sign-out: keep the saved connection.
    connections.set(s.id, { error: `Check failed (${e.message}); will retry automatically.`, checkedAt: now });
  }
  res.json(connectionView(s));
}));

/**
 * Permanent sign-ins: the sessions live in the app's own Chrome profile. Every 10 minutes (and on
 * start) each account is re-checked in the background. A hiccup never disconnects it; a valid saved
 * session reconnects automatically, so nobody has to sign in again.
 */
async function keepConnected() {
  for (const s of connectable()) {
    if (!s.connect?.verify) continue;
    const cur = connections.get(s.id);
    // Never tried: skip. Tried (Connect was clicked, even if that check failed): keep checking, so a
    // sign-in that finished after the first check still connects by itself.
    if (!cur.connected && !cur.detail && !cur.everConnected && !cur.error) continue;
    try {
      const r = await s.connect.verify();
      const now = new Date().toISOString();
      if (r.connected) {
        const was = cur.connected;
        connections.set(s.id, { connected: true, everConnected: true, detail: r.detail || cur.detail || null, error: null, checkedAt: now });
        if (!was) {
          console.log(`[accounts] ${s.name}: saved sign-in is valid, reconnected automatically`);
          if (s.id === 'linkedin') resolver.requeueUnresolved();
        }
      } else {
        connections.set(s.id, { connected: false, error: r.error || 'Signed out', checkedAt: now });
      }
    } catch (e) { /* hiccup: keep the current state, try again next time */ }
  }
}
setTimeout(() => keepConnected().catch(() => {}), 20000);

// Jobs turned away only because their page had no written description, or because the page didn't
// itself say "remote" although the source lists them as Remote: check them again (those rules were relaxed).
setTimeout(() => {
  let n = 0;
  for (const j of db().jobs) {
    if (Date.now() - Date.parse(j.firstSeenAt || j.postedAt) > 48 * 36e5) continue;
    if (j.pageCheck === 'page_no_description') { j.pageCheckV = null; j.pageCheckedAt = null; j.pageOk = undefined; n++; }
    // Wrongly flagged as "government" by the standard veterans self-identification form on the page.
    if (j.applyType === 'blocked' && j.blockedReason === 'government' && !require('./sources/util').isGovernmentEmployer(j.company)) {
      j.applyType = 'external'; j.blockedReason = null; j.linkVerifiedAt = null; j.remoteVerified = undefined; j.workplaceCheckedAt = j.workplaceCheckedAt || new Date().toISOString(); n++;
      continue;
    }
    if (j.applyType === 'blocked' && j.blockedReason === 'not_remote_unconfirmed' && j.workplace === 'Remote') {
      j.applyType = 'external'; j.blockedReason = null; j.linkVerifiedAt = null; j.remoteVerified = undefined; n++;
    }
  }
  if (n) { store.save(); console.log(`[startup] ${n} jobs queued to be checked again under the relaxed rules`); }
  // 2026-11-27: every job is kept and labelled (Remote / Hybrid / Onsite, clearance, drug test,
  // government). Jobs turned away for those reasons earlier go back through the checks once.
  const LABEL_ONLY = ['not_remote', 'not_remote_unconfirmed', 'security_clearance', 'drug_test', 'government'];
  let relabel = 0;
  if (!getSettings().criteria.remoteOnly) {
    for (const j of db().jobs) {
      if (j.applyType !== 'blocked' || !LABEL_ONLY.includes(j.blockedReason) || j.relabeled) continue;
      if (Date.now() - jobTime(j) > getSettings().retentionHours * 36e5) continue;
      if (applyTypeFor(j.applyUrl) !== 'external') continue;
      j.applyType = 'external'; j.blockedReason = null; j.relabeled = true;
      j.linkVerifiedAt = null; j.remoteVerified = undefined; j.pageCheckV = null; j.pageOk = undefined;
      relabel++;
    }
  }
  if (relabel) { store.save(); verifier.kick(); console.log(`[startup] ${relabel} jobs turned away as hybrid / on-site / clearance / drug test / government are being checked again to be labelled`); }
  // 2026-11-27: a job whose workplace isn't stated counts as Remote. Earlier, readers that have no
  // workplace field guessed "Onsite": relabel those once from the text (an explicit on-site stays).
  const EXPLICIT = /^(lv|ab|wd|wk|rc|bh|gm|tt)-/; // Lever, Ashby, Workday, Workable, Recruitee, BambooHR, Gem, Teamtailor state it
  let unstated = 0;
  for (const j of db().jobs) {
    if (j.workplace !== 'Onsite' || j.unstatedFix) continue;
    j.unstatedFix = true;
    if ((j.linkedinWorkplace || []).length || EXPLICIT.test(String(j.externalId || '')) || j.source === 'workable') continue;
    j.workplace = undefined;
    require('./sources/util').tagJob(j, '', { linkedin: j.linkedinWorkplace });
    if (j.workplace !== 'Onsite') unstated++;
  }
  if (unstated) { store.save(); console.log(`[startup] ${unstated} jobs with no stated workplace now counted as Remote`); }
  // A link counted as a company link that is really a job site's own page (e.g. ycombinator.com, added
  // to the job-site list later): reclassify, so it never reaches the board or Bonus Links.
  let siteFix = 0;
  for (const j of db().jobs) if (j.applyType === 'external' && j.applyUrl && applyTypeFor(j.applyUrl) !== 'external') { j.applyType = 'internal'; siteFix++; }
  if (siteFix) { store.save(); console.log(`[startup] ${siteFix} job-site links reclassified (not direct company links)`); }
  // Remote only, permanently (user, 2026-11-27): delete hybrid / on-site jobs from the pool (and jobs
  // turned away as not remote). Jobs someone opened are kept so their "Jobs Opened" history stays.
  {
    const openedIds = new Set();
    for (const d of Object.values(db().devices || {})) for (const id of Object.keys(d.opened || {})) openedIds.add(id);
    const before = db().jobs.length;
    const gone = [];
    db().jobs = db().jobs.filter((j) => {
      const nonRemote = j.workplace === 'Hybrid' || j.workplace === 'Onsite' || (j.applyType === 'blocked' && /^not_remote/.test(j.blockedReason || ''));
      if (!nonRemote || openedIds.has(j.id)) return true;
      gone.push(j.id);
      return false;
    });
    if (gone.length) {
      require('./daily-log').forget(gone);
      store.save();
      console.log(`[startup] ${before - db().jobs.length} hybrid / on-site jobs deleted (remote only)`);
    }
  }
  // Old "why not added" labels stored on jobs (before they were worked out per request): clear them.
  let staleWhy = 0;
  for (const j of db().jobs) if (j.bonusReason !== undefined) { delete j.bonusReason; staleWhy++; }
  if (staleWhy) { store.save(); console.log(`[startup] cleared ${staleWhy} old Bonus labels`); }
  // Label every job already in the pool (Remote / Hybrid / Onsite + flags) if it has no labels yet.
  let tagged = 0;
  for (const j of db().jobs) if (!j.flags) { require('./sources/util').tagJob(j, '', { linkedin: j.linkedinWorkplace }); tagged++; }
  if (tagged) { store.save(); console.log(`[startup] ${tagged} jobs labelled`); }
  // LinkedIn jobs marked "no company link, no Easy Apply" were often a gap in LinkedIn's answer (asked
  // again, Poka's job came back Hybrid with a Greenhouse link). Ask LinkedIn once more for each.
  let again = 0;
  for (const j of db().jobs) {
    if (j.source === 'linkedin' && j.applyType === 'unknown' && !j.reResolved && Date.now() - jobTime(j) < getSettings().retentionHours * 36e5) {
      j.applyType = 'pending'; j.reResolved = true; j.resolvedAt = null; again++;
    }
  }
  if (again) { store.save(); resolver.kick(); console.log(`[startup] ${again} LinkedIn jobs sent back to find their company link`); }
  // US and Canada only: jobs whose location is really elsewhere ("Barcelona, CT, Spain", "Remote job,
  // United Arab Emirates") slipped through an older country check. Take them off the board and out of
  // the per-day counts.
  const { detectCountry } = require('./sources/util');
  const gone = [];
  for (const j of db().jobs) {
    if (j.applyType !== 'external') continue;
    if (detectCountry(j.location) === 'OTHER' || detectCountry(j.title) === 'OTHER') { j.applyType = 'blocked'; j.blockedReason = 'country'; gone.push(j.id); continue; }
    // Only jobs posted in the past 7 days: one that was already older than that when it was added goes.
    const posted = Date.parse(j.postedAt || ''), added = Date.parse(j.firstSeenAt || '');
    if (posted && added && added - posted > (getSettings().retentionHours * 60 + 15) * 6e4) { j.applyType = 'blocked'; j.blockedReason = 'too_old'; gone.push(j.id); }
  }
  // Also log entries whose job was already cleared from the pool.
  // ...and ones whose title is now excluded (Security, Technical, Architect, Director, Intern...).
  const kw = getSettings().criteria.titleKeywords;
  // (also LinkedIn job pages used as the Apply link: never allowed, they can be Easy Apply)
  const liPage = (u) => /^https?:\/\/([a-z]+\.)?linkedin\.com\//i.test(u || '');
  // Direct apply only (Settings): a job-site page (Himalayas, Jobright...) is not a direct application link.
  const notDirect = (u) => getSettings().criteria.externalOnly && applyTypeFor(u) !== 'external';
  for (const e of db().addedLog || []) if ((detectCountry(e.location) === 'OTHER' || !titleMatches(e.title, kw) || liPage(e.applyUrl) || notDirect(e.applyUrl)) && !gone.includes(e.id)) gone.push(e.id);
  if (gone.length) {
    require('./daily-log').forget(gone);
    store.save();
    console.log(`[startup] ${gone.length} jobs outside the US / Canada, with excluded titles, or posted more than 7 days ago removed from the board / daily log`);
  }
}, 4000);

// One-time (each start) clean-up: the same apply link must be in the pool only once. The first one
// fetched stays; later copies are marked duplicates. Jobs someone opened are never touched.
setTimeout(() => {
  const openedIds = new Set();
  for (const d of Object.values(db().devices || {})) for (const id of Object.keys(d.opened || {})) openedIds.add(id);
  const jobs = db().jobs.filter((j) => j.applyType === 'external')
    .sort((a, b) => Date.parse(a.firstSeenAt || a.postedAt) - Date.parse(b.firstSeenAt || b.postedAt));
  let n = 0;
  for (const j of jobs) {
    if (openedIds.has(j.id) || j.applyType !== 'external') continue;
    const other = fetcher.sameLinkInPool(j);
    if (other && Date.parse(other.firstSeenAt || other.postedAt) <= Date.parse(j.firstSeenAt || j.postedAt)) {
      j.applyType = 'duplicate';
      j.duplicateOf = other.id;
      n++;
    }
  }
  if (n) { store.save(); console.log(`[startup] ${n} duplicate job links removed from the pool`); }
}, 5000);
setInterval(() => browser.tidyTabs().catch(() => {}), 2 * 60000);
setTimeout(() => browser.tidyTabs().catch(() => {}), 10000);
setInterval(() => keepConnected().catch(() => {}), 10 * 60000);

// ---------------- Admin: add job links by hand ----------------
// Paste one or many links (or a bookmarks file); each is read and checked like fetched jobs: the ones
// that meet the requirements are added, the rest are ignored with the reason shown.
const manual = require('./manual-links');
app.post('/api/links', admin.requireAdmin, (req, res) => {
  const text = [req.body?.text, ...(Array.isArray(req.body?.urls) ? req.body.urls : [])].filter((x) => typeof x === 'string').join('\n');
  const r = manual.submit(text, 'admin');
  if (!r.found) return res.status(400).json({ error: 'No web links found in what you pasted.' });
  res.json(r);
});
app.get('/api/links', admin.requireAdmin, (_req, res) => res.json(manual.view()));
app.post('/api/links/clear', admin.requireAdmin, (_req, res) => { manual.clear(); res.json(manual.view()); });
app.get('/api/links/bookmark-key', admin.requireAdmin, (req, res) => res.json({ key: manual.bookmarkKey(req.query.renew === '1') }));
// The "Add to Job Bid" bookmark button: works from any job page, with the admin's secret bookmark key.
app.post('/api/links/bookmark', (req, res) => {
  if (!manual.keyOk(req.body?.key)) return res.status(403).json({ error: 'This bookmark is not valid any more. Make a new one in Add Links.' });
  const r = manual.submit(String(req.body?.url || ''), 'bookmark');
  if (!r.found) return res.status(400).json({ error: 'No web link was sent.' });
  res.json(r);
});

// ---------------- Jobs added per day ----------------
const dailyLog = require('./daily-log');
app.get('/api/daily', (_req, res) => res.json(dailyLog.days()));
app.get('/api/daily/:date', (req, res) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.date)) throw badRequest('Date must be YYYY-MM-DD');
  res.json(dailyLog.jobsOn(req.params.date));
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (!err.status || err.status >= 500 || typeof err.status !== 'number') console.error(err);
  res.status(typeof err.status === 'number' ? err.status : 500).json({ error: err.message || 'Server error' });
});

const PORT = Number(process.env.PORT) || 4000;
const httpServer = app.listen(PORT, () => {
  setTimeout(() => { try { queryJobs({ bonus: '1', hours: 'all', pageSize: 1 }, []); } catch (e) { console.error('[bonus]', e.message); } }, 90000);
  console.log(`Job Bid Platform running at http://localhost:${PORT}`);
  scheduler.start();
  scheduler.catchUpOnStart();
  resolver.kick();
  verifier.kick();
  pageChecker.kick();
  // Pick up jobs as the earlier checks clear them: remote check -> page check -> board.
  setInterval(() => { verifier.kick(); pageChecker.kick(); }, 30000);
  // Log each job the moment it reaches the board (the "Jobs Per Day" tab).
  try { dailyLog.record(); } catch (e) { console.error('[daily]', e.message); }
  setInterval(() => { try { dailyLog.record(); } catch (e) { console.error('[daily]', e.message); } }, 10000);
});
// Keep idle connections open longer than Node's 5 s default (clients reusing a closed one got errors).
httpServer.keepAliveTimeout = 65000;
httpServer.headersTimeout = 66000;

// Safety net: a stray error somewhere must never take the whole platform down.
process.on('unhandledRejection', (e) => console.error('[unhandled]', e && e.message ? e.message : e));
process.on('uncaughtException', (e) => console.error('[uncaught]', e && e.stack ? e.stack : e));

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try { store.flush(); } catch (e) { console.error(e.message); }
    process.exit(0);
  });
}
