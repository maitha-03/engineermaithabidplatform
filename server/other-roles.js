'use strict';
// "Other Roles": ONLY the role types the user listed (server/other-role-titles.js). Fully remote only (as
// everywhere else). Kept separately and slim (no descriptions), because thousands arrive with every pass:
//   - US / Canada only, the employer's own apply link only (never Easy Apply, never a re-poster),
//   - posted within the Days-of-jobs window, one entry per link.
// Not page-checked (too many to open one by one).
const store = require('./store');
const U = require('./sources/util');

const MAX = 30000; // newest kept when over the cap
const list = () => { if (!Array.isArray(store.db.otherRoles)) store.db.otherRoles = []; return store.db.otherRoles; };

const linkKey = (url) => {
  try { const u = new URL(U.canonicalJobUrl(url)); return (u.host.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + (u.search || '')).toLowerCase(); } catch { return null; }
};
let index = null; // link key -> entry
const idx = () => {
  if (!index) { index = new Map(); for (const e of list()) { const k = linkKey(e.applyUrl); if (k) index.set(k, e); } }
  return index;
};

/** Offer a fetched job whose title isn't one of your roles. Returns true if it was added. */
// The Other Roles tab was replaced by the User Guide (2026-12-01): nothing is collected any more.
const ENABLED = false;

function add(job, settings, hintCountry) {
  if (!ENABLED) return false;
  if (!job || !job.title || !job.applyUrl) return false;
  // ONLY the role types the user listed (server/other-role-titles.js), never the excluded roles.
  if (!require('./settings').isOtherRole(job.title)) return false;
  if (U.applyTypeFor(job.applyUrl) !== 'external' || job.easyApply || job.applyType === 'easy') return false;
  if (U.isReposter(job.applyUrl) || U.isReposterCompany(job.company)) return false;
  const posted = Date.parse(job.postedAt || '');
  if (!posted || Date.now() - posted > ((settings.retentionHours || 168) * 60 + 15) * 6e4) return false;
  const detected = U.detectCountry(job.location) || U.detectCountry(job.title);
  const country = detected && detected !== 'OTHER' ? detected : (detected === 'OTHER' ? null : (job.country || hintCountry || null));
  if (!country || !(settings.criteria.countries || ['US', 'CA']).includes(country)) return false;
  const k = linkKey(job.applyUrl);
  if (!k) return false;
  const have = idx().get(k);
  if (have) { have.lastSeenAt = new Date().toISOString(); return false; }
  U.tagJob(job); // Remote / Hybrid / Onsite + clearance / drug test / government
  if (job.workplace !== 'Remote') return false; // fully remote only (user, 2026-11-30)
  const e = {
    id: `or-${store.id()}`, title: job.title, company: job.company, companyLogo: job.companyLogo || null,
    location: job.location || '', country, workplace: job.workplace, flags: job.flags,
    postedAt: new Date(posted).toISOString(), firstSeenAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(),
    applyUrl: job.applyUrl, url: job.url || job.applyUrl, source: job.source, employmentType: job.employmentType || null,
    salaryMin: job.salaryMin || null, salaryMax: job.salaryMax || null, salaryCurrency: job.salaryCurrency || null, salaryPeriod: job.salaryPeriod || null,
    applyType: 'external', otherRole: true,
  };
  list().push(e);
  idx().set(k, e);
  store.save();
  return true;
}

/** Drop entries posted before the window; keep the newest MAX. */
function prune(settings) {
  if (!ENABLED) { if (list().length) { store.db.otherRoles = []; index = null; store.save(); } return 0; }
  const cutoff = Date.now() - (settings.retentionHours || 168) * 36e5;
  const { isOtherRole } = require('./settings');
  // Fully remote, and only the role types the user listed (never the excluded roles).
  let l = list().filter((e) => Date.parse(e.postedAt) >= cutoff && e.workplace === 'Remote' && isOtherRole(e.title));
  if (l.length > MAX) l = l.sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt)).slice(0, MAX);
  if (l.length !== list().length) { store.db.otherRoles = l; index = null; store.save(); }
  return l.length;
}

const find = (id) => list().find((e) => e.id === id) || null;
const all = () => list();

module.exports = { add, prune, find, all };
