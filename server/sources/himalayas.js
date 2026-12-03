'use strict';
// Himalayas (himalayas.app): remote jobs through its official, public jobs API (no sign-in needed).
// Search API: /jobs/api/search?q=<title>&country=<country>&sort=recent&page=N (20 jobs a page, newest
// first). Every Himalayas job is remote; the API says which countries may apply. The link is the job's
// page on Himalayas, whose Apply button sends you to the employer (no Easy Apply on Himalayas).
const { request, sleep, clean } = require('./util');

const API = 'https://himalayas.app/jobs/api/search';
const COUNTRY_NAME = { US: 'United States', CA: 'Canada' };

async function fetchJobs(q, ctx) {
  const out = [];
  const windowMs = ((ctx.lookbackHours || 24) + 2) * 36e5;
  const pages = ctx.live ? 1 : 5;
  const country = COUNTRY_NAME[q.country] || 'United States';
  for (let page = 1; page <= pages; page++) {
    const params = new URLSearchParams({ q: q.keywords, country, sort: 'recent', page: String(page) });
    const d = await request(`${API}?${params}`, { json: true, retries: 1, timeout: 20000, headers: { accept: 'application/json' } });
    const jobs = d.jobs || [];
    let older = 0;
    for (const j of jobs) {
      const posted = (Number(j.pubDate) || 0) * 1000;
      if (!posted || Date.now() - posted > windowMs) { older++; continue; }
      if (j.expiryDate && Number(j.expiryDate) * 1000 < Date.now()) continue; // closed
      const where = (j.locationRestrictions || []).filter(Boolean);
      // Keep the US / Canada first so the country check sees them (the list can be long).
      const shown = [...where.filter((c) => /United States|Canada/.test(c)), ...where.filter((c) => !/United States|Canada/.test(c))].slice(0, 6);
      const link = String(j.applicationLink || j.guid || '').replace(/[?&]utm_source=api\b/, '');
      out.push({
        externalId: j.guid || link,
        title: clean(j.title),
        company: clean(j.companyName || ''),
        companyLogo: j.companyLogo || null,
        location: `Remote · ${shown.length ? shown.join(', ') + (where.length > shown.length ? ' +more' : '') : 'Anywhere'}`,
        workplace: 'Remote',
        employmentType: j.employmentType || undefined,
        salaryMin: j.minSalary || null,
        salaryMax: j.maxSalary || null,
        salaryCurrency: j.currency || undefined,
        postedAt: new Date(posted).toISOString(),
        url: j.guid || link,
        applyUrl: link || j.guid,
        descriptionHtml: j.description || j.excerpt || '',
      });
    }
    if (jobs.length < 20 || older === jobs.length) break; // last page, or already past the time window
    await sleep(1200); // polite pace
  }
  return out;
}

module.exports = {
  id: 'himalayas',
  name: 'Himalayas',
  perQuery: true, // one search per title keyword and country
  concurrency: 2,
  timeoutMs: 8 * 60000,
  method: 'Himalayas\' official public jobs API (remote jobs open to the US / Canada, newest first).',
  configured: () => true,
  setupHint: null,
  fetch: fetchJobs,
};
