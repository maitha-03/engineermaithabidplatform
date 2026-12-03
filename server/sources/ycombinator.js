'use strict';
// Y Combinator startup jobs (ycombinator.com/jobs, the public side of "Work at a Startup").
// The public "remote" role pages carry their job list as JSON inside the page (data-page attribute);
// robots.txt allows /jobs. The link is the job's page on ycombinator.com; applying there needs a free
// YC / Work at a Startup account (sign up with Google), so no company link and never Easy Apply.
const { request, sleep, clean, parseRelative } = require('./util');

const ROLES = ['software-engineer', 'data-science', 'devops', 'machine-learning'];
const unescapeHtml = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

async function rolePage(role) {
  const html = await request(`https://www.ycombinator.com/jobs/role/${role}/remote`, { retries: 1, timeout: 25000 });
  const m = String(html).match(/data-page="([^"]+)"/);
  if (!m) return [];
  try { return JSON.parse(unescapeHtml(m[1])).props?.jobPostings || []; } catch { return []; }
}

async function fetchJobs(_q, ctx) {
  const out = [];
  const windowMs = ((ctx.lookbackHours || 24) + 2) * 36e5;
  const seen = new Set();
  for (const role of ROLES) {
    let jobs = [];
    try { jobs = await rolePage(role); } catch (e) { if (e.status === 404) continue; throw e; }
    for (const j of jobs) {
      if (!j || !j.url || seen.has(j.id)) continue;
      seen.add(j.id);
      // Posting time: createdAt when given, else "last active N days ago".
      const posted = Date.parse(j.createdAt || '') || Date.parse(parseRelative(`${j.lastActive || ''} ago`) || '');
      if (!posted || Date.now() - posted > windowMs) continue;
      const loc = String(j.location || '');
      // Fully remote only: the remote option must be there; office-only parts are just the HQ city.
      if (!/remote/i.test(loc)) continue;
      const remotePart = (loc.match(/Remote\s*\(([^)]*)\)/i) || [])[1] || '';
      const link = new URL(j.url, 'https://www.ycombinator.com').toString();
      out.push({
        externalId: String(j.id),
        title: clean(j.title),
        company: clean(j.companyName || ''),
        companyLogo: j.companyLogoUrl || null,
        // "Remote (US; CA)": a bare US / CA is the country; "San Francisco, CA" stays a city.
        location: `Remote${remotePart ? ` · ${remotePart.split(';').map((p) => ({ US: 'United States', CA: 'Canada' }[p.trim()] || p.trim())).join('; ')}` : ''}`,
        workplace: 'Remote',
        employmentType: j.type || undefined,
        salaryText: j.salaryRange || undefined,
        postedAt: new Date(posted).toISOString(),
        url: link,
        applyUrl: link,
        descriptionHtml: [j.companyOneLiner, (j.skills || []).map((s) => s.name || s).join(', ')].filter(Boolean).join('\n'),
        skills: (j.skills || []).map((s) => s.name || s).filter((s) => typeof s === 'string'),
      });
    }
    await sleep(1500);
  }
  return out;
}

// Connect (Settings > Link accounts): sign in to YC / Work at a Startup with Google once in the app's
// Chrome window; the sign-in is kept in the app browser profile.
const browser = require('../browser');
const WAAS = 'https://www.workatastartup.com';
// Signed in = the members-only application page opens (signed-out visitors go to account.ycombinator.com).
async function verify() {
  const { url } = await browser.landingUrl(`${WAAS}/application`, 6000);
  const signedIn = /workatastartup\.com/i.test(url) && !/account\.ycombinator\.com|authenticate|\/login/i.test(url);
  return signedIn
    ? { connected: true, detail: 'Signed in to Work at a Startup' }
    : { connected: false, error: 'Not signed in to Y Combinator yet. Sign in (Continue with Google) in the Chrome window.' };
}

module.exports = {
  connect: {
    origin: WAAS,
    loginUrl: `https://account.ycombinator.com/?continue=${encodeURIComponent(`${WAAS}/`)}`,
    needsLogin: true,
    verify,
    instructions: 'In the Chrome window, sign in to Y Combinator (Continue with Google, your Gmail). It opens Work at a Startup when you\'re in.',
  },
  id: 'ycombinator',
  name: 'Y Combinator',
  perQuery: false, // one pass over YC's remote role pages
  timeoutMs: 2 * 60000,
  method: 'Y Combinator startup jobs (public remote role pages on ycombinator.com/jobs).',
  configured: () => true,
  setupHint: null,
  fetch: fetchJobs,
};
