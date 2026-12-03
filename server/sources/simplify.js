'use strict';
// Simplify (simplify.jobs): account connection only (Settings > Link accounts). Sign in with Google once
// in the app's Chrome window; the sign-in is kept in the app browser profile.
// No job fetching: Simplify has no public job feed, its robots.txt closes /matches and its apply-link
// redirects (/jobs/click) to automated tools, and its search runs on private keys we don't use.
const browser = require('../browser');

const ORIGIN = 'https://simplify.jobs';

// Signed in = the members-only dashboard opens (signed-out visitors are sent to the log-in page).
async function verify() {
  const { url, text } = await browser.landingUrl(`${ORIGIN}/dashboard`, 7000);
  // Still on the dashboard, and the page isn't asking to log in / sign up.
  // The member menu (Matches / Autopilot / Tracker) is there, and it isn't asking to log in.
  const signedIn = /simplify\.jobs\/dashboard/i.test(url) && !/\/(auth|login|sign)/i.test(url)
    && /\b(tracker|autopilot|matches)\b/i.test(text) && !/\b(log\s?in to your account|continue with google)\b/i.test(text);
  return signedIn
    ? { connected: true, detail: 'Signed in to Simplify' }
    : { connected: false, error: 'Not signed in to Simplify yet. Sign in (Continue with Google) in the Chrome window.' };
}

module.exports = {
  id: 'simplify',
  name: 'Simplify',
  perQuery: false,
  method: 'Account connection only (Simplify has no public job feed).',
  configured: () => false, // nothing to fetch
  setupHint: 'Simplify is connected as an account only: it has no public job feed to fetch.',
  connect: { origin: ORIGIN, loginUrl: `${ORIGIN}/auth/login`, needsLogin: true, verify, instructions: 'In the Chrome window, sign in to Simplify (Continue with Google, your Gmail).' },
  fetch: async () => [],
};
