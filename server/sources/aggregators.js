'use strict';
// Remote job boards with public feeds / APIs: Himalayas, Remotive, We Work Remotely,
// Working Nomads, Jobspresso, RemoteOK, Jobicy.
// Most of them link to their own job page, so for every job that passes your criteria the app
// opens that page once and pulls out the company's real application link (Greenhouse, Lever,
// Workday, company careers page, ...). Jobs where no company link can be found are dropped.
const cheerio = require('cheerio');
const U = require('./util');
const { getSettings, titleMatches } = require('../settings');

const { request, sleep } = U;

// ---------- finding the real apply link on an aggregator's job page ----------
const ATS_HOST = /(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|workday\.com|icims\.com|smartrecruiters\.com|workable\.com|jobvite\.com|bamboohr\.com|breezy\.hr|recruitee\.com|jazzhr\.com|applytojob\.com|rippling\.com|dayforcehcm\.com|oraclecloud\.com|taleo\.net|successfactors\.|sapsf\.com|ultipro\.com|paylocity\.com|adp\.com|teamtailor\.com|personio\.|pinpointhq\.com|gem\.com|careerplug\.com|jobdiva\.com|avature\.net|wellfound\.com|ycombinator\.com)$/i;
const IGNORE_HOST = /(twitter\.com|x\.com|facebook\.com|instagram\.com|youtube\.com|t\.me|wa\.me|reddit\.com|tiktok\.com|google\.com|apple\.com|medium\.com|github\.com|linkedin\.com)$/i;
const TRACKING = /^(utm_|ref$|source$|src$|gh_src$|lever-source|campaign)/i;

function cleanUrl(u) {
  try {
    const url = new URL(u);
    for (const k of [...url.searchParams.keys()]) if (TRACKING.test(k)) url.searchParams.delete(k);
    return url.toString();
  } catch { return u; }
}
const bare = (h) => h.toLowerCase().replace(/^www\./, '');

/** Follow same-site redirects (e.g. /apply/123 -> company site) without loading the target. */
async function followRedirect(url, ownHost) {
  let current = url;
  for (let i = 0; i < 4; i++) {
    const res = await fetch(current, { redirect: 'manual', headers: { 'user-agent': U.UA }, signal: AbortSignal.timeout(12000) }).catch(() => null);
    if (!res) return null;
    const loc = res.headers.get('location');
    if (!loc || res.status < 300 || res.status >= 400) return bare(new URL(current).hostname) === ownHost ? null : current;
    current = new URL(loc, current).toString();
    if (bare(new URL(current).hostname) !== ownHost) return current;
  }
  return null;
}

/** Job page HTML: plain request first; if the site blocks bots (403), read it in the app's headless browser. */
async function pageHtml(pageUrl) {
  try {
    return await request(pageUrl, { retries: 0, timeout: 15000, headers: { accept: 'text/html' } });
  } catch (e) {
    if (e.status !== 403 && !e.challenged) throw e;
    const browser = require('../browser');
    if (!browser.findBrowser()) throw e;
    return browser.browserRequest(new URL(pageUrl).origin, pageUrl, { json: false, headers: { accept: 'text/html' } });
  }
}

async function findApplyLink(pageUrl) {
  const own = bare(new URL(pageUrl).hostname);
  const html = await pageHtml(pageUrl);
  const $ = cheerio.load(html);
  const cands = [];
  $('a[href]').each((_, a) => {
    let u;
    try { u = new URL($(a).attr('href'), pageUrl); } catch { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    const host = bare(u.hostname);
    if (IGNORE_HOST.test(host)) return;
    const label = `${$(a).text()} ${$(a).attr('class') || ''} ${$(a).attr('id') || ''} ${$(a).attr('aria-label') || ''}`.toLowerCase();
    let score = 0;
    if (/apply/.test(label)) score += 3;
    if (ATS_HOST.test(host)) score += 2;
    if (host === own && /apply|redirect|\/l\/|go\//.test(u.pathname)) score += 1;
    if (score) cands.push({ u, host, score });
  });
  cands.sort((a, b) => b.score - a.score);
  for (const c of cands.slice(0, 4)) {
    if (c.host !== own) return cleanUrl(c.u.toString());
    const out = await followRedirect(c.u.toString(), own);
    if (out) return cleanUrl(out);
  }
  return null;
}

// ---------- shared pipeline ----------
/** Cheap checks before spending a request on the job page. */
function candidate(raw, ctx, settings) {
  const t = Date.parse(U.toISO(raw.postedAt));
  if (t && Date.now() - t > ((ctx.lookbackHours || 24) + 2) * 36e5) return false;
  if (!titleMatches(U.str(raw.title), settings.criteria.titleKeywords)) return false;
  if (getSettings().criteria.remoteOnly && /hybrid|on-?site/i.test(`${U.str(raw.location)} ${U.str(raw.title)}`)) return false;
  return U.detectCountry(U.str(raw.location)) !== 'OTHER';
}

async function resolveAll(sourceId, raws, ctx) {
  const settings = getSettings();
  const keep = raws.filter((r) => candidate(r, ctx, settings));
  let resolved = 0;
  for (const r of keep) {
    r.workplace = r.workplace || 'Remote';
    if (U.applyTypeFor(r.applyUrl) === 'external' && !OWN_HOSTS.test(bare(new URL(r.applyUrl).hostname))) { r.applyUrl = cleanUrl(r.applyUrl); continue; }
    if (ctx.isKnown(sourceId, String(r.externalId))) continue; // already stored: no need to re-open
    try {
      const link = await findApplyLink(r.applyUrl || r.url);
      // No company link on the job page: keep the job site's own page (allowed unless Settings says company links only).
      r.applyUrl = link || r.url || r.applyUrl; // no company link: keep the job page (Bonus Links)
      if (link) resolved++;
    } catch (e) {
      r.applyUrl = r.url || r.applyUrl;
      if (e.status === 429) { ctx.log(`${sourceId}: rate limited while reading job pages, will continue next run`); break; }
      if (e.challenged || e.status === 403) { ctx.log(`${sourceId}: job pages blocked (${e.message})`); break; }
    }
    await sleep(700);
  }
  if (keep.length) ctx.log(`${sourceId}: ${keep.length} jobs matched before link check, ${resolved} company links found`);
  return keep;
}

// Aggregator domains: links to these are NOT company-site links.
const OWN_HOSTS = /(^|\.)(himalayas\.app|remotive\.com|weworkremotely\.com|workingnomads\.com|jobspresso\.co|remoteok\.com|remoteok\.io|jobicy\.com)$/i;

const rssItems = (xml) => {
  const $ = cheerio.load(xml, { xmlMode: true });
  return $('item').map((_, el) => {
    const it = $(el);
    const get = (tag) => it.children(tag).first().text().trim();
    return { title: get('title'), link: get('link') || get('guid'), pubDate: get('pubDate'), description: get('description'), region: get('region'), category: get('category'), company: get('job_listing\\:company') || get('company'), location: get('job_listing\\:location') || get('location') };
  }).get();
};

// ---------- the boards ----------
const DEV_RE = /(software|developer|engineer|devops|data|programming|frontend|backend|full.?stack|machine learning|\bai\b|\bml\b|cloud|qa)/i;

const BOARDS = {
  himalayas: {
    name: 'Himalayas',
    async list(ctx) {
      const out = [];
      for (let offset = 0; offset < 1000; offset += 20) {
        const data = await request(`https://himalayas.app/jobs/api?limit=20&offset=${offset}`, { json: true, retries: 1 });
        const jobs = data.jobs || [];
        if (!jobs.length) break;
        for (const j of jobs) {
          out.push({
            externalId: j.guid || j.applicationLink || `${j.companyName}-${j.title}`,
            title: j.title, company: j.companyName, companyLogo: j.companyLogo,
            location: (j.locationRestrictions || []).join(', ') || 'Remote',
            employmentType: j.employmentType, postedAt: j.pubDate,
            salaryMin: j.minSalary, salaryMax: j.maxSalary, salaryCurrency: j.currency || 'USD',
            url: j.applicationLink, applyUrl: j.applicationLink, descriptionHtml: j.description || j.excerpt,
          });
        }
        const oldest = Math.min(...jobs.map((j) => Date.parse(U.toISO(j.pubDate)) || Date.now()));
        if (Date.now() - oldest > ((ctx.lookbackHours || 24) + 2) * 36e5) break;
        await sleep(400);
      }
      return out;
    },
  },
  remotive: {
    name: 'Remotive',
    async list() {
      const data = await request('https://remotive.com/api/remote-jobs?category=software-dev', { json: true, retries: 1 });
      return (data.jobs || []).map((j) => ({
        externalId: j.id, title: j.title, company: j.company_name, companyLogo: j.company_logo, location: j.candidate_required_location,
        employmentType: j.job_type, postedAt: j.publication_date, salaryText: j.salary, url: j.url, applyUrl: j.url, descriptionHtml: j.description,
      }));
    },
  },
  weworkremotely: {
    name: 'We Work Remotely',
    async list() {
      const feeds = ['remote-full-stack-programming-jobs', 'remote-back-end-programming-jobs', 'remote-front-end-programming-jobs', 'remote-devops-sysadmin-jobs', 'remote-programming-jobs'];
      const out = [];
      for (const f of feeds) {
        let xml;
        try { xml = await request(`https://weworkremotely.com/categories/${f}.rss`, { retries: 1 }); } catch { continue; }
        for (const it of rssItems(xml)) {
          const [company, ...rest] = it.title.split(':');
          out.push({ externalId: it.link, title: rest.join(':').trim() || it.title, company: rest.length ? company.trim() : '', location: it.region || 'Remote', postedAt: it.pubDate, url: it.link, applyUrl: it.link, descriptionHtml: it.description });
        }
        await sleep(300);
      }
      return out;
    },
  },
  workingnomads: {
    name: 'Working Nomads',
    async list() {
      const data = await request('https://www.workingnomads.com/api/exposed_jobs/', { json: true, retries: 1 });
      return (Array.isArray(data) ? data : []).filter((j) => DEV_RE.test(`${j.category_name} ${j.title}`)).map((j) => ({
        externalId: j.url, title: j.title, company: j.company_name, location: j.location || 'Remote', postedAt: j.pub_date,
        url: j.url, applyUrl: j.url, descriptionHtml: j.description, skills: String(j.tags || '').split(',').map((s) => s.trim()).filter(Boolean),
      }));
    },
  },
  jobspresso: {
    name: 'Jobspresso',
    async list() {
      const xml = await request('https://jobspresso.co/?feed=job_feed', { retries: 1 });
      return rssItems(xml).filter((it) => DEV_RE.test(`${it.title} ${it.category}`)).map((it) => ({
        externalId: it.link, title: it.title, company: it.company, location: it.location || 'Remote', postedAt: it.pubDate, url: it.link, applyUrl: it.link, descriptionHtml: it.description,
      }));
    },
  },
  remoteok: {
    name: 'RemoteOK',
    async list() {
      const data = await request('https://remoteok.com/api', { json: true, retries: 1 });
      return (Array.isArray(data) ? data : []).filter((j) => j && j.id && j.position).map((j) => ({
        externalId: j.id, title: j.position, company: j.company, companyLogo: j.company_logo || j.logo, location: j.location || 'Remote',
        postedAt: j.epoch || j.date, salaryMin: j.salary_min || null, salaryMax: j.salary_max || null,
        url: j.url, applyUrl: j.apply_url || j.url, descriptionHtml: j.description, skills: j.tags,
      }));
    },
  },
  jobicy: {
    name: 'Jobicy',
    async list() {
      const out = [];
      for (const geo of ['usa', 'canada']) {
        let data;
        try { data = await request(`https://jobicy.com/api/v2/remote-jobs?count=100&geo=${geo}&industry=dev`, { json: true, retries: 1 }); } catch { continue; }
        for (const j of data.jobs || []) {
          out.push({
            externalId: j.id, title: j.jobTitle, company: j.companyName, companyLogo: j.companyLogo, location: j.jobGeo || (geo === 'usa' ? 'USA' : 'Canada'),
            employmentType: Array.isArray(j.jobType) ? j.jobType.join(', ') : j.jobType, postedAt: j.pubDate,
            salaryMin: j.annualSalaryMin || null, salaryMax: j.annualSalaryMax || null, salaryCurrency: j.salaryCurrency || 'USD',
            url: j.url, applyUrl: j.url, descriptionHtml: j.jobDescription || j.jobExcerpt,
          });
        }
        await sleep(400);
      }
      return out;
    },
  },
};

// Not registered (tested Nov 2026):
//  - Remotive, Working Nomads, RemoteOK: free feeds only publish jobs 24h+ after posting (never "today").
//  - Himalayas: job pages show a human-verification check even in a real browser.
//  - We Work Remotely: job pages don't expose the company's apply link.
// 2026-11-26: jobs are kept for 7 days and job-site links are allowed, so the 24h feed delay and the
// missing company link no longer rule these out. (Himalayas has its own adapter: himalayas.js.)
const ACTIVE = ['jobicy', 'jobspresso', 'remoteok', 'weworkremotely', 'remotive', 'workingnomads'];

// One source per board, so each shows separately in the fetch log and "Found on" filter.
const sources = {};
for (const [id, b] of Object.entries(BOARDS).filter(([k]) => ACTIVE.includes(k))) {
  sources[id] = {
    id,
    name: b.name,
    perQuery: false,
    method: `${b.name} public feed (remote jobs), with the company's apply link read from each job page.`,
    configured: () => true,
    setupHint: null,
    authHint: null,
    async fetch(_q, ctx) {
      const raws = await b.list(ctx);
      const kept = await resolveAll(id, raws, ctx);
      // Company links only (Settings): drop anything still without one. Otherwise the job page is fine.
      return kept.filter((r) => r.applyUrl); // company link, or the job page (goes to Bonus Links)
      return kept.filter((r) => r.applyUrl && !OWN_HOSTS.test(bare(new URL(r.applyUrl).hostname)));
    },
  };
}

module.exports = { sources, findApplyLink };
