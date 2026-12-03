'use strict';
// Loaded once on first use (require() inside hot loops is slow).
let _settingsMod; const settingsMod = () => _settingsMod || (_settingsMod = require('../settings'));
// "Company boards": reads companies' own job boards directly through the public APIs of
// Greenhouse, Lever, Ashby and SmartRecruiters. Every job here links straight to the company's
// application page and has an exact publish time. The list of companies starts with the boards
// from your example links and grows automatically: any Greenhouse / Lever / Ashby / SmartRecruiters
// link that shows up from another source adds that company's board.
const store = require('../store');
const { request, sleep, decodeEntities } = require('./util');

// Seeds: boards from your example links + well-known companies hiring remotely.
// Boards that don't exist are dropped automatically after a few failed checks.
const SEEDS = {
  greenhouse: ['navapbc', 'qualifieddigital', 'torcrobotics', 'pingidentity', 'smartsheet', 'boomilp', 'reddit', 'bcc', 'mangroup', 'codepath',
    'dragos', 'wikimedia', 'woolpert', 'ethoslife', 'connectwise', 'selffinancial', 'postscript', 'globalizationpartners', 'fanaticsfbg',
    'themotleyfool', 'attentive', 'databento', 'stripe', 'gitlab', 'coinbase', 'cloudflare', 'datadog', 'discord', 'dropbox', 'figma',
    'mongodb', 'elastic', 'twilio', 'okta', 'pinterest', 'lyft', 'instacart', 'airbnb', 'robinhood', 'affirm', 'brex', 'chime', 'gusto',
    'airtable', 'asana', 'duolingo', 'grammarly', 'samsara', 'toast', 'webflow', 'vercel', 'anthropic', 'scaleai', 'databricks', 'zapier'],
  lever: ['lucidworks', 'filevine', 'plaid', 'spotify', 'palantir', 'mistral', 'zoox'],
  ashby: ['ambrook', 'eightsleep', 'realmalliance', 'livekit', 'sardine', 'oscilar', 'withcherry', 'array-behavioral-care', 'tern',
    'true-talent-solutions-partners', 'rerun', 'weave', 'coder', 'playlab', 'clera', 'sparrow', '3y-health', 'openai', 'notion', 'ramp',
    'linear', 'vanta', 'posthog', 'supabase', 'deel', 'cohere', 'replit', 'perplexity'],
  smartrecruiters: ['NBCUniversal3', 'miratech1', 'servicenow', 'harvarduniversity', 'ewmindsconsultingservices', 'Visa', 'Bosch'],
  // Workday boards: "tenant|wdN|site" (from your example links + large US/Canada employers).
  workday: ['nba|wd108|nbacareers', 'usacs|wd1|usacscareers', 'resourceinnovations|wd504|ri', 'polaris|wd5|polarisjobs', 'cnx|wd1|external_global',
    'pfizer|wd1|PfizerCareers', 'nvidia|wd5|NVIDIAExternalCareerSite', 'salesforce|wd12|External_Career_Site', 'adobe|wd5|external_experienced',
    'capitalone|wd12|Capital_One', 'mastercard|wd1|CorporateCareers', 'intel|wd1|External', 'workday|wd5|Workday', 'walmart|wd5|WalmartExternal'],
  workable: ['therecoveryvillage', 'weekday-1'],
  recruitee: [],
};

// More US / Canada employers that hire remote engineers (added to the list above; any that don't exist
// are dropped automatically after a few failed checks).
const MORE_SEEDS = {
  greenhouse: ['betterment', 'calendly', 'carta', 'checkr', 'circleci', 'cockroachlabs', 'coursera', 'datacamp', 'doordash', 'faire', 'fivetran',
    'flexport', 'gemini', 'grafanalabs', 'intercom', 'lattice', 'launchdarkly', 'mozilla', 'netlify', 'newrelic', 'nextdoor', 'niantic', 'nuro',
    'oscar', 'pagerduty', 'peloton', 'postman', 'quora', 'remitly', 'roblox', 'sentry', 'sofi', 'squarespace', 'stackadapt', 'thumbtack', 'twitch',
    'udemy', 'upstart', 'vimeo', 'wealthsimple', 'yext', 'zscaler', 'andurilindustries', 'benchling', 'chainalysis', 'dbtlabsinc', 'epicgames',
    'fastly', 'hashicorp', 'honeycomb', 'opendoor', 'hootsuite', 'clio', 'benevity', 'd2l', 'lightspeedhq', 'jobber', 'thinkific', 'affirm',
    'okta', 'gitlab', 'mongodb', 'robinhood', 'brex', 'airtable', 'asana', 'duolingo', 'grammarly', 'samsara', 'toast', 'webflow', 'vercel'],
  lever: ['canva', 'whoop', 'outreach', 'eventbrite', 'yelp', 'kraken', 'figure', 'cruise'],
  ashby: ['mercury', 'retool', 'airbyte', 'clickhouse', 'temporal', 'modal', 'sourcegraph', 'zip', 'writer', 'hex', 'clay', 'runway', 'harvey',
    'elevenlabs', 'anysphere', 'snyk', 'cribl', 'browserbase', 'baseten', 'sierra'],
};
for (const [ats, slugs] of Object.entries(MORE_SEEDS)) SEEDS[ats] = [...new Set([...(SEEDS[ats] || []), ...slugs])];

const titleCase = (slug) => slug.replace(/[-_]+/g, ' ').replace(/\d+$/, '').trim().replace(/\b\w/g, (c) => c.toUpperCase());

let seedsChecked = false;
function boards() {
  if (!store.db.boards) store.db.boards = [];
  // Add any starting employers not in the list yet (also picks up employers added to SEEDS later).
  if (!seedsChecked) {
    seedsChecked = true;
    const have = new Set(store.db.boards.map((b) => `${b.ats}:${b.slug.toLowerCase()}`));
    const dropped = new Set(store.db.droppedBoards || []);
    for (const [ats, slugs] of Object.entries(SEEDS)) {
      for (const slug of slugs) {
        const k = `${ats}:${slug.toLowerCase()}`;
        if (!have.has(k) && !dropped.has(k)) store.db.boards.push({ ats, slug, from: 'seed', addedAt: new Date().toISOString(), failures: 0 });
      }
    }
    // Remove re-poster boards (they copy other companies' jobs) if one was ever added.
    store.db.boards = store.db.boards.filter((b) => !/^(jobgether|remotehunter|talentify|superworq|talenthop)$/i.test(b.slug));
    store.save();
    // Pick up employers on every supported ATS from the apply links already collected (each start, so
    // newly supported systems such as Rippling / BambooHR / Breezy / Gem / Teamtailor / Personio fill in).
    setTimeout(() => {
      let n = 0;
      for (const j of [...(store.db.jobs || []), ...(store.db.addedLog || [])]) if (j.applyUrl && discover(j.applyUrl, 'collected')) n++;
      if (n) console.log(`[careers] ${n} more company boards found in links already collected`);
    }, 0);
  }
  return store.db.boards;
}

/** Which ATS board does a job link belong to? Returns { ats, slug } or null. */
function parseBoard(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split('/').filter(Boolean);
  if (/(^|\.)greenhouse\.io$/.test(host)) {
    const forParam = u.searchParams.get('for');
    if (forParam) return { ats: 'greenhouse', slug: forParam.toLowerCase() };
    if (seg[0] && seg[0] !== 'embed') return { ats: 'greenhouse', slug: seg[0].toLowerCase() };
    return null;
  }
  if (host === 'jobs.lever.co' && seg[0]) return { ats: 'lever', slug: seg[0].toLowerCase() };
  if (host === 'jobs.ashbyhq.com' && seg[0]) return { ats: 'ashby', slug: decodeURIComponent(seg[0]) };
  if (host === 'jobs.smartrecruiters.com' && seg[0] && seg[0] !== 'oneclick-ui') return { ats: 'smartrecruiters', slug: seg[0] };
  // Workday: https://<tenant>.wd<N>.myworkdayjobs.com/[en-US/]<site>/job/...
  const wd = host.match(/^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com$/);
  if (wd) {
    const parts = seg[0] && /^[a-z]{2}-[A-Z]{2}$/.test(seg[0]) ? seg.slice(1) : seg;
    if (parts[0] && parts[0] !== 'wday') return { ats: 'workday', slug: `${wd[1]}|${wd[2]}|${parts[0]}` };
    return null;
  }
  if (host === 'apply.workable.com' && seg[0] && !['api', 'j'].includes(seg[0])) return { ats: 'workable', slug: seg[0].toLowerCase() };
  const rc = host.match(/^([a-z0-9-]+)\.recruitee\.com$/);
  if (rc && rc[1] !== 'www') return { ats: 'recruitee', slug: rc[1] };
  if (host === 'ats.rippling.com' && seg[0] && !/^[a-z]{2}-[A-Z]{2}$/.test(seg[0])) return { ats: 'rippling', slug: seg[0].toLowerCase() };
  if (host === 'ats.rippling.com' && seg[1]) return { ats: 'rippling', slug: seg[1].toLowerCase() };
  const bh = host.match(/^([a-z0-9-]+)\.bamboohr\.com$/);
  if (bh && !['www', 'api', 'app'].includes(bh[1])) return { ats: 'bamboohr', slug: bh[1] };
  const bz = host.match(/^([a-z0-9-]+)\.breezy\.hr$/);
  if (bz && !['www', 'app', 'api'].includes(bz[1])) return { ats: 'breezy', slug: bz[1] };
  if (host === 'jobs.gem.com' && seg[0]) return { ats: 'gem', slug: seg[0].toLowerCase() };
  const tt = host.match(/^([a-z0-9.-]+)\.teamtailor\.com$/);
  if (tt && !['www', 'app', 'career', 'api'].includes(tt[1])) return { ats: 'teamtailor', slug: tt[1] };
  const pe = host.match(/^([a-z0-9-]+)\.jobs\.personio\.(com|de)$/);
  if (pe) return { ats: 'personio', slug: pe[1] };
  // Oracle Recruiting Cloud: <x>.fa.<dc>.oraclecloud.com/hcmUI/CandidateExperience/<lang>/[sites/<site>/]job/<id>
  if (/\.fa\.[a-z0-9]+\.oraclecloud\.com$/.test(host) && /CandidateExperience/i.test(u.pathname)) {
    const site = (u.pathname.match(/\/sites\/([^/]+)/) || [])[1] || 'CX_1';
    return { ats: 'oracle', slug: `${host}|${site}` };
  }
  // UKG Pro: recruiting.ultipro.com or <x>.rec.pro.ukg.net /<tenant>/JobBoard/<boardId>/...
  if ((host === 'recruiting.ultipro.com' || /\.rec\.pro\.ukg\.net$/.test(host)) && seg[1] && seg[1].toLowerCase() === 'jobboard' && seg[2]) {
    return { ats: 'ukg', slug: `${host}|${seg[0]}|${seg[2]}` };
  }
  // iCIMS: <careers-co>.icims.com/jobs/<id>/<title>/job
  const ic = host.match(/^([a-z0-9-]+)\.icims\.com$/);
  void ic; // iCIMS boards are not added (bot filter, see FETCHERS)
  return null;
}

/**
 * A stable key for one posting on Greenhouse / Lever / Ashby / SmartRecruiters, whatever the URL
 * shape (hosted page, embed, company site with ?gh_jid=). Used to tell whether a job is still open.
 */
function postingKey(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  if (/(^|\.)greenhouse\.io$/.test(host)) {
    const id = u.searchParams.get('token') || u.searchParams.get('gh_jid') || (path.match(/\/jobs\/(\d+)/) || [])[1];
    return id ? `gh:${id}` : null;
  }
  if (u.searchParams.get('gh_jid')) return `gh:${u.searchParams.get('gh_jid')}`;
  const uuid = (path.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i) || [])[1];
  if (host === 'jobs.lever.co' && uuid) return `lv:${uuid.toLowerCase()}`;
  if (host === 'jobs.ashbyhq.com' && uuid) return `ab:${uuid.toLowerCase()}`;
  if (host === 'jobs.smartrecruiters.com') { const id = (path.match(/\/(\d{6,})/) || [])[1]; return id ? `sr:${id}` : null; }
  return null;
}

/** Add the board behind a job link (if new). Returns true if added. */
function discover(url, from) {
  const b = parseBoard(url);
  if (!b || !/^[\w.|-]{2,120}$/.test(b.slug)) return false;
  if (require('./util').isReposter(url)) return false; // a re-poster's board is not an employer
  const list = boards();
  if (list.some((x) => x.ats === b.ats && x.slug.toLowerCase() === b.slug.toLowerCase())) return false;
  list.push({ ...b, from: from || 'discovered', addedAt: new Date().toISOString(), failures: 0 });
  store.save();
  return true;
}

// ---- one fetcher per ATS: returns raw jobs in the shared format ----
// Greenhouse: read the LIGHT job list (no descriptions: ~20x smaller and faster), then fetch the full
// description only for jobs posted in the last 24h whose title matches yours.
async function greenhouse(slug, openAll) {
  const base = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`;
  const data = await request(base, { json: true, retries: 1 });
  // Every open job id (not only the fresh ones), so the "still open?" check sees the whole board.
  for (const j of data.jobs || []) openAll?.add(`gh:${j.id}`);
  const { getSettings, titleMatches } = require('../settings');
  const keywords = getSettings().criteria.titleKeywords;
  const fresh = (j) => Date.now() - Date.parse(j.first_published || '') < (settingsMod().getSettings().retentionHours + 2) * 36e5; // posted within the Days-of-jobs window (+2h)
  const jobs = data.jobs || [];
  const wanted = jobs.filter((j) => fresh(j) && titleMatches(j.title, keywords));
  // Descriptions for the few candidates, several at a time.
  const content = new Map();
  await Promise.all(wanted.map(async (j) => {
    try { content.set(j.id, (await request(`${base}/${j.id}`, { json: true, retries: 0, timeout: 15000 })).content || ''); } catch { /* list data only */ }
  }));
  return jobs.filter(fresh).map((j) => {
    const loc = j.location?.name || '';
    j.content = content.get(j.id) || '';
    return {
      externalId: `gh-${slug}-${j.id}`,
      title: j.title,
      company: j.company_name || titleCase(slug),
      location: loc,
      workplace: /hybrid/i.test(`${loc} ${j.title}`) ? 'Hybrid' : /remote/i.test(`${loc} ${j.title}`) ? 'Remote' : /\b(on-?site|in[- ]office)\b/i.test(`${loc} ${j.title}`) ? 'Onsite' : undefined /* not stated -> Remote */,
      // The real posting date. (updated_at changes whenever an old job is edited, so it can't be used.)
      postedAt: j.first_published || null,
      url: j.absolute_url,
      applyUrl: j.absolute_url,
      descriptionHtml: decodeEntities(j.content || ''),
    };
  });
}

async function lever(slug) {
  const data = await request(`https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`, { json: true, retries: 1 });
  return (Array.isArray(data) ? data : []).map((j) => {
    const loc = j.categories?.location || (j.categories?.allLocations || []).join(' · ') || '';
    const wt = String(j.workplaceType || '').toLowerCase();
    return {
      externalId: `lv-${slug}-${j.id}`,
      title: j.text,
      company: titleCase(slug),
      location: loc,
      workplace: wt === 'hybrid' || /hybrid/i.test(loc) ? 'Hybrid' : wt === 'remote' || /remote/i.test(loc) ? 'Remote' : wt === 'onsite' || wt === 'on-site' ? 'Onsite' : undefined /* not stated -> Remote */,
      employmentType: j.categories?.commitment,
      postedAt: j.createdAt,
      url: j.hostedUrl,
      applyUrl: j.hostedUrl,
      descriptionHtml: [j.description, ...(j.lists || []).map((l) => `<h3>${l.text}</h3><ul>${l.content}</ul>`), j.additional].filter(Boolean).join(''),
      salaryMin: j.salaryRange?.min, salaryMax: j.salaryRange?.max, salaryCurrency: j.salaryRange?.currency,
      salaryPeriod: /hour/i.test(j.salaryRange?.interval || '') ? 'hour' : 'year',
    };
  });
}

async function ashby(slug) {
  const data = await request(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`, { json: true, retries: 1 });
  return (data.jobs || []).filter((j) => j.isListed !== false).map((j) => {
    const country = j.address?.postalAddress?.addressCountry || '';
    const loc = [j.location, country].filter(Boolean).join(', ');
    return {
      externalId: `ab-${slug}-${j.id}`,
      title: j.title,
      company: titleCase(slug),
      location: loc,
      workplace: j.isRemote || /remote/i.test(j.workplaceType || '') ? 'Remote' : /hybrid/i.test(j.workplaceType || '') ? 'Hybrid' : /on.?site|office/i.test(j.workplaceType || '') ? 'Onsite' : undefined /* not stated -> Remote */,
      employmentType: j.employmentType,
      postedAt: j.publishedAt,
      url: j.jobUrl,
      applyUrl: j.jobUrl,
      descriptionHtml: j.descriptionHtml || '',
      salaryText: j.compensation?.compensationTierSummary || null,
    };
  });
}

async function smartrecruiters(slug) {
  const out = [];
  for (let offset = 0; offset < 400; offset += 100) {
    const data = await request(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=100&offset=${offset}`, { json: true, retries: 1 });
    const rows = data.content || [];
    for (const j of rows) {
      const l = j.location || {};
      const loc = l.fullLocation || [l.city, l.region, (l.country || '').toUpperCase()].filter(Boolean).join(', ');
      out.push({
        externalId: `sr-${slug}-${j.id}`,
        title: j.name,
        company: j.company?.name || titleCase(slug),
        location: loc,
        workplace: l.remote || l.fullyRemote ? 'Remote' : l.hybrid ? 'Hybrid' : undefined /* not stated -> Remote */,
        employmentType: j.typeOfEmployment?.label,
        postedAt: j.releasedDate,
        url: `https://jobs.smartrecruiters.com/${slug}/${j.id}`,
        applyUrl: `https://jobs.smartrecruiters.com/${slug}/${j.id}`,
      });
    }
    if (rows.length < 100) break;
  }
  return out;
}

// Workday: the empty search lists the newest jobs first ("Posted Today", then "Yesterday"…). Only
// postings from the past 7 days matching your titles are opened (for description, location and remote status).
async function workday(slug) {
  const [tenant, wd, site] = slug.split('|');
  if (!tenant || !wd || !site) return [];
  const host = `${tenant}.${wd}.myworkdayjobs.com`;
  const base = `https://${host}/wday/cxs/${tenant}/${site}`;
  const { getSettings, titleMatches } = require('../settings');
  const keywords = getSettings().criteria.titleKeywords;
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  const out = [];
  // "Posted Today" = 0, "Posted Yesterday" = 1, "Posted 5 Days Ago" = 5, "Posted 30+ Days Ago" = too old.
  const maxDays = Math.ceil((getSettings().retentionHours || 168) / 24);
  const daysAgo = (p) => {
    const t = String(p.postedOn || '');
    if (/today/i.test(t)) return 0;
    if (/yesterday/i.test(t)) return 1;
    const m = t.match(/(\d+)\s*\+?\s*days?\s+ago/i);
    return m && !/\+/.test(t) ? Number(m[1]) : 99;
  };
  for (let offset = 0; offset < 600; offset += 20) {
    const d = await request(`${base}/jobs`, { method: 'POST', json: true, retries: 1, headers, body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText: '' }) });
    const posts = d.jobPostings || [];
    if (!posts.length) break;
    for (const p of posts) {
      const ago = daysAgo(p);
      if (ago > maxDays) continue; // posted within the Days-of-jobs window only
      if (!titleMatches(p.title, keywords)) {
        // Not one of your roles: list data only (no detail request), for the Other Roles tab.
        const pid = (p.externalPath.match(/_([A-Za-z0-9-]+)$/) || [])[1] || p.externalPath;
        const rt = `${p.locationsText || ''} ${p.remoteType || ''}`;
        out.push({
          externalId: `wd-${tenant}-${pid}`, title: p.title, company: d.hiringOrganization || titleCase(tenant), location: p.locationsText || '',
          workplace: /hybrid/i.test(rt) ? 'Hybrid' : /remote|virtual|work from home|telecommut/i.test(rt) ? 'Remote' : /on.?site|in.?office|in.?person/i.test(rt) ? 'Onsite' : undefined,
          postedAt: new Date(Date.now() - ago * 24 * 36e5).toISOString(),
          url: `https://${host}/${site}${p.externalPath}`, applyUrl: `https://${host}/${site}${p.externalPath}`,
        });
        continue;
      }
      let info = {};
      try { info = (await request(`${base}${p.externalPath}`, { json: true, retries: 0, timeout: 15000, headers: { accept: 'application/json' } })).jobPostingInfo || {}; } catch { /* list data only */ }
      // + the country from Workday's own details (locations are often only a city, e.g. "Böblingen").
      const loc = [p.locationsText, info.location, ...(info.additionalLocations || []), info.country?.descriptor].filter((x) => x && !/^\d+ locations$/i.test(x)).join(' · ');
      const remoteText = `${p.locationsText || ''} ${info.location || ''} ${info.remoteType || ''} ${p.remoteType || ''}`;
      const id = (p.externalPath.match(/_([A-Za-z0-9-]+)$/) || [])[1] || p.externalPath;
      out.push({
        externalId: `wd-${tenant}-${id}`,
        title: p.title,
        company: info.hiringOrganization?.name || d.hiringOrganization || titleCase(tenant),
        location: loc,
        workplace: /hybrid/i.test(remoteText) ? 'Hybrid' : /remote|virtual|work from home|telecommut/i.test(remoteText) ? 'Remote' : /on.?site|in.?office|in.?person/i.test(remoteText) ? 'Onsite' : undefined /* not stated -> Remote */,
        employmentType: info.timeType,
        postedAt: new Date(Date.now() - ago * 24 * 36e5).toISOString(), // "Posted Today" / "Yesterday" / "Posted N Days Ago"
        url: info.externalUrl || `https://${host}/${site}${p.externalPath}`,
        applyUrl: info.externalUrl || `https://${host}/${site}${p.externalPath}`,
        descriptionHtml: info.jobDescription || '',
      });
    }
    if (!posts.some((p) => daysAgo(p) <= maxDays)) break; // past the recent ones
  }
  return out;
}

async function workable(slug) {
  const out = [];
  let token = null;
  for (let i = 0; i < 6; i++) {
    const body = { query: '', location: [], department: [], worktype: [], remote: [], ...(token ? { token } : {}) };
    const d = await request(`https://apply.workable.com/api/v3/accounts/${encodeURIComponent(slug)}/jobs`, { method: 'POST', json: true, retries: 1, headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
    for (const j of d.results || []) {
      const l = j.location || {};
      out.push({
        externalId: `wk-${slug}-${j.shortcode}`,
        title: j.title,
        company: titleCase(slug),
        location: [l.city, l.region, l.country].filter(Boolean).join(', '),
        workplace: j.workplace === 'hybrid' ? 'Hybrid' : (j.workplace === 'remote' || j.remote) ? 'Remote' : j.workplace === 'on_site' ? 'Onsite' : undefined /* not stated -> Remote */,
        employmentType: j.type,
        postedAt: j.published,
        url: `https://apply.workable.com/${slug}/j/${j.shortcode}/`,
        applyUrl: `https://apply.workable.com/${slug}/j/${j.shortcode}/`,
      });
    }
    token = d.nextPage;
    if (!token) break;
  }
  return out;
}

async function recruitee(slug) {
  const d = await request(`https://${slug}.recruitee.com/api/offers`, { json: true, retries: 1 });
  return (d.offers || []).map((o) => ({
    externalId: `rc-${slug}-${o.id}`,
    title: o.title,
    company: o.company_name || titleCase(slug),
    location: [o.location, o.country].filter(Boolean).join(', '),
    workplace: o.hybrid ? 'Hybrid' : o.remote ? 'Remote' : o.on_site ? 'Onsite' : undefined /* not stated -> Remote */,
    employmentType: o.employment_type_code,
    postedAt: String(o.published_at || '').replace(' UTC', 'Z').replace(' ', 'T'),
    url: o.careers_url,
    applyUrl: o.careers_apply_url || o.careers_url,
    descriptionHtml: o.description || '',
  }));
}

// ---- more applicant tracking systems (2026-11-26), each through its public, per-company job feed ----
const wanted = (title) => { const { getSettings, titleMatches } = settingsMod(); return titleMatches(title, getSettings().criteria.titleKeywords); };
const xmlTag = (s, tag) => { const m = String(s).match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)); return m ? decodeEntities(m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim()) : ''; };

// Rippling: api.rippling.com/platform/api/ats/v1/board/<slug>/jobs (list), then /jobs/<uuid> (posting date).
async function rippling(slug) {
  const base = `https://api.rippling.com/platform/api/ats/v1/board/${encodeURIComponent(slug)}/jobs`;
  const list = await request(base, { json: true, retries: 1 });
  const out = [];
  for (const j of (Array.isArray(list) ? list : []).filter((x) => wanted(x.name))) {
    let d = {};
    try { d = await request(`${base}/${j.uuid}`, { json: true, retries: 0, timeout: 15000 }); } catch { continue; }
    const locs = d.workLocations || [j.workLocation?.label].filter(Boolean);
    const loc = locs.join(' · ');
    out.push({
      externalId: `rp-${slug}-${j.uuid}`, title: j.name, company: d.companyName || titleCase(slug), location: loc,
      workplace: /hybrid/i.test(loc) ? 'Hybrid' : /remote/i.test(loc) ? 'Remote' : /on.?site|in.?office/i.test(loc) ? 'Onsite' : undefined /* not stated -> Remote */,
      employmentType: d.employmentType?.label, postedAt: d.createdOn, url: j.url, applyUrl: j.url, descriptionHtml: d.description?.company ? `${d.description.company}${d.description.role || ''}` : (typeof d.description === 'string' ? d.description : ''),
    });
    await sleep(150);
  }
  return out;
}

// BambooHR: <co>.bamboohr.com/careers/list, then /careers/<id>/detail (posting date, remote type).
async function bamboohr(slug) {
  const base = `https://${slug}.bamboohr.com/careers`;
  const list = await request(`${base}/list`, { json: true, retries: 1 });
  const out = [];
  for (const j of (list.result || []).filter((x) => wanted(x.jobOpeningName))) {
    let d = {};
    try { d = (await request(`${base}/${j.id}/detail`, { json: true, retries: 0, timeout: 15000 })).result?.jobOpening || {}; } catch { continue; }
    const a = d.atsLocation || j.atsLocation || {};
    const lt = String(d.locationType ?? j.locationType ?? ''); // BambooHR: 0 on-site, 1 remote, 2 hybrid
    out.push({
      externalId: `bh-${slug}-${j.id}`, title: j.jobOpeningName, company: titleCase(slug),
      location: [a.city, a.state || a.province, a.country].filter(Boolean).join(', ') || (lt === '1' ? 'Remote' : ''),
      workplace: lt === '2' ? 'Hybrid' : (lt === '1' || j.isRemote) ? 'Remote' : lt === '0' ? 'Onsite' : undefined /* not stated -> Remote */,
      employmentType: d.employmentStatusLabel || j.employmentStatusLabel, postedAt: d.datePosted,
      url: d.jobOpeningShareUrl || `${base}/${j.id}`, applyUrl: d.jobOpeningShareUrl || `${base}/${j.id}`, descriptionHtml: d.description || '',
    });
    await sleep(150);
  }
  return out;
}

// Breezy HR: <co>.breezy.hr/json (everything in one list).
async function breezy(slug) {
  const list = await request(`https://${slug}.breezy.hr/json`, { json: true, retries: 1 });
  return (Array.isArray(list) ? list : []).map((j) => {
    const locs = j.locations?.length ? j.locations : [j.location].filter(Boolean);
    const remote = locs.some((l) => l.is_remote);
    return {
      externalId: `bz-${slug}-${j.id}`, title: j.name, company: j.company?.name || titleCase(slug), companyLogo: j.company?.logo_url || null,
      location: locs.map((l) => [l.city, l.state?.name, l.country?.name].filter(Boolean).join(', ') || l.name).join(' · ') + (remote ? ' (Remote)' : ''),
      workplace: remote ? 'Remote' : undefined /* not stated -> Remote */, employmentType: j.type?.name, salaryText: j.salary || undefined,
      postedAt: j.published_date, url: j.url, applyUrl: j.url,
    };
  });
}

// Gem: api.gem.com/job_board/v0/<slug>/job_posts/
async function gem(slug) {
  const list = await request(`https://api.gem.com/job_board/v0/${encodeURIComponent(slug)}/job_posts/`, { json: true, retries: 1 });
  return (Array.isArray(list) ? list : []).map((j) => ({
    externalId: `gm-${slug}-${j.id}`, title: j.title, company: titleCase(slug), location: j.location?.name || '',
    workplace: j.location_type === 'remote' ? 'Remote' : j.location_type === 'hybrid' ? 'Hybrid' : /remote/i.test(j.location?.name || '') ? 'Remote' : /office|on.?site/i.test(j.location_type || '') ? 'Onsite' : undefined /* not stated -> Remote */,
    employmentType: j.employment_type, postedAt: j.first_published_at || j.created_at, url: j.absolute_url, applyUrl: j.absolute_url, descriptionHtml: j.content || '',
  }));
}

// Teamtailor: <co>.teamtailor.com/jobs.rss (remoteStatus: none / hybrid / temporary / fully).
async function teamtailor(slug) {
  const xml = String(await request(`https://${slug}.teamtailor.com/jobs.rss`, { retries: 1 }));
  return xml.split('<item>').slice(1).map((it) => {
    const rs = xmlTag(it, 'remoteStatus').toLowerCase();
    const loc = [xmlTag(it, 'tt:city'), xmlTag(it, 'tt:country')].filter(Boolean).join(', ');
    const link = xmlTag(it, 'link');
    return {
      externalId: `tt-${slug}-${(link.match(/\/jobs\/(\d+)/) || [])[1] || link}`, title: xmlTag(it, 'title'), company: titleCase(slug.split('.')[0]),
      location: loc + (rs === 'fully' ? ' (Remote)' : ''), workplace: rs === 'fully' ? 'Remote' : rs === 'hybrid' ? 'Hybrid' : rs === 'none' ? 'Onsite' : undefined /* not stated -> Remote */,
      postedAt: Date.parse(xmlTag(it, 'pubDate')) ? new Date(Date.parse(xmlTag(it, 'pubDate'))).toISOString() : null, url: link, applyUrl: link, descriptionHtml: xmlTag(it, 'description'),
    };
  }).filter((j) => j.title && j.url);
}

// Personio: <co>.jobs.personio.com/xml
async function personio(slug) {
  const xml = String(await request(`https://${slug}.jobs.personio.com/xml`, { retries: 1 }));
  return xml.split('<position>').slice(1).map((p) => {
    const id = xmlTag(p, 'id');
    const office = [xmlTag(p, 'office'), xmlTag(p, 'keywords')].filter(Boolean).join(' ');
    const name = xmlTag(p, 'name');
    const remote = /remote|home ?office/i.test(`${office} ${name}`);
    return {
      externalId: `pe-${slug}-${id}`, title: name, company: xmlTag(p, 'subcompany') || titleCase(slug), location: xmlTag(p, 'office'),
      workplace: remote ? 'Remote' : undefined /* not stated -> Remote */, employmentType: xmlTag(p, 'schedule'), postedAt: xmlTag(p, 'createdAt'),
      url: `https://${slug}.jobs.personio.com/job/${id}`, applyUrl: `https://${slug}.jobs.personio.com/job/${id}`,
    };
  }).filter((j) => j.title);
}

// Oracle Recruiting Cloud: the public "Candidate Experience" job list (the REST call the company's own
// careers page makes). slug = "<host>|<siteNumber>". Newest first; stops once past the time window.
async function oracle(slug) {
  const [host, site] = slug.split('|');
  if (!host || !site) return [];
  const windowMs = ((settingsMod().getSettings().retentionHours || 168) + 2) * 36e5;
  const out = [];
  for (let offset = 0; offset < 600; offset += 100) {
    const url = `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList&finder=findReqs;siteNumber=${encodeURIComponent(site)},limit=100,offset=${offset},sortBy=POSTING_DATES_DESC`;
    const d = await request(url, { json: true, retries: 1, headers: { accept: 'application/json' } });
    const list = d.items?.[0]?.requisitionList || [];
    for (const r of list) {
      const wt = `${r.WorkplaceType || ''} ${r.WorkplaceTypeCode || ''}`;
      out.push({
        externalId: `or-${host}-${r.Id}`, title: r.Title, company: r.LegalEmployer || titleCase(host.split('.')[0]),
        location: [r.PrimaryLocation, r.PrimaryLocationCountry].filter(Boolean).join(', '),
        workplace: /remote/i.test(wt) ? 'Remote' : /hybrid/i.test(wt) ? 'Hybrid' : /on.?site|office/i.test(wt) ? 'Onsite' : undefined,
        employmentType: r.JobSchedule || r.WorkerType, postedAt: r.PostedDate,
        url: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${r.Id}`,
        applyUrl: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${r.Id}`,
        descriptionHtml: [r.ShortDescriptionStr, r.ExternalResponsibilitiesStr, r.ExternalQualificationsStr].filter(Boolean).join('\n'),
      });
    }
    const oldest = list.length ? Date.parse(list[list.length - 1].PostedDate || '') : 0;
    if (list.length < 100 || (oldest && Date.now() - oldest > windowMs)) break;
  }
  return out;
}

// UKG Pro (UltiPro) Recruiting: the job board's own search call. slug = "<host>|<tenant>|<boardId>".
// JobLocationType: 1 = on-site, 2 = hybrid; anything else is not stated (counted as remote).
async function ukg(slug) {
  const [host, tenant, board] = slug.split('|');
  if (!host || !tenant || !board) return [];
  const windowMs = ((settingsMod().getSettings().retentionHours || 168) + 2) * 36e5;
  const base = `https://${host}/${tenant}/JobBoard/${board}`;
  const out = [];
  for (let skip = 0; skip < 500; skip += 100) {
    const body = { opportunitySearch: { Top: 100, Skip: skip, QueryString: '', OrderBy: [{ Value: 'postedDateDesc', PropertyName: 'PostedDate', Ascending: false }], Filters: [] } };
    const d = await request(`${base}/JobBoardView/LoadSearchResults`, { method: 'POST', json: true, retries: 1, headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
    const list = d.opportunities || [];
    for (const o of list) {
      const locs = (o.Locations || []).map((l) => [l.Address?.City, l.Address?.State?.Code, l.Address?.Country?.Name].filter(Boolean).join(', ')).filter(Boolean);
      out.push({
        externalId: `uk-${tenant}-${o.Id}`, title: o.Title, company: titleCase(host.split('.')[0] === 'recruiting' ? tenant.replace(/\d.*$/, '') : host.split('.')[0]),
        location: [...new Set(locs)].join(' · '),
        workplace: o.JobLocationType === 2 ? 'Hybrid' : o.JobLocationType === 1 ? 'Onsite' : undefined,
        employmentType: o.FullTime ? 'Full-time' : 'Part-time', postedAt: o.PostedDate,
        url: `${base}/OpportunityDetail?opportunityId=${o.Id}`, applyUrl: `${base}/OpportunityDetail?opportunityId=${o.Id}`,
        descriptionHtml: o.BriefDescription || '',
      });
    }
    const oldest = list.length ? Date.parse(list[list.length - 1].PostedDate || '') : 0;
    if (list.length < 100 || (oldest && Date.now() - oldest > windowMs)) break;
  }
  return out;
}

// iCIMS: the careers site's job list (titles + links), then each matching job's own page, whose
// structured data (JSON-LD JobPosting) gives the posting date, location and remote status.
async function icims(slug) {
  const host = `${slug}.icims.com`;
  const links = new Map();
  for (let pr = 0; pr < 5; pr++) {
    const html = String(await request(`https://${host}/jobs/search?pr=${pr}&in_iframe=1`, { retries: 1, headers: { accept: 'text/html' } }));
    const before = links.size;
    for (const m of html.matchAll(/href="https:\/\/[a-z0-9-]+\.icims\.com\/jobs\/(\d+)\/([^/"?]+)\/job/gi)) if (!links.has(m[1])) links.set(m[1], decodeURIComponent(m[2]));
    if (links.size === before) break; // no new jobs on this page: the end
  }
  const out = [];
  for (const [id, s] of links) {
    if (!wanted(s.replace(/-/g, ' '))) continue;
    const url = `https://${host}/jobs/${id}/${s}/job`;
    let p = null;
    try {
      const html = String(await request(`${url}?in_iframe=1`, { retries: 0, timeout: 15000, headers: { accept: 'text/html' } }));
      for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) { try { const o = JSON.parse(m[1]); if (o['@type'] === 'JobPosting') p = o; } catch { /* bad JSON */ } }
    } catch { continue; }
    if (!p) continue;
    const addr = (Array.isArray(p.jobLocation) ? p.jobLocation : [p.jobLocation]).filter(Boolean).map((l) => l.address || {});
    const loc = addr.map((a) => [a.addressLocality, a.addressRegion, a.addressCountry].filter((x) => x && x !== 'UNAVAILABLE').join(', ')).filter(Boolean).join(' · ');
    const remote = /TELECOMMUTE/i.test(JSON.stringify(p.jobLocationType || '')) || /remote/i.test(`${p.title} ${loc}`);
    out.push({
      externalId: `ic-${slug}-${id}`, title: decodeEntities(p.title || s.replace(/-/g, ' ')), company: p.hiringOrganization?.name || titleCase(slug.replace(/^careers-/, '')),
      location: loc + (remote ? ' (Remote)' : ''), workplace: remote ? 'Remote' : undefined,
      employmentType: Array.isArray(p.employmentType) ? p.employmentType.join(', ') : p.employmentType, postedAt: p.datePosted,
      url, applyUrl: url, descriptionHtml: p.description || '',
    });
    await sleep(200);
  }
  return out;
}

// iCIMS is not read: its sites refuse the platform's requests with a bot filter (HTTP 405), and getting
// around a bot filter isn't done. (The reader below is kept but unused.)
void icims;
const FETCHERS = { greenhouse, lever, ashby, smartrecruiters, workday, workable, recruitee, rippling, bamboohr, breezy, gem, teamtailor, personio, oracle, ukg };

async function fetchJobs(_q, ctx) {
  const list = boards().filter((b) => FETCHERS[b.ats]);
  const out = [];
  const openAll = new Set(); // every open posting id seen (for the "still open?" check)
  let ok = 0;
  let failed = 0;
  const queue = [...list];
  const worker = async () => {
    while (queue.length) {
      const b = queue.shift();
      try {
        const jobs = await FETCHERS[b.ats](b.slug, openAll);
        b.failures = 0;
        b.lastOk = new Date().toISOString();
        b.lastCount = jobs.length;
        out.push(...jobs);
        ok++;
      } catch (e) {
        failed++;
        b.failures = (b.failures || 0) + 1;
        b.lastError = e.message;
      }
      await sleep(50);
    }
  };
  await Promise.all(Array.from({ length: 30 }, worker)); // 30 boards at a time (each is a different company API)
  // Snapshot of what is open right now, so the fetcher can drop jobs that were closed / filled.
  // externalId is "gh-<slug>-<id>", "sr-<slug>-<id>", "lv-<slug>-<uuid>" or "ab-<slug>-<uuid>".
  const idKey = (r) => {
    const prefix = r.externalId.slice(0, 2);
    if (prefix === 'gh' || prefix === 'sr') return `${prefix}:${r.externalId.split('-').pop()}`;
    const uuid = r.externalId.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
    return uuid ? `${prefix}:${uuid[0].toLowerCase()}` : null;
  };
  const openKeys = new Set(openAll);
  for (const r of out) {
    for (const k of [postingKey(r.applyUrl), idKey(r)]) if (k) openKeys.add(k);
  }
  ctx.careersSnapshot = {
    openKeys,
    okBoards: new Set(list.filter((b) => b.lastOk && Date.now() - Date.parse(b.lastOk) < 10 * 60000).map((b) => `${b.ats}:${b.slug.toLowerCase()}`)),
  };
  // Drop boards that keep failing (wrong slug / company left that ATS), and remember them so the
  // starting list doesn't add them back.
  const failing = boards().filter((b) => (b.failures || 0) >= 3);
  if (failing.length) store.db.droppedBoards = [...new Set([...(store.db.droppedBoards || []), ...failing.map((b) => `${b.ats}:${b.slug.toLowerCase()}`)])];
  store.db.boards = boards().filter((b) => (b.failures || 0) < 3);
  store.save();
  ctx.log(`Company boards: read ${ok} boards (${failed} failed), ${out.length} postings before filtering`);
  if (!ok && failed) throw new Error(`All ${failed} company boards failed to load`);
  return out;
}

module.exports = {
  id: 'careers',
  name: 'Company boards',
  perQuery: false,
  timeoutMs: 15 * 60000, // one pass over all boards (~1,100 after the new ATS readers; each request has its own 20s limit)
  get method() {
    const n = boards().length;
    return `Reads ${n} company job boards directly (Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Workable, Recruitee, Rippling, BambooHR, Breezy HR, Gem, Teamtailor, Personio). New boards are added automatically from links found on other sources.`;
  },
  configured: () => true,
  setupHint: null,
  authHint: null,
  fetch: fetchJobs,
  discover,
  parseBoard,
  postingKey,
  FETCHERS, // per-ATS readers (also used by tests)
  boards,
};
