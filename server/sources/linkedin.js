'use strict';
// LinkedIn public "guest" job search, filtered to remote jobs posted since the last run.
// Search results don't say where "Apply" goes, so every new job goes through the background
// checker (linkedin-resolver.js): the public job page tells Easy Apply vs company site, and, if
// you connected LinkedIn with Google, your signed-in session reveals the company-site URL.
const cheerio = require('cheerio');
const { request, sleep, parseRelative, clean } = require('./util');
const browser = require('../browser');

const SEARCH = 'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search';
const DETAIL = 'https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/';
const ORIGIN = 'https://www.linkedin.com';
const PER_PAGE = 10; // LinkedIn returns 10 cards per guest page

// One shared pace for LinkedIn's public pages (searches from the live checks AND the hourly fetch,
// and job pages): one request every GAP ms. On "too many requests" (429) everything waits COOL ms,
// then carries on. Staying under the limit is what keeps it fast: a refusal costs minutes.
const GAP = 2000;
const COOL = 120000;
let nextSlot = 0;
let coolUntil = 0;
let strikes = 0;
let lastStrike = 0;
async function guestTurn() {
  for (;;) {
    const now = Date.now();
    const wait = Math.max(coolUntil, nextSlot) - now;
    if (wait <= 0) { nextSlot = now + GAP; return; }
    await sleep(Math.min(wait, 5000));
  }
}
async function guestGet(url, opts) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await guestTurn();
    try {
      return await request(url, { ...opts, retries: 0 });
    } catch (e) {
      if (e.status !== 429) throw e;
      // Everyone pauses, then this request is tried again. Repeated refusals pause longer (2, 4, 8 min).
      strikes = Date.now() - lastStrike < 15 * 60000 ? Math.min(strikes + 1, 3) : 1;
      lastStrike = Date.now();
      coolUntil = Date.now() + COOL * 2 ** (strikes - 1);
      console.log(`[linkedin] LinkedIn asked to slow down (429): pausing ${COOL * 2 ** (strikes - 1) / 60000} min, then continuing`);
    }
  }
  const e = new Error('LinkedIn rate limit'); e.status = 429; throw e;
}
const guestStatus = () => ({ coolingDown: coolUntil > Date.now(), resumesAt: coolUntil > Date.now() ? new Date(coolUntil).toISOString() : null });

async function fetchJobs(q, ctx) {
  const jobs = [];
  const seen = new Set();
  let start = 0;
  const pages = Math.max(1, Math.round(ctx.maxPages * 2.5));
  const seconds = Math.max(300, Math.round((ctx.lookbackHours || 24) * 3600)); // live checks: minutes

  for (let page = 0; page < pages; page++) {
    const params = new URLSearchParams({
      keywords: q.keywords,
      location: q.location || 'United States',
      f_TPR: `r${seconds}`,
      sortBy: 'DD',
      start: String(start),
    });
    if (q.remote) params.set('f_WT', '2'); // Remote

    let html;
    try {
      html = await guestGet(`${SEARCH}?${params}`, { headers: { accept: 'text/html' } });
    } catch (e) {
      if (e.status === 400 || e.status === 404) break; // past the last page
      if (jobs.length) { ctx.log(`LinkedIn "${q.keywords}" stopped at page ${page + 1}: ${e.message}`); break; }
      throw e;
    }
    const $ = cheerio.load(html);
    const cards = $('li');
    if (!cards.length) break;

    cards.each((_, el) => {
      const c = $(el);
      const urn = c.find('[data-entity-urn]').attr('data-entity-urn') || c.attr('data-entity-urn') || '';
      const link = (c.find('a.base-card__full-link').attr('href') || c.find('a[href*="/jobs/view/"]').attr('href') || '').split('?')[0];
      const id = urn.split(':').pop() || (link.match(/-(\d+)\/?$/) || [])[1];
      if (!id || seen.has(id)) return;
      seen.add(id);
      const time = c.find('time');
      jobs.push({
        externalId: id,
        title: clean(c.find('.base-search-card__title').text()),
        company: clean(c.find('.base-search-card__subtitle').text()),
        location: clean(c.find('.job-search-card__location').text()),
        workplace: q.remote ? 'Remote' : undefined,
        postedAt: parseRelative(time.text()) || time.attr('datetime') || null,
        salaryText: clean(c.find('.job-search-card__salary-info').text()) || null,
        companyLogo: c.find('img').attr('data-delayed-url') || null,
        url: link || `https://www.linkedin.com/jobs/view/${id}`,
        applyUrl: null,
        applyType: 'pending',
        easyApply: /easy apply/i.test(c.text()) || undefined,
      });
    });

    start += cards.length;
    if (cards.length < PER_PAGE) break;
  }
  return jobs;
}

/** Public job page: description, criteria, and whether "Apply" is Easy Apply or a company site. */
async function fetchDetail(externalId) {
  const html = await guestGet(DETAIL + encodeURIComponent(externalId), { timeout: 12000, headers: { accept: 'text/html' } });
  const $ = cheerio.load(html);
  const out = {};
  const desc = $('.show-more-less-html__markup').html() || $('.description__text').html();
  if (desc) out.descriptionHtml = desc;
  $('.description__job-criteria-item').each((_, el) => {
    const head = clean($(el).find('.description__job-criteria-subheader').text()).toLowerCase();
    const val = clean($(el).find('.description__job-criteria-text').text());
    if (head.includes('employment')) out.employmentType = val;
    if (head.includes('seniority')) out.seniority = val;
    if (head.includes('industr')) out.industry = val;
  });
  const salary = clean($('.salary.compensation__salary').text());
  if (salary) out.salaryText = salary;
  // Title / company / place (used when a LinkedIn link is added by hand).
  out.meta = {
    title: clean($('.top-card-layout__title, h1').first().text()),
    company: clean($('.topcard__org-name-link, .top-card-layout__second-subline a').first().text()),
    location: clean($('.topcard__flavor--bullet').first().text()),
    posted: clean($('.posted-time-ago__text').first().text()),
  };
  if ($('[data-tracking-control-name*="apply-link-offsite"]').length) out.applyMode = 'offsite';
  else if ($('[data-tracking-control-name*="apply-link-onsite"]').length) out.applyMode = 'onsite';
  else if (/no longer accepting applications/i.test($.text())) out.applyMode = 'closed';
  // Some postings still embed the offsite URL for logged-out visitors.
  const code = $('code#applyUrl').html() || '';
  const m = code.match(/"(https?:[^"]+)"/);
  if (m) {
    try { const u = new URL(m[1].replace(/&amp;/g, '&')); out.externalUrl = u.searchParams.get('url') || m[1]; } catch { /* ignore */ }
  }
  return out;
}

// Runs inside your signed-in LinkedIn tab in the app browser. Reads the job's apply method.
// LinkedIn's session cookie (JSESSIONID) lapses on the blank pages the platform uses and is renewed
// when a real LinkedIn page loads. No cookie: open the feed once (at most every 5 min), then try again,
// so a still-valid sign-in isn't mistaken for a sign-out.
let lastRenew = 0;
async function withSession(js) {
  let r = await browser.evalOn(ORIGIN, js);
  if (r && r.noCookie && Date.now() - lastRenew > 5 * 60000) {
    lastRenew = Date.now();
    try { await browser.landingUrl(ORIGIN + '/feed/', 6000); } catch { /* try the call again anyway */ }
    r = await browser.evalOn(ORIGIN, js);
  }
  return r;
}

const voyagerJs = (id) => `(async () => {
  const m = document.cookie.match(/JSESSIONID="?([^";]+)/);
  if (!m) return { status: 401, text: 'not signed in', noCookie: true };
  const r = await fetch('/voyager/api/jobs/jobPostings/${id}', { credentials: 'include', headers: { 'csrf-token': m[1], 'x-restli-protocol-version': '2.0.0', accept: 'application/json' } });
  return { status: r.status, text: await r.text() };
})()`;

/** Company-site URL for an offsite LinkedIn job, using your connected account. */
async function resolveExternal(externalId) {
  if (!/^\d+$/.test(String(externalId))) return { url: null };
  const r = await withSession(voyagerJs(externalId));
  if (r.status === 401 || r.status === 403) {
    const e = new Error('LinkedIn session is not signed in');
    e.status = 401;
    e.fatal = true;
    throw e;
  }
  if (r.status === 429) { const e = new Error('LinkedIn rate limit'); e.status = 429; throw e; }
  if (r.status !== 200) return { url: null };
  // The same response carries the full job description (used to screen out clearance / drug-test jobs).
  const d = r.text.match(/"description"\s*:\s*\{[^{}]*?"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  let description = null;
  if (d) { try { description = JSON.parse(`"${d[1]}"`); } catch { /* ignore */ } }
  // LinkedIn's workplace type(s) for this posting: 1 = On-site, 2 = Remote, 3 = Hybrid.
  const workplaceTypes = [...new Set([...r.text.matchAll(/fs_workplaceType:(\d)/g)].map((x) => x[1]))];
  const m = r.text.match(/"companyApplyUrl"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (m) return { url: JSON.parse(`"${m[1]}"`), description, workplaceTypes };
  if (/OnsiteApply/.test(r.text)) return { url: null, easy: true, description, workplaceTypes };
  return { url: null, description, workplaceTypes };
}

async function verify() {
  const r = await withSession(`(async () => {
    const m = document.cookie.match(/JSESSIONID="?([^";]+)/);
    if (!m) return { status: 401, text: '', noCookie: true };
    const res = await fetch('/voyager/api/me', { credentials: 'include', headers: { 'csrf-token': m[1], 'x-restli-protocol-version': '2.0.0', accept: 'application/json' } });
    return { status: res.status, text: await res.text() };
  })()`);
  if (r.status !== 200) return { connected: false, error: 'Not signed in to LinkedIn yet. Sign in (Continue with Google) in the Chrome window, then check again.' };
  const name = (r.text.match(/"firstName"\s*:\s*"([^"]*)"/) || [])[1];
  return { connected: true, detail: name ? `Signed in as ${name}` : 'Signed in' };
}

module.exports = {
  id: 'linkedin',
  name: 'LinkedIn',
  perQuery: true,
  concurrency: 6, // searches in parallel (each still pauses between pages; 429s back off automatically)
  timeoutMs: 6 * 60000, // searches share one LinkedIn pace (and wait out a rate-limit pause), so allow time
  method: 'Public job search (remote, US + Canada), checked one by one for Easy Apply vs company-site links.',
  configured: () => true,
  setupHint: null,
  authHint: null,
  connect: {
    origin: ORIGIN, loginUrl: 'https://www.linkedin.com/login', needsLogin: true, optional: true, verify,
    instructions: 'Click "Continue with Google" and pick your Gmail. Needed only to see the company-site link of LinkedIn jobs.',
  },
  fetch: fetchJobs,
  fetchDetail,
  resolveExternal,
  verify,
  guestStatus,
};
