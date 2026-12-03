'use strict';
const store = require('./store');

// A job is kept only if its title contains one of these (case-insensitive; "-", "/" and spaces are equivalent).
const TITLE_KEYWORDS = ['Full Stack', 'Front End', 'Java', 'Developer', '.NET', 'JavaScript', 'TypeScript', 'React', 'C#', 'Python',
  'Software Engineer', 'Senior Web Developer', 'Full-Stack Developer', 'Senior Software Engineer', 'Web Developer', 'ML Engineer',
  'Senior Frontend Product Engineer', 'ML', 'Senior Front-End Developer', 'Software Engineer II', 'Senior Backend Engineer',
  'Senior Software Developer', 'Senior Full Stack Engineer', 'AI Engineer', 'Software Developer', 'AI/ML Engineer', 'AI Software Engineer',
  'Senior Software Engineer, AI', 'Senior AI Full Stack Engineer', 'Sr Data Scientist', 'Staff Platform Engineer', 'Infrastructure Engineer',
  'Backend Engineer', 'Forward Deployed', 'Senior Software', 'AI / ML Engineer', 'Senior AI', 'Staff Data', 'Frontend Engineer',
  'Data Scientist', 'Cloud', 'Staff Data Platform Engineer', 'Data Engineer', 'Machine Learning', 'DevOps Engineer', 'Senior Machine Learning',
  'Founding Platform Engineer', 'Senior Engineer', 'Frontend', 'Platform Engineer', 'Principal Engineer', 'Engineering Manager',
  'Deployment Engineer', 'Product Engineer', 'Quality Engineer', 'Software Verification', 'Staff Engineer', 'AI', 'FullStack Engineer',
  'Software Development', 'Systems Engineer', 'Full-Stack Engineer',
  // Data / AI focus titles (also used by the "Data Engineer" filter on the board).
  'Senior AI Engineer', 'Machine Learning Engineer', 'MLOps Engineer', 'Senior AI/ML Engineer', 'Senior Applied AI Engineer',
  'Applied AI Engineer', 'Full Stack AI Engineer', 'Senior Agentic AI Engineer', 'Agentic AI Engineer'];

// The "Data Engineer" filter: the user's Data & AI title list (server/data-titles.js, 2026-12-02). These jobs
// show on the Job Board / Bonus Links ONLY when that filter is on; otherwise the board shows the other jobs.
const DATA_TITLES = require('./data-titles');
const DATA_FOCUS_TITLES = DATA_TITLES.ALL;

// Broad searches sent to each job site; results are then narrowed by TITLE_KEYWORDS.
const SEARCH_KEYWORDS = ['Software Engineer', 'Software Developer', 'Full Stack', 'Frontend Engineer', 'Backend Engineer', 'Web Developer',
  'Java Developer', '.NET Developer', 'Python Developer', 'React Developer', 'Data Engineer', 'Data Scientist', 'Machine Learning Engineer',
  'AI Engineer', 'DevOps Engineer', 'Platform Engineer', 'Cloud Engineer', 'Engineering Manager', 'Quality Engineer', 'Systems Engineer',
  'MLOps Engineer', 'Applied AI Engineer', 'Agentic AI Engineer',
  // Broad software engineering (2026-11-26: all software-engineering roles, not only the listed titles).
  'Site Reliability Engineer', 'SDET', 'QA Automation Engineer', 'iOS Engineer', 'Android Engineer', 'Mobile Engineer',
  'Embedded Software Engineer', 'Analytics Engineer',
  // The user's full Software Engineering titles list (2026-11-26): families not covered by the searches above.
  'Application Developer', 'Mobile Developer', 'Game Developer', 'Firmware Engineer', 'Node.js Developer', 'C++ Developer',
  'Blockchain Developer', 'LLM Engineer', 'Generative AI Engineer', 'Computer Vision Engineer', 'Robotics Software Engineer',
  'Distributed Systems Engineer', 'Forward Deployed Engineer', 'API Engineer', 'Software Development Manager', 'Lead Software Engineer',
  // Second list (2026-11-26): QA / build / systems, language specialists, data / database, research, cloud.
  'Founding Engineer', 'Quality Assurance Engineer', 'Performance Engineer', 'Release Engineer', 'Compiler Engineer', 'Integration Engineer',
  'Golang Developer', 'Rust Engineer', 'PHP Developer', 'Ruby on Rails Developer', 'Kotlin Developer', 'Swift Developer', 'Scala Engineer',
  'TypeScript Developer', 'ETL Developer', 'Database Engineer', 'Big Data Engineer', 'Research Scientist', 'Applied Scientist',
  'Robotics Engineer', 'Kubernetes Engineer', 'Production Engineer'];
// Data & AI priority titles (2026-12-02) not already searched above.
for (const k of DATA_TITLES.PRIORITY) if (!SEARCH_KEYWORDS.some((x) => x.toLowerCase() === k.toLowerCase())) SEARCH_KEYWORDS.push(k);

const DEFAULTS = {
  searchKeywords: SEARCH_KEYWORDS,
  fetchTime: '07:00',          // local time in `timezone` (hourly: only the minutes are used)
  frequency: '1h',             // 1h | 6h | 12h | daily
  timezone: 'America/New_York', // US Eastern (EST/EDT): schedule + all displayed times
  retentionHours: 168,         // jobs posted in the past 7 days are fetched and shown (editable in Settings: 1-14 days)
  maxPagesPerQuery: 4,         // pages per source per search query
  maxQueries: 200,             // cap on keyword x country searches per run (69 keywords x 2 countries = 138)
  sources: {
    careers: true, linkedin: true, jobright: true, remoteyeah: true, workable: true, himalayas: false, jobicy: true, jobspresso: true, jobharbor: true,
    // Off: no direct company apply link (Himalayas' apply redirect is closed by robots.txt, YC needs a YC
    // sign-in, We Work Remotely shows no company link). Turn on in Settings if that changes.
    remoteok: true, weworkremotely: false, remotive: true, workingnomads: true, ycombinator: false, simplify: false, mygreenhouse: true, smartrecruiters: true,
  },
  // What counts as a job worth showing. Applied when jobs come in and on the board.
  criteria: {
    countries: ['US', 'CA'],     // United States + Canada
    remoteOnly: true,            // PERMANENT (user, 2026-11-27): remote jobs only; hybrid / on-site are never fetched or kept
    excludeEasyApply: true,      // drop LinkedIn Easy Apply postings
    externalOnly: true,          // direct apply only: the link must open the employer's own application page (user, 2026-11-26)
    titleKeywords: TITLE_KEYWORDS,
    // Titles containing any of these words are never added (user's list, 2026-11-26; editable in Settings).
    extraTitles: [],             // Settings > Searches > "Also always accept" (added by the admin)
    excludeWords: ['Security', 'Technical', 'Consultant', 'Consulting', 'Member', 'Design', 'Designer', 'Digital', 'Untitled', 'Tax',
      'Operations', 'Salesforce', 'Architect', 'Architecture', 'Sales', 'Account', 'Accounting', 'Accountant', 'Director', 'Chief',
      'VP', 'SVP', 'EVP', 'AVP', 'Vice President', 'President', 'Intern', 'Internship', 'Co-op'],
  },
};
const COUNTRIES = ['US', 'CA'];

function badRequest(msg) {
  const e = new Error(msg);
  e.status = 400;
  return e;
}

function getSettings() {
  const s = store.db.settings || {};
  return {
    ...DEFAULTS,
    ...s,
    sources: { ...DEFAULTS.sources, ...(s.sources || {}) },
    criteria: { ...DEFAULTS.criteria, ...(s.criteria || {}), remoteOnly: true }, // remote only, permanently
  };
}

function clampInt(v, min, max, name) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${name} must be a whole number between ${min} and ${max}`);
  return n;
}

function cleanList(v, max) {
  if (!Array.isArray(v)) throw badRequest('Expected a list');
  const seen = new Set();
  return v.map((x) => String(x).trim().slice(0, 80)).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, max);
}

const normTitle = (s) => ` ${String(s || '').toLowerCase().replace(/[-_/,()|–—]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

// An engineering role word. Keywords that are only a skill/topic ("Cloud", "AI", "Java", "Senior AI")
// count only when the title also names one of these roles.
const ROLE_RE = /(?<![a-z])(engineer|engineering|engineers|developer|developers|development|programmer|scientist|swe|sde|sre|devops|tech lead|d[ée]veloppeur(?:\(se\)|se)?)(?![a-z])/;
// Never a fit, whatever matched: recruiting, sales/account roles, training/tutoring, annotation...
const HARD_NO_RE = /(?<![a-z])(recruit\w*|evangelist|talent acquisition|sourcer|account executive|account manager|sales (rep|representative|development|executive|manager)|business development|trainer|tutor|teacher|professor|instructor|annotator|annotation|labeler|rater|nurse|customer success|customer support)(?![a-z])/;
// Topic-only matches ("Cloud", "AI", "Machine Learning"...) also must not be one of these roles.
const NOT_ENGINEERING_RE = /(?<![a-z])(sales|marketing|writer|writing|content|editor|copywriter|support specialist|evaluator|consultant|analyst|architect|technician|administrator|coordinator|representative|specialist|director|program lead|product owner|governance|enablement|intern)(?![a-z])/;

// Titles containing any of these words are never added (user's list, 2026-11-26). Whole words;
// "Design" also covers Designer, "Account" covers Accounts / Accounting, "Intern" covers Internship
// (but not "Internal").
// Built from Settings > Job rules > "Never add titles containing" (cached until the list changes).
let excludedCache = { key: null, re: null };
function excludedTitleRe() {
  const words = getSettings().criteria.excludeWords || [];
  if (excludedCache.key === words) return excludedCache.re; // same list object: nothing changed (fast path)
  const parts = words.map((w) => normTitle(w).trim()).filter(Boolean).map((w) => `${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)?`);
  excludedCache = { key: words, re: parts.length ? new RegExp('(?<![a-z])(' + parts.join('|') + ')(?![a-z])') : null };
  return excludedCache.re;
}
// Clearly a software role (the broad rule: every one of these is added, not only the listed titles).
const SOFTWARE_ROLE_RE = /(?<![a-z])(software (engineers?|engineering|developers?|development)|developers?|programmers?|swe|sde|sdet|sre|site reliability|devops|devsecops|mlops|dataops|llmops|full ?stack|front ?end|back ?end|data (engineers?|scientists?|platform)|(machine learning|ml|ai|llm|nlp|computer vision|genai|generative ai|agentic ai|applied ai) (engineers?|scientists?|researchers?)|qa automation|test automation|automation engineers?|ios|android|mobile engineers?|web engineers?|platform engineers?|cloud engineers?|infrastructure engineers?|analytics engineers?|frontend|backend|fullstack)(?![a-z])/;
// Any engineering / science role: added when nothing in the title says it's non-software engineering.
const GENERIC_ROLE_RE = /(?<![a-z])(engineers?|engineering|scientists?|tech lead|technologist)(?![a-z])/;
// Engineering that isn't software: mechanical, civil, electrical, hardware, manufacturing, IT support...
const NON_SOFTWARE_RE = /(?<![a-z])(mechanical|civil|electrical|electronics?|chemical|structural|geotechnical|environmental|petroleum|mining|biomedical|aerospace|avionics|optical|photonics|materials?|packaging|manufacturing|process|industrial|hardware|rf|analog|mixed signal|asic|pcb|hvac|facilities|maintenance|field service|construction|automotive|power systems|nuclear|water|wastewater|transportation|traffic|survey|surveyor|estimator|drafter|cad|plumbing|piping|welding|reliability centered|network|telecom|voice|help ?desk|desktop|it support|support|solutions|customer|advocate|evangelist|developer relations|real estate|land|property|loan|mortgage|clinical|medical|biology|chemist|physicist|nurse|substation|transmission|commissioning|instrumentation|solar|hvdc|switchgear|protection and control|utility)(?![a-z])/;
// Scientist titles count only when they are data / ML / AI ones.
const SCIENTIST_OK_RE = /(?<![a-z])(data|machine learning|ml|ai|applied|research|computer|nlp|vision|decision|quantitative)(?![a-z])/;

/**
 * Is this one of the job titles you focus on?
 *  - the title must contain one of `keywords` (whole word; "-", "/" and spaces are equivalent;
 *    "FullStack" = "Full Stack", "Frontend" = "Front End");
 *  - if the matching keyword is only a skill/topic (no role word in it), the title must also name an
 *    engineering role (engineer / developer / programmer / scientist);
 *  - clearly non-engineering titles (sales, recruiting, trainer, writer, analyst, architect...) never match.
 * Empty keyword list = everything.
 */
// Other Roles role types (server/other-role-titles.js) vs. the user's main titles (the 164 + 130
// lists in server/job-titles.js). A title goes to Other Roles when the closest (longest) phrase it
// contains is one of the Other Roles types; when a main title fits as well or better, it stays main.
let otherPhrases = null;
let mainPhrases = null;
function isOtherRoleTitle(t) {
  if (!otherPhrases) {
    otherPhrases = require('./other-role-titles').map((x) => normTitle(x).trim()).filter(Boolean);
    mainPhrases = require('./job-titles').slice(1).flatMap((g) => g.titles).map((x) => normTitle(x).trim()).filter(Boolean);
  }
  const longest = (list) => list.reduce((m, p) => (t.includes(` ${p} `) && p.length > m ? p.length : m), 0);
  const o = longest(otherPhrases);
  return o > 0 && o > longest(mainPhrases);
}

// Keyword patterns built once per keyword list (building them on every call was a big CPU cost:
// tens of thousands of titles x 71 keywords).
const keywordCache = new WeakMap();
function compiledKeywords(keywords) {
  let c = keywordCache.get(keywords);
  if (c) return c;
  c = [];
  for (const k of keywords) {
    const n = normTitle(k).trim();
    if (!n) continue;
    c.push({
      n,
      re: new RegExp(`(?<![a-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9#+])`),
      compact: (n.includes(' ') || /stack|end/.test(n)) ? n.replace(/ /g, '') : null,
      role: ROLE_RE.test(n),
    });
  }
  keywordCache.set(keywords, c);
  return c;
}

const dataCache = new Map();
function isDataTitle(title) {
  const key = String(title || '');
  let v = dataCache.get(key);
  if (v !== undefined) return v;
  const t = normTitle(key);
  v = compiledKeywords(DATA_FOCUS_TITLES).some((k) => k.re.test(t) || (k.compact && t.replace(/ /g, '').includes(k.compact)));
  if (dataCache.size > 50000) dataCache.clear();
  dataCache.set(key, v);
  return v;
}

function titleMatches(title, keywords) {
  if (!keywords || !keywords.length) return true;
  const t = normTitle(title);
  if (HARD_NO_RE.test(t)) return false;
  // The never-add words always win (user, 2026-11-30), even over "Also always accept".
  const ex = excludedTitleRe();
  if (ex && ex.test(t)) return false;
  // The Data & AI list (2026-12-02) wins over the other-role list and the analyst / scientist limits.
  if (isDataTitle(title)) return true;
  // Settings > Searches > "Also always accept": titles the admin added by hand.
  if (keywords === TITLE_KEYWORDS) {
    for (const x of getSettings().criteria.extraTitles || []) {
      const n = normTitle(x).trim();
      if (n && t.includes(` ${n} `)) return true;
    }
    // Role types the user wants in Other Roles, not on the Job Board (2026-11-30).
    if (isOtherRoleTitle(t)) return false;
  }
  // Main list: ALL software-engineering jobs are added, not only the listed titles (2026-11-26).
  // (The "Data Engineer" chip passes its own short list and keeps the narrow match below.)
  if (keywords === TITLE_KEYWORDS) {
    if (NOT_ENGINEERING_RE.test(t.replace(/ database administrators? /g, " database engineer "))) return false;
    if (/ database administrators? /.test(t)) return true; // on the user's list (2026-11-26)
    if (SOFTWARE_ROLE_RE.test(t)) return true;
    // Just "software" ("Senior Software", "Staff Software, Payments"), as long as it isn't a product /
    // project / licence / support role.
    if (/(?<![a-z])software(?![a-z])/.test(t) && !/(?<![a-z])(product|project|program|marketing|licen[cs]e|licensing|asset|implementation|procurement|buyer|partnerships?|channel|renewals?|customer|support|manager)(?![a-z])/.test(t)) return true;
    if (GENERIC_ROLE_RE.test(t) && !NON_SOFTWARE_RE.test(t) && (!/scientist/.test(t) || SCIENTIST_OK_RE.test(t))) return true;
    if (NON_SOFTWARE_RE.test(t)) return false;
  }
  const tCompact = t.replace(/ /g, '');
  let strong = false; // matched one of your full role titles ("Software Engineer", "Data Scientist", "Developer"...)
  let weak = false; //   matched only a skill/topic ("Cloud", "AI", "Java", "Senior AI"...)
  for (const { n, re, compact, role } of compiledKeywords(keywords)) {
    const hit = re.test(t) || (compact && tCompact.includes(compact));
    if (!hit) continue;
    if (role) { strong = true; break; }
    weak = true;
  }
  if (strong) return true;
  return weak && ROLE_RE.test(t) && !NOT_ENGINEERING_RE.test(t);
}

function updateSettings(patch = {}) {
  const next = getSettings();
  if (patch.fetchTime !== undefined) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(patch.fetchTime)) throw badRequest('fetchTime must be HH:MM (24h)');
    next.fetchTime = patch.fetchTime;
  }
  if (patch.frequency !== undefined) {
    if (!['1h', '6h', '12h', 'daily'].includes(patch.frequency)) throw badRequest('frequency must be 1h, 6h, 12h or daily');
    next.frequency = patch.frequency;
  }
  if (patch.timezone !== undefined) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: patch.timezone }); } catch { throw badRequest(`Unknown timezone "${patch.timezone}"`); }
    next.timezone = patch.timezone;
  }
  if (patch.retentionHours !== undefined) next.retentionHours = clampInt(patch.retentionHours, 24, 24 * 14, 'retentionHours');
  if (patch.maxPagesPerQuery !== undefined) next.maxPagesPerQuery = clampInt(patch.maxPagesPerQuery, 1, 20, 'maxPagesPerQuery');
  if (patch.maxQueries !== undefined) next.maxQueries = clampInt(patch.maxQueries, 1, 200, 'maxQueries');
  if (patch.sources && typeof patch.sources === 'object') {
    for (const [k, v] of Object.entries(patch.sources)) {
      if (k in DEFAULTS.sources) next.sources[k] = Boolean(v);
    }
  }
  if (patch.criteria && typeof patch.criteria === 'object') {
    const c = patch.criteria;
    if (c.countries !== undefined) {
      if (!Array.isArray(c.countries)) throw badRequest('criteria.countries must be a list');
      const list = [...new Set(c.countries.map(String))].filter((x) => COUNTRIES.includes(x));
      if (!list.length) throw badRequest('Pick at least one country');
      next.criteria.countries = list;
    }
    for (const k of ['excludeEasyApply', 'externalOnly']) if (c[k] !== undefined) next.criteria[k] = Boolean(c[k]);
    next.criteria.remoteOnly = true; // remote only, permanently (not a setting any more)
    if (c.titleKeywords !== undefined) next.criteria.titleKeywords = cleanList(c.titleKeywords, 200);
    // 'default' = back to the built-in list.
    if (c.excludeWords === 'default') next.criteria.excludeWords = DEFAULTS.criteria.excludeWords;
    else if (c.excludeWords !== undefined) next.criteria.excludeWords = cleanList(c.excludeWords, 150);
    if (c.extraTitles !== undefined) next.criteria.extraTitles = cleanList(c.extraTitles, 300);
  }
  if (patch.searchKeywords === 'default') next.searchKeywords = DEFAULTS.searchKeywords;
  else if (patch.searchKeywords !== undefined) {
    const list = cleanList(patch.searchKeywords, 150);
    if (!list.length) throw badRequest('Add at least one search keyword');
    next.searchKeywords = list;
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const diff = {};
  for (const [k, v] of Object.entries(next)) {
    if (k === 'sources' || k === 'criteria') {
      const sub = {};
      for (const [k2, v2] of Object.entries(v)) if (!same(v2, DEFAULTS[k][k2])) sub[k2] = v2;
      if (Object.keys(sub).length) diff[k] = sub;
    } else if (!same(v, DEFAULTS[k])) diff[k] = v;
  }
  store.db.settings = diff;
  store.save();
  return next;
}

/** Does the title contain one of the never-add words (Settings > Job rules)? Used by every section. */
const hasExcludedWord = (title) => { const re = excludedTitleRe(); return Boolean(re && re.test(normTitle(title))); };
/** Is the title one of the Other Roles types the user listed (server/other-role-titles.js)? */
const isOtherRole = (title) => isOtherRoleTitle(normTitle(title)) && !hasExcludedWord(title);

module.exports = { getSettings, updateSettings, DEFAULTS, badRequest, COUNTRIES, titleMatches, DATA_FOCUS_TITLES, isDataTitle, hasExcludedWord, isOtherRole };
