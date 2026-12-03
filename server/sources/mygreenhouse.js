'use strict';
// MyGreenhouse (my.greenhouse.io): Greenhouse's own job search for candidates, across every company that
// hires through Greenhouse. The search needs a signed-in account: sign in once in the app's Chrome window
// (Settings > Link accounts); the sign-in is kept in the app browser profile. robots.txt allows all.
//
// Used as a DISCOVERY feed: every Greenhouse job link found in the search adds that company's Greenhouse
// board to the company list. The Greenhouse reader (careers.js) then reads the whole board through the
// normal checks (remote only, US/Canada, your titles, 7 days, page check), so nothing skips the rules.
const browser = require('../browser');

const ORIGIN = 'https://my.greenhouse.io';
const SEARCH = `${ORIGIN}/jobs/search`;
const signedOut = (url) => /\/users\/sign_in|\/sign_in\b|\/login/i.test(url);

async function verify() {
  const { url } = await browser.landingUrl(SEARCH, 7000);
  return /my\.greenhouse\.io/i.test(url) && !signedOut(url)
    ? { connected: true, detail: 'Signed in to MyGreenhouse' }
    : { connected: false, error: 'Not signed in to MyGreenhouse yet. Sign in (email code or Google) in the Chrome window.' };
}

// Employer Greenhouse job pages (hosted boards, embeds, or a company site with ?gh_jid=).
const isBoardLink = (h) => /^https:\/\/(job-boards|boards)(\.eu)?\.greenhouse\.io\/[^/?#]+\/jobs\/\d+/i.test(h)
  || /^https:\/\/(job-boards|boards)(\.eu)?\.greenhouse\.io\/embed\/job_app\?.*\bfor=/i.test(h);
// A job's page inside MyGreenhouse (opened to find the employer's board behind it).
const isInnerJob = (h) => /^https:\/\/my\.greenhouse\.io\/.*(job|posting)/i.test(h) && !/\/jobs\/search/i.test(h);

let turn = 0; // rotate through your search keywords, a few per run (gentle on the site)

async function fetchJobs(_q, ctx) {
  if (!require('../connections').get('mygreenhouse').connected) return []; // waits for the one-time sign-in
  const careers = require('./careers');
  const keywords = require('../settings').getSettings().searchKeywords || ['Software Engineer'];
  const per = ctx.live ? 3 : 8;
  const picks = Array.from({ length: Math.min(per, keywords.length) }, (_, i) => keywords[(turn + i) % keywords.length]);
  turn = (turn + per) % keywords.length;
  const seen = new Set();
  let found = 0, added = 0, inner = [];
  for (const kw of picks) {
    const page = await browser.pageLinks(`${SEARCH}?${new URLSearchParams({ query: kw, location: 'Remote' })}`);
    if (signedOut(page.url)) throw new Error('Not signed in to MyGreenhouse: sign in again in Settings > Link accounts.');
    for (const { href } of page.links) {
      if (seen.has(href)) continue;
      seen.add(href);
      if (isBoardLink(href)) { found++; if (careers.discover(href, 'mygreenhouse')) added++; }
      else if (isInnerJob(href)) inner.push(href);
    }
  }
  // Job pages inside MyGreenhouse: open a few and take the employer's Greenhouse link from them.
  for (const href of inner.slice(0, ctx.live ? 5 : 20)) {
    const page = await browser.pageLinks(href, { waitMs: 5000, scrolls: 0 }).catch(() => null);
    const cand = [page?.url, ...(page?.links || []).map((l) => l.href)].filter(Boolean).find(isBoardLink);
    if (cand) { found++; if (careers.discover(cand, 'mygreenhouse')) added++; }
  }
  if (found || inner.length) console.log(`[mygreenhouse] ${found} Greenhouse job links, ${added} new company boards (${picks.join(', ')})`);
  return []; // the jobs arrive through the company boards (careers)
}

module.exports = {
  id: 'mygreenhouse',
  name: 'MyGreenhouse',
  perQuery: false,
  timeoutMs: 6 * 60000,
  method: 'MyGreenhouse job search (signed in): finds Greenhouse companies; their boards are read by Company boards.',
  configured: () => true,
  setupHint: null,
  connect: { origin: ORIGIN, loginUrl: `${ORIGIN}/users/sign_in`, needsLogin: true, verify, instructions: 'In the Chrome window, sign in to MyGreenhouse (security code to your email, or Continue with Google).' },
  fetch: fetchJobs,
};
