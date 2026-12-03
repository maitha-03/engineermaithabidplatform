'use strict';
// Job Harbor: no public API is documented, so this adapter calls whatever JSON search
// endpoint you configure (JOBHARBOR_API_URL) and maps common field names automatically.
// If the site needs a login, either "Connect" (sign in with Google in the app browser) or
// set JOBHARBOR_COOKIE / JOBHARBOR_TOKEN.
const { request, sleep, findArray, genericMap } = require('./util');
const browser = require('../browser');
const connections = require('../connections');

const apiUrl = () => process.env.JOBHARBOR_API_URL || '';
const origin = () => { try { return new URL(apiUrl()).origin; } catch { return null; } };
const hasPlaceholders = () => /\{(keywords|location|page)\}/.test(apiUrl());
const useBrowser = () => !process.env.JOBHARBOR_COOKIE && !process.env.JOBHARBOR_TOKEN && connections.get('jobharbor').connected;

function buildUrl(q, page) {
  return apiUrl()
    .replace('{keywords}', encodeURIComponent(q.keywords || ''))
    .replace('{location}', encodeURIComponent(q.location || ''))
    .replace('{page}', String(page));
}

async function getJSON(url) {
  if (useBrowser()) return browser.browserRequest(origin(), url, { headers: { accept: 'application/json' } });
  const headers = { accept: 'application/json' };
  if (process.env.JOBHARBOR_COOKIE) headers.cookie = process.env.JOBHARBOR_COOKIE;
  if (process.env.JOBHARBOR_TOKEN) headers.authorization = `Bearer ${process.env.JOBHARBOR_TOKEN}`;
  return request(url, { json: true, headers });
}

async function fetchJobs(q, ctx) {
  const out = [];
  const pages = /\{page\}/.test(apiUrl()) ? ctx.maxPages : 1;
  for (let page = 0; page < pages; page++) {
    const data = await getJSON(buildUrl(q, page + 1));
    const rows = findArray(data) || [];
    if (!rows.length) break;
    out.push(...rows.map(genericMap));
    await sleep(1200);
  }
  return out;
}

async function verify() {
  if (!origin()) return { connected: false, error: 'Set JOBHARBOR_API_URL in .env first.' };
  const data = await browser.browserRequest(origin(), buildUrl({ keywords: 'software engineer', location: 'United States' }, 1), { headers: { accept: 'application/json' } });
  const rows = findArray(data) || [];
  return { connected: true, detail: `Job Harbor responded (${rows.length} jobs in the test search).` };
}

module.exports = {
  id: 'jobharbor',
  name: 'Job Harbor',
  get perQuery() { return hasPlaceholders(); },
  method: 'Configurable JSON endpoint (JOBHARBOR_API_URL) with automatic field mapping.',
  configured: () => Boolean(apiUrl()),
  setupHint: 'Set JOBHARBOR_API_URL in .env (the site\'s JSON search URL), restart, then Connect if it needs a login.',
  authHint: 'Job Harbor rejected the request: click "Connect with Google" on the Job Harbor card and sign in again.',
  get connect() {
    const o = origin();
    return o ? { origin: o, loginUrl: o + '/', needsLogin: true, verify, instructions: 'Sign in to Job Harbor with Google in the Chrome window.' } : null;
  },
  fetch: fetchJobs,
};
