'use strict';
// Job links added by hand (Admin → Add Links: paste one or many, upload a bookmarks file, or the
// "Add to Job Bid" bookmark button). Each link is read and checked against the same rules as fetched
// jobs; the ones that pass are added to the pool, the others are ignored with the reason shown.
// Nothing is ever submitted to an employer.
const cheerio = require('cheerio');
const store = require('./store');
const U = require('./sources/util');
const browser = require('./browser');

const READERS = 4; // links read at the same time
const KEEP = 1000; // entries kept in the panel's history
const maxAgeMs = () => ((require('./settings').getSettings().retentionHours || 168) * 60 + 15) * 6e4; // same window as fetched jobs
const REASONS = {
  too_old: 'Posted more than 7 days ago',
  not_a_link: 'Not a web link',
  already_in_pool: 'Already in your job pool',
  repeated: 'Pasted more than once',
  reposter: 'Job-copying site, not the employer\'s own page',
  job_board: 'Job board page with no company link',
  unreadable: 'Could not open the page',
  no_job: 'No job posting found on the page',
  no_company_link: 'The site did not give the company\'s application link',
  title: 'Title is not one of your job titles',
  not_remote: 'Not fully remote (hybrid, on-site, or the page doesn\'t say remote)',
  not_remote_unconfirmed: 'Not confirmed as fully remote',
  country: 'Not open to the US or Canada',
  easy_apply: 'LinkedIn Easy Apply',
  easy: 'LinkedIn Easy Apply',
  clearance: 'Needs a security clearance',
  drug_test: 'Needs a drug test',
  government: 'Government job or government contractor',
  closed: 'Job is closed / no longer accepting applications',
  reposter_site: 'Job-copying site, not the employer\'s own page',
  duplicate: 'Already in your job pool',
  unknown: 'LinkedIn shows no company application link',
  offsite_unresolved: 'LinkedIn shows no company application link',
  page_did_not_load: 'Page did not load',
  page_bot_check: 'Page shows a "verify you are human" check',
  page_job_closed: 'Job is closed / page not found',
  page_no_apply_button: 'No Apply button or application form',
  page_blocked_by_popup: 'A pop-up blocks the page',
  page_no_scrollbar: 'Page has no scroll bar',
  page_does_not_scroll: 'Page does not scroll',
  page_does_not_scroll_to_end: 'Page does not scroll to the end',
  page_does_not_scroll_back_up: 'Page does not scroll back up',
  page_scrolls_inside_box: 'Job is squeezed into a small scrolling box',
};
const reasonText = (r) => REASONS[r] || (r ? String(r).replace(/_/g, ' ') : 'Did not meet the requirements');

const list = () => { if (!store.db.manualLinks) store.db.manualLinks = []; return store.db.manualLinks; };
const queue = [];
let running = 0;

/** All web links in a pasted text, a bookmarks file (HTML), or a list. */
function extractUrls(text) {
  const out = [];
  const s = String(text || '');
  for (const m of s.matchAll(/https?:\/\/[^\s"'<>()\[\]{}|\\^`]+/gi)) out.push(m[0].replace(/[.,;:!?)]+$/, ''));
  return out;
}

const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

/** Add links; returns how many were queued. */
function submit(text, by = 'admin') {
  const urls = extractUrls(text).slice(0, 3000);
  const seenNow = new Set();
  let queued = 0;
  for (const raw of urls) {
    const url = U.canonicalJobUrl(raw) || raw;
    const entry = { id: store.id(), url: raw, addedAt: new Date().toISOString(), by, status: 'reading', reason: null, jobId: null, title: null, company: null };
    const key = url.toLowerCase().replace(/\/+$/, '');
    if (seenNow.has(key)) { entry.status = 'ignored'; entry.reason = 'repeated'; list().unshift(entry); continue; }
    seenNow.add(key);
    list().unshift(entry);
    queue.push(entry);
    queued++;
  }
  store.db.manualLinks = list().slice(0, KEEP);
  store.save();
  pump();
  return { found: urls.length, queued };
}

function pump() {
  while (running < READERS && queue.length) {
    const entry = queue.shift();
    running++;
    processOne(entry)
      .catch((e) => { entry.status = 'ignored'; entry.reason = 'unreadable'; entry.error = e.message; })
      .finally(() => {
        running--;
        store.save();
        try { require('./linkedin-resolver').kick(); require('./link-verifier').kick(); require('./page-checker').kick(); } catch { /* ignore */ }
        pump();
      });
  }
}

const ignore = (entry, reason) => { entry.status = 'ignored'; entry.reason = reason; };

// ---------- reading a page ----------
function postingsFrom(html) {
  const $ = cheerio.load(html);
  const found = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    const t = o['@type'];
    if (t === 'JobPosting' || (Array.isArray(t) && t.includes('JobPosting'))) found.push(o);
    if (o['@graph']) walk(o['@graph']);
  };
  $('script[type="application/ld+json"]').each((_, s) => { try { walk(JSON.parse($(s).html())); } catch { /* bad JSON */ } });
  return {
    posting: found[0] || null,
    title: U.clean($('meta[property="og:title"]').attr('content') || $('h1').first().text() || $('title').text()),
    site: U.clean($('meta[property="og:site_name"]').attr('content') || ''),
    text: U.clean($('main').text() || $('body').text()).slice(0, 6000),
  };
}

/** Render a JavaScript-built page (Workday, Ashby ...) in the checker's Chrome and return its HTML. */
async function renderedHtml(url) {
  const pc = require('./page-checker');
  await pc.ensureChrome();
  const cdp = await pc.connect();
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true });
  try {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.navigate', { url }, sessionId);
    let html = '';
    for (let i = 0; i < 16; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const r = await cdp.send('Runtime.evaluate', { expression: 'document.documentElement.outerHTML', returnByValue: true }, sessionId, 8000);
        html = r.result.value || html;
        if (i >= 3 && /JobPosting|<h1/i.test(html) && html.length > 5000) break;
      } catch { /* navigating */ }
    }
    return html;
  } finally {
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    cdp.close();
  }
}

/** Company name from the ATS link itself (greenhouse.io/<company>, jobs.lever.co/<company> ...). */
function companyFromUrl(url) {
  try {
    const u = new URL(url);
    const seg = u.pathname.split('/').filter(Boolean);
    const h = u.hostname;
    let slug = null;
    if (/greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|bamboohr\.com|rippling\.com/.test(h)) slug = /bamboohr|recruitee/.test(h) ? h.split('.')[0] : seg[0];
    else if (/myworkdayjobs\.com|icims\.com/.test(h)) slug = h.split('.')[0].replace(/^careers-/, '');
    else slug = h.replace(/^(www|jobs|careers|apply|boards)\./, '').split('.')[0];
    return slug ? slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '';
  } catch { return ''; }
}

/**
 * Greenhouse / Lever / Ashby links: read the job from the ATS's own public data (exact title, location,
 * remote type, description and posting time).
 */
async function readFromAts(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const seg = u.pathname.split('/').filter(Boolean);
  const h = u.hostname;
  try {
    if (/(^|\.)greenhouse\.io$/.test(h) && seg[1] === 'jobs' && /^\d+$/.test(seg[2] || '')) {
      const j = await U.request(`https://boards-api.greenhouse.io/v1/boards/${seg[0]}/jobs/${seg[2]}`, { json: true, retries: 1, timeout: 15000 });
      const loc = j.location?.name || '';
      const remoteMeta = (j.metadata || []).some((m) => /remote|workplace|location type/i.test(m.name || '') && /remote/i.test(JSON.stringify(m.value || '')));
      return {
        externalId: U.hash(`manual|${url}`), title: j.title, company: j.company_name || companyFromUrl(url), location: loc,
        workplace: /hybrid/i.test(loc) ? 'Hybrid' : (/remote/i.test(loc) || remoteMeta) ? 'Remote' : undefined,
        postedAt: j.first_published || j.updated_at, url, applyUrl: url, descriptionHtml: U.decodeEntities(j.content || ''),
      };
    }
    if (h === 'jobs.lever.co' && seg[1]) {
      const j = await U.request(`https://api.lever.co/v0/postings/${seg[0]}/${seg[1]}`, { json: true, retries: 1, timeout: 15000 });
      const loc = [j.categories?.location, ...(j.categories?.allLocations || [])].filter(Boolean).join(' · ');
      const wt = String(j.workplaceType || '').toLowerCase();
      return {
        externalId: U.hash(`manual|${url}`), title: j.text, company: companyFromUrl(url), location: loc,
        workplace: wt === 'remote' ? 'Remote' : wt === 'hybrid' ? 'Hybrid' : wt === 'onsite' ? 'Onsite' : (/remote/i.test(loc) ? 'Remote' : undefined),
        postedAt: j.createdAt, employmentType: j.categories?.commitment, url, applyUrl: url,
        descriptionHtml: [j.description, ...(j.lists || []).map((l) => `<h3>${l.text}</h3><ul>${l.content}</ul>`), j.additional].filter(Boolean).join('\n'),
      };
    }
    // Workable: apply.workable.com/<company>/j/<shortcode>
    if (h === 'apply.workable.com' && seg[1] === 'j' && seg[2]) {
      const j = await U.request(`https://apply.workable.com/api/v2/accounts/${seg[0]}/jobs/${seg[2]}`, { json: true, retries: 1, timeout: 15000 });
      const locs = [].concat(j.locations || [], j.location ? [j.location] : []).filter((l) => l && !l.hidden);
      const loc = [...new Set(locs.map((l) => [l.city, l.region, l.country].filter(Boolean).join(', ')))].join(' · ');
      const wt = String(j.workplace || '').toLowerCase();
      let company = companyFromUrl(url);
      try { company = (await U.request(`https://apply.workable.com/api/v1/widget/accounts/${seg[0]}`, { json: true, retries: 0, timeout: 10000 })).name || company; } catch { /* keep */ }
      return {
        externalId: U.hash(`manual|${url}`), title: j.title, company, location: loc,
        workplace: wt === 'hybrid' ? 'Hybrid' : wt === 'on_site' || wt === 'onsite' ? 'Onsite' : (j.remote || wt === 'remote') ? 'Remote' : undefined,
        postedAt: j.published, employmentType: j.type, url, applyUrl: url,
        descriptionHtml: [j.description, j.requirements, j.benefits].filter(Boolean).join('\n'),
      };
    }
    if (h === 'jobs.ashbyhq.com' && seg[1]) {
      const d = await U.request(`https://api.ashbyhq.com/posting-api/job-board/${seg[0]}`, { json: true, retries: 1, timeout: 15000 });
      const j = (d.jobs || []).find((x) => x.id === seg[1] || (x.jobUrl || '').includes(seg[1]));
      if (!j) return null;
      const loc = [j.location, ...(j.secondaryLocations || []).map((s) => s.location)].filter(Boolean).join(' · ');
      const wt = String(j.workplaceType || '').toLowerCase();
      return {
        externalId: U.hash(`manual|${url}`), title: j.title, company: companyFromUrl(url), location: loc,
        workplace: wt === 'hybrid' ? 'Hybrid' : wt === 'onsite' ? 'Onsite' : (j.isRemote || wt === 'remote') ? 'Remote' : undefined,
        postedAt: j.publishedAt, employmentType: j.employmentType, url, applyUrl: url, descriptionHtml: j.descriptionHtml || '',
      };
    }
  } catch { /* fall back to reading the page */ }
  return null;
}

/** Read a company / ATS job page into a raw job for the normal pipeline. */
async function readCompanyPage(url, hint = {}) {
  const ats = await readFromAts(url);
  if (ats && ats.title) return ats;
  let html = '';
  try { html = await U.request(url, { retries: 0, timeout: 20000, headers: { accept: 'text/html' } }); } catch { /* try rendering */ }
  let p = html ? postingsFrom(html) : null;
  if (!p || (!p.posting && (!p.title || p.text.length < 400))) {
    try { html = await renderedHtml(url); p = postingsFrom(html); } catch { /* unreadable */ }
  }
  if (!p) return null;
  const jp = p.posting;
  const places = jp ? [].concat(jp.applicantLocationRequirements || []).map((x) => x?.name || x).filter(Boolean) : [];
  const jobLoc = jp ? [].concat(jp.jobLocation || []).map((l) => [l?.address?.addressLocality, l?.address?.addressRegion, l?.address?.addressCountry?.name || l?.address?.addressCountry].filter(Boolean).join(', ')).filter(Boolean) : [];
  const remoteLd = jp && /TELECOMMUTE/i.test(JSON.stringify(jp.jobLocationType || ''));
  let title = U.clean(jp?.title || hint.title || p.title || '');
  title = title.replace(/^job application for\s+/i, '').replace(/\s+(at|@|-|\|)\s+[^|@-]{2,60}$/i, '').trim();
  const company = U.clean(jp?.hiringOrganization?.name || hint.company || p.site || companyFromUrl(url));
  const location = [...places, ...jobLoc].join(' · ') || hint.location || '';
  const textForRemote = `${title} ${location} ${p.text.slice(0, 3000)}`;
  const remote = remoteLd || /\bremote\b/i.test(location) || hint.remote
    || /\b(fully[- ]remote|100% remote|remote[- ](first|role|position|job)|work from (home|anywhere))\b/i.test(textForRemote)
    || /\b(location|workplace|work type|work arrangement)\b[^.]{0,40}\bremote\b/i.test(textForRemote)
    || /\bremote\s*[-–,(:]\s*(us|usa|u\.s\.|united states|canada|north america|americas)\b/i.test(textForRemote);
  if (!title) return null;
  return {
    externalId: U.hash(`manual|${url}`),
    title,
    company,
    location: remote ? `Remote${location ? ` · ${location}` : ''}` : location,
    workplace: remote ? 'Remote' : undefined,
    postedAt: jp?.datePosted || new Date().toISOString(),
    employmentType: [].concat(jp?.employmentType || []).join(', ') || undefined,
    url,
    applyUrl: url,
    descriptionHtml: jp?.description || hint.description || '',
  };
}

// ---------- one link ----------
async function processOne(entry) {
  const { normalize, policyReason, sameLinkInPool } = require('./fetcher');
  const { getSettings } = require('./settings');
  const settings = getSettings();
  let url = U.canonicalJobUrl(entry.url) || entry.url;
  try { url = await U.resolveShortLink(url); } catch { /* keep */ }
  if (!/^https?:\/\//i.test(url)) return ignore(entry, 'not_a_link');
  const h = host(url);
  let raw = null;
  // Already in the pool (same link, ignoring tracking tags)? Then there's nothing to read.
  if (sameLinkInPool({ applyUrl: url, applyType: 'external' })) return ignore(entry, 'already_in_pool');

  // LinkedIn job: read it, then the LinkedIn link-finder gets the company's own application link.
  const li = url.match(/linkedin\.com\/jobs\/(?:view|collections\/[^?]*?currentJobId=|search\/?\?[^#]*currentJobId=)\/?(?:[^/?]*-)?(\d{6,})/) || url.match(/currentJobId=(\d{6,})/);
  if (/linkedin\.com$/.test(h) && li) {
    const id = li[1];
    if (store.db.jobs.some((j) => j.linkedinId === id || (j.source === 'linkedin' && String(j.externalId) === id))) return ignore(entry, 'already_in_pool');
    const d = await require('./sources/linkedin').fetchDetail(id);
    if (d.applyMode === 'onsite') return ignore(entry, 'easy_apply');
    if (d.applyMode === 'closed') return ignore(entry, 'closed');
    const m = d.meta || {};
    if (!m.title) return ignore(entry, 'no_job');
    raw = {
      externalId: `li-${id}`, title: m.title, company: m.company, location: m.location,
      // LinkedIn's own Remote / Hybrid / On-site field is checked by the LinkedIn link-finder, which
      // removes the job if it isn't Remote.
      workplace: /hybrid|on-?site/i.test(`${m.location} ${m.title}`) ? undefined : 'Remote',
      postedAt: U.parseRelative(m.posted) || new Date().toISOString(),
      url: `https://www.linkedin.com/jobs/view/${id}`, applyUrl: `https://www.linkedin.com/jobs/view/${id}`,
      descriptionHtml: d.descriptionHtml || '', employmentType: d.employmentType,
    };
  } else if (/jobright\.ai$/.test(h)) {
    // Jobright job: its page (through your signed-in Jobright) names the original posting.
    const html = await browser.browserRequest('https://jobright.ai', url, { json: false, headers: { accept: 'text/html' } });
    const pick = (k) => { const m = html.match(new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`)); try { return m ? JSON.parse(`"${m[1]}"`) : null; } catch { return null; } };
    const target = pick('originalUrl') || pick('applyLink');
    if (!target || /jobright\.ai/.test(target)) return ignore(entry, 'no_company_link');
    url = U.canonicalJobUrl(target);
    if (/linkedin\.com/.test(url)) { entry.url = url; return processOne(entry); }
    raw = await readCompanyPage(url, { title: pick('jobTitle'), company: pick('companyName'), location: pick('jobLocation') });
  } else if (/remoteyeah\.com$/.test(h)) {
    const final = await browser.finalUrlAfter(url, `(() => { const f = document.querySelector('form[action$="/apply"]'); if (!f) return 'no-form'; f.target = '_self'; f.submit(); return 'ok'; })()`);
    if (!final || /remoteyeah\.com/.test(host(final))) return ignore(entry, 'no_company_link');
    url = U.canonicalJobUrl(final);
    raw = await readCompanyPage(url);
  } else if (U.isReposter(url)) {
    return ignore(entry, 'reposter');
  } else if (U.applyTypeFor(url) !== 'external') {
    // Another job board's page: follow its Apply link to the company, if it has one.
    let target = null;
    try { target = await require('./sources/aggregators').findApplyLink(url); } catch { /* none */ }
    if (!target || U.applyTypeFor(target) !== 'external' || U.isReposter(target)) return ignore(entry, 'job_board');
    url = U.canonicalJobUrl(target);
    raw = await readCompanyPage(url);
  } else {
    raw = await readCompanyPage(url);
  }
  if (!raw) return ignore(entry, 'no_job');

  const job = normalize(raw, 'manual');
  entry.title = job.title;
  entry.company = job.company;
  if (job.applyType === 'easy') return ignore(entry, 'easy_apply');
  // Same rules as fetched jobs, including the posting date: only jobs posted in the past 7 days.
  const reason = policyReason(job, settings, null);
  if (reason) return ignore(entry, reason);
  const posted = Date.parse(job.postedAt || '');
  if (posted && Date.now() - posted > maxAgeMs()) return ignore(entry, 'too_old');
  if (sameLinkInPool(job) || store.db.jobs.some((j) => j.dedupeKey === job.dedupeKey && ['external', 'pending'].includes(j.applyType))) return ignore(entry, 'already_in_pool');
  job.manual = true;
  store.db.jobs.push(job);
  entry.jobId = job.id;
  entry.status = 'checking'; // company link (LinkedIn), fully remote, page opens and works
}

/** Panel view: each entry with its current result (a job being checked finishes as added / ignored). */
function view(all = false) {
  const verifier = require('./link-verifier');
  const byId = new Map(store.db.jobs.map((j) => [j.id, j]));
  const rows = list().map((e) => {
    const out = { ...e };
    if (e.status === 'checking' || e.status === 'added') {
      const j = byId.get(e.jobId);
      if (!j) { out.status = e.status === 'added' ? 'added' : 'ignored'; out.reason = out.status === 'ignored' ? 'Removed from the pool' : null; }
      else if (verifier.isVerified(j)) { out.status = 'added'; e.status = 'added'; } // remembered: stays "Added" after it leaves the board
      else if (['blocked', 'easy', 'duplicate', 'unknown', 'closed', 'offsite_unresolved', 'internal', 'none'].includes(j.applyType)) { out.status = 'ignored'; out.reason = j.applyType === 'blocked' ? j.blockedReason : j.applyType; }
      else if (j.pageOk === false) { out.status = 'ignored'; out.reason = j.pageCheck; }
      else out.status = 'checking';
    }
    if (out.status === 'ignored') out.reasonText = reasonText(out.reason);
    return out;
  });
  const count = (s) => rows.filter((r) => r.status === s).length;
  return { counts: { added: count('added'), checking: count('checking') + count('reading'), ignored: count('ignored') }, rows: all ? rows : rows.slice(0, 300), waiting: queue.length + running };
}

/** "Clear list": only the ignored links go; added jobs (and ones still being checked) stay listed and on the board. */
function clear() {
  const keep = new Set(view(true).rows.filter((r) => r.status !== 'ignored').map((r) => r.id || r.url));
  store.db.manualLinks = list().filter((e) => keep.has(e.id || e.url));
  store.save();
}

/** Secret for the "Add to Job Bid" bookmark button (so only the admin's bookmark can add links). */
function bookmarkKey(renew = false) {
  if (!store.db.manualKey || renew) { store.db.manualKey = require('crypto').randomBytes(18).toString('base64url'); store.save(); }
  return store.db.manualKey;
}
const keyOk = (k) => Boolean(k) && Boolean(store.db.manualKey) && require('crypto').timingSafeEqual(Buffer.from(String(k).padEnd(64).slice(0, 64)), Buffer.from(String(store.db.manualKey).padEnd(64).slice(0, 64)));

module.exports = { submit, view, clear, bookmarkKey, keyOk, extractUrls, readCompanyPage };
