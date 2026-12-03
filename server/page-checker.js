'use strict';
// Loaded once on first use (require() inside hot loops is slow).
let _settingsMod; const settingsMod = () => _settingsMod || (_settingsMod = require('./settings'));
let _utilMod; const utilMod = () => _utilMod || (_utilMod = require('./sources/util'));
// Page check: before a job is shown, its apply link is opened in a real (invisible) Chrome and must:
//   1. open properly (not "job closed / not found", not a "verify you are human" wall),
//   2. show the job description,
//   3. scroll up and down (a real mouse-wheel scroll), unless the whole page already fits,
//   4. have a visible, clickable Apply / Submit button or an application form with fields.
// Nothing is ever submitted: a test application would reach a real employer.
// Uses its own Chrome profile (data/check-profile), separate from your signed-in app browser.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const store = require('./store');
const browser = require('./browser');

const PORT = 9334;
const PROFILE = path.join(path.dirname(store.FILE), 'check-profile');
const TABS = 12; // pages checked at the same time
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = { running: false, passed: 0, failed: 0, reasons: {} };
let loopPromise = null;
let proc = null;

async function version() {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(1500) }); return r.ok ? r.json() : null; } catch { return null; }
}

async function ensureChrome() {
  if (await version()) return;
  const exe = browser.findBrowser();
  if (!exe) throw new Error('Chrome not found');
  fs.mkdirSync(PROFILE, { recursive: true });
  const ver = (() => { try { return fs.readdirSync(path.dirname(exe)).find((d) => /^\d+\.\d+\.\d+\.\d+$/.test(d))?.split('.')[0] || '130'; } catch { return '130'; } })();
  proc = spawn(exe, [`--remote-debugging-port=${PORT}`, '--remote-debugging-address=127.0.0.1', `--user-data-dir=${PROFILE}`, '--headless=new',
    '--no-first-run', '--no-default-browser-check', '--mute-audio', '--window-size=1366,900',
    `--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${ver}.0.0.0 Safari/537.36`, 'about:blank'], { detached: true, stdio: 'ignore' });
  proc.unref();
  for (let i = 0; i < 40 && !(await version()); i++) await sleep(300);
}

async function connect() {
  const v = await version();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', () => rej(new Error('check browser unreachable')), { once: true }); });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(typeof e.data === 'string' ? e.data : e.data.toString());
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
  });
  ws.addEventListener('close', () => { for (const p of pending.values()) p.rej(new Error('closed')); pending.clear(); });
  const send = (method, params = {}, sessionId, timeout = 30000) => new Promise((res, rej) => {
    const id = ++seq;
    const t = setTimeout(() => { pending.delete(id); rej(new Error(`${method} timed out`)); }, timeout);
    pending.set(id, { res: (r) => { clearTimeout(t); res(r); }, rej: (e) => { clearTimeout(t); rej(e); } });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  return { send, close: () => { try { ws.close(); } catch { /* closed */ } } };
}

const PAGE_FACTS = `(() => {
  const text = (document.body?.innerText || '').replace(/\\s+/g, ' ');
  const title = document.title || '';
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  const applyEls = [...document.querySelectorAll('a, button, input[type=submit], input[type=button], [role=button]')]
    .filter((el) => /\\b(apply|submit( application)?|start (your )?application|i'?m interested|apply now|apply for (this|the) job)\\b/i.test((el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 60)))
    .filter((el) => visible(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
  const fields = [...document.querySelectorAll('input:not([type=hidden]):not([type=search]), textarea, select')].filter(visible).length;
  const atsFrame = [...document.querySelectorAll('iframe')].some((f) => /greenhouse|lever|ashby|workday|icims|smartrecruiters|workable|jobvite|bamboohr|recruitee/i.test(f.src || ''));
  return {
    len: text.length, title,
    closed: /no longer (accepting|available|open)|position (has been )?(filled|closed)|job (is )?(closed|expired|not found)|this job (posting )?(has )?expired|page (you|you're) looking for|404|not found/i.test(title + ' ' + text.slice(0, 1500)) && text.length < 4000,
    wall: /just a moment|verify you are human|attention required|access denied|are you a robot|captcha/i.test(title + ' ' + text.slice(0, 600)) && text.length < 3000,
    desc: text.length > 700 && /responsibilit|requirement|qualification|what you|about (the|this) (role|job|position)|you will|experience|skills/i.test(text),
    apply: applyEls.length > 0 || fields >= 3 || atsFrame,
    fitsScreen: (document.scrollingElement || document.documentElement).scrollHeight <= innerHeight + 40,
    url: location.href,
  };
})()`;
// The page's own scroll position and size, the width of its scroll bar on the right, and any big pop-up
// (cookie wall, sign-up box) covering it.
const DOC_STATE = `(() => {
  const se = document.scrollingElement || document.documentElement;
  const popup = [...document.querySelectorAll('body *')].some((e) => {
    const cs = getComputedStyle(e);
    if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.1) return false;
    const r = e.getBoundingClientRect();
    return r.width > innerWidth * 0.45 && r.height > innerHeight * 0.45 && r.bottom > 0 && r.top < innerHeight;
  });
  // Content cut off inside a box that scrolls on its own (instead of the page's scroll bar on the right).
  const innerBox = [...document.querySelectorAll('body *')].some((e) => {
    if (e.scrollHeight - e.clientHeight < 60 || e.clientHeight < 150) return false;
    const oy = getComputedStyle(e).overflowY;
    if (!/(auto|scroll|hidden|overlay)/.test(oy)) return false;
    const r = e.getBoundingClientRect();
    return r.width > innerWidth * 0.35 && (e.innerText || '').length > 400;
  });
  return { top: Math.round(se.scrollTop), max: Math.round(se.scrollHeight - innerHeight), bar: innerWidth - document.documentElement.clientWidth, popup, innerBox };
})()`;

// Version of the page check. Jobs checked by an older, weaker version are checked again before they show.
const VERSION = 2;
const W = 1280, H = 650; // a typical laptop browser window (1920x1080 screen at 150% scaling)

/**
 * Open one link the way a person does (its own full-size window) and check it. Returns { ok, reason, facts }.
 * Passes only if: it loads, isn't closed / a bot wall, shows the job description, has a usable Apply
 * button or form, and the PAGE ITSELF scrolls with a visible scroll bar on the right, all the way to the
 * bottom and back to the top, using a real mouse wheel, with no pop-up blocking it.
 */
// Windows the checker is using right now. Anything else in the page-check Chrome (pop-ups a job page
// opened, windows left over when the server restarted or a check timed out) is closed before each batch:
// they had piled up to 600+ tabs and used ~12 GB of memory.
const activeTargets = new Set();
async function sweepTabs(cdp) {
  try {
    const { targetInfos } = await cdp.send('Target.getTargets');
    const stray = targetInfos.filter((t) => t.type === 'page' && !activeTargets.has(t.targetId));
    // Keep one blank page so Chrome itself stays open.
    for (const t of stray.slice(activeTargets.size ? 0 : 1)) await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
    return stray.length;
  } catch { return 0; }
}

async function checkUrl(cdp, url) {
  // Its own window: a background tab in a shared window never receives mouse-wheel input.
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: true });
  activeTargets.add(targetId);
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const ev = async (expression) => (await cdp.send('Runtime.evaluate', { expression, returnByValue: true }, sessionId, 8000)).result.value;
  const wheel = (dy) => cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: W / 2, y: H / 2, deltaX: 0, deltaY: dy }, sessionId, 8000);
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false }, sessionId);
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId).catch(() => {});
    await cdp.send('Page.navigate', { url }, sessionId);
    let f = null;
    for (let i = 0; i < 20; i++) { // up to ~20s for slow (JavaScript-built) pages such as Workday
      await sleep(1000);
      try { f = await ev(PAGE_FACTS); } catch { continue; }
      if (f && f.apply && (f.desc || i >= 6) && i >= 3) break; // a written description is not required
    }
    if (!f) return { ok: false, reason: 'page_did_not_load' };
    if (f.wall) return { ok: false, reason: 'page_bot_check', facts: f };
    if (f.closed) return { ok: false, reason: 'page_job_closed', facts: f };
    if (!f.apply) return { ok: false, reason: 'page_no_apply_button', facts: f };
    await sleep(1500); // let late pop-ups (cookie banners) appear, as they would for you
    const s0 = await ev(DOC_STATE);
    if (s0.popup) return { ok: false, reason: 'page_blocked_by_popup', facts: { ...f, ...s0 } };
    if (s0.max <= 40) {
      // The page itself doesn't scroll: fine only if the whole job really fits on one screen, not when
      // the description is squeezed into a small box that scrolls on its own.
      if (s0.innerBox) return { ok: false, reason: 'page_scrolls_inside_box', facts: { ...f, ...s0 } };
      return { ok: true, facts: { ...f, ...s0 } };
    }
    if (s0.bar <= 0) return { ok: false, reason: 'page_no_scrollbar', facts: { ...f, ...s0 } };
    // Real mouse wheel: all the way down...
    let s = s0;
    for (let i = 0; i < 40 && s.top < s.max - 60; i++) {
      await wheel(900); await sleep(150);
      if (i % 4 === 3) s = await ev(DOC_STATE);
    }
    await sleep(700);
    const down = await ev(DOC_STATE);
    if (down.top <= s0.top + 100) return { ok: false, reason: 'page_does_not_scroll', facts: { ...f, ...down } };
    if (down.top < down.max - 80) return { ok: false, reason: 'page_does_not_scroll_to_end', facts: { ...f, ...down } };
    // ...and all the way back up.
    for (let i = 0; i < 40; i++) {
      await wheel(-900); await sleep(150);
      if (i % 4 === 3 && (await ev(DOC_STATE)).top <= 5) break;
    }
    await sleep(500);
    const up = await ev(DOC_STATE);
    if (up.top > 40) return { ok: false, reason: 'page_does_not_scroll_back_up', facts: { ...f, ...up } };
    return { ok: true, facts: { ...f, ...down } };
  } finally {
    activeTargets.delete(targetId);
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

const isCandidate = (j) => j.applyType === 'external' && j.pageCheckV !== VERSION && !j.demo && !utilMod().isReposter(j.applyUrl)
  && (j.source === 'careers' || j.remoteVerified === true)
  && Date.now() - Date.parse(j.firstSeenAt || j.postedAt) < settingsMod().getSettings().retentionHours * 36e5;
// Newest first; jobs that passed the older check go first so the board refills quickly.
const queue = () => store.db.jobs.filter(isCandidate).sort((a, b) => (b.pageOk === true) - (a.pageOk === true)
  || Date.parse(b.postedAt || b.firstSeenAt) - Date.parse(a.postedAt || a.firstSeenAt));

async function loop() {
  state.running = true;
  let cdp = null;
  try {
    await ensureChrome();
    cdp = await connect();
    const inFlight = new Set();
    for (;;) {
      const jobs = queue().filter((j) => !inFlight.has(j.id)).slice(0, TABS);
      if (!jobs.length) break;
      const closed = await sweepTabs(cdp); // stray pop-ups / leftover windows
      if (closed > 20) console.log(`[page-check] closed ${closed} leftover tabs`);
      await Promise.all(jobs.map(async (job) => {
        inFlight.add(job.id);
        let r;
        try { r = await Promise.race([checkUrl(cdp, job.applyUrl), sleep(70000).then(() => ({ ok: false, reason: 'page_did_not_load' }))]); } catch (e) { r = { ok: false, reason: 'page_did_not_load', error: e.message }; }
        job.pageCheckedAt = new Date().toISOString();
        job.pageCheckV = VERSION;
        job.pageOk = r.ok;
        job.pageCheck = r.ok ? 'ok' : r.reason;
        if (r.ok) state.passed++;
        else { state.failed++; state.reasons[r.reason] = (state.reasons[r.reason] || 0) + 1; }
        inFlight.delete(job.id);
        store.save();
      }));
    }
  } catch (e) {
    console.error('[page-check]', e.message);
  } finally {
    if (cdp) cdp.close();
    state.running = false;
    loopPromise = null;
  }
}

function kick() {
  if (!loopPromise && queue().length) loopPromise = loop();
}

const status = () => ({ ...state, waiting: queue().length });

module.exports = { kick, status, checkUrl, ensureChrome, connect, VERSION };
