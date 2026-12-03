'use strict';
// "Connected accounts" browser bridge.
//
// The app launches YOUR installed Chrome (or Edge) with its own separate profile in
// data/browser-profile. You sign in to Jobright / Hiring Cafe there with "Continue with Google"
// once; the sessions stay in that profile. When fetching, the app runs the site's own API calls
// *inside* that browser (via the Chrome DevTools Protocol on 127.0.0.1), so your login and any
// Cloudflare browser check work exactly as they do when you browse normally.
// Cookies never leave that Chrome profile; nothing is copied into the app's database.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const store = require('./store');

const PORT = Number(process.env.BROWSER_DEBUG_PORT) || 9333;
const PROFILE_DIR = path.join(path.dirname(store.FILE), 'browser-profile');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let launchedForFetch = false;

function findBrowser() {
  if (process.env.BROWSER_PATH && fs.existsSync(process.env.BROWSER_PATH)) return process.env.BROWSER_PATH;
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

async function version() {
  // A busy browser can be slow to answer: retry before deciding it isn't running (a false "not
  // running" used to launch Chrome again, which piled up blank tabs in the running one).
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) return await res.json();
    } catch { /* retry */ }
  }
  return null;
}

/**
 * Keep the background browser light: close leftover blank tabs and duplicate tabs of the same site,
 * and point heavy pages (e.g. the LinkedIn feed) at the site's tiny robots.txt. Requests still use the
 * site's cookies / sign-in from there.
 */
async function tidyTabs() {
  if (launchedForLogin || !(await isRunning()) || !(await isHeadless())) return; // never touch a visible (sign-in) window
  const cdp = await connect();
  try {
    const { targetInfos } = await cdp.send('Target.getTargets');
    const pages = targetInfos.filter((t) => t.type === 'page' && !t.attached);
    const keepOrigin = new Set();
    let blanks = 0;
    for (const t of pages) {
      if (/^about:blank/.test(t.url)) {
        if (blanks++ >= 1) await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
        continue;
      }
      let origin;
      try { origin = new URL(t.url).origin; } catch { continue; }
      if (keepOrigin.has(origin)) { await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {}); continue; }
      keepOrigin.add(origin);
      if (!/\/robots\.txt$/.test(t.url) && !/\/login\b/.test(t.url)) {
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
        await cdp.send('Page.navigate', { url: `${origin}/robots.txt` }, sessionId).catch(() => {});
        await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
      }
    }
  } finally { cdp.close(); }
}

const isRunning = async () => Boolean(await version());
// Was the running app browser started hidden (headless) or visible? Newer Chrome versions no longer
// say "HeadlessChrome" in their version, so the app remembers how it started Chrome (in a small file,
// which survives server restarts), and otherwise looks at the running Chrome's command line.
const MODE_FILE = () => path.join(PROFILE_DIR, '..', 'browser-mode.json');
const rememberMode = (headless) => { try { fs.writeFileSync(MODE_FILE(), JSON.stringify({ headless, at: new Date().toISOString() })); } catch { /* ignore */ } };
function modeFromProcess() {
  try {
    const out = require('child_process').execSync(
      'powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name=\'chrome.exe\' OR Name=\'msedge.exe\'\\" | Where-Object { $_.CommandLine -match \'remote-debugging-port=' + PORT + '\' -and $_.CommandLine -notmatch \'--type=\' } | Select-Object -First 1 -ExpandProperty CommandLine"',
      { encoding: 'utf8', timeout: 15000, windowsHide: true });
    if (!out.trim()) return null;
    return /--headless/.test(out);
  } catch { return null; }
}
const isHeadless = async () => {
  if (!(await isRunning())) return false;
  try { return JSON.parse(fs.readFileSync(MODE_FILE(), 'utf8')).headless === true; } catch { /* no file yet */ }
  const m = modeFromProcess();
  if (m !== null) rememberMode(m);
  return m === true;
};
let launchedForLogin = false;

/** A normal (non-"HeadlessChrome") user-agent for the installed browser version. */
function normalUserAgent(exe) {
  let ver = '130.0.0.0';
  try {
    const v = fs.readdirSync(path.dirname(exe)).filter((d) => /^\d+\.\d+\.\d+\.\d+$/.test(d)).sort((a, b) => Number(b.split('.')[0]) - Number(a.split('.')[0]))[0];
    if (v) ver = `${v.split('.')[0]}.0.0.0`;
  } catch { /* keep default */ }
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${ver} Safari/537.36`;
}

async function waitClosed() {
  for (let i = 0; i < 30 && (await isRunning()); i++) await sleep(300);
  await sleep(500); // let Chrome release the profile lock
}

/**
 * Start the app's Chrome if it isn't running.
 * headless: true for background fetching (no window), false for signing in.
 */
async function ensureBrowser({ url = 'about:blank', headless = true } = {}) {
  if (await isRunning()) return false;
  const exe = findBrowser();
  if (!exe) {
    const e = new Error('Chrome or Edge was not found. Install Google Chrome, or set BROWSER_PATH in .env.');
    e.status = 'nobrowser';
    throw e;
  }
  fs.mkdirSync(PROFILE_DIR, { recursive: true });
  const args = [
    `--remote-debugging-port=${PORT}`,
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${PROFILE_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=ChromeWhatsNewUI',
    '--restore-last-session', // keeps session cookies, so sign-ins survive restarts
  ];
  if (headless) args.push('--headless=new', `--user-agent=${normalUserAgent(exe)}`, '--window-size=1366,900');
  args.push(url);
  spawn(exe, args, { detached: true, stdio: 'ignore' }).unref();
  rememberMode(Boolean(headless));
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if (await isRunning()) return true;
  }
  throw new Error('Started Chrome but could not connect to it (is another Chrome using port ' + PORT + '?)');
}

/** Minimal Chrome DevTools Protocol client over the browser-level WebSocket. */
async function connect() {
  const v = await version();
  if (!v) throw new Error('The app browser is not running');
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Could not connect to the app browser')), { once: true });
  });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message}`)); else resolve(msg.result);
    }
  });
  ws.addEventListener('close', () => { for (const p of pending.values()) p.reject(new Error('Browser connection closed')); pending.clear(); });
  const send = (method, params = {}, sessionId, timeout = 60000) => new Promise((resolve, reject) => {
    const id = ++seq;
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`Browser did not answer ${method} in time`)); }, timeout);
    pending.set(id, { resolve: (r) => { clearTimeout(t); resolve(r); }, reject: (e) => { clearTimeout(t); reject(e); } });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  return { send, close: () => { try { ws.close(); } catch { /* already closed */ } }, userAgent: v['User-Agent'] };
}

async function evaluate(cdp, sessionId, expression, timeout = 60000) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId, timeout);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'Script error in browser');
  return r.result.value;
}

const CHALLENGE_JS = `(() => /just a moment|security check|attention required|verify you are human/i.test(document.title) || !!document.querySelector('#challenge-form, #cf-challenge-running, iframe[src*="challenges.cloudflare.com"]'))()`;

/**
 * Find (or open in the background) a tab on `origin` that is past any bot check.
 * A tiny same-site page (/robots.txt) is used rather than the site's heavy home page: requests
 * made from it still carry the site's cookies / sign-in, and it loads instantly even in a
 * throttled background tab. Falls back to the home page if the small page is blocked.
 */
async function pageOn(cdp, origin) {
  const { targetInfos } = await cdp.send('Target.getTargets');
  const existing = targetInfos.find((t) => t.type === 'page' && t.url.startsWith(origin));
  for (const pathName of existing ? [null] : ['/robots.txt', '/']) {
    let target = existing;
    let created = false;
    if (!target) {
      const { targetId } = await cdp.send('Target.createTarget', { url: origin + pathName, background: true });
      target = { targetId };
      created = true;
    }
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    let challenged = false;
    for (let i = 0; i < 50; i++) { // up to ~25s for page load + automatic browser checks
      try {
        const st = await evaluate(cdp, sessionId, `({ ready: document.readyState, href: location.href, ch: ${CHALLENGE_JS} })`, 5000);
        challenged = st.ch;
        if (st.ready !== 'loading' && !st.ch && st.href.startsWith(origin)) return { sessionId, targetId: target.targetId, created };
      } catch { /* page navigating */ }
      await sleep(500);
    }
    await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
    if (created) await cdp.send('Target.closeTarget', { targetId: target.targetId }).catch(() => {});
    if (challenged || pathName === '/') return failPage(origin, challenged);
  }
  return failPage(origin, false);
}

function failPage(origin, challenged) {
  const e = new Error(challenged
    ? `${new URL(origin).host} is showing a "verify you are human" check. Click Connect for this source and complete it once in the Chrome window.`
    : `Could not open ${new URL(origin).host} in the app browser`);
  e.status = challenged ? 403 : 'nopage';
  e.challenged = challenged;
  e.fatal = true;
  throw e;
}

/**
 * Run fetch(url, init) inside the app browser on a tab of `origin`, so the site's own
 * cookies / login / bot checks apply. Returns parsed JSON (json:true) or text.
 */
async function browserRequest(origin, url, opts = {}) {
  try {
    return await browserRequestOnce(origin, url, opts);
  } catch (e) {
    if (!/failed in browser/.test(e.message)) throw e;
    await sleep(2000); // transient (page still settling / network blip): one retry
    return browserRequestOnce(origin, url, opts);
  }
}

async function browserRequestOnce(origin, url, { method = 'GET', headers = {}, body, json = true, timeout = 45000 } = {}) {
  if (!(await isRunning())) {
    await ensureBrowser({ headless: true });
    launchedForFetch = true;
  }
  const cdp = await connect();
  try {
    const { sessionId, targetId, created } = await pageOn(cdp, origin);
    const init = { method, headers, credentials: 'include', ...(body !== undefined ? { body } : {}) };
    const r = await evaluate(cdp, sessionId, `(async () => {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), ${timeout});
      try { const res = await fetch(${JSON.stringify(url)}, { ...${JSON.stringify(init)}, signal: ctrl.signal });
        return { status: res.status, text: await res.text() };
      } catch (e) { return { status: 0, text: String(e && e.message || e) }; } finally { clearTimeout(t); }
    })()`, timeout + 5000);
    await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
    if (created) await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    const host = new URL(url).host;
    if (r.status === 0) throw new Error(`Request to ${host} failed in browser: ${r.text}`);
    if (r.status < 200 || r.status >= 300) {
      let detail = '';
      try { const j = JSON.parse(r.text); detail = j.errorMsg || j.message || j.error || ''; } catch { /* not JSON */ }
      const challenged = /just a moment|cf-chl/i.test(r.text);
      const e = new Error(`HTTP ${r.status} from ${host}${detail ? ` (${detail})` : challenged ? ' (browser check)' : ''}`);
      e.status = r.status;
      e.challenged = challenged;
      e.fatal = [401, 403, 405, 410].includes(r.status);
      throw e;
    }
    if (!json) return r.text;
    try { return JSON.parse(r.text); } catch {
      const e = new Error(`Expected JSON from ${host} but got "${r.text.slice(0, 60).replace(/\s+/g, ' ')}…"`);
      e.status = 'badjson';
      e.fatal = true;
      throw e;
    }
  } finally {
    cdp.close();
  }
}

/** Evaluate an async expression in a tab of `origin` (inside the signed-in app browser). */
async function evalOn(origin, expression, timeout = 30000) {
  if (!(await isRunning())) {
    await ensureBrowser({ headless: true });
    launchedForFetch = true;
  }
  const cdp = await connect();
  try {
    const { sessionId, targetId, created } = await pageOn(cdp, origin);
    try {
      return await evaluate(cdp, sessionId, expression, timeout);
    } finally {
      await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
      if (created) await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    }
  } finally {
    cdp.close();
  }
}

/**
 * Open a page in a background tab of the signed-in app browser, wait for it to settle, and return where
 * it ended up ({ url }). Used to tell whether an account is signed in: a members-only page sends
 * signed-out visitors to the site's log-in page.
 */
async function landingUrl(url, waitMs = 5000) {
  if (!(await isRunning())) {
    await ensureBrowser({ headless: true });
    launchedForFetch = true;
  }
  const cdp = await connect();
  let targetId = null;
  try {
    ({ targetId } = await cdp.send('Target.createTarget', { url, background: true }));
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await sleep(waitMs);
    const r = await evaluate(cdp, sessionId, '({ url: location.href, text: (document.body && document.body.innerText || "").slice(0, 8000) })', 10000);
    return { url: String(r?.url || ''), text: String(r?.text || '') };
  } finally {
    if (targetId) await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    cdp.close();
  }
}

/**
 * Like landingUrl, but scrolls the page a few times (lists that load more on scroll) and returns every
 * link on it: { url, text, links: [{ href, text }] }. Used to read a signed-in site's search results.
 */
async function pageLinks(url, { waitMs = 7000, scrolls = 3 } = {}) {
  if (!(await isRunning())) {
    await ensureBrowser({ headless: true });
    launchedForFetch = true;
  }
  const cdp = await connect();
  let targetId = null;
  try {
    ({ targetId } = await cdp.send('Target.createTarget', { url, background: true }));
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await sleep(waitMs);
    for (let i = 0; i < scrolls; i++) {
      await evaluate(cdp, sessionId, 'window.scrollTo(0, document.body.scrollHeight)', 5000).catch(() => {});
      await sleep(1500);
    }
    const r = await evaluate(cdp, sessionId, `({ url: location.href, text: (document.body && document.body.innerText || '').slice(0, 4000),
      links: [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: (a.innerText || '').trim().slice(0, 200) })) })`, 15000);
    return { url: String(r?.url || ''), text: String(r?.text || ''), links: Array.isArray(r?.links) ? r.links : [] };
  } finally {
    if (targetId) await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    cdp.close();
  }
}

/**
 * Open a sign-in page in a VISIBLE window of the app browser (the only time a window appears).
 * If a background (headless) fetch browser is running, it is restarted visibly on the same profile.
 */
async function openLogin(url) {
  if ((await isRunning()) && (await isHeadless())) {
    // Close the background tabs first: Chrome reopens the last session's tabs on start, and the
    // sign-in window should show only the sign-in page.
    try {
      const cdp = await connect();
      const { targetInfos } = await cdp.send('Target.getTargets');
      const pages = targetInfos.filter((t) => t.type === 'page');
      for (const t of pages.slice(1)) await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
      if (pages[0]) {
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: pages[0].targetId, flatten: true });
        await cdp.send('Page.navigate', { url: 'about:blank' }, sessionId).catch(() => {});
      }
      cdp.close();
      await sleep(800);
    } catch { /* closing anyway */ }
    await closeBrowser();
    await waitClosed();
  }
  const started = await ensureBrowser({ url, headless: false });
  launchedForFetch = false;
  launchedForLogin = true;
  if (started) return;
  const cdp = await connect();
  try {
    const { targetId } = await cdp.send('Target.createTarget', { url, background: false });
    await cdp.send('Target.activateTarget', { targetId }).catch(() => {});
  } finally { cdp.close(); }
}

/**
 * After a successful sign-in: close the visible window. The sign-in is saved in the app's
 * browser profile, so later fetches reuse it in the background without opening anything.
 */
async function finishLogin() {
  if (!launchedForLogin) return;
  launchedForLogin = false;
  await sleep(1500); // let the site finish writing its cookies
  await closeBrowser();
}

/** Remove the browser cookies for a site (signs the app browser out of it). */
async function clearSite(host) {
  if (!(await isRunning())) await ensureBrowser({ headless: true });
  const cdp = await connect();
  try {
    const { cookies } = await cdp.send('Storage.getCookies');
    const bare = host.replace(/^www\./, '');
    const mine = cookies.filter((c) => c.domain.replace(/^\./, '').endsWith(bare));
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', background: true });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    for (const c of mine) await cdp.send('Network.deleteCookies', { name: c.name, domain: c.domain, path: c.path }, sessionId);
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    return mine.length;
  } finally { cdp.close(); }
}

/** Close the browser if the app opened it just for a fetch. */
async function releaseAfterFetch() {
  // Live fetching (every minute) and the LinkedIn link-finder use the signed-in browser all the time:
  // keep it open. Closing it mid-request was what made LinkedIn look "disconnected".
  if ((process.env.LIVE_FETCH || 'on').toLowerCase() !== 'off') return;
  if (!launchedForFetch) return;
  launchedForFetch = false;
  try { const cdp = await connect(); await cdp.send('Browser.close').catch(() => {}); cdp.close(); } catch { /* already gone */ }
}

async function closeBrowser() {
  launchedForFetch = false;
  launchedForLogin = false;
  if (!(await isRunning())) return false;
  const cdp = await connect();
  await cdp.send('Browser.close').catch(() => {});
  cdp.close();
  return true;
}

/**
 * Open `pageUrl` in a background tab of the signed-in app browser, run `clickJs` there (e.g. press the
 * page's "Apply" button in the same tab), and return the URL the tab ends up on (the employer's page).
 * Nothing is submitted to the employer: we only read where the button leads.
 */
async function finalUrlAfter(pageUrl, clickJs, { timeout = 25000 } = {}) {
  if (!(await isRunning())) {
    await ensureBrowser({ headless: true });
    launchedForFetch = true;
  }
  const cdp = await connect();
  const { targetId } = await cdp.send('Target.createTarget', { url: pageUrl, background: true });
  try {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    for (let i = 0; i < 40; i++) { // page load
      await sleep(400);
      try { if ((await evaluate(cdp, sessionId, 'document.readyState', 4000)) !== 'loading') break; } catch { /* navigating */ }
    }
    const start = Date.now();
    await evaluate(cdp, sessionId, clickJs, 8000).catch(() => {}); // navigation may end the script early
    const startHost = new URL(pageUrl).host;
    let last = pageUrl;
    while (Date.now() - start < timeout) {
      await sleep(500);
      const { targetInfos } = await cdp.send('Target.getTargets');
      const t = targetInfos.find((x) => x.targetId === targetId);
      if (!t) break;
      last = t.url;
      // Left the job site (reached the employer), or was sent to the login page.
      if (last && !last.startsWith('about:') && (new URL(last).host !== startHost || /\/login\b/.test(last))) {
        await sleep(800);
        const again = (await cdp.send('Target.getTargets')).targetInfos.find((x) => x.targetId === targetId);
        return again?.url || last;
      }
    }
    return last;
  } finally {
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    cdp.close();
  }
}

module.exports = { findBrowser, isRunning, ensureBrowser, browserRequest, evalOn, landingUrl, pageLinks, finalUrlAfter, tidyTabs, openLogin, finishLogin, clearSite, releaseAfterFetch, closeBrowser, PROFILE_DIR };
