'use strict';
// Workable job search (jobs.workable.com): every company that hires through Workable, in one search.
// Public JSON endpoint used by Workable's own job board; robots.txt allows it. Each job's page on
// jobs.workable.com is hosted by Workable itself (the company's ATS) with a direct-apply form, so
// the link goes straight to the employer's application. Only remote jobs posted in the past day(s).
const { request, sleep, clean } = require('./util');

const API = 'https://jobs.workable.com/api/v1/jobs';
const COUNTRY_NAME = { US: 'United States', CA: 'Canada' };

async function fetchJobs(q, ctx) {
  const out = [];
  // day_range: 1 = past 24h. The daily 48h sweep asks for the past 3 days and keeps the last 48h.
  const dayRange = (ctx.lookbackHours || 24) > 72 ? 7 : (ctx.lookbackHours || 24) > 24 ? 3 : 1;
  const windowMs = ((ctx.lookbackHours || 24) + 2) * 36e5;
  let token = null;
  const pages = ctx.live ? 1 : 4;
  for (let page = 0; page < pages; page++) {
    // All workplaces (2026-11-27); only remote when Settings > "Fully remote only" is on.
    const params = new URLSearchParams({ query: q.keywords, location: q.location || COUNTRY_NAME[q.country] || 'United States', day_range: String(dayRange) });
    if (require('../settings').getSettings().criteria.remoteOnly) params.set('workplace', 'remote');
    if (token) params.set('pageToken', token);
    const d = await request(`${API}?${params}`, { json: true, retries: 1, timeout: 20000, headers: { accept: 'application/json' } });
    for (const j of d.jobs || []) {
      const posted = Date.parse(j.created || '');
      if (!posted || Date.now() - posted > windowMs) continue;
      const wp = String(j.workplace || '').toLowerCase();
      if (require('../settings').getSettings().criteria.remoteOnly && wp !== 'remote') continue;
      const locs = [].concat(j.locations || [], j.location ? [j.location] : []);
      const where = [...new Set(locs.map((l) => [l.city, l.subregion, l.countryName].filter(Boolean).join(', ')).filter(Boolean))].join(' · ');
      out.push({
        externalId: j.id,
        title: clean(j.title),
        company: clean(j.company?.title || ''),
        companyLogo: j.company?.image || null,
        location: `${wp === 'remote' ? 'Remote' : wp === 'hybrid' ? 'Hybrid' : wp === 'on_site' ? 'On-site' : ''}${where ? `${wp ? ' · ' : ''}${where}` : ''}`,
        workplace: wp === 'remote' ? 'Remote' : wp === 'hybrid' ? 'Hybrid' : wp === 'on_site' ? 'Onsite' : undefined /* not stated -> Remote */,
        employmentType: j.employmentType || undefined,
        postedAt: j.created,
        url: j.url,
        applyUrl: j.url,
        descriptionHtml: [j.description, j.requirementsSection, j.benefitsSection].filter(Boolean).join('\n'),
      });
    }
    token = d.nextPageToken;
    if (!token || !(d.jobs || []).length) break;
    await sleep(400);
  }
  return out;
}

module.exports = {
  id: 'workable',
  name: 'Workable',
  perQuery: true, // one search per title keyword and country
  concurrency: 3,
  timeoutMs: 60000,
  method: 'Workable\'s job search across every company hiring through Workable (remote, US + Canada, past day).',
  configured: () => true,
  setupHint: null,
  fetch: fetchJobs,
};
