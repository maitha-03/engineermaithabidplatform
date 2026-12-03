'use strict';
// Identify each laptop by its network MAC address, so "Jobs Opened" follows the laptop, not the browser.
//
// Web pages can't read a MAC address, so the SERVER works it out:
//  - the laptop running the platform (opened via localhost): its own Wi-Fi/Ethernet adapter MAC;
//  - another laptop on the same network: the MAC behind its IP address in the ARP table.
// If no MAC can be found (e.g. a connection coming through a router/VPN from outside the local
// network), the device falls back to its IP address.
const os = require('os');
const { execFile } = require('child_process');
const store = require('./store');

const ZERO_MAC = /^(00[:-]){5}00$/;
const normMac = (m) => String(m || '').toLowerCase().replace(/-/g, ':');
const normIp = (ip) => String(ip || '').replace(/^::ffff:/, '');
/** The request comes from this same machine (localhost, or one of its own network addresses). */
function isThisMachine(ip) {
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  return Object.values(os.networkInterfaces()).some((addrs) => (addrs || []).some((a) => normIp(a.address) === ip));
}

/** This machine's main adapter MAC (skips virtual/VPN adapters with all-zero MACs). */
function localMac() {
  const cands = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.internal || a.family !== 'IPv4' || !a.mac || ZERO_MAC.test(a.mac)) continue;
      const lan = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      const virtual = /vEthernet|VirtualBox|VMware|Hyper-V|WSL|Docker|Loopback|Bluetooth/i.test(name);
      cands.push({ mac: normMac(a.mac), score: (lan ? 2 : 0) + (virtual ? -3 : 0) + (/wi-?fi|wlan|ethernet|en0|eth0/i.test(name) ? 1 : 0) });
    }
  }
  cands.sort((x, y) => y.score - x.score);
  return cands[0]?.mac || null;
}

// ARP table cache: ip -> mac (refreshed at most every 20s).
let arpCache = { at: 0, map: new Map() };
function readArp() {
  return new Promise((resolve) => {
    const [cmd, args] = process.platform === 'win32' ? ['arp', ['-a']] : process.platform === 'darwin' ? ['arp', ['-an']] : ['ip', ['neigh']];
    execFile(cmd, args, { timeout: 4000, windowsHide: true }, (err, stdout) => {
      const map = new Map();
      if (!err) {
        for (const line of String(stdout).split(/\r?\n/)) {
          const ip = (line.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/) || [])[1];
          const mac = (line.match(/\b([0-9a-f]{2}(?:[:-][0-9a-f]{2}){5})\b/i) || [])[1];
          if (ip && mac && !ZERO_MAC.test(mac) && !/^ff[:-]ff/i.test(mac)) map.set(ip, normMac(mac));
        }
      }
      resolve(map);
    });
  });
}
async function macForIp(ip) {
  if (Date.now() - arpCache.at > 20000 || !arpCache.map.has(ip)) arpCache = { at: Date.now(), map: await readArp() };
  return arpCache.map.get(ip) || null;
}

const devices = () => {
  if (!store.db.devices) store.db.devices = {};
  return store.db.devices;
};

// ---- which laptop is this request from? ----
// A tunnel / proxy (Cloudflare Tunnel, ngrok, a router port-forward…) delivers outside visitors to the
// server FROM THIS MACHINE, so their connection address says nothing about who they are, and no MAC
// address is visible over the internet. Those visitors are identified by a private per-browser ID cookie.
const PROXY_HEADERS = ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'x-real-ip', 'forwarded', 'x-forwarded-host', 'ngrok-trace-id', 'true-client-ip'];
const viaProxy = (req) => PROXY_HEADERS.some((h) => req.headers[h]);
const COOKIE = 'jbp_device';
const readCookie = (req) => (String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{16,64})`)) || [])[1] || null;

/** Express middleware: give every browser a private, long-lived ID cookie (before any page/API request). */
function deviceCookie(req, res, next) {
  let id = readCookie(req);
  if (!id) {
    id = require('crypto').randomBytes(18).toString('base64url');
    res.cookie(COOKIE, id, { httpOnly: true, sameSite: 'lax', maxAge: 2 * 365 * 864e5, path: '/', secure: viaProxy(req) && req.headers['x-forwarded-proto'] !== 'http' });
  }
  req.browserId = id;
  next();
}

/**
 * Find (or create) the device record for this request:
 *  - this laptop itself, or another laptop on the same local network connecting DIRECTLY:
 *    its network MAC address (all browsers on that laptop share one list);
 *  - anyone coming through a tunnel / the internet: their own browser ID (private to them).
 */
async function deviceFor(req) {
  const conn = normIp(req.socket?.remoteAddress || req.ip);
  const remote = viaProxy(req);
  const ip = remote ? normIp(String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '').split(',')[0].trim()) || conn : conn;
  let mac = null;
  if (!remote) mac = isThisMachine(conn) ? localMac() : await macForIp(conn);
  const browser = req.browserId || readCookie(req);
  // A browser already linked to a laptop (see linkBrowser) uses that laptop's list.
  const linked = browser && store.db.browserLinks && store.db.browserLinks[browser];
  const id = mac ? `mac:${mac}` : (linked && devices()[linked] ? linked : `web:${browser || `ip-${ip}`}`);
  const all = devices();
  const now = new Date().toISOString();
  if (!all[id]) {
    all[id] = { id, mac, ip, via: remote ? 'tunnel' : 'direct', firstSeen: now, lastSeen: now, opened: {}, hidden: {} };
    store.save();
  } else {
    const d = all[id];
    if (d.ip !== ip || Date.now() - Date.parse(d.lastSeen) > 60000) { d.ip = ip; d.lastSeen = now; store.save(); }
  }
  return all[id];
}

/**
 * Ids of jobs to leave off this laptop's board: only ones you removed with × in Jobs Opened (last 7 days).
 * Opened jobs STAY on the board, shown with an amber "✓ Applied · countdown" button.
 */
function excludedIds(device) {
  const cutoff = Date.now() - 7 * 864e5;
  let changed = false;
  for (const [id, at] of Object.entries(device.hidden)) if (Date.parse(at) < cutoff) { delete device.hidden[id]; changed = true; }
  if (changed) store.save();
  return Object.keys(device.hidden);
}

// ---- company reminder: after opening a job at a company, its other jobs show a 14-day countdown ----
const COOLDOWN_DAYS = 14;
/** "Instacart, Inc." / "instacart" / "Instacart (Maplebear)" -> "instacart" */
const companyKey = (name) => String(name || '').toLowerCase()
  .replace(/\(.*?\)/g, ' ')
  .replace(/\b(inc|llc|ltd|limited|corp|corporation|co|company|plc|gmbh|group|holdings|technologies|technology|labs)\b\.?/g, ' ')
  .replace(/[^a-z0-9]+/g, ''); // spaces ignored too: "Scale AI" = "ScaleAI"

// Job boards that list jobs on behalf of many different employers: no company reminder for these.
const NOT_AN_EMPLOYER = new Set(['dice', 'lensa', 'jooble', 'ziprecruiter', 'indeed', 'jobgether', 'talentify', 'myjobhelper', 'unknown']);

/** Remember that this laptop opened a job at `company` (keeps the latest time). */
function rememberCompany(device, company, at = new Date().toISOString()) {
  const key = companyKey(company);
  if (!key || NOT_AN_EMPLOYER.has(key)) return;
  if (!device.companies) device.companies = {};
  const prev = device.companies[key];
  if (!prev || Date.parse(at) > Date.parse(prev.lastOpenedAt)) device.companies[key] = { name: company, lastOpenedAt: at, count: (prev?.count || 0) + 1 };
  else prev.count = (prev.count || 0) + 1;
}

/** Companies still inside their 14-day window for this laptop: { key: { name, lastOpenedAt, until } } */
function activeCompanies(device) {
  const out = {};
  const now = Date.now();
  // Older devices: rebuild from the opened list once.
  if (!device.companies) { device.companies = {}; for (const o of Object.values(device.opened || {})) rememberCompany(device, o.company, o.openedAt); }
  for (const [key, c] of Object.entries(device.companies)) {
    const until = Date.parse(c.lastOpenedAt) + COOLDOWN_DAYS * 864e5;
    if (until > now) out[key] = { name: c.name, lastOpenedAt: c.lastOpenedAt, until: new Date(until).toISOString() };
    else if (now - until > 30 * 864e5) delete device.companies[key]; // long expired: forget
  }
  return out;
}

const view = (d) => ({
  companies: activeCompanies(d),
  cooldownDays: COOLDOWN_DAYS,
  id: d.id,
  mac: d.mac ? d.mac.toUpperCase() : null,
  ip: d.ip,
  identifiedBy: d.mac ? 'mac' : 'browser',
  via: d.via || 'direct',
  opened: Object.values(d.opened).sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt)),
});

/**
 * Same laptop, different browser (online link, where no MAC is visible).
 * Each browser sends a hardware profile of its laptop (screen, CPU cores, graphics chip, time zone,
 * installed fonts…; things that are the same in Chrome, Edge or Firefox on one laptop). A new
 * browser is linked to an existing laptop when exactly ONE laptop has that profile on the same
 * internet connection. If two laptops look identical, nothing is linked (lists are never mixed).
 */
async function linkBrowser(req, profile) {
  const browser = req.browserId || readCookie(req);
  const fp = typeof profile?.fp === 'string' && /^[a-f0-9]{16,64}$/.test(profile.fp) ? profile.fp : null;
  const device = await deviceFor(req);
  if (!browser || !fp || device.mac) return device; // MAC-identified laptops don't need this
  const all = devices();
  if (!store.db.browserLinks) store.db.browserLinks = {};
  const ip = device.ip;
  // Remember this laptop's profile + connection on its record.
  device.fp = fp;
  device.ips = [...new Set([...(device.ips || []), ip])].slice(-5);
  if (store.db.browserLinks[browser]) { store.save(); return device; }
  const matches = Object.values(all).filter((d) => d !== device && !d.mac && d.fp === fp && (d.ips || [d.ip]).includes(ip));
  if (matches.length === 1) {
    const target = matches[0];
    store.db.browserLinks[browser] = target.id;
    // Anything this browser did before being linked moves over to the laptop's list.
    for (const [k, v] of Object.entries(device.opened || {})) if (!target.opened[k]) target.opened[k] = v;
    for (const [k, v] of Object.entries(device.hidden || {})) if (!target.hidden[k]) target.hidden[k] = v;
    for (const v of Object.values(device.companies || {})) rememberCompany(target, v.name, v.lastOpenedAt);
    if (device.id.startsWith('web:')) delete all[device.id];
    store.save();
    return target;
  }
  // First browser seen on this laptop (or ambiguous): it becomes the laptop's record.
  store.db.browserLinks[browser] = device.id;
  store.save();
  return device;
}

module.exports = { deviceFor, linkBrowser, deviceCookie, excludedIds, view, localMac, rememberCompany, companyKey, COOLDOWN_DAYS };
