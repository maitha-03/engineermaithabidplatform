'use strict';
// SmartRecruiters job search (jobs.smartrecruiters.com): every company hiring through SmartRecruiters, in
// one search. Public JSON endpoint used by SmartRecruiters' own job search page (no robots.txt limits).
// Each job's page on jobs.smartrecruiters.com is the employer's own application (their ATS), so the link
// goes straight to the employer.
// The search gives only the newest 100 matches (no paging), so we run one exact-phrase search per title
// keyword, remote only (locationType=remote), and keep the US / Canada jobs whose title is one of yours. Details (description) come from SmartRecruiters' public
// Posting API, only for the jobs we keep.
const { request, sleep, clean } = require('./util');

const SEARCH = 'https://jobs.smartrecruiters.com/sr-jobs/search';
const COUNTRY = { us: 'United States', ca: 'Canada' };

async function details(url) {
  try {
    const d = await request(url, { json: true, retries: 1, timeout: 20000 });
    const s = d.jobAd?.sections || {};
    return {
      html: [s.companyDescription?.text, s.jobDescription?.text, s.qualifications?.text, s.additionalInformation?.text].filter(Boolean).join('\n'),
      type: d.typeOfEmployment?.label,
    };
  } catch { return {}; }
}

async function fetchJobs(q, ctx) {
  if (q.country && q.country !== 'US') return []; // one search covers the US and Canada
  const { getSettings, titleMatches } = require('../settings');
  const keywords = getSettings().criteria.titleKeywords;
  const out = [];
  const seen = new Set();
  const windowMs = ((ctx.lookbackHours || 24) + 2) * 36e5;
  {
    const params = new URLSearchParams({ limit: '100', locationType: 'remote', keyword: `"${q.keywords}"` });
    const d = await request(`${SEARCH}?${params}`, { json: true, retries: 1, timeout: 20000, headers: { accept: 'application/json' } });
    const rows = d.content || [];
    for (const j of rows) {
      const posted = Date.parse(j.releasedDate || '');
      if (!posted || Date.now() - posted > windowMs) continue;
      const l = j.location || {};
      const country = String(l.country || '').toLowerCase();
      if (!COUNTRY[country] || l.hybrid) continue; // remote, US / Canada only
      if (seen.has(j.id) || !titleMatches(j.name || '', keywords)) continue;
      seen.add(j.id);
      const det = j.actions?.details ? await details(j.actions.details) : {};
      const where = [l.city, l.region, COUNTRY[country]].filter(Boolean).join(', ');
      out.push({
        externalId: `sr-${j.company?.identifier}-${j.id}`,
        title: clean(j.name),
        company: clean(j.company?.name || ''),
        companyLogo: j.company?.logo || null,
        location: `Remote · ${where}`,
        workplace: 'Remote',
        employmentType: det.type || undefined,
        postedAt: j.releasedDate,
        url: j.applyUrl,
        applyUrl: j.applyUrl,
        descriptionHtml: det.html || '',
      });
      await sleep(150);
    }
  }
  return out;
}

module.exports = {
  id: 'smartrecruiters',
  name: 'SmartRecruiters',
  perQuery: true, // one exact-phrase search per title keyword (covers the US and Canada)
  concurrency: 2,
  timeoutMs: 90000,
  method: 'SmartRecruiters\' job search across every company hiring through SmartRecruiters (remote, US + Canada, your titles).',
  configured: () => true,
  setupHint: null,
  fetch: fetchJobs,
};
