'use strict';
// Jobright: recommendations are personal to your Jobright account.
// Preferred: "Connect" on the Sources page -> sign in with Google in the app browser; requests then
// run inside that browser. Alternative: paste a session cookie into JOBRIGHT_COOKIE in .env.
const { request, sleep, findArray, genericMap } = require('./util');
const browser = require('../browser');
const connections = require('../connections');

const ORIGIN = 'https://jobright.ai';
const PAGE = 20; // Jobright rejects larger pages (HTTP 400)
const MAX_PAGES = 90; // full runs: enough for everything posted in the past 7 days (stops early once past the window)
// refresh=true only on the first page: with it, every page returns the same 20 jobs.
const urlFor = (offset, count = PAGE) =>
  (process.env.JOBRIGHT_API_URL || 'https://jobright.ai/swan/recommend/list/jobs?refresh={refresh}&sortCondition=1&position={offset}&count=20')
    .replace('{refresh}', offset === 0 ? 'true' : 'false')
    .replace('{offset}', String(offset))
    .replace(/count=\d+/, `count=${count}`);

const useBrowser = () => !process.env.JOBRIGHT_COOKIE && connections.get('jobright').connected;

async function getJSON(url) {
  if (useBrowser()) return browser.browserRequest(ORIGIN, url, { headers: { accept: 'application/json' } });
  return request(url, {
    json: true,
    headers: {
      cookie: process.env.JOBRIGHT_COOKIE,
      accept: 'application/json',
      referer: 'https://jobright.ai/jobs/recommend',
      ...(process.env.JOBRIGHT_USER_AGENT ? { 'user-agent': process.env.JOBRIGHT_USER_AGENT } : {}),
    },
  });
}

function rejected(data) {
  if (data && data.success === false) {
    const e = new Error(`Jobright: ${data.errorMsg || data.message || 'request rejected'}`);
    e.fatal = true;
    e.status = 401;
    return e;
  }
  return null;
}

function map(item) {
  const j = item.jobResult || item.job || item;
  const c = item.companyResult || item.company || {};
  const g = genericMap(j);
  const id = j.jobId || g.externalId;
  return {
    ...g,
    externalId: id,
    title: j.jobTitle || g.title,
    company: c.companyName || j.companyName || g.company,
    companyLogo: c.companyLogo || j.companyLogo || null,
    location: j.jobLocation || g.location,
    workplace: j.workModel || (j.isRemote ? 'Remote' : g.workplace),
    employmentType: j.employmentType || j.jobType || g.employmentType,
    seniority: j.jobSeniority || null,
    salaryText: j.salaryDesc || g.salaryText,
    // Jobright sends UTC times without a zone ("2026-11-24 22:54:56").
    postedAt: /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(j.publishTime || '') ? `${j.publishTime.replace(' ', 'T')}Z` : (j.publishTime || j.publishTimeDesc || g.postedAt),
    url: id ? `https://jobright.ai/jobs/info/${id}` : g.url,
    applyUrl: j.applyLink || j.originalUrl || (id ? `https://jobright.ai/jobs/info/${id}` : g.applyUrl),
    descriptionHtml: j.jobSummary || j.jobDescription || g.descriptionHtml,
    skills: Array.isArray(j.jdCoreSkills) ? j.jdCoreSkills.map((s) => s.skill || s).filter((s) => typeof s === 'string') : [],
  };
}

async function fetchJobs(_q, ctx) {
  const out = [];
  const windowMs = ((ctx.lookbackHours || 24) + 2) * 36e5;
  for (let page = 0; page < (ctx.live ? 3 : MAX_PAGES); page++) {
    const data = await getJSON(urlFor(page * PAGE));
    const err = rejected(data);
    if (err) throw err;
    const rows = findArray(data) || [];
    if (!rows.length) break;
    const mapped = rows.map(map);
    out.push(...mapped);
    if (rows.length < PAGE) break;
    // Stop once a whole page is older than the time window.
    if (mapped.every((m) => Date.now() - Date.parse(m.postedAt) > windowMs)) break;
    await sleep(1200);
  }
  return out;
}

/** Check the connection by asking for one recommendation inside the app browser. */
async function verify() {
  const data = await browser.browserRequest(ORIGIN, urlFor(0, 1), { headers: { accept: 'application/json' } });
  const err = rejected(data);
  if (err) return { connected: false, error: 'Not signed in to Jobright yet. Sign in with Google in the Chrome window, then check again.' };
  return { connected: true, detail: 'Signed in: your Jobright recommendations are available.' };
}

module.exports = {
  id: 'jobright',
  name: 'Jobright',
  perQuery: false, // one pass over your personal recommendations per run
  timeoutMs: 12 * 60000, // the daily 7-day sweep reads up to 90 pages
  get method() {
    if (process.env.JOBRIGHT_COOKIE) return 'Your Jobright recommendation feed, using the session cookie from .env.';
    return 'Your Jobright recommendation feed, through your connected (Google) Jobright account.';
  },
  configured: () => Boolean(process.env.JOBRIGHT_COOKIE) || connections.get('jobright').connected,
  setupHint: 'Click "Connect with Google" and sign in to Jobright in the window that opens.',
  authHint: 'Your Jobright sign-in expired: click "Connect with Google" on the Jobright card and sign in again.',
  connect: { origin: ORIGIN, loginUrl: 'https://jobright.ai/jobs/recommend', needsLogin: true, verify, instructions: 'In the Chrome window, click Sign in → Continue with Google and choose your Gmail account.' },
  fetch: fetchJobs,
};
