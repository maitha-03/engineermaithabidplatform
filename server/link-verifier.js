'use strict';
// Loaded once on first use (require() inside hot loops is slow).
let _settingsMod; const settingsMod = () => _settingsMod || (_settingsMod = require('./settings'));
let _utilMod; const utilMod = () => _utilMod || (_utilMod = require('./sources/util'));
let _pcMod; const pcMod = () => _pcMod || (_pcMod = require('./page-checker'));
// "Fully remote" link verifier.
//
// Before a job (from anywhere other than the company boards) is shown, this opens its real apply
// link and reads the page:
//  - any sign the role is hybrid / on-site / in-office (or needs a clearance / drug test) -> removed;
//  - it must also show positive evidence of remote work: the page says remote, the page's
//    schema.org data says TELECOMMUTE, LinkedIn's own workplace field says Remote, or the source
//    says Remote and the page is a JavaScript-only shell with no text that could contradict it.
// Jobs only appear on the board once verified (job.remoteVerified === true).
const cheerio = require('cheerio');
const store = require('./store');
const U = require('./sources/util');

const CONCURRENCY = 6; // pages are parsed on the server: fewer at once keeps the platform responsive
const state = { running: false, verified: 0, removed: 0, unreachable: 0 };
let loopPromise = null;

const liId = (j) => j.linkedinId || (j.source === 'linkedin' ? j.externalId : null);

/** Waiting for verification: external link, not from the company boards, not yet checked. */
const queue = () => store.db.jobs
  .filter((j) => j.applyType === 'external' && j.source !== 'careers' && !j.linkVerifiedAt && !j.demo
    && (!liId(j) || j.workplaceCheckedAt)) // LinkedIn jobs: after LinkedIn's own workplace field was read
  .sort((a, b) => Date.parse(b.postedAt || b.firstSeenAt) - Date.parse(a.postedAt || a.firstSeenAt));

/** All schema.org JobPosting objects in the page's JSON-LD blocks. */
function jobPostings($) {
  const out = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    const t = o['@type'];
    if (t === 'JobPosting' || (Array.isArray(t) && t.includes('JobPosting'))) out.push(o);
    if (o['@graph']) walk(o['@graph']);
  };
  $('script[type="application/ld+json"]').each((_, s) => { try { walk(JSON.parse($(s).html())); } catch { /* bad JSON */ } });
  return out;
}

/**
 * Read ONLY this job from its apply page: the page's own JobPosting data if present, else its main
 * content area. Sidebars, "similar jobs", headers and footers are ignored (they mention other jobs).
 */
async function readPage(url) {
  try {
    const html = await U.request(url, { retries: 0, timeout: 15000, headers: { accept: 'text/html' } });
    const $ = cheerio.load(html);
    const postings = jobPostings($);
    const ldRemote = postings.some((p) => /TELECOMMUTE/i.test(JSON.stringify(p.jobLocationType || '')));
    const ldText = postings.map((p) => `${p.title || ''}\n${U.stripHtml(p.description || '')}\n${JSON.stringify(p.jobLocation || '')}`).join('\n');
    $('script, style, noscript, svg, nav, header, footer, aside, [class*="similar" i], [class*="recommend" i], [class*="related" i], [id*="similar" i], [id*="recommend" i], [id*="related" i]').remove();
    const main = $('main').first().text() || $('article').first().text() || $('[role="main"]').first().text();
    const text = U.clean(postings.length ? ldText : (main || $('body').text())).slice(0, 60000);
    return { ok: true, text, title: U.clean($('title').text()), ldRemote, structured: postings.length > 0 };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function verify(job) {
  const page = await readPage(job.applyUrl);
  const sourceSaysRemote = job.workplace === 'Remote';
  const linkedinRemote = Array.isArray(job.linkedinWorkplace) ? job.linkedinWorkplace.includes('Remote') : null;
  const locRemote = /remote/i.test(job.location || '');
  const allText = `${job.title}\n${job.location || ''}\n${job.descriptionText || ''}\n${page.ok ? page.text : ''}`;

  // 2026-11-27: every job is kept and labelled. The page is read to label it Remote / Hybrid / Onsite
  // and to flag clearance / drug test / government; only a closed posting is removed (and non-remote
  // jobs when Settings > "Fully remote only" is on).
  let reason = null;
  if (page.ok && /no longer (accepting applications|available|open)|position (has been )?(filled|closed)|job (is )?(closed|expired)|this job (posting )?(has )?expired/i.test(page.text.slice(0, 4000))) reason = 'closed';
  const pageSaysRemote = page.ok && (page.ldRemote || /\b(fully[- ]remote|100% remote|remote[- ](first|role|position|job|us|usa|united states|canada|within)|work (from|at) home|work from anywhere|(location|workplace)[^.]{0,30}remote|\bremote\b)/i.test(`${page.title}\n${page.text}`));
  // (The source's own Remote / Hybrid / Onsite value is used when LinkedIn and the text say nothing.)
  U.tagJob(job, page.ok ? page.text : '', { linkedin: job.linkedinWorkplace, pageSaysRemote });
  void allText; void locRemote; void sourceSaysRemote; void linkedinRemote;
  if (!reason && settingsMod().getSettings().criteria.remoteOnly && job.workplace !== 'Remote') reason = 'not_remote';

  job.linkVerifiedAt = new Date().toISOString();
  job.linkCheck = page.ok ? 'read' : `unreachable: ${page.error}`;
  if (!page.ok) state.unreachable++;
  if (reason) {
    job.applyType = 'blocked';
    job.blockedReason = reason;
    job.remoteVerified = false;
    state.removed++;
  } else {
    job.remoteVerified = true;
    state.verified++;
  }
  store.save();
}

async function loop() {
  state.running = true;
  try {
    for (;;) {
      const batch = queue().slice(0, CONCURRENCY);
      if (!batch.length) break;
      await new Promise((r) => setTimeout(r, 250)); // let page requests in between batches
      await Promise.all(batch.map((j) => verify(j).catch((e) => {
        j.linkVerifiedAt = new Date().toISOString();
        j.linkCheck = `error: ${e.message}`;
        j.remoteVerified = false;
        store.save();
      })));
    }
  } finally {
    state.running = false;
    loopPromise = null;
  }
}

function kick() {
  if (!loopPromise && queue().length) loopPromise = loop().catch((e) => console.error('[verifier]', e.message));
}

const status = () => ({ ...state, waiting: queue().length });

/**
 * Is this job allowed on the board? It must be verified fully remote (company-board jobs by their own
 * ATS data, others by the link check) AND its link must have passed the page check: opens properly,
 * shows the description, scrolls, and has a usable Apply button / application form.
 */
const isCompanyLinkVerified = (j) => (j.source === 'careers' || j.remoteVerified === true) && j.pageOk === true
  && j.pageCheckV === pcMod().VERSION;

/**
 * Jobs whose Apply link is the job site's own page (LinkedIn / Jobright / job board), allowed when
 * Settings > Job rules > "Company apply links only" is off (default since 2026-11-26). Never Easy Apply,
 * never a re-poster; the source lists them as fully remote and they passed every job rule when fetched.
 * (LinkedIn "unknown" = signed in, LinkedIn shows neither a company link nor Easy Apply.)
 */
const JOB_SITE_TYPES = ['unknown', 'offsite_unresolved', 'internal'];
function isJobSiteLink(j) {
  const { getSettings } = settingsMod();
  const { isReposter } = utilMod();
  if (getSettings().criteria.externalOnly) return false;
  const url = j.applyUrl || j.url;
  // Never a LinkedIn job page: LinkedIn can show its Easy Apply button there even when its data says
  // otherwise (user report 2026-11-26, Poka "Senior AI Developer"). LinkedIn jobs need their company link.
  if (/(^|\.)linkedin\.com$/i.test((() => { try { return new URL(url).hostname; } catch { return ''; } })())) return false;
  return JOB_SITE_TYPES.includes(j.applyType) && !j.easyApply && j.workplace === 'Remote' && Boolean(url) && !isReposter(url) && !j.blockedReason;
}

/** On the board: a checked company link, or (if allowed) the job site's own page. Never Easy Apply. */
const isVerified = (j) => !j.easyApply && j.applyType !== 'easy' && (isCompanyLinkVerified(j) || isJobSiteLink(j));

module.exports = { kick, status, isVerified, isJobSiteLink };
