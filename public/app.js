'use strict';
(() => {
  // ================= helpers =================
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);

  // ================= platform name + theme (set by the admin in Settings) =================
  const BRAND_DEFAULT = { name: 'ENGINEER MAITHA JOB BID PLATFORM', mode: 'light', primary: '#0f766e' };
  let brand = (() => { try { return { ...BRAND_DEFAULT, ...JSON.parse(localStorage.getItem('jbp.brand') || '{}') }; } catch { return { ...BRAND_DEFAULT }; } })();
  const platformName = () => brand.name || BRAND_DEFAULT.name;
  let shownBrand = brand; // what is on screen now (a Settings preview, or the saved theme)
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const rgbHex = (r) => `#${r.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  const mix = (a, b, t) => rgbHex(hexRgb(a).map((v, i) => v + (hexRgb(b)[i] - v) * t)); // t=0 -> a, t=1 -> b
  /** Colour the whole platform: light / dark mode and the main colour (shades worked out from it). */
  function applyBranding(b = brand) {
    shownBrand = b;
    const root = document.documentElement;
    const dark = b.mode === 'dark';
    const p = /^#[0-9a-f]{6}$/i.test(b.primary || '') ? b.primary : BRAND_DEFAULT.primary;
    root.dataset.theme = dark ? 'dark' : 'light';
    const base = dark ? '#0f1729' : '#ffffff';
    root.style.setProperty('--primary', dark ? mix(p, '#ffffff', 0.15) : p);
    root.style.setProperty('--primary-600', dark ? mix(p, '#ffffff', 0.3) : mix(p, '#ffffff', 0.15));
    root.style.setProperty('--primary-50', mix(p, base, dark ? 0.82 : 0.93));
    root.style.setProperty('--primary-100', mix(p, base, dark ? 0.7 : 0.8));
    const hex = (v) => /^#[0-9a-f]{6}$/i.test(v || '');
    const setOr = (prop, v) => (v ? root.style.setProperty(prop, v) : root.style.removeProperty(prop)); // unset = theme default
    // Each part can have its own colour (Settings > Appearance); unset parts follow the main colour / mode.
    const side = hex(b.sidebar) ? b.sidebar : null;
    root.style.setProperty('--side-bg', side || (dark ? '#070d18' : mix(p, '#0b1726', 0.88)));
    root.style.setProperty('--side-hover', side ? mix(side, '#ffffff', 0.08) : (dark ? '#111c2e' : mix(p, '#13243a', 0.82)));
    setOr('--accent', hex(b.accent) ? b.accent : null);
    setOr('--accent-600', hex(b.accent) ? mix(b.accent, '#000000', 0.15) : null);
    setOr('--applied', hex(b.applied) ? b.applied : null);
    setOr('--applied-600', hex(b.applied) ? mix(b.applied, '#000000', 0.15) : null);
    setOr('--bg', hex(b.page) ? b.page : null);
    setOr('--surface', hex(b.card) ? b.card : null);
    setOr('--surface-2', hex(b.card) ? mix(b.card, dark ? '#ffffff' : '#000000', 0.03) : null);
    setOr('--text', hex(b.text) ? b.text : null);
    setOr('--text-2', hex(b.text) ? mix(b.text, hex(b.card) ? b.card : base, 0.2) : null);
    setOr('--muted', hex(b.text) ? mix(b.text, hex(b.card) ? b.card : base, 0.45) : null);
    setOr('--radius', Number.isFinite(b.radius) ? `${b.radius}px` : null);
    // Font (loaded from Google Fonts when needed) and text size.
    const font = b.font || 'Inter';
    if (!['Inter', 'Segoe UI', 'Georgia'].includes(font) && !document.querySelector(`link[data-font="${font}"]`)) {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.dataset.font = font;
      l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;500;600;700&display=swap`;
      document.head.appendChild(l);
    }
    root.style.setProperty('--font', `'${font}', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`);
    window.dispatchEvent(new Event('resize')); // re-size the page for the text size
    // Name: sidebar, browser tab; picture (or initials) in the logo and the tab icon.
    const name = b.name || BRAND_DEFAULT.name;
    const m = name.match(/^(.*?)\s*(JOB BID PLATFORM)$/i);
    const t = document.querySelector('.brand-text');
    if (t) t.innerHTML = m && m[1] ? `<strong>${esc(m[1])}</strong><strong class="brand-sub">${esc(m[2])}</strong>` : `<strong>${esc(name)}</strong>`;
    const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'JB';
    const logoOk = /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/.test(b.logo || '');
    const mk = document.querySelector('.brand-mark');
    if (mk) {
      mk.classList.toggle('has-img', logoOk);
      if (logoOk) mk.innerHTML = `<img src="${b.logo}" alt="">`; else mk.textContent = initials;
    }
    const fav = document.querySelector('link[rel="icon"]');
    if (fav) fav.href = logoOk ? b.logo : `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='${p}'/><text x='16' y='21' font-family='Arial' font-weight='700' font-size='13' fill='white' text-anchor='middle'>${initials.replace(/[<&'"]/g, '')}</text></svg>`)}`;
    const cur = document.title.split(' | ')[0];
    if (document.title.includes(' | ')) document.title = `${cur} | ${name}`;
  }
  applyBranding(); // last known theme right away (no flash), then the latest from the server
  fetch('/api/branding').then((r) => r.json()).then((b) => {
    brand = { ...BRAND_DEFAULT, ...b };
    try { localStorage.setItem('jbp.brand', JSON.stringify(brand)); } catch { /* private mode */ }
    applyBranding();
    const c = document.querySelector('#crumbs span');
    if (c) c.textContent = platformName();
  }).catch(() => {});

  const P = {
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
    briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    dollar: '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 0 20 15.3 15.3 0 0 1 0-20"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    dots: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  };
  const ic = (n, s = 16, cls = '') => `<svg class="ic ${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;
  const GOOGLE = '<svg class="g-ic" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
  const hydrateIcons = (root = document) => $$('i[data-ic]', root).forEach((el) => { el.outerHTML = ic(el.dataset.ic, 18); });

  const LS = {
    get(k, d) { try { const v = localStorage.getItem('jbp.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('jbp.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  };

  const adminToken = {
    get() { try { return sessionStorage.getItem('jbp.admin') || ''; } catch { return ''; } },
    set(t) { try { if (t) sessionStorage.setItem('jbp.admin', t); else sessionStorage.removeItem('jbp.admin'); } catch { /* unavailable */ } },
  };
  async function api(path, opts = {}) {
    const init = { method: opts.method || 'GET', headers: {} };
    if (adminToken.get()) init.headers['x-admin-token'] = adminToken.get();
    if (opts.body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    const res = await fetch('/api' + path, init);
    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
    return data;
  }

  const SRC = {
    careers: { name: 'Company boards', short: 'CB', color: '#15803d' },
    linkedin: { name: 'LinkedIn', short: 'in', color: '#0a66c2' },
    jobright: { name: 'Jobright', short: 'JR', color: '#6d28d9' },
    jobspresso: { name: 'Jobspresso', short: 'JP', color: '#92400e' },
    jobicy: { name: 'Jobicy', short: 'JC', color: '#7c3aed' },
    jobharbor: { name: 'Job Harbor', short: 'JH', color: '#0e7490' },
    remoteyeah: { name: 'RemoteYeah', short: 'RY', color: '#16a34a' },
    workable: { name: 'Workable', short: 'WK', color: '#0f766e' },
    himalayas: { name: 'Himalayas', short: 'HI', color: '#ea580c' },
    remoteok: { name: 'RemoteOK', short: 'RO', color: '#ff4742' },
    weworkremotely: { name: 'We Work Remotely', short: 'WW', color: '#1f2937' },
    remotive: { name: 'Remotive', short: 'RV', color: '#0ea5e9' },
    workingnomads: { name: 'Working Nomads', short: 'WN', color: '#0d9488' },
    ycombinator: { name: 'Y Combinator', short: 'YC', color: '#f26522' },
    simplify: { name: 'Simplify', short: 'SI', color: '#2563eb' },
    manual: { name: 'Added by hand', short: 'AD', color: '#be185d' },
  };
  const srcMeta = (id) => SRC[id] || { name: id, short: String(id).slice(0, 2).toUpperCase(), color: '#475569' };
  const srcBadge = (id, lg) => { const s = srcMeta(id); return `<span class="src ${lg ? 'lg' : ''}" style="background:${s.color}" title="Found on ${esc(s.name)}">${esc(lg ? s.name : s.short)}</span>`; };

  // Where the apply link goes (applicant tracking system or company site).
  const ATS = [
    [/greenhouse\.io$/, 'Greenhouse'], [/lever\.co$/, 'Lever'], [/ashbyhq\.com$/, 'Ashby'], [/myworkdayjobs\.com$|workday\.com$/, 'Workday'],
    [/icims\.com$/, 'iCIMS'], [/smartrecruiters\.com$/, 'SmartRecruiters'], [/workable\.com$/, 'Workable'], [/jobdiva\.com$/, 'JobDiva'],
    [/adp\.com$/, 'ADP'], [/oraclecloud\.com$/, 'Oracle'], [/ultipro\.com$/, 'UKG'], [/paylocity\.com$/, 'Paylocity'], [/breezy\.hr$/, 'Breezy'],
    [/bamboohr\.com$/, 'BambooHR'], [/rippling\.com$/, 'Rippling'], [/dayforcehcm\.com$/, 'Dayforce'], [/jobvite\.com$/, 'Jobvite'],
    [/taleo\.net$/, 'Taleo'], [/sapsf\.com$|successfactors\.com$/, 'SuccessFactors'], [/careerplug\.com$/, 'CareerPlug'], [/pinpointhq\.com$/, 'Pinpoint'],
    [/gem\.com$/, 'Gem'], [/applytojob\.com$/, 'JazzHR'], [/recruitee\.com$/, 'Recruitee'], [/saashr\.com$/, 'UKG Ready'], [/avature\.net$/, 'Avature'],
    [/ceipal\.com$/, 'Ceipal'], [/paycor\.com$/, 'Paycor'], [/teamtailor\.com$/, 'Teamtailor'], [/personio\.\w+$/, 'Personio'],
  ];
  function hostLabel(u) {
    try {
      const h = new URL(u).hostname.replace(/^www\d?\./, '');
      const hit = ATS.find(([re]) => re.test(h));
      return hit ? hit[1] : h;
    } catch { return 'Company site'; }
  }
  const COUNTRY = { US: 'United States', CA: 'Canada' };

  const STATUS = { saved: 'Saved', applied: 'Applied', interviewing: 'Interviewing', offer: 'Offer', rejected: 'Rejected', dismissed: 'Dismissed' };
  const APPLIED = ['applied', 'interviewing', 'offer', 'rejected'];
  const statusPill = (s) => (s ? `<span class="status-pill st-${s}">${APPLIED.includes(s) ? ic('check', 13) : ''}${STATUS[s]}</span>` : '');
  const statusSelect = (cur, jobId) => `<select class="select sm" ${jobId ? `data-job="${esc(jobId)}"` : 'data-status-select'}>${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${l}</option>`).join('')}<option value="none">Clear status</option></select>`;

  function colorFor(s) {
    let h = 0;
    for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const hues = [172, 199, 221, 262, 292, 24, 142, 340, 38, 190];
    return `hsl(${hues[h % hues.length]} 52% 38%)`;
  }
  const initials = (s) => String(s || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  const logo = (j, lg) => `<div class="logo ${lg ? 'lg' : ''}" style="background:${colorFor(j.company)}">${esc(initials(j.company))}${safeUrl(j.companyLogo) ? `<img src="${esc(j.companyLogo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div>`;
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('.logo')) e.target.remove(); }, true);

  function timeAgo(iso) {
    const t = Date.parse(iso);
    if (!t) return 'unknown';
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) { const h = Math.floor(s / 3600); return `${h} hour${h > 1 ? 's' : ''} ago`; }
    const d = Math.floor(s / 86400);
    return `${d} day${d > 1 ? 's' : ''} ago`;
  }
  // All times are shown in US Eastern Time (EST/EDT).
  let TZ = 'America/New_York'; // follows Settings > Schedule > Time zone
  fetch('/api/settings').then((r) => r.json()).then((s) => { if (s.timezone) TZ = s.timezone; }).catch(() => {});
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ });
  // "EST" in winter, "EDT" in summer: always the real US Eastern time, whatever the laptop's own time zone.
  const fmtTime = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ, timeZoneName: 'short' });
  const fmtDateTime = (iso) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ, timeZoneName: 'short' });
  const fmtClock = (d) => d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ, timeZoneName: 'short' });

  function salaryText(j) {
    const vals = [...new Set([j.salaryMin, j.salaryMax].filter(Boolean))];
    if (!vals.length) return '';
    const sym = { USD: '$', CAD: 'C$', GBP: '£', EUR: '€' }[j.salaryCurrency] ?? '';
    const hr = j.salaryPeriod === 'hour';
    const f = (n) => (hr || n < 1000 ? `${sym}${Math.round(n)}` : `${sym}${Math.round(n / 1000)}k`);
    return vals.map(f).join(' – ') + (hr ? ' / hr' : ' / yr');
  }

  function toast(msg, { type, action, onAction, timeout = 4500 } = {}) {
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' err' : '');
    el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
    if (action) el.querySelector('button').onclick = () => { el.remove(); onAction?.(); };
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), timeout);
  }
  const fail = (e) => toast(e?.message || String(e), { type: 'error', timeout: 7000 });

  // ================= popover =================
  const pop = $('#popover');
  let popAnchor = null;
  function openPopover(anchor, html, bind) {
    if (popAnchor === anchor && !pop.hidden) { closePopover(); return; }
    pop.innerHTML = html;
    pop.hidden = false;
    popAnchor = anchor;
    // The page is drawn zoomed (see --ui-zoom): convert screen positions to page units.
    const z = parseFloat(getComputedStyle(document.body).zoom) || 1;
    const b = anchor.getBoundingClientRect();
    const r = { left: b.left / z, top: b.top / z, bottom: b.bottom / z };
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const left = Math.max(12, Math.min(r.left, vw - pop.offsetWidth - 12));
    let top = r.bottom + 6;
    if (top + pop.offsetHeight > vh - 12) top = Math.max(12, r.top - pop.offsetHeight - 6);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    bind?.(pop);
  }
  function closePopover() { pop.hidden = true; pop.innerHTML = ''; popAnchor = null; }
  document.addEventListener('mousedown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !popAnchor?.contains(e.target)) closePopover(); });
  window.addEventListener('resize', closePopover);
  window.addEventListener('scroll', (e) => { if (!pop.hidden && !pop.contains(e.target)) closePopover(); }, true);

  // ================= state & shell =================
  const DEFAULT_FILTERS = { q: '', hours: 'today', sources: [], countries: [], types: [], salaryMin: 0, company: '', status: 'active', focus: '', fresh: false, applied: '', workplace: [], clearance: '', drug: '', gov: '' }; // fresh: retired (company reminder removed)
  const state = {
    filters: { ...structuredClone(DEFAULT_FILTERS), ...LS.get('filters3', {}), status: 'active', ...(LS.get('addedToday', false) ? {} : { hours: 'today' }) }, // no Status filter any more; "Today" is the default view (once)
    sort: (LS.set('addedToday', true), LS.get('sort', 'newest') === 'salary' ? 'salary' : 'newest'),
    jobs: [], total: 0, page: 1, facets: null, selectedId: null, linkedin: null,
    status: null, accounts: [], browser: null,
  };
  const main = $('#main');
  let currentRoute = '';
  // The job board and Bonus Links share the same list, filters and refreshing.
  const isBoardRoute = () => currentRoute === 'jobs' || currentRoute === 'bonus' || currentRoute === 'other';

  const sidebar = $('#sidebar');
  const scrim = $('#scrim');
  function closeSidebar() { sidebar.classList.remove('open'); scrim.classList.remove('show'); }
  scrim.addEventListener('click', closeSidebar);
  // ---- phones: recognised by the browser (Android / iPhone...) or a narrow screen -> phone layout ----
  const isPhone = () => /Android|iPhone|iPod|Windows Phone|Mobile|Opera Mini|IEMobile/i.test(navigator.userAgent) || window.matchMedia('(max-width: 760px)').matches;
  const setDevice = () => {
    const phone = isPhone();
    document.documentElement.classList.toggle('phone', phone);
    if (!phone) closeSidebar();
  };
  setDevice();
  window.addEventListener('resize', setDevice);
  // ☰ opens the menu (sidebar) as a drawer on phones; picking a page closes it.
  $('#menuBtn')?.addEventListener('click', () => { const open = !sidebar.classList.contains('open'); sidebar.classList.toggle('open', open); scrim.classList.toggle('show', open); });
  $('#nav')?.addEventListener('click', (e) => { if (e.target.closest('a') && document.documentElement.classList.contains('phone')) closeSidebar(); });
  $('#nav').addEventListener('click', (e) => { if (e.target.closest('a')) closeSidebar(); });

  // ---- fetch status polling ----
  let pollTimer = null;
  let wasRunning = false;
  let lastNewest = '';
  let boardLoaded = false;
  /** Sidebar "Job Board" badge and top "jobs" pill: always the same number the board shows. */
  function setBoardCounts(n) {
    const nav = $('#navJobs');
    if (nav) nav.textContent = n ? n.toLocaleString() : '';
    const pill = $('#pillJobs span');
    if (pill) pill.textContent = `${(n || 0).toLocaleString()} job${n === 1 ? '' : 's'}`;
  }
  /** Every poll on the board: re-count with the current filters; if it changed, reload the page in place. */
  async function syncBoardCount() {
    if (currentRoute !== 'jobs' || !boardLoaded || $('#modal') || !pop.hidden) return;
    const f = state.filters;
    try {
      const r = await api('/jobs/query', { method: 'POST', body: { q: f.q, hours: f.hours, sources: f.sources.join(','), countries: f.countries.join(','), types: f.types.join(','), salaryMin: f.salaryMin || '', company: f.company, status: f.status, focus: f.focus || '', fresh: '', applied: f.applied || '', workplace: (f.workplace || []).join(','), clearance: f.clearance || '', drug: f.drug || '', gov: f.gov || '', page: 1, pageSize: 1 } });
      if (r.total !== state.total) loadJobs(false); // updates the list, the count and both badges together
    } catch { /* next poll */ }
  }
  function schedulePoll(ms) { clearTimeout(pollTimer); pollTimer = setTimeout(refreshStatus, ms); }
  async function refreshStatus() {
    try {
      const s = await api('/status');
      state.status = s;
      renderStatus();
      const running = Boolean(s.running);
      if (wasRunning && !running) {
        const t = s.lastRun?.totals || {};
        if (isBoardRoute()) loadJobs(false); // refresh in place, keep the current page
        loadAccounts();
      }
      wasRunning = running;
      // Accounts panel stays current (e.g. LinkedIn reconnected automatically in the background).
      if (!Object.keys(connecting).length && Date.now() - (refreshStatus.lastAcct || 0) > 60000) { refreshStatus.lastAcct = Date.now(); loadAccounts(); }
      // Live board: new jobs (from the hourly fetch or the LinkedIn checker) appear without a refresh.
      const latest = s.newestJobAt || '';
      if (lastNewest && latest > lastNewest && isBoardRoute() && !$('#modal') && pop.hidden) {
        if (state.page === 1) loadJobs(false);
      }
      if (latest) lastNewest = latest;
      syncBoardCount();
      schedulePoll(running ? 4000 : 30000);
    } catch {
      schedulePoll(15000);
    }
  }
  function renderStatus() {
    const s = state.status;
    if (!s) return;
    $('#fcSchedule').textContent = `Auto-fetch: ${s.schedule.label.replace(/\s*\(.*\)$/, '').replace(/^Every hour/, 'every hour')}`;
    $('#fcNext').textContent = s.running
      ? `Fetching ${s.running.progress?.source || ''}${s.running.progress ? ` (${s.running.progress.step}/${s.running.progress.of})` : ''}…`
      : (s.nextRun ? `Next fetch at ${fmtTime(s.nextRun)}` : '');
    const li = s.linkedin || {};
    $('#fcLinkedin').textContent = li.pending ? `Checking ${li.pending} LinkedIn job${li.pending === 1 ? '' : 's'} for company links${li.paused ? ' (paused by rate limit)' : '…'}` : '';
    const btn = $('#fetchNowSide');
    btn.disabled = Boolean(s.running);
    btn.classList.toggle('spin', Boolean(s.running));
    btn.querySelector('span').textContent = s.running ? 'Fetching…' : 'Fetch now';
    // Same number as the board: on the board, its live total (with your filters); elsewhere, the default board view.
    setBoardCounts(currentRoute === 'jobs' && boardLoaded ? state.total : (s.boardCount ?? 0));
    const pl = $('#pillLast');
    pl.classList.toggle('running', Boolean(s.running));
    pl.querySelector('span').textContent = s.running ? 'Fetching now…' : (s.lastRun ? `Fetched ${timeAgo(s.lastRun.finishedAt || s.lastRun.startedAt)}` : 'Never fetched');
  }
  async function fetchNow() {
    try {
      await api('/runs', { method: 'POST', body: {} });
      wasRunning = true;
      refreshStatus();
    } catch (e) { fail(e); }
  }
  $('#fetchNowSide').addEventListener('click', fetchNow);

  // ================= modal + admin lock =================
  function openModal(html, bind) {
    closeModal();
    const wrap = document.createElement('div');
    wrap.className = 'modal-back';
    wrap.id = 'modal';
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(wrap);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeModal(); });
    bind(wrap.querySelector('.modal'));
    wrap.querySelector('input')?.focus();
  }
  function closeModal() {
    const m = $('#modal');
    if (m) { m._onClose?.(); m.remove(); }
  }

  let adminInfo = { passwordSet: true, loggedIn: false };
  async function loadAdmin() {
    try { adminInfo = await api('/admin'); } catch { /* keep default */ }
    if (!adminInfo.loggedIn) adminToken.set('');
  }

  /** Make sure the admin is signed in (setting the password first if needed). Resolves true/false. */
  function ensureAdmin() {
    if (adminInfo.loggedIn) return Promise.resolve(true);
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
      const setupMode = !adminInfo.passwordSet;
      openModal(`
        <h3>${ic('dots', 18)} ${setupMode ? 'Create the admin password' : 'Admin sign-in'}</h3>
        <p class="muted">${setupMode
          ? 'Only the admin can connect or change accounts. Enter the one-time setup code shown on the computer running the platform (in <code>data/ADMIN-SETUP-CODE.txt</code>), then choose the admin password. The code works only once.'
          : 'Connecting or changing accounts is for the admin only.'}</p>
        <form id="adminForm" class="modal-form">
          ${setupMode ? '<label class="field">One-time setup code<input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" required></label>' : ''}
          <label class="field">${setupMode ? 'New admin password' : 'Admin password'}<input class="input" name="password" type="password" autocomplete="${setupMode ? 'new-password' : 'current-password'}" minlength="${setupMode ? 8 : 1}" required></label>
          ${setupMode ? '<label class="field">Repeat the password<input class="input" name="password2" type="password" autocomplete="new-password" required></label>' : ''}
          <div class="form-err" id="adminErr" hidden></div>
          <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${setupMode ? 'Save password' : 'Sign in'}</button></div>
        </form>`, (m) => {
        m.parentElement._onClose = () => finish(false);
        m.querySelector('[data-close]').onclick = closeModal;
        m.querySelector('#adminForm').onsubmit = async (e) => {
          e.preventDefault();
          const f = e.target.elements;
          const showErr = (msg) => { const el = m.querySelector('#adminErr'); el.textContent = msg; el.hidden = false; };
          if (setupMode && f.password.value !== f.password2.value) return showErr('The two passwords are different');
          try {
            const r = setupMode
              ? await api('/admin/setup', { method: 'POST', body: { code: f.code.value, password: f.password.value } })
              : await api('/admin/login', { method: 'POST', body: { password: f.password.value } });
            adminToken.set(r.token);
            adminInfo = { passwordSet: true, loggedIn: true };
            finish(true);
            closeModal();
            renderAccounts();
          } catch (err) { showErr(err.message); }
        };
      });
    });
  }

  function changePasswordDialog() {
    openModal(`
      <h3>Change the admin password</h3>
      <form id="pwForm" class="modal-form">
        <label class="field">Current password<input class="input" name="current" type="password" autocomplete="current-password" required></label>
        <label class="field">New password<input class="input" name="next" type="password" autocomplete="new-password" minlength="8" required></label>
        <label class="field">Repeat the new password<input class="input" name="next2" type="password" autocomplete="new-password" required></label>
        <div class="form-err" id="pwErr" hidden></div>
        <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Change password</button></div>
      </form>`, (m) => {
      m.querySelector('[data-close]').onclick = closeModal;
      m.querySelector('#pwForm').onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target.elements;
        const showErr = (msg) => { const el = m.querySelector('#pwErr'); el.textContent = msg; el.hidden = false; };
        if (f.next.value !== f.next2.value) return showErr('The two new passwords are different');
        try {
          const r = await api('/admin/password', { method: 'POST', body: { current: f.current.value, next: f.next.value } });
          adminToken.set(r.token);
          closeModal();
        } catch (err) { showErr(err.message); }
      };
    });
  }

  // ================= accounts (Connect with Google) =================
  const connecting = {}; // id -> { until, timer }
  async function loadAccounts() {
    try {
      const [r] = await Promise.all([api('/connections'), loadAdmin()]);
      state.accounts = r.accounts;
      state.browser = r.browser;
      state.accountsLocked = Boolean(r.locked);
      renderAccounts();
    } catch (e) {
      const box = $('#accountList'); if (box) box.innerHTML = `<div class="acct-empty">${esc(e.message)}</div>`;
    }
  }
  function renderAccounts() {
    const box = $('#accountList');
    if (!box) return; // the Link accounts tab isn't open
    if (state.browser && !state.browser.available) {
      box.innerHTML = '<div class="acct-empty">Install Google Chrome to connect accounts.</div>';
      return;
    }
    const adminRow = `<div class="acct-admin">${adminInfo.loggedIn
      ? `<span>Admin signed in</span><button type="button" data-admin="pw">Change password</button><button type="button" data-admin="lock">Admin sign-out</button>`
      : `<span>Admin only</span><button type="button" data-admin="login">${adminInfo.passwordSet ? 'Admin sign-in' : 'Set admin password'}</button>`}</div>`;
    // Lock connections: while on, no account can be signed out automatically, only by the admin.
    const lockRow = `<div class="acct-lock ${state.accountsLocked ? 'on' : ''}"><span>${state.accountsLocked ? '🔒 <strong>Connections locked</strong>: accounts stay signed in; only the admin can sign one out.' : '🔓 Connections unlocked: an account that looks signed out is marked not connected.'}</span>${adminInfo.loggedIn ? `<button type="button" data-lockacct="${state.accountsLocked ? 'off' : 'on'}">${state.accountsLocked ? 'Unlock' : 'Lock connections'}</button>` : ''}</div>`;
    box.innerHTML = adminRow + lockRow + state.accounts.map((a) => {
      const m = srcMeta(a.id);
      const busy = connecting[a.id];
      const sub = a.connected
        ? `<small class="ok">${ic('check', 11)} ${esc(a.viaEnv ? 'Connected via .env' : (a.detail && a.detail.length < 40 ? a.detail : 'Connected'))}</small>`
        : a.error && !busy ? `<small class="err" title="${esc(a.error)}">${esc(a.error)}</small>`
          : `<small>${a.optional ? 'Optional: shows company links' : a.needsLogin ? 'Not connected' : 'Needs a one-time check'}</small>`;
      const note = a.connected && a.lockedNote ? `<div class="acct-note" title="${esc(a.lockedNote)}">⚠ Kept signed in (locked). Last check: ${esc(a.lockedNote)}</div>` : '';
      return `<div class="acct" data-acct="${a.id}">${note}
        <div class="acct-row">
          <span class="acct-logo" style="background:${m.color}">${esc(m.short)}</span>
          <span class="acct-name"><strong>${esc(a.name)}</strong>${sub}</span>
          ${!a.connected && !busy ? `<button class="btn btn-google" type="button" data-connect>${a.needsLogin ? `${GOOGLE} Connect` : 'Connect'}</button>` : ''}
          ${a.connected && !a.viaEnv && adminInfo.loggedIn ? '<button class="btn acct-signout" type="button" data-signout title="Sign this account out of the platform (removes its saved sign-in)">Sign out</button>' : ''}
        </div>
        ${busy ? `<div class="acct-help">A Chrome window has opened on the ${esc(a.name)} sign-in page (on the computer running the platform). ${esc(a.instructions)}<br><span class="muted">Waiting for you to sign in: this closes by itself once you're in, and the sign-in is kept for good.</span>
          <div class="row"><button class="btn btn-google" type="button" data-verify>I've signed in</button><button class="btn btn-ghost" style="color:#c6d2e1" type="button" data-cancel>Cancel</button></div></div>` : ''}
      </div>`;
    }).join('');
  }
  async function startConnect(id) {
    if (!(await ensureAdmin())) return;
    try {
      const r = await api(`/connections/${id}/open`, { method: 'POST' });
    } catch (e) { fail(e); return; }
    stopConnect(id);
    connecting[id] = { until: Date.now() + 15 * 60000, timer: null };
    renderAccounts();
    const tick = async () => {
      const c = connecting[id];
      if (!c) return;
      if (Date.now() > c.until) { stopConnect(id); renderAccounts(); return; }
      const done = await verify(id, true);
      if (!done && connecting[id]) connecting[id].timer = setTimeout(tick, 8000);
    };
    connecting[id].timer = setTimeout(tick, 10000);
  }
  function stopConnect(id) {
    if (connecting[id]) { clearTimeout(connecting[id].timer); delete connecting[id]; }
  }
  async function verify(id, quiet) {
    try {
      const a = await api(`/connections/${id}/verify`, { method: 'POST' });
      state.accounts = state.accounts.map((x) => (x.id === id ? a : x));
      if (a.connected) {
        stopConnect(id);
        refreshStatus();
      } else if (!quiet) toast(a.error || `${a.name} is not connected yet`, { type: 'error' });
      renderAccounts();
      return a.connected;
    } catch (e) { if (!quiet) fail(e); return false; }
  }
  // Accounts live in Settings > Link accounts (rendered on demand), so listen on the document.
  document.addEventListener('click', async (e) => {
    if (!e.target.closest('#accountList')) return;
    const adm = e.target.closest('[data-admin]')?.dataset.admin;
    if (adm === 'login') { ensureAdmin(); return; }
    if (adm === 'pw') { changePasswordDialog(); return; }
    if (adm === 'lock') {
      await api('/admin/logout', { method: 'POST' }).catch(() => {});
      adminToken.set('');
      adminInfo.loggedIn = false;
      renderAccounts();
      return;
    }
    const lk = e.target.closest('[data-lockacct]');
    if (lk) {
      try { const r = await api('/connections/lock', { method: 'POST', body: { locked: lk.dataset.lockacct === 'on' } }); state.accountsLocked = r.locked; renderAccounts(); } catch (err) { fail(err); }
      return;
    }
    const card = e.target.closest('[data-acct]');
    if (!card) return;
    const id = card.dataset.acct;
    if (e.target.closest('[data-signout]')) {
      const btn = e.target.closest('[data-signout]');
      if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = 'Click again to sign out'; setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Sign out'; } }, 4000); return; }
      try { await api(`/connections/${id}/signout`, { method: 'POST' }); await loadAccounts(); } catch (err) { fail(err); }
      return;
    }
    if (e.target.closest('[data-connect]')) startConnect(id);
    else if (e.target.closest('[data-verify]')) verify(id, false);
    else if (e.target.closest('[data-cancel]')) { stopConnect(id); renderAccounts(); }
  });

  // ================= router =================
  function setCrumbs(parts) {
    $('#crumbs').innerHTML = parts.map((p, i) => `<span class="${i === parts.length - 1 ? 'cur' : ''}">${esc(p)}</span>`).join('<span class="sep">/</span>');
    document.title = `${parts[parts.length - 1]} | ${platformName()}`;
  }
  function go(route, fn) {
    currentRoute = route;
    $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === route || (route === 'bonuslinks' && a.dataset.route === 'bonus')));
    window.scrollTo(0, 0);
    Promise.resolve().then(fn).catch((e) => {
      main.innerHTML = `<div class="card"><div class="empty"><h3>Something went wrong</h3><p>${esc(e.message)}</p></div></div>`;
    });
  }
  // ================= admin password gate =================
  // Add Links, See Links and Settings ask for the admin password EVERY time they are opened, even if
  // the admin is already signed in. Moving around inside the page doesn't ask again; leaving it,
  // clicking it in the menu or reloading locks it.
  const ADMIN_ROUTES = ['add', 'links', 'settings', 'bonuslinks'];
  const unlocked = {};
  async function passwordGate(route, icon, title, text, rerender) {
    await loadAdmin();
    if (currentRoute !== route) return false;
    if (!adminInfo.passwordSet) {
      main.innerHTML = `<div class="page"><div class="card"><div class="empty"><span class="empty-ic">${ic(icon, 24)}</span>
        <h3>${esc(title)}</h3><p>Create the admin password first.</p>
        <button class="btn btn-primary" type="button" id="gateSetup">Create admin password</button></div></div></div>`;
      $('#gateSetup').onclick = async () => { if (await ensureAdmin()) { unlocked[route] = true; rerender(); } };
      return false;
    }
    if (unlocked[route]) return true;
    main.innerHTML = `<div class="page"><div class="card see-lock"><div class="empty"><span class="empty-ic">${ic(icon, 24)}</span>
      <h3>${esc(title)}</h3><p>${esc(text)}</p>
      <form id="gateForm" class="see-form" autocomplete="off">
        <input class="input" name="password" type="password" placeholder="Admin password" autocomplete="current-password" required>
        <button class="btn btn-primary" type="submit">Open</button>
      </form>
      <div class="form-err" id="gateErr" hidden></div></div></div></div>`;
    const form = $('#gateForm');
    form.elements.password.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const err = $('#gateErr');
      err.hidden = true;
      try {
        const r = await api('/admin/login', { method: 'POST', body: { password: form.elements.password.value } });
        adminToken.set(r.token);
        adminInfo = { passwordSet: true, loggedIn: true };
        unlocked[route] = true;
        rerender();
      } catch (ex) { err.textContent = ex.message || 'Wrong password'; err.hidden = false; form.elements.password.select(); }
    };
    return false;
  }
  /** Ask the admin password again before saving a setting. Resolves to the password, or null if cancelled. */
  function askPassword(what) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      openModal(`<h3>${ic('dots', 18)} Confirm with the admin password</h3>
        <p class="muted">Enter the admin password to save ${esc(what)}.</p>
        <form id="pwConfirm" class="modal-form">
          <label class="field">Admin password<input class="input" name="password" type="password" autocomplete="current-password" required></label>
          <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save</button></div>
        </form>`, (m) => {
        m.parentElement._onClose = () => finish(null);
        m.querySelector('[data-close]').onclick = closeModal;
        const f = m.querySelector('#pwConfirm');
        f.elements.password.focus();
        f.onsubmit = (e) => { e.preventDefault(); const v = f.elements.password.value; finish(v); closeModal(); };
      });
    });
  }

  // ================= Add Links (admin) =================
  // Paste one or many job links, upload a bookmarks file, or use the "Add to Job Bid" bookmark button.
  // Each link is read and checked; the ones that meet the requirements are added, the rest ignored.
  let addTimer = null;
  async function renderAddLinks() {
    setCrumbs([platformName(), 'Add Links']);
    clearTimeout(addTimer);
    if (!(await passwordGate('add', 'link', 'Add job links (admin)', 'Enter the admin password to add job links.', renderAddLinks))) return;
    let key = '';
    try { key = (await api('/links/bookmark-key')).key; } catch { /* shown below */ }
    const bm = `javascript:(()=>{window.open('${location.origin}/add.html?k=${encodeURIComponent(key)}&u='+encodeURIComponent(location.href),'_blank')})()`;
    main.innerHTML = `<div class="page add-links">
      <div class="page-head"><div><h1>${ic('link', 22)} Add job links</h1>
        <p>Add jobs you found yourself. Each link is opened and checked like fetched jobs: one of your titles, fully remote, US or Canada,
        not Easy Apply, no clearance / drug test / government, the employer's own application page that opens and works, and not already in your pool.
        Links that pass appear on the job board; the others are ignored, with the reason shown below.</p></div></div>
      <div class="add-grid">
        <div class="card card-pad">
          <h2>${ic('list', 18)} Paste links</h2>
          <p class="muted">One link or many: one per line, or any text that contains links (an email, a list, a spreadsheet column).</p>
          <textarea class="input" id="addText" rows="7" placeholder="https://job-boards.greenhouse.io/company/jobs/123...&#10;https://www.linkedin.com/jobs/view/4123456789&#10;https://jobright.ai/jobs/info/..."></textarea>
          <div class="row" style="justify-content:space-between;margin-top:10px">
            <label class="btn" title="A bookmarks file exported from Chrome / Edge, or any .txt / .csv / .html file with links">${ic('database', 15)} Upload bookmarks file<input type="file" id="addFile" accept=".html,.htm,.txt,.csv,.json" hidden></label>
            <button class="btn btn-primary" type="button" id="addGo">${ic('check', 15)} Add links</button>
          </div>
          <div class="form-err" id="addErr" hidden></div>
        </div>
        <div class="card card-pad">
          <h2>${ic('external', 18)} Bookmark button</h2>
          <p class="muted">Drag this button to your browser's bookmarks bar. On any job page (LinkedIn, Jobright, a company's careers page ...), click it to add that job.</p>
          <p style="margin:14px 0"><a class="btn btn-google bm-btn" href="${esc(bm)}" onclick="return false" title="Drag me to the bookmarks bar">${ic('link', 15)} Add to Job Bid</a></p>
          <p class="muted small">Works from the computer running the platform${location.hostname === 'localhost' ? '' : ' and this address'}. It only adds jobs that meet the requirements. <button class="link-btn" type="button" id="addRenew">Make a new button</button> (the old one stops working).</p>
        </div>
      </div>
      <div class="card" id="addResults"></div>
    </div>`;
    const send = async (text) => {
      const err = $('#addErr');
      err.hidden = true;
      try {
        await api('/links', { method: 'POST', body: { text } });
        $('#addText').value = '';
        refreshAddResults();
      } catch (e) { err.textContent = e.message; err.hidden = false; }
    };
    $('#addGo').onclick = () => send($('#addText').value);
    $('#addFile').onchange = (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => send(String(r.result || ''));
      r.readAsText(f);
      e.target.value = '';
    };
    $('#addRenew').onclick = async () => { try { await api('/links/bookmark-key?renew=1'); renderAddLinks(); } catch (e) { fail(e); } };
    refreshAddResults();
  }

  async function refreshAddResults() {
    clearTimeout(addTimer);
    if (currentRoute !== 'add') return;
    let v;
    try { v = await api('/links'); } catch (e) { return; }
    const box = $('#addResults');
    if (!box) return;
    const pill = (s) => s === 'added' ? `<span class="add-pill ok">${ic('check', 12)} Added</span>`
      : s === 'ignored' ? '<span class="add-pill no">Ignored</span>' : `<span class="add-pill wait">${ic('refresh', 12, 'spin')} Checking</span>`;
    box.innerHTML = `<div class="card-pad" style="padding-bottom:6px">
        <div class="row" style="justify-content:space-between;align-items:center">
          <h2 style="margin:0">Results</h2>
          <div class="row" style="gap:8px">
            <span class="add-pill ok">${v.counts.added} added</span><span class="add-pill wait">${v.counts.checking} checking</span><span class="add-pill no">${v.counts.ignored} ignored</span>
            ${v.counts.ignored ? '<button class="btn sm" type="button" id="addClear" title="Remove the ignored links from this list. Added jobs stay here and on the job board.">Clear ignored</button>' : ''}
          </div>
        </div></div>
      ${v.rows.length ? `<div class="add-list">${v.rows.map((r) => `<div class="add-row">
          ${pill(r.status)}
          <div class="jc-main"><h3 title="${esc(r.url)}">${esc(r.title || hostLabel(r.url) || r.url)}</h3>
            <div class="jc-sub">${r.company ? `<strong>${esc(r.company)}</strong> · ` : ''}<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.url.length > 90 ? r.url.slice(0, 90) + '…' : r.url)}</a>${r.status === 'ignored' ? ` · <span class="add-why">${esc(r.reasonText || '')}</span>` : ''}</div></div>
          <span class="muted small">${timeAgo(r.addedAt)}${r.by === 'bookmark' ? ' · bookmark' : ''}</span>
        </div>`).join('')}</div>` : '<div class="empty" style="padding:24px"><p>No links added yet.</p></div>'}`;
    const clr = $('#addClear');
    if (clr) clr.onclick = async () => { try { await api('/links/clear', { method: 'POST' }); refreshAddResults(); } catch (e) { fail(e); } };
    if (v.counts.checking || v.waiting) addTimer = setTimeout(refreshAddResults, 5000);
    else addTimer = setTimeout(refreshAddResults, 30000);
  }

  // ================= User Guide =================
  // A walkthrough video for bidders and a PDF manual (both in /guide), plus a short written guide.
  function renderGuide() {
    setCrumbs([platformName(), 'User Guide']);
    const steps = [
      ['Job Board', 'Remote US and Canada software jobs that passed every check, each opening the employer\'s own application page. Ready for bidding.'],
      ['Filters', 'Posted (Today, past hour … past 7 days), Country, Source, Type, Salary, Company, Clearance, Drug test, Government job. Data & AI jobs (Data Engineer, Data Scientist, Data Analyst, AI / ML, LLM…) appear only when you click "Data Engineer".'],
      ['Apply', 'Click Apply: the employer\'s page opens in a new tab and the button turns red "✓ Applied" on your laptop only.'],
      ['Jobs Opened', 'Every job you applied to from this laptop. Other bidders keep their own list.'],
      ['Jobs Per Day', 'How many jobs were posted each day, with the list of jobs per day.'],
      ['Bonus Links', 'More remote jobs with your titles that are not on the Job Board yet. Good for applying; an alternative to the Job Board.'],
      ['Admin pages', 'See Links, Add Links and Settings are for the admin and ask for the admin password every time.'],
      ['Always on', 'Remote only, US & Canada, the employer\'s own apply link, never Easy Apply, no duplicates. Jobs stay for 7 days after posting.'],
    ];
    main.innerHTML = `<div class="page guide">
      <div class="page-head"><div><h1>${ic('bookmark', 22)} User Guide</h1>
        <p>How the platform works, for bidders: watch the short video, or download the PDF manual.</p></div>
        <a class="btn btn-primary" href="/guide/platform-manual.pdf" download>${ic('external', 15)} Download PDF manual</a></div>
      <div class="card guide-video"><video controls preload="metadata" poster="/guide/shots/01.png" src="/guide/platform-guide.mp4">Your browser can't play this video. <a href="/guide/platform-guide.mp4">Download it</a>.</video></div>
      <div class="guide-must" id="guideMust"><h2>${ic('alert', 18)} You MUST</h2><ul>
        <li>Use <b>only the personal details given by the admin</b> on the profile you are using (name, phone, address, LinkedIn…).</li>
        <li>On <b>Race</b>, select <b>the race given by the admin on the profile you are using</b>, never your own.</li>
        <li>Any question you don't know, <b>ask the AI tool given</b> by the admin. Never guess.</li>
      </ul></div>
      <div class="guide-info">
        <div class="card card-pad guide-box" id="guideProfile"><h2>Profile example</h2>
          <dl class="guide-dl">${GUIDE_PROFILE.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${/^https?:/.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v)}</dd>`).join('')}</dl></div>
        <div class="card card-pad guide-box" id="guideRules"><h2>Which jobs to apply to</h2>
          <ul class="guide-rules">${GUIDE_RULES.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>
        <div class="card card-pad guide-box guide-wide" id="guideAnswers"><h2>When you apply</h2>
          <p class="muted">Apply with the resume, a cover letter and the profile. Always make these selections:</p>
          <table class="guide-table"><tbody>${GUIDE_ANSWERS.map(([q, a, must]) => `<tr class="${must ? 'guide-row-must' : ''}" ${must ? 'id="guideRace"' : ''}><td>${esc(q)}${must ? `<div class="guide-must-note">MUST: ${esc(must)}</div>` : ''}</td><td><b>${esc(a)}</b></td></tr>`).join('')}</tbody></table></div>
      </div>
      <h2 class="guide-h">The tabs</h2>
      <div class="guide-steps">${steps.map(([t, d], k) => `<div class="card card-pad guide-step"><span class="guide-n">${k + 1}</span><div><h3>${esc(t)}</h3><p>${esc(d)}</p></div></div>`).join('')}</div>
    </div>`;
  }
  // The bidding profile and the answers to give on every application (also in the PDF manual).
  const GUIDE_PROFILE = [
    ['Full name', 'Brennan Moore'], ['First name', 'Brennan'], ['Last name', 'Moore'], ['Phone', '+1 233 953 2470'],
    ['Country', 'United States'], ['State', 'North Carolina'], ['City', 'Burlington'], ['Street', '2484 Hoskins RD'],
    ['Zip code', '27215'], ['LinkedIn', 'https://www.linkedin.com/in/brennan-keoni-moore-211887403'],
  ];
  const GUIDE_RULES = [
    'Only 100% remote jobs.',
    'Not hybrid, not onsite, and no relocation.',
    'No security clearance.',
    'Full-time, part-time or contract only (never internships).',
  ];
  const GUIDE_ANSWERS = [
    ['Gender', 'Male'], ['Are you Hispanic/Latino?', 'No'],
    ['Race', 'White (on this profile)', 'select the race given by the admin on the profile you are using'], ['Veteran status', 'Not a veteran'],
    ['Disability status', "No, I don't have a disability"], ['Are you at least 18 years of age?', 'Yes'],
    ['Are you legally authorized to work in the US?', 'Yes'],
    ['Will you now or in the future require sponsorship for employment visa status?', 'No'],
    ['Have you worked at this company in the past?', 'No'], ['How did you hear about us?', 'LinkedIn / Job boards'],
    ['Do you hold a security clearance?', 'No'], ['Are you currently working on … ?', 'No'], ['Were you an employee of … ?', 'No'],
    ['Do you have any family members or people … ?', 'No'],
    ['Salary', "From the profile, e.g. 145k ~ 150k, but I'm flexible"], ['English level', 'Native'],
    ['Skills: years of experience', 'Ask the AI tool'], ['Other questions', 'Ask the AI tool'],
  ];

  // ================= Jobs Per Day =================
  // How many jobs reached the board on each date (US Eastern), and which ones. Updates live.
  let dailyTimer = null;
  let dailyRows = new Map();
  /** The same Apply / red "✓ Applied" button as on the job board. */
  function dailyApplyBtn(j) {
    const url = safeUrl(j.applyUrl);
    if (!url) return '';
    if (opened.has(j.id)) {
      const mine = opened.list.find((o) => o.id === j.id);
      return `<a class="btn btn-applied sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-act="apply" title="You applied to this job on this laptop${mine ? ` ${esc(timeAgo(mine.openedAt))}` : ''}. Click to open the application again.">${ic('check', 13)} Applied</a>`;
    }
    return `<a class="btn btn-apply sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-act="apply" title="Open the application page">${ic('external', 13)} Apply</a>`;
  }
  const dmy = (d) => { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; };
  const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  async function renderDaily(live) {
    clearTimeout(dailyTimer);
    if (currentRoute !== 'daily') return;
    setCrumbs([platformName(), 'Jobs Per Day']);
    const v = await api('/daily');
    if (currentRoute !== 'daily') return;
    const sel = (location.hash.match(/^#\/daily\/(\d{4}-\d{2}-\d{2})$/) || [])[1] || v.today;
    const d = await api(`/daily/${sel}`);
    if (currentRoute !== 'daily') return;
    const nav = $('#navDaily');
    if (nav) nav.textContent = (v.days.find((x) => x.date === v.today) || { count: 0 }).count;
    const max = Math.max(1, ...v.days.map((x) => x.count));
    const scrollY = window.scrollY;
    const listScroll = $('#dailyJobs')?.scrollTop || 0;
    main.innerHTML = `<div class="page daily">
      <div class="page-head"><div><h1>${ic('clock', 22)} Jobs per day (by date posted)</h1>
        <p>Every job that passed all the checks and was added to the job board, under the date it was posted on the site (US Eastern time), not the date it was fetched. Updates live while this page is open.
        Jobs leave the board once their posting is more than 7 days old, but they stay listed here.</p></div>
        <span class="add-pill ok live-pill"><span class="live-dot"></span> Live · ${v.total} jobs in all</span></div>
      <div class="daily-grid">
        <div class="card daily-days">${v.days.length ? v.days.map((x) => `
          <a class="daily-day ${x.date === sel ? 'on' : ''}" href="#/daily/${x.date}">
            <span class="dd-date"><strong>${dmy(x.date)}</strong><small>${x.date === v.today ? 'Today' : dayName(x.date)}</small></span>
            <span class="dd-bar"><i style="width:${Math.round((x.count / max) * 100)}%"></i></span>
            <span class="dd-count">${x.count} job${x.count === 1 ? '' : 's'}</span>
          </a>`).join('') : '<div class="empty" style="padding:24px"><p>No jobs added yet.</p></div>'}</div>
        <div class="card daily-list">
          <div class="card-pad daily-head"><h2 style="margin:0">${dmy(sel)} · ${dayName(sel)} — ${d.count} job${d.count === 1 ? '' : 's'}</h2></div>
          <div class="add-list" id="dailyJobs">${d.jobs.length ? d.jobs.map((j) => `<div class="add-row ${opened.has(j.id) ? 'opened' : ''}" data-id="${esc(j.id)}">
              ${logo({ company: j.company, companyLogo: j.companyLogo })}
              <div class="jc-main"><h3 title="${esc(j.title)}">${esc(j.title)}</h3>
                <div class="jc-sub"><strong>${esc(j.company || '')}</strong>${j.location ? ` · ${esc(j.location)}` : ''} · ${esc((SRC[j.source] || { name: j.source }).name)}</div></div>
              <span class="muted small" title="Posted ${esc(fmtDateTime(j.postedAt || j.at))} · added to the board ${esc(fmtDateTime(j.at))}">posted ${fmtTime(j.postedAt || j.at)}</span>
              ${j.onBoard ? '<span class="add-pill ok">On board</span>' : '<span class="add-pill">Expired</span>'}
              ${j.applyUrl ? `<span class="apply-host" title="${esc(j.applyUrl)}">${esc(hostLabel(j.applyUrl))}</span>` : ''}
              ${dailyApplyBtn(j)}
            </div>`).join('')
            : `<div class="empty" style="padding:24px"><p>${d.count ? 'The job list for this date is no longer kept (only the count).' : 'No jobs added on this date yet.'}</p></div>`}</div>
        </div>
      </div>
    </div>`;
    dailyRows = new Map(d.jobs.map((j) => [j.id, j]));
    // Apply works exactly like the job board: a real link opening the employer's page in a normal tab,
    // and that job's button turns red "✓ Applied" (also listed in Jobs Opened). Middle-click counts too.
    const list = $('#dailyJobs');
    const onApply = (e) => {
      const a = e.target.closest('a[data-act="apply"]');
      if (!a || (e.type === 'auxclick' && e.button !== 1)) return;
      const job = dailyRows.get(a.closest('[data-id]')?.dataset.id);
      if (!job) return;
      const saving = opened.mark(job); // counts as opened at once (pending)
      // Redraw after the click has been handled, so the browser still follows the link.
      const redraw = () => { const b = $(`#dailyJobs [data-id="${CSS.escape(job.id)}"] [data-act="apply"]`); if (b) b.outerHTML = dailyApplyBtn(job); };
      setTimeout(redraw, 0);
      saving.then(redraw);
    };
    list?.addEventListener('click', onApply);
    list?.addEventListener('auxclick', onApply);
    if (live) { window.scrollTo(0, scrollY); if (list) list.scrollTop = listScroll; }
    dailyTimer = setTimeout(() => renderDaily(true).catch(() => {}), 15000);
  }

  // ================= See Links (admin) =================
  // The job links (apply URLs) per day, by the date posted, as plain text: one link per line, ready to
  // copy or download as a .txt file (like a bookmarks list in Notepad).
  // The admin password is asked EVERY time the See Links tab is opened (even if already signed in).
  // Switching between days inside the tab doesn't ask again; leaving the tab or reloading locks it.
  /**
   * One "See links" page (used by See Links and by Bonus Links > See links): day buttons, a From - To
   * range, the links as plain text, Copy all and Download .txt. Always behind the admin password.
   * cfg: { route, base ('#/links'), crumb, title, intro, file, load() -> { today, total, days: [{date,count}], urlsFor(dates) } }
   */
  async function linksPage(cfg) {
    setCrumbs([platformName(), cfg.crumb]);
    if (!(await passwordGate(cfg.route, 'list', `${cfg.title} (admin)`, 'Enter the admin password to see, copy and download the job links.', () => linksPage(cfg)))) return;
    const v = await cfg.load();
    if (currentRoute !== cfg.route) return;
    const B = cfg.base;
    const re = new RegExp(`^${B.replace(/\//g, '\\/')}\\/(all|(\\d{4}-\\d{2}-\\d{2})(?:_(\\d{4}-\\d{2}-\\d{2}))?)$`);
    const m = location.hash.match(re) || [];
    const sel = m[1] || v.today;
    let from = m[2] || (sel === 'all' ? '' : v.today);
    let to = m[3] || from;
    if (from && to && from > to) [from, to] = [to, from];
    const isRange = Boolean(m[3]) && from !== to;
    const dates = sel === 'all' ? v.days.map((x) => x.date) : v.days.map((x) => x.date).filter((d) => d >= from && d <= to);
    const oldest = v.days.length ? v.days[v.days.length - 1].date : v.today;
    const urls = await v.urlsFor(dates);
    if (currentRoute !== cfg.route) return;
    const text = urls.join('\n');
    const label = sel === 'all' ? 'all days' : isRange ? `${dmy(from)} to ${dmy(to)}` : dmy(from);
    const file = `${cfg.file}_${label.replace(/\//g, '_').replace(/ /g, '_')}.txt`;
    main.innerHTML = `<div class="page see-links">
      ${cfg.tabs || ''}
      <div class="page-head"><div><h1>${ic('list', 22)} ${esc(cfg.title)}</h1><p>${cfg.intro}</p></div></div>
      <div class="card card-pad">
        <div class="see-days">
          <a class="see-day ${sel === 'all' ? 'on' : ''}" href="${B}/all">All days <span>(${v.total})</span></a>
          ${v.days.map((x) => `<a class="see-day ${sel !== 'all' && x.date >= from && x.date <= to ? 'on' : ''}" href="${B}/${x.date}">${dmy(x.date)}${x.date === v.today ? ' · Today' : ''} <span>(${x.count})</span></a>`).join('')}
        </div>
        <form class="see-range" id="seeRange">
          <span class="see-range-l">Filter by date</span>
          <label>From <input class="input" type="date" name="from" value="${esc(from || oldest)}" min="${oldest}" max="${v.today}" required></label>
          <label>To <input class="input" type="date" name="to" value="${esc(to || v.today)}" min="${oldest}" max="${v.today}" required></label>
          <button class="btn btn-primary sm" type="submit">Show links</button>
          ${isRange ? `<span class="see-range-on">Showing ${esc(label)}</span>` : ''}
        </form>
        <div class="row see-bar">
          <strong>${urls.length.toLocaleString()} link${urls.length === 1 ? '' : 's'} · ${esc(label)}</strong>
          <div class="row" style="gap:8px">
            <button class="btn" type="button" id="seeCopy" ${urls.length ? '' : 'disabled'}>${ic('check', 15)} Copy all</button>
            <button class="btn btn-primary" type="button" id="seeDownload" ${urls.length ? '' : 'disabled'}>${ic('external', 15)} Download .txt</button>
          </div>
        </div>
        <textarea class="see-text" id="seeText" readonly spellcheck="false" wrap="off">${esc(text)}</textarea>
      </div>
    </div>`;
    $('#seeRange').onsubmit = (e) => {
      e.preventDefault();
      let a = e.target.elements.from.value;
      let b = e.target.elements.to.value;
      if (!a || !b) return;
      if (a > b) [a, b] = [b, a];
      location.hash = a === b ? `${B}/${a}` : `${B}/${a}_${b}`;
    };
    $('#seeCopy').onclick = async () => {
      const ta = $('#seeText');
      try { await navigator.clipboard.writeText(text); } catch { ta.focus(); ta.select(); document.execCommand('copy'); }
      $('#seeCopy').innerHTML = `${ic('check', 15)} Copied ${urls.length}`;
      setTimeout(() => { if ($('#seeCopy')) $('#seeCopy').innerHTML = `${ic('check', 15)} Copy all`; }, 2500);
    };
    $('#seeDownload').onclick = () => {
      const blob = new Blob([text.replace(/\n/g, '\r\n') + '\r\n'], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    };
  }

  // See Links: every job link added to the board, by the date it was posted (from the Jobs Per Day log).
  function renderSeeLinks() {
    return linksPage({
      route: 'links', base: '#/links', crumb: 'See Links', title: 'See links', file: 'job_links',
      intro: 'Every job link added to the platform, by the date it was posted on the site (US Eastern time). Pick a day, then copy the links or download them as a text file.',
      load: async () => {
        const v = await api('/daily');
        return {
          ...v,
          urlsFor: async (dates) => {
            const lists = await Promise.all(dates.map((d) => api(`/daily/${d}`).catch(() => ({ jobs: [] }))));
            const seen = new Set();
            const urls = [];
            for (const l of lists) for (const j of l.jobs) { const u = j.applyUrl; if (u && !seen.has(u)) { seen.add(u); urls.push(u); } }
            return urls;
          },
        };
      },
    });
  }

  // Bonus Links > See links: the Bonus jobs' links, newest first, grouped by the date they were posted.
  const dayKey = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const bonusTabs = (on) => `<div class="set-tabs bonus-tabs"><a href="#/bonus" class="${on === 'jobs' ? 'on' : ''}">${ic('zap', 14)} Bonus jobs</a><a href="#/bonus/links" class="${on === 'links' ? 'on' : ''}">${ic('list', 14)} See links</a></div>`;
  function renderBonusLinks() {
    return linksPage({
      route: 'bonuslinks', base: '#/bonus/links', crumb: 'Bonus Links', title: 'Bonus links', file: 'bonus_links', tabs: bonusTabs('links'),
      intro: 'Links of the Bonus jobs (your titles, posted in the last 7 days, that did not make it onto the job board), by the date they were posted (US Eastern time), newest first.',
      load: async () => {
        const r = await api('/jobs/query', { method: 'POST', body: { bonus: '1', linksOnly: '1', hours: 'all' } });
        const links = (r.links || []).filter((l) => l.url);
        const byDay = new Map();
        for (const l of links) { const d = dayKey(l.postedAt); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(l.url); }
        const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([date, u]) => ({ date, count: u.length }));
        return {
          today: dayKey(new Date().toISOString()), total: links.length, days,
          urlsFor: async (dates) => [...new Set(dates.flatMap((d) => byDay.get(d) || []))],
        };
      },
    });
  }

  // ================= Settings (admin) =================
  // Platform name, light / dark mode and colours (preset themes or any colour from the wheel), and the
  // admin password. Opening the page asks for the password; saving asks for it again.
  const THEMES = [['Teal', '#0f766e'], ['Ocean', '#0369a1'], ['Royal blue', '#1d4ed8'], ['Indigo', '#4338ca'], ['Purple', '#7e22ce'],
    ['Rose', '#be123c'], ['Ruby', '#b91c1c'], ['Orange', '#c2410c'], ['Amber', '#b45309'], ['Forest', '#15803d'], ['Slate', '#334155'], ['Black', '#111827']];
  // Parts of the page that can each have their own colour.
  const PARTS = [['primary', 'Main colour'], ['accent', 'Apply buttons'], ['applied', '"Applied" buttons'], ['sidebar', 'Sidebar'],
    ['page', 'Page background'], ['card', 'Cards and panels'], ['text', 'Text']];
  const FONTS = ['Inter', 'Roboto', 'Poppins', 'Montserrat', 'Open Sans', 'Lato', 'Nunito', 'Source Sans 3', 'Segoe UI', 'Georgia'];
  const hslHex = (h, s, l) => {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return rgbHex([f(0) * 255, f(8) * 255, f(4) * 255]);
  };
  let settingsSec = 'look';
  const TIMEZONES = [['America/New_York', 'US Eastern (New York)'], ['America/Chicago', 'US Central (Chicago)'], ['America/Denver', 'US Mountain (Denver)'],
    ['America/Los_Angeles', 'US Pacific (Los Angeles)'], ['America/Toronto', 'Canada Eastern (Toronto)'], ['America/Vancouver', 'Canada Pacific (Vancouver)'],
    ['Africa/Nairobi', 'East Africa (Nairobi)'], ['Africa/Lagos', 'West Africa (Lagos)'], ['Europe/London', 'UK (London)'], ['UTC', 'UTC']];
  const lines = (s) => String(s || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean); // one per line (titles can contain commas)
  /** Save job settings: asks the admin password first; the server checks it again. */
  async function saveJobSettings(patch, what, errEl) {
    errEl.hidden = true;
    const password = await askPassword(what);
    if (password == null) return false;
    try {
      await api('/settings', { method: 'PUT', body: { ...patch, password } });
      toast(`${what[0].toUpperCase()}${what.slice(1)} saved`, { type: 'ok' });
      renderJobSettings();
      return true;
    } catch (ex) { errEl.textContent = ex.message; errEl.hidden = false; return false; }
  }
  /** Job rules, searches, sources and schedule (the settings that control fetching). */
  async function renderJobSettings() {
    const s = await api('/settings');
    if (currentRoute !== 'settings' || !$('#secRules')) return;
    const c = s.criteria;
    const tog = (id, on, label, hint) => `<label class="set-tog"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span><strong>${esc(label)}</strong><small>${esc(hint)}</small></span></label>`;
    // ---- Job rules ----
    $('#secRules').innerHTML = `<h2>Job rules</h2>
      <p class="muted">Which jobs are added to the board. Jobs already on the board that no longer fit are removed when you save.</p>
      <div class="set-field"><span class="set-l">Countries</span>
        <label class="set-chk"><input type="checkbox" name="cty" value="US" ${c.countries.includes('US') ? 'checked' : ''}> United States</label>
        <label class="set-chk"><input type="checkbox" name="cty" value="CA" ${c.countries.includes('CA') ? 'checked' : ''}> Canada</label></div>
      <p class="muted small">${ic('check', 12)} Remote jobs only: hybrid and on-site jobs are never fetched. A job that doesn't say where it's done counts as remote.</p>
      ${tog('setEasy', c.excludeEasyApply, 'No Easy Apply', 'Skip LinkedIn Easy Apply jobs')}
      ${tog('setExternal', c.externalOnly, 'Company apply links only', 'On: only jobs whose Apply button goes to the employer\'s own page. Off: job-site pages (LinkedIn, Jobright...) are fine too. Easy Apply is never allowed either way.')}
      <div class="set-field"><span class="set-l">Days of jobs</span>
        <select class="input" id="setDays" style="width:auto">${Array.from({ length: 14 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${Math.round(s.retentionHours / 24) === d ? 'selected' : ''}>${d} day${d > 1 ? 's' : ''}</option>`).join('')}</select>
        <small class="muted">Jobs posted within this many days are fetched and shown; older ones leave the board.</small></div>
      <div class="set-field col"><span class="set-l">Never add titles containing (one per line)</span>
        <textarea class="input set-list" id="setExclude" rows="8">${esc((c.excludeWords || []).join('\n'))}</textarea>
        <button class="link-btn" type="button" id="setExcludeReset">Back to the built-in list</button></div>
      <p class="muted small">Clearance, drug-test and government jobs are kept and labelled: hide them with the Clearance / Drug test / Government job filters on the board. Re-poster sites and Easy Apply are always skipped.</p>
      <div class="row" style="justify-content:flex-end"><button class="btn btn-primary" type="button" id="saveRules">${ic('check', 15)} Save job rules</button></div>
      <div class="form-err" id="errRules" hidden></div>`;
    $('#setExcludeReset').onclick = () => saveJobSettings({ criteria: { excludeWords: 'default' } }, 'the excluded title words', $('#errRules'));
    $('#saveRules').onclick = () => {
      const countries = $$('#secRules input[name="cty"]:checked').map((i) => i.value);
      if (!countries.length) { const e = $('#errRules'); e.textContent = 'Pick at least one country'; e.hidden = false; return; }
      saveJobSettings({
        retentionHours: Number($('#setDays').value) * 24,
        criteria: { countries, excludeEasyApply: $('#setEasy').checked, externalOnly: $('#setExternal').checked, excludeWords: lines($('#setExclude').value) },
      }, 'the job rules', $('#errRules'));
    };
    // ---- Searches ----
    $('#secSearch').innerHTML = `<h2>Search titles</h2>
      <p class="muted">The searches sent to LinkedIn, Jobright and Workable (each one for every country). Company boards don't need searches: every posting there is checked.
      All software-engineering titles are added whatever is listed here; this list decides what the job sites are asked for.</p>
      <textarea class="input set-list" id="setSearch" rows="14">${esc(s.searchKeywords.join('\n'))}</textarea>
      <div class="row" style="justify-content:space-between;margin-top:10px">
        <span class="muted small" id="setSearchN">${s.searchKeywords.length} searches</span>
        <span class="row" style="gap:8px"><button class="btn" type="button" id="setSearchReset">Back to the built-in list</button>
        <button class="btn btn-primary" type="button" id="saveSearch">${ic('check', 15)} Save searches</button></span>
      </div>
      <div class="form-err" id="errSearch" hidden></div>`;
    // All the job titles the user said are a good fit, each checked live against the rules.
    const groups = await api('/settings/titles').catch(() => []);
    if (!$('#secSearch')) return;
    const total = groups.reduce((n, g) => n + g.titles.length, 0);
    const okN = groups.reduce((n, g) => n + g.titles.filter((x) => x.ok).length, 0);
    $('#secSearch').insertAdjacentHTML('beforeend', `
      <h2 style="margin-top:26px">Accepted job titles <span class="title-count">${okN} of ${total} accepted</span></h2>
      <p class="muted">Every title you said is a good fit. All of them are added when they pass the other rules (fully remote, US / Canada, company apply link...), and so is any other software-engineering role.
      Titles with your excluded words (Security, Technical, Architect, Director, Intern...) are not added.</p>
      ${groups.map((g) => `<details class="title-group" open><summary>${esc(g.name)} <span>(${g.titles.length})</span></summary>
        <div class="title-chips">${g.titles.map((x) => `<span class="title-chip ${x.ok ? 'ok' : 'no'}" title="${x.keyword ? 'Keyword: counts with a role, e.g. ' + esc(x.t) + ' Engineer / Developer' : x.ok ? 'Accepted' : 'Not accepted with the current rules'}">${x.ok ? '✓' : '✕'} ${esc(x.t)}${x.keyword ? ' <em>keyword</em>' : ''}</span>`).join('')}</div></details>`).join('')}
      <div class="set-field col" style="margin-top:18px"><span class="set-l">Also always accept these titles (one per line)</span>
        <textarea class="input set-list" id="setExtra" rows="5" placeholder="e.g. Solutions Engineer">${esc((c.extraTitles || []).join('\n'))}</textarea>
        <small class="muted">For any role the rules above would skip. A job whose title contains one of these is added if it passes the other rules, but never if it has one of the never-add words.</small></div>
      <div class="row" style="justify-content:flex-end"><button class="btn btn-primary" type="button" id="saveExtra">${ic('check', 15)} Save accepted titles</button></div>
      <div class="form-err" id="errExtra" hidden></div>`);
    $('#saveExtra').onclick = () => saveJobSettings({ criteria: { extraTitles: lines($('#setExtra').value) } }, 'the accepted titles', $('#errExtra'));
    $('#setSearch').oninput = (e) => { $('#setSearchN').textContent = `${lines(e.target.value).length} searches`; };
    $('#setSearchReset').onclick = () => saveJobSettings({ searchKeywords: 'default' }, 'the search titles', $('#errSearch'));
    $('#saveSearch').onclick = () => {
      const list = lines($('#setSearch').value);
      if (!list.length) { const e = $('#errSearch'); e.textContent = 'Add at least one search title'; e.hidden = false; return; }
      saveJobSettings({ searchKeywords: list, maxQueries: Math.min(200, list.length * 2 + 10) }, 'the search titles', $('#errSearch'));
    };
    // ---- Sources ----
    const SRC_IDS = ['linkedin', 'jobright', 'careers', 'remoteyeah', 'workable', 'himalayas', 'remoteok', 'weworkremotely', 'remotive', 'workingnomads', 'ycombinator', 'jobicy', 'jobspresso'];
    $('#secSources').innerHTML = `<h2>Job sources</h2>
      <p class="muted">Turn a site off to stop fetching from it. Signing in to LinkedIn, Jobright and RemoteYeah is under Accounts in the sidebar.</p>
      ${SRC_IDS.map((id) => tog(`src_${id}`, s.sources[id] !== false, srcMeta(id).name, id === 'careers' ? 'About 600 employers\' own job boards (Greenhouse, Lever, Ashby, Workday...)' : `Fetch jobs from ${srcMeta(id).name}`)).join('')}
      ${[['Hiring Cafe', 'Not available: the site blocks automated reading with a "verify you are human" check (see Link accounts).'],
        ['Job Harbor', 'Not available: same "verify you are human" check.'],
        ['startup.jobs', 'Not available: same human check.']].map(([n, d]) => `<label class="set-tog off"><input type="checkbox" disabled><span><strong>${esc(n)}</strong><small>${esc(d)}</small></span></label>`).join('')}
      <div class="row" style="justify-content:flex-end"><button class="btn btn-primary" type="button" id="saveSources">${ic('check', 15)} Save sources</button></div>
      <div class="form-err" id="errSources" hidden></div>`;
    $('#saveSources').onclick = () => {
      const sources = {};
      for (const id of SRC_IDS) sources[id] = $(`#src_${id}`).checked;
      if (!Object.values(sources).some(Boolean)) { const e = $('#errSources'); e.textContent = 'Keep at least one source on'; e.hidden = false; return; }
      saveJobSettings({ sources }, 'the job sources', $('#errSources'));
    };
    // ---- Schedule ----
    const tzKnown = TIMEZONES.some(([z]) => z === s.timezone);
    $('#secSchedule').innerHTML = `<h2>Schedule and time</h2>
      <p class="muted">LinkedIn and Jobright are checked every minute; RemoteYeah, Workable and company boards every 5 minutes; Jobicy and Jobspresso every 10 minutes.
      On top of that a full fetch of every site runs on the schedule below, plus a full sweep of the whole Days-of-jobs window once a day and whenever the platform starts.</p>
      <div class="set-field"><span class="set-l">Full fetch</span>
        <select class="input" id="setFreq" style="width:auto">${[['1h', 'Every hour'], ['6h', 'Every 6 hours'], ['12h', 'Every 12 hours'], ['daily', 'Once a day']].map(([v, l]) => `<option value="${v}" ${s.frequency === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span class="set-l" style="margin-left:14px">at</span><input class="input" type="time" id="setTime" value="${esc(s.fetchTime)}" style="width:auto"></div>
      <div class="set-field"><span class="set-l">Time zone</span>
        <select class="input" id="setTz" style="width:auto">${tzKnown ? '' : `<option value="${esc(s.timezone)}" selected>${esc(s.timezone)}</option>`}${TIMEZONES.map(([z, l]) => `<option value="${z}" ${s.timezone === z ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <small class="muted">Used for "Today", the dates on Jobs Per Day and See Links, and all times shown.</small></div>
      <div class="row" style="justify-content:flex-end"><button class="btn btn-primary" type="button" id="saveSchedule">${ic('check', 15)} Save schedule</button></div>
      <div class="form-err" id="errSchedule" hidden></div>`;
    $('#saveSchedule').onclick = () => saveJobSettings({ frequency: $('#setFreq').value, fetchTime: $('#setTime').value || '07:00', timezone: $('#setTz').value }, 'the schedule', $('#errSchedule'));
  }

  async function renderSettings() {
    setCrumbs([platformName(), 'Settings']);
    if (!(await passwordGate('settings', 'dots', 'Settings (admin)', 'Enter the admin password to open the settings.', renderSettings))) return;
    const draft = { ...brand };
    let shade = 42; // lightness used by the colour wheel
    main.innerHTML = `<div class="page settings">
      <div class="page-head"><div><h1>${ic('dots', 22)} Settings</h1>
        <p>Admin settings for the whole platform: every laptop and phone uses what you save here. Saving asks for the admin password.</p></div></div>
      <div class="set-tabs" id="setTabs">
        <button type="button" data-sec="look">Appearance</button>
        <button type="button" data-sec="rules">Job rules</button>
        <button type="button" data-sec="search">Searches</button>
        <button type="button" data-sec="sources">Job sources</button>
        <button type="button" data-sec="schedule">Schedule</button>
        <button type="button" data-sec="accounts">Link accounts</button>
        <button type="button" data-sec="pw">Admin password</button>
      </div>
      <div class="set-grid">
        <div class="card card-pad set-sec" data-sec="rules" id="secRules"></div>
        <div class="card card-pad set-sec" data-sec="search" id="secSearch"></div>
        <div class="card card-pad set-sec" data-sec="sources" id="secSources"></div>
        <div class="card card-pad set-sec" data-sec="schedule" id="secSchedule"></div>
        <div class="card card-pad set-sec" data-sec="accounts" id="secAccounts">
          <h2>Link accounts</h2>
          <p class="muted">Click <strong>Connect</strong>: a Chrome window opens on the computer running the platform, on that site's sign-in page. Sign in with your Google account there.
          The sign-in is saved in the platform's own Chrome profile, so it never has to be done again; the platform re-checks it every 10 minutes and reconnects by itself.</p>
          <h3 class="acct-h">Sign in once (your Google account)</h3>
          <div id="accountList" class="acct-list acct-panel"><div class="acct-empty">Loading…</div></div>
          <h3 class="acct-h">No sign-in needed (fetched automatically)</h3>
          <div class="acct-list acct-panel">${[['careers', 'About 600 employers\' own job boards (Greenhouse, Lever, Ashby, SmartRecruiters, Workday...)'], ['workable', 'Workable job search'], ['remoteok', 'Public jobs API: only jobs with the company direct apply link'], ['remotive', 'Public jobs API: only jobs with the company direct apply link'], ['workingnomads', 'Public jobs API: only jobs with the company direct apply link'], ['jobicy', 'Remote job feed'], ['jobspresso', 'Remote job feed']].map(([id, d]) => `<div class="acct"><div class="acct-row"><span class="acct-logo" style="background:${srcMeta(id).color}">${esc(srcMeta(id).short)}</span><span class="acct-name"><strong>${esc(srcMeta(id).name)}</strong><small class="ok">${ic('check', 11)} ${esc(d)}</small></span></div></div>`).join('')}</div>
          <h3 class="acct-h">Can't be linked</h3>
          <div class="acct-list acct-panel">${[['HC', '#111827', 'Hiring Cafe', 'Every page sits behind a Cloudflare "verify you are human" check that blocks automated reading, even when signed in.'],
            ['JH', '#0e7490', 'Job Harbor', 'Same Cloudflare "verify you are human" check on every page.'],
            ['SJ', '#7c3aed', 'startup.jobs', 'Same human check, and the site forbids automated access to its apply pages.'],
            ['HI', '#ea580c', 'Himalayas', 'Readable through its public API, but its Apply button goes through a redirect that its robots.txt closes to automated tools, so the company direct apply link cannot be found.'],
            ['WW', '#334155', 'We Work Remotely', 'Its job pages do not show the company apply link.'],
            ['WF', '#111827', 'Wellfound', 'Refuses automated visitors (bot protection on every page).'],
            ['MO', '#6e45a5', 'Monster', 'Refuses automated visitors, and it mostly re-posts jobs from other sites.'],
            ['IN', '#2557a7', 'Indeed', 'Blocks automated access.'],
            ['TF', '#0b5394', 'Techfetch', 'Its search results aren\'t in the page and it has no public feed, so there is nothing to read yet.'],
            ['DV', '#334155', 'DevITJobs', 'The site no longer lists jobs: it now redirects to a sign-up page for another product (JobCopilot).']].map(([s, c, n, d]) => `<div class="acct acct-off"><div class="acct-row"><span class="acct-logo" style="background:${c}">${s}</span><span class="acct-name"><strong>${esc(n)}</strong><small>${esc(d)}</small></span></div></div>`).join('')}</div>
          <p class="muted small" style="margin-top:10px">Signing in with Google doesn't get past those checks: they are there to stop automated tools, so the platform doesn't try to get around them. Jobs from these sites can still be added by hand in <a href="#/add">Add Links</a>.</p>
        </div>
        <div class="card card-pad set-sec" data-sec="look">
          <h2>Platform name</h2>
          <p class="muted">Shown in the sidebar, at the top of every page and in the browser tab.</p>
          <input class="input" id="setName" maxlength="60" value="${esc(draft.name)}">
          <h2 style="margin-top:22px">Platform picture</h2>
          <p class="muted">The picture in the sidebar logo and the browser-tab icon (a square image works best: PNG, JPG, WebP or SVG, under 500 KB).</p>
          <div class="logo-row">
            <span class="logo-prev" id="logoPrev"></span>
            <label class="btn">${ic('external', 15)} Upload picture<input type="file" id="setLogo" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" hidden></label>
            <button class="btn" type="button" id="setLogoDel">Remove picture</button>
          </div>
          <div class="form-err" id="logoErr" hidden></div>
          <h2 style="margin-top:22px">Mode</h2>
          <div class="seg" id="setMode">
            <button type="button" data-mode="light" class="${draft.mode !== 'dark' ? 'on' : ''}">☀ Light</button>
            <button type="button" data-mode="dark" class="${draft.mode === 'dark' ? 'on' : ''}">☾ Dark</button>
          </div>
          <h2 style="margin-top:22px">Colours</h2>
          <p class="muted">Pick a part, then pick its colour from the presets, the wheel or the exact-colour box. Each part can have its own colour; "Default" puts it back.</p>
          <div class="parts" id="setParts">${PARTS.map(([k, l]) => `<button type="button" class="part" data-part="${k}"><span class="part-dot" data-dot="${k}"></span>${esc(l)}${k === 'primary' ? '' : `<span class="part-def" data-def="${k}" title="Back to the default colour">Default</span>`}</button>`).join('')}</div>
          <div class="swatches" id="setSwatches">${THEMES.map(([n, c]) => `<button type="button" class="swatch" data-c="${c}" title="${n}" style="background:${c}"></button>`).join('')}</div>
          <div class="wheel-row">
            <div class="wheel" id="setWheel" title="Click anywhere on the wheel to pick a colour"><span class="wheel-dot" id="wheelDot"></span></div>
            <div class="wheel-side">
              <label class="field">Shade<input type="range" id="setShade" min="20" max="60" value="${shade}"></label>
              <label class="field">Exact colour<span class="row" style="gap:8px"><input type="color" id="setColor" value="${esc(draft.primary)}"><input class="input" id="setHex" value="${esc(draft.primary)}" maxlength="7" style="width:110px"></span></label>
              <div class="preview" id="setPreview"><span class="btn btn-primary sm">Main button</span><span class="btn btn-apply sm">Apply</span><span class="btn btn-applied sm">✓ Applied</span><span class="chip on">Selected</span></div>
            </div>
          </div>
          <h2 style="margin-top:22px">Text and shape</h2>
          <div class="set-field"><span class="set-l">Font</span>
            <select class="input" id="setFont" style="width:auto">${FONTS.map((f) => `<option value="${f}" ${(draft.font || 'Inter') === f ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('')}</select></div>
          <div class="set-field"><span class="set-l">Text size</span>
            <input type="range" id="setScale" min="85" max="125" value="${draft.fontScale || 100}" style="width:220px"><span id="setScaleV">${draft.fontScale || 100}%</span></div>
          <div class="set-field"><span class="set-l">Corner roundness</span>
            <input type="range" id="setRadius" min="0" max="22" value="${Number.isFinite(draft.radius) ? draft.radius : 12}" style="width:220px"><span id="setRadiusV">${Number.isFinite(draft.radius) ? draft.radius : 12}px</span></div>
          <div class="row" style="justify-content:space-between;margin-top:20px">
            <button class="btn" type="button" id="setReset">Reset to default</button>
            <button class="btn btn-primary" type="button" id="setSave">${ic('check', 15)} Save settings</button>
          </div>
          <div class="form-err" id="setErr" hidden></div>
        </div>
        <div class="card card-pad set-sec" data-sec="pw">
          <h2>Admin password</h2>
          <p class="muted">Used for Settings, Add Links, See Links and connecting accounts.</p>
          <form id="setPw" class="modal-form" autocomplete="off">
            <label class="field">Current password<input class="input" name="current" type="password" autocomplete="current-password" required></label>
            <label class="field">New password (8+ characters)<input class="input" name="next" type="password" autocomplete="new-password" minlength="8" required></label>
            <label class="field">Repeat the new password<input class="input" name="next2" type="password" autocomplete="new-password" required></label>
            <div class="form-err" id="setPwErr" hidden></div>
            <div class="row" style="justify-content:flex-end"><button class="btn btn-primary" type="submit">Change password</button></div>
          </form>
        </div>
      </div>
    </div>`;
    // Section tabs (remembered while the page is open).
    const showSec = (sec) => {
      settingsSec = sec;
      $$('#setTabs button').forEach((b) => b.classList.toggle('on', b.dataset.sec === sec));
      $$('.set-sec').forEach((c) => { c.hidden = c.dataset.sec !== sec; });
    };
    $('#setTabs').onclick = (e) => { const b = e.target.closest('[data-sec]'); if (b) showSec(b.dataset.sec); };
    showSec(settingsSec);
    renderJobSettings();
    loadAccounts(); // fills Link accounts

    // The part being coloured (Main colour, Apply buttons, Sidebar...). Unset parts use the theme's default.
    let part = 'primary';
    const PART_VAR = { primary: '--primary', accent: '--accent', applied: '--applied', sidebar: '--side-bg', page: '--bg', card: '--surface', text: '--text' };
    const shownColour = (k) => {
      if (draft[k]) return draft[k];
      const v = getComputedStyle(document.documentElement).getPropertyValue(PART_VAR[k]).trim();
      return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : (k === 'applied' ? '#dc2626' : '#888888');
    };
    const setPart = (v) => { draft[part] = v; preview(); };
    const preview = () => {
      applyBranding(draft); // live preview on the whole page; only kept if saved
      const cur = shownColour(part);
      $('#setColor').value = cur;
      $('#setHex').value = cur;
      $$('#setSwatches .swatch').forEach((s) => s.classList.toggle('on', s.dataset.c === draft[part]));
      $$('#setMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === draft.mode));
      $$('#setParts .part').forEach((b) => b.classList.toggle('on', b.dataset.part === part));
      $$('#setParts [data-dot]').forEach((d) => { d.style.background = shownColour(d.dataset.dot); });
      $$('#setParts [data-def]').forEach((d) => { d.hidden = !draft[d.dataset.def]; });
      const lp = $('#logoPrev');
      lp.innerHTML = draft.logo ? `<img src="${draft.logo}" alt="">` : esc(platformName().split(/\s+/).slice(0, 2).map((w) => w[0]).join(''));
      $('#setLogoDel').hidden = !draft.logo;
    };
    preview();
    $('#setName').oninput = (e) => { draft.name = e.target.value; };
    $('#setMode').onclick = (e) => { const b = e.target.closest('[data-mode]'); if (b) { draft.mode = b.dataset.mode; preview(); } };
    $('#setParts').onclick = (e) => {
      const d = e.target.closest('[data-def]');
      if (d) { e.stopPropagation(); delete draft[d.dataset.def]; preview(); return; }
      const b = e.target.closest('[data-part]');
      if (b) { part = b.dataset.part; preview(); }
    };
    $('#setSwatches').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) setPart(b.dataset.c); };
    $('#setColor').oninput = (e) => setPart(e.target.value);
    $('#setHex').onchange = (e) => { const v = e.target.value.trim(); if (/^#[0-9a-f]{6}$/i.test(v)) setPart(v.toLowerCase()); };
    $('#setFont').onchange = (e) => { draft.font = e.target.value; preview(); };
    $('#setScale').oninput = (e) => { draft.fontScale = Number(e.target.value); $('#setScaleV').textContent = `${draft.fontScale}%`; preview(); };
    $('#setRadius').oninput = (e) => { draft.radius = Number(e.target.value); $('#setRadiusV').textContent = `${draft.radius}px`; preview(); };
    // Platform picture: read the file, shrink big pictures to 256 px so they stay small.
    $('#setLogo').onchange = (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      const err = $('#logoErr');
      err.hidden = true;
      if (!f) return;
      if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(f.type)) { err.textContent = 'Pick a PNG, JPG, WebP, GIF or SVG picture'; err.hidden = false; return; }
      const r = new FileReader();
      r.onload = () => {
        const url = String(r.result);
        if (f.type === 'image/svg+xml') {
          if (url.length > 700000) { err.textContent = 'That picture is too big (keep it under 500 KB)'; err.hidden = false; return; }
          draft.logo = url; preview(); return;
        }
        const img = new Image();
        img.onload = () => {
          const s = Math.min(256, Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = s; c.height = s;
          const k = s / Math.max(img.width, img.height);
          c.getContext('2d').drawImage(img, (s - img.width * k) / 2, (s - img.height * k) / 2, img.width * k, img.height * k);
          draft.logo = c.toDataURL('image/png');
          preview();
        };
        img.onerror = () => { err.textContent = 'That file could not be read as a picture'; err.hidden = false; };
        img.src = url;
      };
      r.readAsDataURL(f);
    };
    $('#setLogoDel').onclick = () => { delete draft.logo; preview(); };
    let last = null; // last point picked on the wheel (hue, saturation)
    const pickWheel = (ev) => {
      const w = $('#setWheel').getBoundingClientRect();
      const x = ev.clientX - (w.left + w.width / 2);
      const y = ev.clientY - (w.top + w.height / 2);
      const r = Math.min(1, Math.hypot(x, y) / (w.width / 2));
      const hue = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360; // 0° at the top, clockwise (matches the gradient)
      last = { hue, sat: Math.round(r * 100), x, y };
      draft[part] = hslHex(hue, last.sat, shade);
      const dot = $('#wheelDot');
      dot.style.left = `calc(50% + ${x}px)`;
      dot.style.top = `calc(50% + ${y}px)`;
      dot.hidden = false;
      preview();
    };
    const wheel = $('#setWheel');
    let dragging = false;
    wheel.onpointerdown = (e) => { dragging = true; wheel.setPointerCapture(e.pointerId); pickWheel(e); };
    wheel.onpointermove = (e) => { if (dragging) pickWheel(e); };
    wheel.onpointerup = () => { dragging = false; };
    $('#setShade').oninput = (e) => { shade = Number(e.target.value); if (last) setPart(hslHex(last.hue, last.sat, shade)); };
    $('#setReset').onclick = () => {
      for (const k of Object.keys(draft)) delete draft[k];
      Object.assign(draft, BRAND_DEFAULT);
      $('#setName').value = draft.name;
      $('#setFont').value = 'Inter';
      $('#setScale').value = 100; $('#setScaleV').textContent = '100%';
      $('#setRadius').value = 12; $('#setRadiusV').textContent = '12px';
      preview();
    };
    $('#setSave').onclick = async () => {
      const err = $('#setErr');
      err.hidden = true;
      if (!draft.name.trim()) { err.textContent = 'The platform name cannot be empty'; err.hidden = false; return; }
      const password = await askPassword('the settings');
      if (password == null) return;
      try {
        const body = { password, name: draft.name, mode: draft.mode, primary: draft.primary, font: draft.font || 'Inter', fontScale: draft.fontScale || 100, radius: Number.isFinite(draft.radius) ? draft.radius : 12, logo: draft.logo || '' };
        for (const k of ['accent', 'applied', 'sidebar', 'page', 'card', 'text']) body[k] = draft[k] || ''; // '' = default
        const saved = await api('/admin/branding', { method: 'POST', body });
        brand = { ...BRAND_DEFAULT, ...saved };
        try { localStorage.setItem('jbp.brand', JSON.stringify(brand)); } catch { /* private mode */ }
        applyBranding();
        setCrumbs([platformName(), 'Settings']);
        toast('Settings saved for the whole platform', { type: 'ok' });
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    };
    $('#setPw').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target.elements;
      const err = $('#setPwErr');
      err.hidden = true;
      if (f.next.value !== f.next2.value) { err.textContent = 'The two new passwords are different'; err.hidden = false; return; }
      try {
        const r = await api('/admin/password', { method: 'POST', body: { current: f.current.value, next: f.next.value } });
        adminToken.set(r.token);
        e.target.reset();
        toast('Admin password changed', { type: 'ok' });
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    };
  }

  // Clicking Add Links / See Links / Settings in the menu always asks for the password, even when
  // already on that page.
  for (const r of ADMIN_ROUTES) {
    document.querySelector(`#nav a[data-route="${r}"]`)?.addEventListener('click', () => {
      unlocked[r] = false;
      if (currentRoute === r) setTimeout(router, 0);
    });
  }
  function router() {
    // Leaving an admin page locks it: the password is asked again next time.
    const h0 = location.hash || '';
    const here = h0.startsWith('#/links') ? 'links' : h0.startsWith('#/add') ? 'add' : h0.startsWith('#/settings') ? 'settings' : h0.startsWith('#/bonus/links') ? 'bonuslinks' : '';
    for (const r of ADMIN_ROUTES) if (r !== here) unlocked[r] = false;
    if (here !== 'settings') applyBranding(brand); // drop an unsaved colour preview
    closePopover();
    const h = location.hash || '#/jobs';
    if (h === '#/jobs' || h === '#/' || h === '#') return go('jobs', renderJobBoard);
    if (h === '#/opened') return go('opened', renderOpened);
    if (h === '#/add') return go('add', renderAddLinks);
    if (h === '#/daily' || h.startsWith('#/daily/')) return go('daily', renderDaily);
    if (h === '#/links' || h.startsWith('#/links/')) return go('links', renderSeeLinks);
    if (h === '#/settings') return go('settings', renderSettings);
    if (h.startsWith('#/bonus/links')) return go('bonuslinks', renderBonusLinks);
    if (h === '#/bonus') return go('bonus', renderJobBoard);
    if (h === '#/other') { location.hash = '#/guide'; return; } // Other Roles was replaced by the User Guide
    if (h === '#/guide') return go('guide', renderGuide);
    location.hash = '#/jobs';
  }

  // ================= job board =================
  const CHIPS = [
    { key: 'hours', icon: 'clock', label: 'Posted', type: 'single', options: [['all', 'All'], ['today', 'Today'], ['1', 'Past hour'], ['3', 'Past 3 hours'], ['12', 'Past 12 hours'], ['24', 'Past 24 hours'], ['48', 'Past 48 hours'], ['72', 'Past 3 days'], ['96', 'Past 4 days'], ['120', 'Past 5 days'], ['144', 'Past 6 days'], ['168', 'Past 7 days']] },
    { key: 'countries', icon: 'globe', label: 'Country', type: 'multi', facet: 'countries', options: [['US', 'United States'], ['CA', 'Canada']] },
    { key: 'sources', icon: 'database', label: 'Source', type: 'multi', facet: 'sources', options: Object.entries(SRC).map(([k, v]) => [k, v.name]) },
    { key: 'types', icon: 'briefcase', label: 'Type', type: 'multi', facet: 'types', options: [['Full-time', 'Full-time'], ['Part-time', 'Part-time'], ['Contract', 'Contract'], ['Internship', 'Internship']] },
    { key: 'salaryMin', icon: 'dollar', label: 'Salary', type: 'single', options: [[0, 'Any salary'], [80000, '$80k+'], [100000, '$100k+'], [120000, '$120k+'], [150000, '$150k+'], [200000, '$200k+']] },
    { key: 'company', icon: 'building', label: 'Company', type: 'text', placeholder: 'e.g. Reddit' },
    // Jobs are labelled for these; remote only (no Workplace filter: hybrid / on-site are never fetched).
    { key: 'clearance', icon: 'bookmark', label: 'Clearance', type: 'single', options: [['', 'Clearance: any'], ['no', 'Clearance: No'], ['yes', 'Clearance: Yes']] },
    { key: 'drug', icon: 'zap', label: 'Drug test', type: 'single', options: [['', 'Drug test: any'], ['no', 'Drug test: No'], ['yes', 'Drug test: Yes']] },
    { key: 'gov', icon: 'globe', label: 'Government job', type: 'single', options: [['', 'Government job: any'], ['no', 'Government job: No'], ['yes', 'Government job: Yes']] },
  ];
  const chipActive = (c, f) => {
    const v = f[c.key];
    if (c.type === 'multi') return v.length > 0;
    if (c.type === 'text') return Boolean(v);
    return String(v) !== String(DEFAULT_FILTERS[c.key]);
  };
  function chipText(c, f) {
    const v = f[c.key];
    if (c.key === 'hours') {
      const n = state.addedCounts?.[String(v)] ?? (String(v) === 'all' ? state.addedCounts?.['168'] : undefined);
      return `${(c.options.find((o) => String(o[0]) === String(v)) || [0, c.label])[1]}${n != null ? ` (${n.toLocaleString()})` : ''}`;
    }
    if (c.type === 'single' && chipActive(c, f)) return (c.options.find((o) => String(o[0]) === String(v)) || [0, c.label])[1];
    if (c.type === 'text' && v) return `${c.label}: ${v}`;
    return c.label;
  }
  // Workplace filter: only on Other Roles (hybrid / on-site jobs are only there).
  const WORKPLACE_CHIP = { key: 'workplace', icon: 'pin', label: 'Workplace', type: 'multi', facet: 'workplace', options: [['Remote', 'Remote'], ['Hybrid', 'Hybrid'], ['Onsite', 'On-site']] };
  /** Bonus Links' own filter values (separate from the main board's). */
  const bonusFilters = () => ({ ...state.filters, hours: state.bonusHours || 'all', focus: state.bonusFocus || '', countries: state.bonusCountries || [] });
  function renderChips() {
    if (!$('#chips')) return;
    if (currentRoute === 'bonus') { // Bonus Links: Data Engineer, Posted (date) and Country (its own values)
      const hc = CHIPS.find((x) => x.key === 'hours');
      const cc = CHIPS.find((x) => x.key === 'countries');
      const fb = bonusFilters();
      const on = fb.focus === 'data';
      const ctyOn = fb.countries.length > 0;
      $('#chips').innerHTML = `<button type="button" class="chip chip-focus ${on ? 'on' : ''}" data-focus="data" aria-pressed="${on}" title="Data &amp; AI jobs. They appear only when this is on.">${ic(on ? 'check' : 'database', 14)}<span>Data Engineer</span></button>`
        + `<button type="button" class="chip active" data-chip="hours">${ic(hc.icon, 15)}<span>${esc(chipText(hc, fb))}</span><span class="chev"></span></button>`
        + `<button type="button" class="chip ${ctyOn ? 'active' : ''}" data-chip="countries">${ic(cc.icon, 15)}<span>${esc(chipText(cc, fb))}</span>${ctyOn ? `<span class="count">${fb.countries.length}</span><span class="x" data-clear="countries" title="Clear">${ic('x', 12)}</span>` : '<span class="chev"></span>'}</button>`;
      return;
    }
    const f = state.filters;
    const dataOn = f.focus === 'data';
    const focusChip = `<button type="button" class="chip chip-focus ${dataOn ? 'on' : ''}" data-focus="data" aria-pressed="${dataOn}" title="Data &amp; AI jobs (Data Engineer, Data Scientist, Data Analyst, AI / ML, LLM, MLOps, NLP, Computer Vision…). They appear only when this is on.">${ic(dataOn ? 'check' : 'database', 14)}<span>Data Engineer</span></button>`;
    // Applied / Not applied (this laptop): click one to filter, click it again to show all.
    const ap = f.applied || '';
    const freshChip = `<button type="button" class="chip chip-applied ${ap === 'yes' ? 'on' : ''}" data-applied="yes" aria-pressed="${ap === 'yes'}" title="Only jobs you clicked Apply on (this laptop)">${ic('check', 14)}<span>Applied</span></button>`
      + `<button type="button" class="chip chip-notapplied ${ap === 'no' ? 'on' : ''}" data-applied="no" aria-pressed="${ap === 'no'}" title="Only jobs you haven't applied to yet (this laptop)">${ic(ap === 'no' ? 'check' : 'external', 14)}<span>Not applied</span></button>`;
    $('#chips').innerHTML = `<span class="chip active" title="Always on: United States &amp; Canada, the employer's own apply page, never Easy Apply">${ic('globe', 15)} US/CA · Direct apply · No Easy Apply</span>` + (currentRoute === 'other' ? '' : focusChip) + freshChip + CHIPS.map((c) => {
      const act = chipActive(c, f);
      const clearable = act && c.key !== 'hours';
      return `<button type="button" class="chip ${act || c.key === 'hours' ? 'active' : ''}" data-chip="${c.key}">${ic(c.icon, 15)}<span>${esc(chipText(c, f))}</span>${c.type === 'multi' && act ? `<span class="count">${f[c.key].length}</span>` : ''}${clearable ? `<span class="x" data-clear="${c.key}" title="Clear">${ic('x', 12)}</span>` : '<span class="chev"></span>'}</button>`;
    }).join('') + `<button class="chip-link" id="clearAll" type="button">${ic('x', 14)} Clear all</button><button class="chip-link" id="reloadJobs" type="button" title="Reload list">${ic('refresh', 15)}</button>`;
  }
  function applyFilters() {
    LS.set('filters3', state.filters);
    renderChips();
    loadJobs(true);
  }
  function onChipsClick(e) {
    const clr = e.target.closest('[data-clear]');
    if (clr) { e.stopPropagation(); if (currentRoute === 'bonus') state.bonusCountries = []; else state.filters[clr.dataset.clear] = structuredClone(DEFAULT_FILTERS[clr.dataset.clear]); applyFilters(); return; }
    if (e.target.closest('#clearAll')) { state.filters = { ...structuredClone(DEFAULT_FILTERS), hours: state.filters.hours }; if ($('#q')) $('#q').value = ''; applyFilters(); return; }
    if (e.target.closest('#reloadJobs')) { loadJobs(true); return; }
    const apChip = e.target.closest('[data-applied]');
    if (apChip) { const v = apChip.dataset.applied; state.filters.applied = state.filters.applied === v ? '' : v; applyFilters(); return; }
    if (e.target.closest('[data-focus]')) {
      if (currentRoute === 'bonus') state.bonusFocus = state.bonusFocus === 'data' ? '' : 'data';
      else state.filters.focus = state.filters.focus === 'data' ? '' : 'data';
      applyFilters(); return;
    }
    if (e.target.closest('[data-fresh]')) { state.filters.fresh = !state.filters.fresh; applyFilters(); return; }
    const b = e.target.closest('[data-chip]');
    if (!b) return;
    openChipPopover(b, [...CHIPS, WORKPLACE_CHIP].find((x) => x.key === b.dataset.chip));
  }
  function openChipPopover(anchor, c) {
    const f = currentRoute === 'bonus' ? bonusFilters() : state.filters;
    const counts = (c.facet && state.facets?.[c.facet]) || {};
    if (c.key === 'hours') {
      // Compact grid (not a long list): each option with its number of jobs, e.g. "Today (162)".
      const ac = { ...(state.addedCounts || {}) };
      if (ac.all == null && ac['168'] != null) ac.all = ac['168'];
      openPopover(anchor, `<div class="pop-title">${esc(c.label)}</div><div class="pop-grid">${c.options.map(([v, l]) => {
        const on = String(currentRoute === 'bonus' ? (state.bonusHours || 'all') : f.hours) === String(v);
        return `<button type="button" class="pop-cell ${on ? 'on' : ''}" data-v="${esc(v)}">${esc(l)} <span class="n">(${(ac[v] ?? 0).toLocaleString()})</span></button>`;
      }).join('')}</div>`, (el) => {
        el.onclick = (ev) => {
          const b = ev.target.closest('[data-v]');
          if (!b) return;
          if (currentRoute === 'bonus') state.bonusHours = b.dataset.v; else state.filters.hours = b.dataset.v;
          closePopover();
          applyFilters();
        };
      });
      return;
    }
    if (c.type === 'single') {
      openPopover(anchor, `<div class="pop-title">${esc(c.label)}</div>${c.options.map(([v, l]) => { const on = String(f[c.key]) === String(v); return `<button class="pop-opt ${on ? 'on' : ''}" data-v="${esc(v)}">${on ? ic('check', 15) : '<span style="width:15px;display:inline-block"></span>'} ${esc(l)}</button>`; }).join('')}`, (el) => {
        el.onclick = (ev) => {
          const b = ev.target.closest('[data-v]');
          if (!b) return;
          state.filters[c.key] = typeof DEFAULT_FILTERS[c.key] === 'number' ? Number(b.dataset.v) : b.dataset.v;
          closePopover();
          applyFilters();
        };
      });
    } else if (c.type === 'multi') {
      openPopover(anchor, `<div class="pop-title">${esc(c.label)}</div>${c.options.map(([v, l]) => `<label class="pop-opt"><input type="checkbox" value="${esc(v)}" ${f[c.key].includes(v) ? 'checked' : ''}> ${esc(l)}<span class="n">${counts[v] || 0}</span></label>`).join('')}<div class="pop-foot"><button class="btn sm btn-ghost" data-reset type="button">Reset</button><button class="btn sm btn-primary" data-apply type="button">Apply</button></div>`, (el) => {
        const setMulti = (v) => { if (currentRoute === 'bonus' && c.key === 'countries') state.bonusCountries = v; else state.filters[c.key] = v; };
        el.querySelector('[data-reset]').onclick = () => { setMulti([]); closePopover(); applyFilters(); };
        el.querySelector('[data-apply]').onclick = () => { setMulti($$('input:checked', el).map((i) => i.value)); closePopover(); applyFilters(); };
      });
    } else if (c.type === 'text') {
      openPopover(anchor, `<div class="pop-title">${esc(c.label)}</div><form class="pop-pad"><input class="input" name="v" placeholder="${esc(c.placeholder)}" value="${esc(f[c.key])}" autocomplete="off"><div class="row" style="justify-content:flex-end"><button type="button" class="btn sm btn-ghost" data-reset>Clear</button><button class="btn sm btn-primary" type="submit">Apply</button></div></form>`, (el) => {
        const form = el.querySelector('form');
        form.elements.v.focus();
        form.onsubmit = (ev) => { ev.preventDefault(); state.filters[c.key] = form.elements.v.value.trim(); closePopover(); applyFilters(); };
        el.querySelector('[data-reset]').onclick = () => { state.filters[c.key] = ''; closePopover(); applyFilters(); };
      });
    }
  }

  async function renderJobBoard() {
    const bonus = currentRoute === 'bonus';
    const other = currentRoute === 'other';
    setCrumbs([platformName(), bonus ? 'Bonus Links' : other ? 'Other Roles' : 'Job Board']);
    const sorts = [['newest', 'Newest'], ['salary', 'Salary']];
    main.innerHTML = `<div class="board ${bonus ? 'bonus-board' : ''}" id="board">
      ${other ? '<div class="other-warn" role="alert"><div class="other-warn-big">⚠ DO NOT APPLY TO ANY OF THESE IF THEY DO NOT FIT YOUR PROFILE</div><div class="other-warn-small">These are <strong>the other role types you listed</strong> (React Native, Flutter, Web3, Gameplay, IoT, ERP / SAP, Internal Tools...; the full list is in Settings > Searches), not your main roles: fully remote jobs in the US and Canada, posted in the last 7 days, each with the employer\'s own apply link (never Easy Apply). They are not page-checked. Read each job carefully and apply only if it really matches your skills and experience.</div></div>' : ''}
      ${!bonus && !other ? '<div class="board-note ok">✓ ALL THESE JOBS ARE FILTERED AND CHECKED, READY FOR BIDDING</div>' : ''}
      ${bonus ? `${bonusTabs('jobs')}<div class="board-note info">★ ALL THESE JOBS ARE GOOD FOR APPLYING. THIS IS AN ALTERNATIVE TO THE JOB BOARD</div><p class="bonus-intro">Remote jobs with your titles, posted in the last 7 days, that were fetched but <strong>are not on the job board</strong>. Each has the employer's own apply link and shows why it wasn't added (for example its page check failed or it's still waiting to be checked), so check the page before applying. Never Easy Apply. Newest to oldest.</p>` : ''}
      ${bonus ? '<div class="chips" id="chips"></div>' : `<label class="searchbar">${ic('search', 18)}<input id="q" type="search" placeholder='Search by title, company, skill or location, e.g. "Full Stack", "React", "Toronto"' value="${esc(state.filters.q)}" autocomplete="off"><kbd>/</kbd></label>
      <div class="chips" id="chips"></div>`}
      <div id="banners"></div>
      <div class="board-grid full">
        <section>
          <div class="list-head"><span id="count">Loading jobs…</span>${bonus ? '<span class="muted small">Newest to oldest</span>' : `<div class="seg" id="sort">${sorts.map(([k, l]) => `<button type="button" data-sort="${k}" class="${state.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div>`}</div>
          <div class="job-list" id="jobList"></div>
          <div id="pagerBar"></div>
        </section>
      </div>
    </div>`;
    renderChips();
    $('#chips')?.addEventListener('click', onChipsClick);
    let deb;
    $('#q')?.addEventListener('input', (e) => {
      clearTimeout(deb);
      deb = setTimeout(() => { state.filters.q = e.target.value.trim(); LS.set('filters3', state.filters); loadJobs(true); }, 250);
    });
    $('#sort')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sort]');
      if (!b) return;
      state.sort = b.dataset.sort;
      LS.set('sort', state.sort);
      $$('#sort button').forEach((x) => x.classList.toggle('on', x === b));
      loadJobs(true);
    });
    $('#jobList').addEventListener('click', onListClick);
    // Middle-click ("open in new tab") on an Apply link also counts as applied.
    $('#jobList').addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const a = e.target.closest('a[data-act="apply"]');
      const card = a && a.closest('.job-card');
      const job = card && state.jobs.find((j) => j.id === card.dataset.id);
      if (job) applyTo(job);
    });
    $('#pagerBar').addEventListener('click', (e) => {
      const pg = e.target.closest('[data-page]');
      if (pg && !pg.disabled) goToPage(Number(pg.dataset.page));
    });
    $('#banners').addEventListener('click', (e) => {
      if (e.target.closest('[data-connect-li]')) { settingsSec = 'accounts'; location.hash = '#/settings'; } // linking accounts is in Settings > Link accounts
    });
    await loadJobs(true);
  }

  function renderBanners() {
    const box = $('#banners');
    if (!box) return;
    const li = state.linkedin || {};
    const liAcct = state.accounts.find((a) => a.id === 'linkedin');
    const out = [];
    const waiting = (li.pending || 0) + (state.verifier?.waiting || 0) + (state.pageCheck?.waiting || 0);
    if (waiting && currentRoute === 'bonus') out.push(`<div class="banner">${ic('refresh', 16, li.paused ? '' : 'spin')}<span class="grow">Checking <strong>${waiting.toLocaleString()}</strong> more job${waiting === 1 ? '' : 's'}: each apply link is opened to confirm it is the original job page, shows the description, scrolls and has a working Apply form, and is <strong>confirmed remote</strong> (and labelled for clearance, drug test, government). Each one moves to the Job Board as soon as it passes every check; until then it stays here.</span></div>`);
    if (li.unresolved && liAcct && !liAcct.connected) out.push(`<div class="banner warn">${ic('link', 16)}<span class="grow"><strong>${li.unresolved}</strong> LinkedIn job${li.unresolved === 1 ? '' : 's'} apply on the company's own site, but LinkedIn only shows that link when you're signed in.</span><button class="btn sm btn-google" type="button" data-connect-li>${GOOGLE} Connect LinkedIn</button></div>`);
    box.innerHTML = out.join('');
  }

  const isNarrow = () => window.matchMedia('(max-width: 900px)').matches;
  let loadToken = 0;
  const PAGE_SIZE = 30;
  /** reset=true: back to page 1 (new filters). reset=false: reload the current page. */
  async function loadJobs(reset) {
    const list = $('#jobList');
    if (!list) return;
    if (reset) {
      state.page = 1;
      list.innerHTML = Array.from({ length: 5 }, () => '<div class="skel skel-card"></div>').join('');
    }
    const f = state.filters;
    // Jobs this laptop already opened are left out (the list never leaves this laptop except for this request).
    const params = {
      q: f.q, hours: f.hours, sources: f.sources.join(','), countries: f.countries.join(','), types: f.types.join(','),
      salaryMin: f.salaryMin || '', company: f.company, status: f.status, sort: state.sort, page: state.page, pageSize: PAGE_SIZE,
      focus: f.focus || '', fresh: '', applied: f.applied || '',
      workplace: (f.workplace || []).join(','), clearance: f.clearance || '', drug: f.drug || '', gov: f.gov || '',
      bonus: currentRoute === 'bonus' ? '1' : '',
      other: currentRoute === 'other' ? '1' : '',
    };
    params.workplace = ''; // remote only everywhere (no Workplace filter)
    if (currentRoute === 'bonus') { // no filters there: all of them, newest to oldest
      for (const k of Object.keys(params)) if (!['page', 'pageSize', 'bonus'].includes(k)) delete params[k];
      const fb = bonusFilters();
      Object.assign(params, { hours: fb.hours, focus: fb.focus, countries: fb.countries.join(','), sort: 'newest' });
    }
    const token = ++loadToken;
    let data;
    try {
      try {
        data = await api('/jobs/query', { method: 'POST', body: params });
      } catch (e) {
        if (!/not found/i.test(e.message)) throw e;
        // Older server without /jobs/query: fetch normally and hide opened jobs here.
        const { exclude, ...rest } = params;
        data = await api('/jobs?' + new URLSearchParams(rest));
        const skip = new Set(exclude);
        const before = data.jobs.length;
        data.jobs = data.jobs.filter((j) => !skip.has(j.id));
        data.total = Math.max(0, data.total - (before - data.jobs.length));
      }
    } catch (e) {
      if (token === loadToken) list.innerHTML = `<div class="card"><div class="empty"><h3>Couldn't load jobs</h3><p>${esc(e.message)}</p></div></div>`;
      return;
    }
    if (token !== loadToken || !$('#jobList')) return;
    // The current page went past the end (jobs expired / were dismissed): step back.
    const lastPage = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
    if (state.page > lastPage) { state.page = lastPage; return loadJobs(false); }
    state.jobs = data.jobs;
    state.total = data.total;
    state.facets = data.facets;
    // "Today (162)": refresh the Added chip when the numbers change.
    if (JSON.stringify(data.addedCounts || {}) !== JSON.stringify(state.addedCounts || {})) {
      state.addedCounts = data.addedCounts || {};
      if (!$('.popover:not([hidden])')) renderChips();
    }
    state.linkedin = data.linkedin;
    state.verifier = data.verifier;
    state.pageCheck = data.pageCheck;
    updateCount();
    renderList();
    renderBanners();
    if (!state.jobs.some((j) => j.id === state.selectedId)) {
      state.selectedId = state.jobs[0]?.id || null;
      if (!isNarrow()) renderDetail();
    } else if (reset && !isNarrow()) renderDetail();
  }

  function goToPage(n) {
    const last = Math.max(1, Math.ceil(state.total / PAGE_SIZE));
    state.page = Math.min(last, Math.max(1, n));
    const list = $('#jobList');
    if (list) list.scrollTop = 0;
    loadJobs(false);
  }

  function pagerHTML() {
    const last = Math.max(1, Math.ceil(state.total / PAGE_SIZE));
    if (last <= 1) return '';
    const p = state.page;
    // Page numbers: first, last, and a window around the current page.
    const nums = [...new Set([1, p - 2, p - 1, p, p + 1, p + 2, last])].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
    let prev = 0;
    const parts = [];
    for (const n of nums) {
      if (n - prev > 1) parts.push('<span class="pg-gap">…</span>');
      parts.push(`<button type="button" class="pg-num ${n === p ? 'on' : ''}" data-page="${n}" ${n === p ? 'aria-current="page"' : ''}>${n}</button>`);
      prev = n;
    }
    const from = (p - 1) * PAGE_SIZE + 1;
    const to = Math.min(state.total, p * PAGE_SIZE);
    return `<nav class="pager" aria-label="Pages">
      <button type="button" class="btn sm" data-page="${p - 1}" ${p <= 1 ? 'disabled' : ''}>‹ Previous</button>
      <span class="pg-nums">${parts.join('')}</span>
      <button type="button" class="btn sm btn-primary" data-page="${p + 1}" ${p >= last ? 'disabled' : ''}>Next ›</button>
      <span class="pg-info">${from}–${to} of ${state.total.toLocaleString()}</span>
    </nav>`;
  }
  const updateCount = () => {
    const c = $('#count');
    if (c) c.textContent = `${state.total.toLocaleString()} ${currentRoute === 'bonus' ? 'bonus ' : ''}job${state.total === 1 ? '' : 's'} found`;
    if (currentRoute === 'other') { const no = $('#navOther'); if (no) no.textContent = state.total ? state.total.toLocaleString() : ''; return; }
    if (currentRoute === 'bonus') { const nb = $('#navBonus'); if (nb) nb.textContent = state.total ? state.total.toLocaleString() : ''; return; }
    boardLoaded = true;
    setBoardCounts(state.total);
  };

  function emptyJobs() {
    const neverFetched = state.status && !state.status.lastRun;
    const filtered = CHIPS.some((c) => c.key !== 'hours' && c.key !== 'status' && chipActive(c, state.filters)) || state.filters.q;
    return `<div class="card"><div class="empty"><span class="empty-ic">${ic('briefcase', 24)}</span>
      <h3>${neverFetched ? 'No jobs fetched yet' : 'No jobs match'}</h3>
      <p>${neverFetched ? 'Run the first fetch to pull remote US and Canada jobs posted in the past 24 hours.' : filtered ? 'Try removing some filters or widening the time window.' : 'Nothing new with a company-site link in this window yet. The platform fetches again every hour.'}</p>
      <div class="row" style="justify-content:center">${filtered ? '<button class="btn" type="button" data-clear-all>Clear filters</button>' : ''}<button class="btn btn-primary" type="button" data-fetch>${ic('refresh')} Fetch now</button></div>
    </div></div>`;
  }

  // ---- laptop hardware profile (same in Chrome, Edge, Firefox… on one laptop) ----
  // Used only to recognise the same laptop across browsers when it uses the online link (where the
  // server can't see a MAC address). Browser-specific details (user agent, zoom…) are left out.
  let profilePromise = null;
  function laptopProfile() {
    if (!profilePromise) profilePromise = (async () => {
      const parts = [];
      const s = window.screen;
      parts.push(`${s.width}x${s.height}`, s.colorDepth, Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.hardwareConcurrency || 0, navigator.platform || '', navigator.maxTouchPoints || 0);
      // Graphics chip: vendor + family only (browsers report the exact model differently).
      try {
        const gl = document.createElement('canvas').getContext('webgl');
        const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
        const r = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '').toLowerCase().replace(/\((r|tm)\)/g, '');
        const vendor = (r.match(/intel|nvidia|amd|apple|qualcomm|microsoft/) || ['?'])[0];
        const family = (r.match(/uhd|iris|xe|hd graphics|geforce|rtx|gtx|quadro|radeon|vega|m1|m2|m3|m4|adreno|basic render/) || ['?'])[0];
        parts.push(`${vendor} ${family}`);
      } catch { parts.push('gpu?'); }
      // Which common system fonts are installed (the same for every browser on the laptop).
      const fonts = ['Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia', 'Corbel', 'Segoe UI', 'Segoe Print', 'Bahnschrift', 'Ink Free', 'Gabriola', 'Arial Nova', 'Aptos', 'Helvetica Neue', 'Menlo', 'Ubuntu', 'Fira Code', /* not Roboto / Noto Sans: some browsers bundle them */ 'JetBrains Mono', 'Source Code Pro', 'Lato', 'Open Sans', 'Montserrat', 'Comic Sans MS', 'Impact', 'Lucida Console', 'Palatino Linotype', 'Franklin Gothic Medium', 'Leelawadee UI'];
      try {
        const c = document.createElement('canvas').getContext('2d');
        const txt = 'mmmmmmmmmmlli1WQ@#';
        const base = {};
        for (const b of ['monospace', 'serif', 'sans-serif']) { c.font = `32px ${b}`; base[b] = c.measureText(txt).width; }
        parts.push(fonts.filter((f) => ['monospace', 'serif', 'sans-serif'].some((b) => { c.font = `32px '${f}', ${b}`; return c.measureText(txt).width !== base[b]; })).join(','));
      } catch { parts.push('fonts?'); }
      // Short, non-reversible code (FNV-1a hash, two rounds).
      const str = parts.join('|');
      const fnv = (seed) => { let h = seed >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0'); };
      return fnv(2166136261) + fnv(84696351) + fnv(3166136261) + fnv(1234567891);
    })();
    return profilePromise;
  }

  // ---- "Jobs opened": kept per LAPTOP. The server identifies the laptop by its network MAC
  // address, so every browser on the same laptop shares one list; other laptops have their own. ----
  const opened = {
    list: [],
    companies: {}, // companies opened on this laptop in the last 14 days: { key: { name, lastOpenedAt, until } }
    device: null,
    pending: new Set(), // opened just now, not yet confirmed by the server
    all() { const m = {}; for (const o of this.list) m[o.id] = o; return m; },
    has(id) { return this.pending.has(id) || this.list.some((o) => o.id === id); },
    apply(d) {
      this.device = d;
      const before = JSON.stringify([this.list.map((o) => o.id), Object.keys(this.companies)]);
      this.list = d.opened || [];
      this.companies = d.companies || {};
      // The board may have been drawn before this laptop's list arrived (page load / another browser):
      // redraw so "✓ Applied · countdown" shows on the job AND on the same company's other jobs.
      if (before !== JSON.stringify([this.list.map((o) => o.id), Object.keys(this.companies)]) && isBoardRoute() && boardLoaded) renderList();
      for (const o of this.list) this.pending.delete(o.id);
      updateOpenedCount();
    },
    async load() {
      try {
        // Send this laptop's hardware profile so every browser on the same laptop shares one list.
        this.apply(await api('/device/identify', { method: 'POST', body: { fp: await laptopProfile() } }));
        await this.importLocal();
      } catch { /* server unreachable: keep what we have */ }
    },
    /** Older versions kept the list in this browser only: move it onto this laptop's MAC-based list once. */
    async importLocal() {
      const local = Object.values(LS.get('opened', {}));
      const hidden = Object.keys(LS.get('openedHidden', {}));
      if (!local.length && !hidden.length) return;
      this.apply(await api('/device/opened/import', { method: 'POST', body: { items: local, hidden } }));
      LS.set('opened', {});
      LS.set('openedHidden', {});
    },
    async mark(job) {
      this.pending.add(job.id);
      updateOpenedCount();
      try {
        const r = await api('/device/opened', { method: 'POST', body: { jobId: job.id } });
        this.apply(r);
        return r;
      } catch (e) { this.pending.delete(job.id); fail(e); return null; }
    },
    /** keepHidden: stay off the board too (× / Clear list); false: back to the board. */
    async remove(id, keepHidden = false) {
      this.apply(await api(`/device/opened/${encodeURIComponent(id)}${keepHidden ? '?keepHidden=1' : ''}`, { method: 'DELETE' }));
    },
    async clear() { this.apply(await api('/device/opened/clear', { method: 'POST' })); },
  };
  function updateOpenedCount() {
    const ids = new Set([...opened.list.map((o) => o.id), ...opened.pending]);
    const el = $('#navOpened');
    if (el) el.textContent = ids.size ? ids.size.toLocaleString() : '';
  }
  /** Jobs opened just now whose save is still in flight (the server already excludes the rest). */
  const openedIds = () => [...opened.pending];
  const deviceLabel = () => {
    const d = opened.device;
    if (!d) return 'this laptop';
    return d.mac ? `this laptop (MAC ${d.mac})` : 'this browser on your laptop';
  };

  /**
   * This laptop opened the job's apply link: save it to this laptop's list (by MAC address).
   * The job STAYS on the board with an amber "✓ Applied · 13d 23h" countdown, and is listed in
   * "Jobs Opened". Other jobs from the same company also turn amber. No pop-up message.
   */
  function markOpened(job) {
    const saving = opened.mark(job); // marks it as opened right away (pending), so it recolours instantly
    setTimeout(async () => {
      refreshCard(state.jobs.find((x) => x.id === job.id) || job);
      await saving;
      if (isBoardRoute()) renderList(); // this company's other jobs turn amber too
    }, 0);
  }

  // ---- 14-day company reminder ----
  /** "13d 22h" / "5h 12m" left until the date. */
  function timeLeft(untilIso) {
    const ms = Date.parse(untilIso) - Date.now();
    if (ms <= 0) return 'ready';
    const d = Math.floor(ms / 864e5);
    const h = Math.floor((ms % 864e5) / 36e5);
    const m = Math.floor((ms % 36e5) / 6e4);
    return d > 0 ? `${d}d ${h}h` : `${h}h ${m}m`;
  }
  /** The reminder for this job's company on this laptop, or null. */
  const companyCooldown = (j) => {
    const c = opened.companies[j.companyKey];
    return c && Date.parse(c.until) > Date.now() ? c : null;
  };
  // Tick every countdown on screen once a minute; when one runs out, redraw so the row turns normal.
  setInterval(() => {
    let expired = false;
    $$('[data-until]').forEach((el) => {
      const left = timeLeft(el.dataset.until);
      if (left === 'ready') expired = true; else el.textContent = left;
    });
    if (expired) { opened.load().then(() => { if (isBoardRoute()) renderList(); if (currentRoute === 'opened') renderOpened(); }); }
  }, 60000);

  // Compact one-row card: ~15 fit on screen before scrolling.
  function jobCard(j) {
    const sal = salaryText(j);
    const url = safeUrl(j.applyUrl);
    const wasOpened = opened.has(j.id);
    // Only the exact job clicked on this laptop turns red ("Applied"); other jobs from the same company are unaffected.
    const mine = wasOpened ? (opened.list.find((o) => o.id === j.id) || { openedAt: new Date().toISOString() }) : null;
    const sub = [`<strong>${esc(j.company)}</strong>`, timeAgo(j.postedAt || j.firstSeenAt), j.location && esc(j.location), sal && esc(sal), j.employmentType && esc(j.employmentType), `${({ Remote: 'Remote', Hybrid: 'Hybrid', Onsite: 'On-site' })[j.workplace] || 'On-site'}${j.country ? ` · ${esc(j.country)}` : ''}`].filter(Boolean).join(' · ');
    // Labels: workplace, and red tags when the job mentions a clearance, a drug test or government work.
    const tags = [`<span class="wp-tag wp-${esc(j.workplace || 'Onsite')}">${({ Remote: 'Remote', Hybrid: 'Hybrid', Onsite: 'On-site' })[j.workplace] || 'On-site'}</span>`,
      j.flags?.clearance && '<span class="flag-tag" title="Mentions a security clearance">Clearance</span>',
      j.flags?.drugTest && '<span class="flag-tag" title="Mentions a drug test">Drug test</span>',
      j.flags?.government && '<span class="flag-tag" title="Government employer or government work">Government</span>'].filter(Boolean).join('');
    // Bonus Links: why the job didn't make it onto the board.
    const why = j.bonusReason && currentRoute === 'bonus' ? `<span class="bonus-why" title="Why this job is not on the job board">${esc(j.bonusReason)}</span> ` : '';
    return `<article class="job-card compact ${j.id === state.selectedId ? 'sel' : ''} ${wasOpened ? 'opened' : ''}" data-id="${j.id}">
      ${logo(j)}
      <div class="jc-main"><h3 title="${esc(j.title)}">${tags}${esc(j.title)}</h3><div class="jc-sub">${why}${sub}</div></div>
      ${url ? `<span class="apply-host" title="${esc(url)}">${esc(hostLabel(url))}</span>` : ''}
      ${j.status ? statusPill(j.status) : !url ? '' : wasOpened
        ? `<a class="btn btn-applied sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-act="apply" title="You applied to this job on this laptop ${esc(timeAgo(mine.openedAt))}. Click to open the application again.">${ic('check', 13)} Applied</a>`
        : `<a class="btn btn-apply sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-act="apply" title="Open the application page">${ic('external', 13)} Apply</a>`}
      <button class="icon-btn dismiss" type="button" data-act="dismiss" title="Not interested">${ic('x', 15)}</button>
    </article>`;
  }

  function renderList() {
    const list = $('#jobList');
    if (!list) return;
    const bar = $('#pagerBar');
    if (!state.jobs.length) { list.innerHTML = emptyJobs(); if (bar) bar.innerHTML = ''; return; }
    list.innerHTML = state.jobs.map(jobCard).join('');
    // Previous / page numbers / Next are pinned under the list, always visible (no need to scroll down).
    if (bar) bar.innerHTML = pagerHTML();
  }
  function refreshCard(job) {
    const el = $(`.job-card[data-id="${job.id}"]`);
    if (el) el.outerHTML = jobCard(job);
  }

  function onListClick(e) {
    const pg = e.target.closest('[data-page]');
    if (pg) { if (!pg.disabled) goToPage(Number(pg.dataset.page)); return; }
    if (e.target.closest('[data-fetch]')) { fetchNow(); return; }
    if (e.target.closest('[data-clear-all]')) { state.filters = { ...structuredClone(DEFAULT_FILTERS), hours: state.filters.hours }; if ($('#q')) $('#q').value = ''; applyFilters(); return; }
    const card = e.target.closest('.job-card');
    if (!card) return;
    const job = state.jobs.find((j) => j.id === card.dataset.id);
    if (!job) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'dismiss') { setStatus(job, 'dismissed'); return; }
    if (act === 'apply') { applyTo(job); return; }
    // No detail panel: clicking anywhere else on the row just highlights it.
    state.selectedId = job.id;
    $$('.job-card').forEach((c) => c.classList.toggle('sel', c.dataset.id === job.id));
  }

  // The Apply button is a real link: the browser itself opens the job in a normal full-size tab
  // (never a pop-up window), exactly as the job site serves it. Here we only record that it was opened.
  function applyTo(job) {
    if (safeUrl(job.applyUrl)) markOpened(job);
  }

  const r2label = (s) => (s === 'none' ? 'Status cleared' : `Marked as ${STATUS[s].toLowerCase()}`);
  async function setStatus(job, status) {
    const prev = job.status || null;
    try {
      const r = await api(`/jobs/${job.id}/status`, { method: 'POST', body: { status } });
      job.status = r.status;
    } catch (e) { fail(e); return false; }

    const hideNow = status === 'dismissed' && !['dismissed', 'all'].includes(state.filters.status);
    const idx = state.jobs.indexOf(job);
    if (hideNow && idx >= 0) {
      state.jobs.splice(idx, 1);
      state.total = Math.max(0, state.total - 1);
      if (state.selectedId === job.id) {
        state.selectedId = state.jobs[Math.min(idx, state.jobs.length - 1)]?.id || null;
        if (isNarrow()) $('#board')?.classList.remove('show-detail'); else renderDetail();
      }
      renderList();
      updateCount();
    } else {
      refreshCard(job);
      if (state.selectedId === job.id && isBoardRoute()) renderDetail();
    }
    return true;
  }

  async function renderDetail() {
    const col = $('#detailCol');
    if (!col) return;
    const id = state.selectedId;
    if (!id) {
      col.innerHTML = `<div class="detail"><div class="empty"><span class="empty-ic">${ic('briefcase', 24)}</span><h3>No job selected</h3><p>Pick a job from the list to see the full details.</p></div></div>`;
      return;
    }
    col.innerHTML = `<div class="detail"><div class="d-head"><div class="skel" style="height:60px"></div><div class="skel" style="height:42px;width:60%"></div></div><div class="d-body">${'<div class="skel" style="height:14px"></div>'.repeat(9)}</div></div>`;
    let j;
    try {
      j = await api(`/jobs/${id}`);
    } catch (e) {
      if (id === state.selectedId) col.innerHTML = `<div class="detail"><div class="empty"><h3>Couldn't load this job</h3><p>${esc(e.message)}</p></div></div>`;
      return;
    }
    if (id !== state.selectedId || !$('#detailCol')) return;
    const listJob = state.jobs.find((x) => x.id === id);
    if (listJob && listJob.status !== j.status) { listJob.status = j.status; refreshCard(listJob); }
    col._job = j;
    col.innerHTML = detailHTML(j);
  }

  function detailHTML(j) {
    const sal = salaryText(j);
    const url = safeUrl(j.applyUrl);
    const facts = [['Posted', `${timeAgo(j.postedAt || j.firstSeenAt)}${j.postedAt ? ` (${fmtDateTime(j.postedAt)})` : ''}`], ['Workplace', 'Fully remote'], ['Country', COUNTRY[j.country]], ['Employment', j.employmentType], ['Salary', sal], ['Seniority', j.seniority], ['Location', j.location], ['Apply on', url && hostLabel(url)]].filter((f) => f[1]);
    return `<div class="detail">
      <div class="d-head">
        <div class="d-title">${logo(j, true)}<div class="grow" style="min-width:0"><h2>${esc(j.title)}</h2><div class="d-sub"><strong>${esc(j.company)}</strong><span>·</span><span>Posted ${timeAgo(j.postedAt || j.firstSeenAt)}</span>${j.location ? `<span>·</span><span>${esc(j.location)}</span>` : ''}</div></div><button class="icon-btn mobile-only" type="button" data-act="close" aria-label="Close">${ic('x', 18)}</button></div>
        <div class="d-actions">
          ${url ? (opened.has(j.id)
            ? `<a class="btn btn-opened lg opened" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-act="apply" title="Opened on this laptop. Click to open again.">${ic('check', 16)} Opened · ${esc(hostLabel(url))}</a>`
            : `<a class="btn btn-apply lg" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-act="apply">${ic('external', 16)} Apply on ${esc(hostLabel(url))}</a>`) : ''}
        </div>
        <div class="also"><span>Found on</span>${srcBadge(j.source, true)}${(j.alsoOn || []).map((a) => srcBadge(a.source, true)).join('')}</div>
      </div>
      <div class="d-body">
        ${facts.length ? `<div class="facts">${facts.map(([k, v]) => `<div class="fact"><small>${k}</small><span>${esc(v)}</span></div>`).join('')}</div>` : ''}
        ${(j.skills || []).length ? `<div class="d-section"><h4>Skills mentioned</h4><div class="jc-skills">${j.skills.map((s) => `<span class="skill">${esc(s)}</span>`).join('')}</div></div>` : ''}
        <div class="d-section"><h4>Job description</h4>${j.descriptionHtml ? `<div class="desc">${j.descriptionHtml}</div>` : `<p class="muted">No description was captured for this posting.${url ? ` <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary);font-weight:600">Read it on ${esc(hostLabel(url))} →</a>` : ''}</p>`}</div>
      </div>
    </div>`;
  }

  function detailJob() {
    const j = $('#detailCol')?._job;
    if (!j) return null;
    return state.jobs.find((x) => x.id === j.id) || j;
  }
  function onDetailClick(e) {
    const col = $('#detailCol');
    if (e.target === col) { $('#board').classList.remove('show-detail'); return; }
    const a = e.target.closest('[data-act]');
    const job = detailJob();
    if (!a || !job) return;
    switch (a.dataset.act) {
      case 'close': $('#board').classList.remove('show-detail'); break;
      case 'apply-raw': markOpened(job); break;
      case 'apply': markOpened(job); break;
      case 'applied': setStatus(job, 'applied'); break;
      case 'save': setStatus(job, job.status === 'saved' ? 'none' : 'saved'); break;
      case 'dismiss': setStatus(job, job.status === 'dismissed' ? 'none' : 'dismissed'); break;
      default: break;
    }
  }
  function onDetailChange(e) {
    const sel = e.target.closest('[data-status-select]');
    const job = detailJob();
    if (sel && job) setStatus(job, sel.value);
  }

  // ================= jobs opened (this laptop only) =================
  async function renderOpened() {
    setCrumbs([platformName(), 'Jobs Opened']);
    await opened.load(); // always fresh: another browser on this laptop may have added jobs
    if (currentRoute !== 'opened') return;
    const items = [...opened.list].sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt));
    const d = opened.device;
    main.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>${ic('check', 22)} Jobs opened</h1>
        <p>Jobs whose apply link was opened on <strong>${esc(deviceLabel())}</strong>, newest first. On the job board only that job's button turns red: "✓ Applied".
        The list is tied to the laptop's network MAC address, so it's the same in Chrome, Edge or any other browser on this laptop. Other laptops keep their own list.</p>
        ${d && !d.mac ? '<p class="note" style="margin-top:8px">You are using the platform through its online link, where a laptop\'s MAC address can\'t be seen. Your Applied list is private to this browser on your laptop: nobody else sees it, and you don\'t see anyone else\'s. (Using a different browser gives a separate list.)</p>' : ''}</div>
        ${items.length ? `<button class="btn" type="button" id="clearOpened">${ic('trash')} Clear list</button>` : ''}</div>
      ${items.length ? `<div class="card opened-list" id="openedList">${items.map((o) => `
        <div class="opened-row" data-id="${esc(o.id)}">
          ${logo({ company: o.company, companyLogo: o.companyLogo })}
          <div class="jc-main"><h3 title="${esc(o.title)}">${esc(o.title)}</h3>
            <div class="jc-sub">${esc(o.company)} · opened ${timeAgo(o.openedAt)} (${fmtDateTime(o.openedAt)})${o.times > 1 ? ` · ${o.times} times` : ''}</div></div>
          ${o.url ? `<span class="apply-host">${esc(hostLabel(o.url))}</span>` : ''}
          ${o.url ? `<a class="btn btn-opened sm" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer" data-reopen>${ic('external', 13)} Open again</a>` : ''}
          <span class="btn btn-applied sm" style="pointer-events:none">${ic('check', 13)} Applied</span>
          <button class="btn sm" type="button" data-restore title="Remove the Applied mark from this job">Unmark</button>
          <button class="icon-btn" type="button" data-remove title="Remove from this list (stays off the board)">${ic('x', 15)}</button>
        </div>`).join('')}</div>`
        : `<div class="card"><div class="empty"><span class="empty-ic">${ic('check', 24)}</span><h3>No jobs opened on this laptop yet</h3><p>When you click Apply on a job, its button turns red ("✓ Applied") and it is listed here.</p><a class="btn btn-primary" href="#/jobs">Go to job board</a></div></div>`}
    </div>`;
    const list = $('#openedList');
    list?.addEventListener('click', async (e) => {
      const row = e.target.closest('.opened-row');
      if (!row) return;
      const o = opened.all()[row.dataset.id];
      try {
        if (e.target.closest('[data-remove]')) { await opened.remove(row.dataset.id, true); renderOpened(); return; }
        if (e.target.closest('[data-reopen]') && o) {
          // The job may have expired from the platform already; the link still opens either way.
          api('/device/opened', { method: 'POST', body: { jobId: o.id } }).then((dv) => { opened.apply(dv); renderOpened(); }).catch(() => {});
        }
        if (e.target.closest('[data-restore]') && o) { await opened.remove(o.id); renderOpened(); }
      } catch (err) { fail(err); }
    });
    const clearBtn = $('#clearOpened');
    clearBtn?.addEventListener('click', async () => {
      if (clearBtn.dataset.armed) { try { await opened.clear(); } catch (err) { fail(err); } renderOpened(); return; }
      clearBtn.dataset.armed = '1';
      clearBtn.innerHTML = `${ic('trash')} Click again to clear`;
      clearBtn.classList.add('btn-danger');
      setTimeout(() => { if (clearBtn.isConnected) { delete clearBtn.dataset.armed; clearBtn.innerHTML = `${ic('trash')} Clear list`; clearBtn.classList.remove('btn-danger'); } }, 4000);
    });
  }
  // Coming back to this tab: another browser/tab on the same laptop may have opened jobs meanwhile.
  window.addEventListener('focus', () => {
    opened.load().then(() => {
      if (isBoardRoute()) loadJobs(false);
      if (currentRoute === 'opened') renderOpened();
    });
  });

  // ================= init =================
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeModal(); closePopover(); $('#board')?.classList.remove('show-detail'); closeSidebar(); }
    if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && $('#q')) { e.preventDefault(); $('#q').focus(); }
  });
  // Keep the LinkedIn banner / counts fresh while the background checker runs.
  setInterval(() => { if (isBoardRoute() && state.linkedin?.pending && !$('.popover:not([hidden])')) loadJobs(false); }, 60000);
  // Real time: the Posted windows (Today, past hour ... past 7 days) move with the clock, so refresh the
  // board and the counts every 30 seconds; jobs whose posting gets too old drop off by themselves.
  setInterval(() => { if (isBoardRoute() && document.visibilityState === 'visible' && !$('.popover:not([hidden])') && !$('#q:focus')) loadJobs(false); }, 30000);

  // ---- size the page to the window ----
  // Laptops often run Windows at 125–150% display scaling, which leaves far less room than a 1920-wide
  // screen. Pick the largest size (up to 112.5%) at which the whole board fits the window: all
  // filters, the full job rows with their Apply buttons, and the sidebar without scrolling.
  function fitToWindow() {
    const w = document.documentElement.clientWidth;
    const h = window.innerHeight;
    let z = Math.min(1.125, w / 1380, h / 700);
    if (w <= 900 || document.documentElement.classList.contains('phone')) z = 1; // phones / narrow windows: normal size, page scrolls
    z = Math.max(0.68, z);
    z *= (Number(shownBrand.fontScale) || 100) / 100; // Settings > Appearance > Text size
    document.documentElement.style.setProperty('--ui-zoom', z.toFixed(3));
  }
  fitToWindow();
  window.addEventListener('resize', fitToWindow);

  hydrateIcons();
  // Live US Eastern clock in the sidebar (updates every 15s).
  const tickClock = () => { const el = $('#fcClock'); if (el) el.textContent = `Now: ${fmtClock(new Date())}`; };
  tickClock();
  setInterval(tickClock, 15000);
  opened.load(); // this laptop's "Jobs Opened" list (identified by MAC address on the server)
  loadAccounts();
  refreshStatus();
  window.addEventListener('hashchange', router);
  router();
})();
