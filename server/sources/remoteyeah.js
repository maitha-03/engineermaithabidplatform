'use strict';
// RemoteYeah (remoteyeah.com): 100% remote engineering jobs. robots.txt allows everything.
//  - New jobs are read from its category pages (Software / Backend / Frontend / Full-stack / Data / ML /
//    DevOps / Cloud ...), which list the newest jobs first.
//  - Each new job's own page carries schema.org JobPosting data: title, company, posting time, the
//    countries it's open to, and TELECOMMUTE (fully remote).
//  - Its "Apply now" button leads to the employer's own application page, but only for signed-in
//    users. So the admin signs in to RemoteYeah once (Continue with Google) in the app's Chrome, and
//    the button is pressed there to read where it leads. Nothing is ever submitted to the employer.
const cheerio = require('cheerio');
const { request, sleep, canonicalJobUrl, clean } = require('./util');
const browser = require('../browser');
const connections = require('../connections');
const { getSettings, titleMatches } = require('../settings');

const ORIGIN = 'https://remoteyeah.com';
const CATEGORIES = [
  'software-engineer', 'backend-engineer', 'frontend-engineer', 'full-stack-engineer', 'web-developer',
  'data-engineer', 'data-scientist', 'big-data-engineer', 'machine-learning-engineer', 'machine-learning-ops-engineer',
  'artificial-intelligence-engineer', 'ai-native-engineer', 'devops-engineer', 'site-reliability-engineer',
  'cloud-engineer', 'platform-engineer', 'infrastructure-engineer', 'qa-engineer', 'systems-engineer',
  'android-developer', 'ios-developer',
].map((c) => `${ORIGIN}/remote-${c}-jobs`);
const PLACES = [`${ORIGIN}/remote-jobs-in-united-states`, `${ORIGIN}/remote-jobs-in-canada`, `${ORIGIN}/`];
const OK_PLACES = /\b(united states|usa|u\.s\.|us|canada|north america|americas|worldwide|anywhere|global)\b/i;

// Jobs already looked at (slug -> time), so the Apply button isn't pressed again for the same job.
const seen = new Map();
const SEEN_MS = 170 * 36e5; // 7 days (+2h)

const CLICK_APPLY = `(() => {
  const f = document.querySelector('form[action$="/apply"]');
  if (!f) return 'no-form';
  f.target = '_self';
  f.submit();
  return 'ok';
})()`;

function jobPosting(html) {
  const $ = cheerio.load(html);
  let found = null;
  $('script[type="application/ld+json"]').each((_, s) => {
    try {
      const o = JSON.parse($(s).html());
      for (const x of [].concat(o['@graph'] || o)) if (x && x['@type'] === 'JobPosting') found = x;
    } catch { /* bad JSON */ }
  });
  return found;
}

async function slugsFrom(url) {
  const html = await request(url, { headers: { accept: 'text/html' }, retries: 1, timeout: 20000 });
  return [...new Set([...html.matchAll(/href="https:\/\/remoteyeah\.com\/jobs\/([a-z0-9-]+)"/g)].map((m) => m[1]))];
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const it = items[i++]; await fn(it); }
  }));
}

async function fetchJobs(_q, ctx) {
  const now = Date.now();
  for (const [k, t] of seen) if (now - t > SEEN_MS) seen.delete(k);
  const windowMs = ((ctx.lookbackHours || 48) + 2) * 36e5;
  const keywords = getSettings().criteria.titleKeywords;

  // 1. Newest job links from every engineering category (+ US / Canada pages).
  const pages = ctx.live ? [...PLACES, ...CATEGORIES.slice(0, 6)] : [...PLACES, ...CATEGORIES];
  const slugs = new Set();
  await pool(pages, 4, async (u) => {
    try { for (const s of await slugsFrom(u)) slugs.add(s); } catch (e) { ctx.log(`RemoteYeah: ${u.replace(ORIGIN, '')} failed: ${e.message}`); }
    await sleep(300);
  });
  // Not seen before, and the title (from the link) looks like one of your titles.
  const fresh = [...slugs].filter((s) => !seen.has(s) && !ctx.isKnown('remoteyeah', s)
    && titleMatches(s.replace(/^remote-/, '').replace(/-/g, ' '), keywords));

  // 2. Read each new job's page: posting time, countries, fully remote.
  const candidates = [];
  await pool(fresh, 6, async (slug) => {
    const url = `${ORIGIN}/jobs/${slug}`;
    try {
      const p = jobPosting(await request(url, { headers: { accept: 'text/html' }, retries: 1, timeout: 20000 }));
      if (!p) { seen.set(slug, now); return; }
      const posted = Date.parse(p.datePosted || '');
      if (!posted || now - posted > windowMs) { seen.set(slug, now); return; }
      const places = [].concat(p.applicantLocationRequirements || []).map((x) => x?.name || x).filter(Boolean);
      const remote = /TELECOMMUTE/i.test(JSON.stringify(p.jobLocationType || ''));
      if (!remote || (places.length && !places.some((n) => OK_PLACES.test(n)))) { seen.set(slug, now); return; }
      if (!titleMatches(clean(p.title), keywords)) { seen.set(slug, now); return; }
      candidates.push({ slug, url, p, places });
    } catch (e) { /* try again next run */ }
  });

  // 3. Press "Apply now" (signed in) to read the employer's application link.
  const out = [];
  let signedOut = false;
  await pool(candidates, 2, async ({ slug, url, p, places }) => {
    if (signedOut) return;
    let final = null;
    try { final = await browser.finalUrlAfter(url, CLICK_APPLY); } catch (e) { return; }
    let host = '';
    try { host = new URL(final).hostname; } catch { /* no URL */ }
    if (/(^|\.)remoteyeah\.com$/.test(host) && /\/login\b/.test(new URL(final).pathname)) { signedOut = true; return; }
    // Judge by the website the link goes to (the employer's link carries "ref=remoteyeah.com" tags).
    const applyUrl = host && !/(^|\.)remoteyeah\.com$/.test(host) ? canonicalJobUrl(final) : null;
    if (!applyUrl) return; // no company link this time: try again next run
    seen.set(slug, now);
    const usOnly = places.filter((n) => /united states|usa|\bus\b/i.test(n)).length && !places.some((n) => /canada/i.test(n));
    out.push({
      externalId: slug,
      title: clean(p.title),
      company: clean(p.hiringOrganization?.name || ''),
      companyLogo: p.hiringOrganization?.logo || p.image || null,
      location: `Remote${places.length ? ` · ${places.join(', ')}` : ''}`,
      country: usOnly ? 'US' : (places.length === 1 && /canada/i.test(places[0]) ? 'CA' : undefined),
      workplace: 'Remote',
      postedAt: p.datePosted,
      employmentType: [].concat(p.employmentType || []).join(', ').replace(/_/g, ' ').toLowerCase() || undefined,
      url,
      applyUrl,
      descriptionHtml: p.description || '',
    });
  });
  if (signedOut) {
    const e = new Error('RemoteYeah is not signed in: the Apply button asks to log in.');
    e.status = 401;
    e.fatal = true;
    if (!out.length) throw e;
    ctx.log(`RemoteYeah: ${e.message}`);
  }
  ctx.log(`RemoteYeah: ${slugs.size} newest jobs listed, ${fresh.length} new matching titles, ${candidates.length} posted in the window and open to US/Canada, ${out.filter((j) => j.applyUrl).length} company links found`);
  return out;
}

/** Signed in? (The home page shows a "Log in" link only to signed-out visitors.) */
async function verify() {
  const html = await browser.browserRequest(ORIGIN, `${ORIGIN}/`, { json: false, headers: { accept: 'text/html' } });
  if (/href="https:\/\/remoteyeah\.com\/login"/.test(html)) {
    return { connected: false, error: 'Not signed in to RemoteYeah yet. Sign in (Continue with Google) in the Chrome window, then check again.' };
  }
  return { connected: true, detail: 'Signed in: RemoteYeah apply links are available.' };
}

module.exports = {
  id: 'remoteyeah',
  name: 'RemoteYeah',
  perQuery: false,
  timeoutMs: 8 * 60000,
  method: 'RemoteYeah engineering categories; each job\'s company link is read through your signed-in RemoteYeah account.',
  configured: () => connections.get('remoteyeah').connected,
  setupHint: 'Click "Connect with Google" on the RemoteYeah card and sign in once (needed to see the company apply links).',
  authHint: 'RemoteYeah sign-in expired: click "Connect with Google" on the RemoteYeah card and sign in again.',
  connect: { origin: ORIGIN, loginUrl: `${ORIGIN}/login`, needsLogin: true, verify, instructions: 'In the Chrome window, sign in to RemoteYeah (Continue with Google, your Gmail). Then click "Check connection".' },
  fetch: fetchJobs,
};
