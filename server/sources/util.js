'use strict';
const crypto = require('crypto');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpError(res, url, text) {
  const host = new URL(url).host;
  const challenged = res.headers.get('cf-mitigated') === 'challenge' || /<title>\s*Just a moment|cf-chl|_jr\/security\/challenge/i.test(text || '');
  let detail = '';
  if (challenged) detail = ' (blocked by a bot-protection challenge, requests need a real browser session)';
  else {
    try { const j = JSON.parse(text); detail = j.errorMsg || j.message || j.error ? ` (${j.errorMsg || j.message || j.error})` : ''; } catch { /* not JSON */ }
  }
  const e = new Error(`HTTP ${res.status} from ${host}${detail}`);
  e.status = res.status;
  e.challenged = challenged;
  // Auth / bot-wall failures will not fix themselves within a run: stop calling this source.
  e.fatal = challenged || res.status === 401 || res.status === 403;
  return e;
}

/** fetch() with timeout, retries on 429/5xx/network errors, and a browser-like UA. */
async function request(url, { method = 'GET', headers = {}, body, timeout = 20000, retries = 2, json = false } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', ...headers },
        body,
        signal: ctrl.signal,
        redirect: 'follow',
      });
      if (res.status === 429 || res.status >= 500) {
        const e = httpError(res, url, await res.text().catch(() => ''));
        e.fatal = false;
        if (attempt >= retries) throw e;
        lastErr = e;
        await sleep(2500 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw httpError(res, url, await res.text().catch(() => ''));
      // Reading the body has its own deadline too: a site that sends headers and then stalls can't hang a fetch.
      let bodyT;
      const bodyTimer = new Promise((_, rej) => { bodyT = setTimeout(() => { ctrl.abort(); rej(new Error(`Timed out reading ${new URL(url).host}`)); }, timeout); });
      bodyTimer.catch(() => {}); // never an unhandled rejection
      let text;
      try { text = await Promise.race([res.text(), bodyTimer]); } finally { clearTimeout(bodyT); }
      if (!json) return text;
      try { return JSON.parse(text); } catch {
        const ch = httpError(res, url, text);
        if (ch.challenged) throw ch;
        const e = new Error(`Expected JSON from ${new URL(url).host} but got "${text.slice(0, 60).replace(/\s+/g, ' ')}…" (login expired or endpoint changed?)`);
        e.status = 'badjson';
        e.fatal = true;
        throw e;
      }
    } catch (e) {
      lastErr = e.name === 'AbortError' ? new Error(`Timed out after ${timeout / 1000}s (${new URL(url).host})`) : e;
      if (e.status) throw lastErr;
      await sleep(1000 * (attempt + 1));
    } finally {
      clearTimeout(t);
    }
  }
  throw lastErr;
}

const clean = (s) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());
const hash = (s) => crypto.createHash('md5').update(String(s)).digest('hex').slice(0, 16);

/** Turn objects like {name:"Acme"} / ["Seattle","Remote"] into a display string. */
function str(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(str).filter(Boolean).join(' · ');
  if (typeof v === 'object') return str(v.name ?? v.label ?? v.title ?? v.displayName ?? v.city ?? '');
  return clean(v);
}

function decodeEntities(s) {
  return String(s)
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');
}

function stripHtml(html) {
  return clean(decodeEntities(String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d|div)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')));
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function textToHtml(t) {
  if (!String(t || '').trim()) return '';
  return String(t || '').trim().split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
}

/**
 * Allow-list HTML sanitizer: keeps only simple formatting tags with NO attributes,
 * escapes every other angle bracket, so the result is safe for innerHTML.
 */
const ALLOWED = new Set(['p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
function sanitizeHtml(html) {
  const kept = [];
  let s = String(html || '').replace(/\u0000/g, '')
    .replace(/<(script|style|iframe|noscript|template)[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(\/?)([a-z][a-z0-9]*)(\s[^<>]*)?\/?>/gi, (m, close, tag) => {
    tag = tag.toLowerCase();
    if (!ALLOWED.has(tag)) return ' ';
    kept.push(tag === 'br' ? '<br>' : `<${close}${tag}>`);
    return `\u0000${kept.length - 1}\u0000`;
  });
  s = s.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
  return s.replace(/[ \t]{2,}/g, ' ').trim();
}

function parseSalary(input) {
  if (!input) return null;
  const s = String(input).replace(/,/g, '');
  if (!/[$£€]|usd|cad|salary|\/\s*(yr|year|hr|hour)|\d\s*k\b/i.test(s)) return null;
  const currency = /C\$|CA\$|CAD/.test(s) ? 'CAD' : /£|GBP/.test(s) ? 'GBP' : /€|EUR/.test(s) ? 'EUR' : 'USD';
  const nums = [...s.matchAll(/(\d+(?:\.\d+)?)\s*([kK])?/g)]
    .map((m) => parseFloat(m[1]) * (m[2] ? 1000 : 1))
    .filter((n) => n >= 7);
  if (!nums.length) return null;
  const period = /hour|\/\s*hr\b|hourly/i.test(s) ? 'hour' : 'year';
  return { min: nums[0], max: nums[1] || nums[0], currency, period };
}

function parseRelative(text) {
  const t = String(text || '').toLowerCase();
  if (/just now|moments? ago|today/.test(t)) return new Date().toISOString();
  if (/yesterday/.test(t)) return new Date(Date.now() - 864e5).toISOString();
  const m = t.match(/(\d+)\s*(second|sec|minute|min|hour|hr|h|day|d|week|wk|month|mo)s?\b/);
  if (!m) return null;
  const unit = { second: 1e3, sec: 1e3, minute: 6e4, min: 6e4, hour: 36e5, hr: 36e5, h: 36e5, day: 864e5, d: 864e5, week: 6048e5, wk: 6048e5, month: 2592e6, mo: 2592e6 }[m[2]];
  return new Date(Date.now() - Number(m[1]) * unit).toISOString();
}

function toISO(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    const ms = v < 1e12 ? v * 1000 : v;
    return new Date(ms).toISOString();
  }
  if (/^\d{10,13}$/.test(String(v))) return toISO(Number(v));
  const p = Date.parse(v);
  if (!Number.isNaN(p)) return new Date(p).toISOString();
  return parseRelative(v);
}

function normWorkplace(v) {
  const s = str(v).toLowerCase();
  if (!s) return null;
  // "Fully remote" only: anything mentioning hybrid / on-site days is not remote.
  if (/hybrid|days? (a|per) week in|in[- ]office \d/.test(s)) return 'Hybrid';
  if (v === true || /remote|anywhere|distributed/.test(s)) return 'Remote';
  if (/on.?site|in.?office|office|onsite/.test(s)) return 'Onsite';
  return null;
}

function detectWorkplace(text) {
  const s = String(text || '').toLowerCase();
  if (/\bhybrid\b/.test(s)) return 'Hybrid';
  if (/\bremote\b/.test(s)) return 'Remote';
  return null;
}

function normEmploymentType(v) {
  const s = str(v).toLowerCase();
  if (!s) return null;
  if (/intern/.test(s)) return 'Internship';
  if (/contract|temporary|temp\b|freelance|c2c|1099/.test(s)) return 'Contract';
  if (/part/.test(s)) return 'Part-time';
  if (/full/.test(s)) return 'Full-time';
  return null;
}

// Skill dictionary used to tag jobs. [display name, case-sensitive?]
const SKILLS = [
  'JavaScript', 'TypeScript', 'Python', 'Java', 'Kotlin', 'Swift', 'Objective-C', 'C++', 'C#', 'Rust', 'Scala', 'Ruby', 'PHP', 'Elixir', 'Dart',
  ['Go', true], 'Golang', 'React', 'React Native', 'Next.js', 'Vue', 'Nuxt', 'Angular', 'Svelte', 'Redux', 'HTML', 'CSS', 'Tailwind', 'Node.js', 'Express',
  'NestJS', 'Django', 'Flask', 'FastAPI', 'Spring', 'Spring Boot', 'Rails', '.NET', 'ASP.NET', 'Laravel', 'GraphQL', 'REST', 'gRPC', 'Microservices',
  'PostgreSQL', 'MySQL', 'SQL', 'NoSQL', 'MongoDB', 'Redis', 'DynamoDB', 'Cassandra', 'Elasticsearch', 'Snowflake', 'BigQuery', 'Redshift', 'Databricks',
  'Spark', 'PySpark', 'Hadoop', 'Kafka', 'Airflow', 'dbt', 'Flink', 'ETL', 'Pandas', 'NumPy', 'PyTorch', 'TensorFlow', 'scikit-learn', 'LLM', 'LangChain',
  'Machine Learning', 'Deep Learning', 'NLP', 'Computer Vision', 'MLOps', 'AWS', 'Azure', 'GCP', 'Google Cloud', 'Docker', 'Kubernetes', 'Terraform',
  'Ansible', 'Jenkins', 'GitHub Actions', 'CI/CD', 'Linux', 'Git', 'Jest', 'Cypress', 'Playwright', 'Selenium', 'Figma', 'Agile', 'Scrum', 'Tableau',
  'Power BI', 'Looker', 'Excel', 'Salesforce', 'iOS', 'Android', 'Flutter', 'Unity', 'Solidity', 'Web3', 'Serverless', 'Lambda', 'OAuth', 'Security',
].map((s) => (Array.isArray(s) ? { name: s[0], cs: s[1] } : { name: s, cs: false }));

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SKILL_RES = SKILLS.map((s) => ({ name: s.name, re: new RegExp(`(?<![A-Za-z0-9])${escRe(s.name)}(?![A-Za-z0-9+#])`, s.cs ? '' : 'i') }));

function extractSkills(text) {
  const t = String(text || '');
  return SKILL_RES.filter((s) => s.re.test(t)).map((s) => s.name);
}

function containsTerm(haystack, term) {
  return new RegExp(`(?<![A-Za-z0-9])${escRe(term)}(?![A-Za-z0-9+#])`, 'i').test(haystack);
}

// ---- country + apply-link classification ----
const US_STATES = ['Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming', 'District of Columbia'];
const US_ABBR = 'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC';
const CA_PLACES = ['Canada', 'Alberta', 'British Columbia', 'Manitoba', 'New Brunswick', 'Newfoundland', 'Nova Scotia', 'Ontario', 'Prince Edward Island', 'Quebec', 'Québec', 'Saskatchewan', 'Yukon', 'Nunavut', 'Northwest Territories', 'Toronto', 'Vancouver', 'Montreal', 'Montréal', 'Calgary', 'Ottawa', 'Edmonton', 'Winnipeg', 'Waterloo', 'Mississauga', 'Halifax'];
const CA_ABBR = 'AB|BC|MB|NB|NL|NS|ON|PE|QC|SK|YT|NU|NT';
// Countries / regions outside the US and Canada: these always win over a ", CT"-style code
// ("Barcelona, CT, Spain" is Catalonia, "Cork, CO, Ireland" is County Cork).
const OTHER_COUNTRIES = ['United Kingdom', 'UK', 'England', 'Scotland', 'Wales', 'Ireland', 'Germany', 'France', 'Spain', 'Portugal', 'Netherlands', 'Belgium', 'Switzerland', 'Austria', 'Italy', 'Sweden', 'Norway', 'Denmark', 'Finland', 'Estonia', 'Latvia', 'Lithuania', 'Poland', 'Czech Republic', 'Czechia', 'Slovakia', 'Hungary', 'Romania', 'Bulgaria', 'Serbia', 'Croatia', 'Greece', 'Cyprus', 'Malta', 'Ukraine', 'Armenia', 'Moldova', 'Belarus', 'Russia', 'Europe', 'EMEA', 'APAC', 'LATAM', 'India', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Philippines', 'Singapore', 'Malaysia', 'Thailand', 'Australia', 'New Zealand', 'Mexico', 'Brazil', 'Argentina', 'Chile', 'Peru', 'Uruguay', 'Colombia', 'Costa Rica', 'Guatemala', 'Ecuador', 'Nigeria', 'Kenya', 'Ghana', 'South Africa', 'Egypt', 'Morocco', 'Tunisia', 'Israel', 'UAE', 'United Arab Emirates', 'Saudi Arabia', 'Qatar', 'Bahrain', 'Kuwait', 'Oman', 'Lebanon', 'Japan', 'South Korea', 'China', 'Hong Kong', 'Taiwan', 'Vietnam', 'Indonesia', 'Turkey', 'Türkiye', 'Kazakhstan', 'Uzbekistan'];
// Foreign cities: a US state / Canadian province code wins over these ("Paris, TX", "London, ON").
const OTHER_CITIES = ['London', 'Dublin', 'Berlin', 'Munich', 'Paris', 'Madrid', 'Barcelona', 'Lisbon', 'Amsterdam', 'Bangalore', 'Bengaluru', 'Hyderabad', 'Pune', 'Chennai', 'Noida', 'Gurgaon', 'Gurugram', 'Mumbai', 'Sydney', 'Melbourne', 'Tel Aviv', 'Dubai', 'Abu Dhabi', 'Tokyo', 'Istanbul'];
const wordRe = (words) => new RegExp(`(?<![A-Za-z])(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![A-Za-z])`, 'i');
const RE_US_NAME = wordRe(['United States', 'USA', 'U.S.A.', 'U.S.', 'America', ...US_STATES]);
const RE_US_ABBR = new RegExp(`,\\s*(${US_ABBR})\\b`);
const RE_CA_NAME = wordRe(CA_PLACES);
const RE_CA_ABBR = new RegExp(`,\\s*(${CA_ABBR})\\b`);
const RE_OTHER_COUNTRY = wordRe(OTHER_COUNTRIES);
const RE_OTHER_CITY = wordRe(OTHER_CITIES);

/** 'US' | 'CA' | 'OTHER' | null (unknown). "US or Canada" counts as US. */
function detectCountry(text) {
  const s = String(text || '');
  if (!s.trim()) return null;
  // "(m/f/d)", "(m/w/d)"... is the German / Austrian / Swiss job-ad marker: never a US / Canada job.
  if (/\((?:[mwfd]\s*\/\s*){2}[mwfdx]\)|\b[mwf]\/[mwf]\/[dx]\b/i.test(s)) return 'OTHER';
  // "US" in caps only, to avoid matching the word "us"
  if (RE_US_NAME.test(s) || /\bUS\b/.test(s)) return 'US';
  if (RE_CA_NAME.test(s)) return 'CA';
  if (RE_OTHER_COUNTRY.test(s)) return 'OTHER';
  if (RE_US_ABBR.test(s)) return 'US';
  if (RE_CA_ABBR.test(s)) return 'CA';
  if (RE_OTHER_CITY.test(s)) return 'OTHER';
  return null;
}

// Apply links that are NOT a company/ATS site: job boards' own pages and LinkedIn.
const NOT_EXTERNAL = /(^|\.)(linkedin\.com|jobright\.ai|ycombinator\.com|workatastartup\.com|simplify\.jobs|hiring\.cafe|hiringcafe\.com|himalayas\.app|remotive\.com|weworkremotely\.com|workingnomads\.com|jobspresso\.co|remoteok\.com|remoteok\.io|jobicy\.com|remoteyeah\.com|example\.com)$/i;
// Re-poster sites: they copy other companies' jobs onto their own pages, so the link is not the
// employer's original posting (often a different-looking page, an "apply with AI" wrapper, or a
// sign-up wall). Jobs whose link goes to one of these are never shown.
const REPOSTER = /(^|\.)(superworq\.com|talemexa\.com|talenthop\.com|remotehunter\.com|techtree\.dev|lemon\.io|dice\.com|lensa\.com|jooble\.org|ziprecruiter\.com|indeed\.com|glassdoor\.com|simplyhired\.com|talent\.com|monster\.com|careerbuilder\.com|jobgether\.com|bebee\.com|adzuna\.com|jobleads\.com|whatjobs\.com|talentify\.io|jobrapido\.com|neuvoo\.com|learn4good\.com|jobs\.weekday\.works|weekday\.works|wellfound\.com|builtin\.com|getwork\.com|careerjet\.com|recruit\.net|jobsora\.com|tallo\.com|hirelateral\.com|virtualvocations\.com|flexjobs\.com|remote\.co|jobilize\.com|clearancejobs\.com|ladders\.com|theladders\.com|joblist\.com|snagajob\.com|salary\.com|nexxt\.com|resume-library\.com|jobcase\.com|ihire\.com|dailyremote\.com|remotejobs\.org|remote\.io|nodesk\.co|4dayweek\.io|otta\.com|welcometothejungle\.com|fetchjobs\.co|hirecrap\.com|bestjobtool\.com|meeboss\.com|easyapply\.jobs|jobsinnetwork\.com|jobs-near-me\.com|jobtarget\.com)$/i;
// Re-posters that publish other companies' jobs through their own account on a normal ATS
// (e.g. jobs.lever.co/jobgether/...).
const REPOSTER_BOARD = /^(jobgether|jobot-reposts|remotehunter|talentify|superworq|talenthop)$/i;
// Re-posters that show up as the "company" on job boards (e.g. Himalayas lists lemon.io jobs).
const REPOSTER_COMPANY = /^(lemon\.?\s?io|jobgether|superworq|talemexa|talenthop|remote ?hunter|techtree|dice|jobot)\b/i;
const isReposterCompany = (name) => REPOSTER_COMPANY.test(String(name || '').trim());
const isReposter = (url) => {
  try {
    const u = new URL(url);
    return REPOSTER.test(u.hostname) || REPOSTER_BOARD.test(u.pathname.split('/')[1] || '') || /(^|\.)jobgether\./i.test(u.hostname);
  } catch { return false; }
};
/** 'external' (company / ATS site) | 'internal' (stays on the job board) | 'none'. */
function applyTypeFor(url) {
  if (!url) return 'none';
  try { const h = new URL(url).hostname; return NOT_EXTERNAL.test(h) || REPOSTER.test(h) ? 'internal' : 'external'; } catch { return 'none'; }
}

// ---- requirements you don't accept: security clearance, drug test ----
const NEGATED_RE = [
  /employee\s+polygraph\s+protection\s+act(\s*\(eppa\))?(\s+poster)?/gi, // US legal-notice boilerplate, not a requirement
  /\b(no|not|without|zero)\s+(an?\s+)?(active\s+|current\s+)?(security\s+|government\s+|federal\s+)?clearances?\s*(is\s+|are\s+)?(required|needed|necessary)?/gi,
  /\bclearances?\s+(is|are)\s+not\s+(required|needed|necessary)/gi,
  /\bdoes\s+not\s+require\s+(an?\s+)?(security\s+)?clearance/gi,
  /\b(no|without)\s+(a\s+)?drug\s+(test(ing)?|screen(ing)?)/gi,
  /\b(do|does|will)\s+not\s+(conduct\s+|perform\s+|require\s+)?(any\s+|a\s+)?drug\s+(test(s|ing)?|screen(s|ing)?)/gi,
  /\bdrug\s+(test(ing)?|screen(ing)?)\s+(is\s+)?not\s+required/gi,
];
const CLEARANCE_RE = /\b(security clearance|clearance required|(active|current|existing|interim|final)\s+(dod\s+|doe\s+|government\s+|federal\s+)?(secret|top secret|ts|ts\/sci)\b|top[- ]secret|ts\s*\/\s*sci|\bsci\s+eligib|secret clearance|q clearance|l clearance|public trust|polygraph|(obtain|maintain|hold|possess|eligible (for|to obtain))\s+(an?\s+|the\s+)?(active\s+)?(dod\s+|doe\s+|government\s+|federal\s+|u\.?s\.?\s+)?(security\s+)?clearance|clearance (eligibility|level)|dod\s+(8570|clearance)|(dod|doe|government|federal) clearance)/i;
const DRUG_RE = /\b(drug (test|tests|testing|screen|screens|screening)|pre-?employment (drug|substance)|substance (abuse )?(test|testing|screen|screening)|urinalysis|hair follicle test|toxicology screen)/i;

// ---- fully remote only: signs in the description that the job is hybrid or on-site ----
const NOT_REMOTE_RES = [
  /\bhybrid\s+(role|position|schedule|work(ing)?|work\s+model|model|arrangement|opportunity|job|environment\s+with|setting|policy)\b/i,
  /\b(this|the)\s+(role|position|job|opportunity)\s+(is|will\s+be)\s+(a\s+)?(hybrid|on-?site|in-?office|in\s+office|in-person|onsite)\b/i,
  /\((hybrid|on-?site|in-?office)\)/i,
  /\b(hybrid|on-?site)\s*[-–:|]\s*\d/i,
  /\b(\d|one|two|three|four|five)\s*(\+\s*)?(days?|x)\s*(a|per|\/)\s*week\s+(in|at|from|on)\s+(the\s+|our\s+|an?\s+)?(office|on-?site|site|hq|headquarters|campus|location)/i,
  /\b(in|at)\s+(the|our)\s+(office|hq|headquarters)\s+(\d|one|two|three|four|five)\s+days?\b/i,
  /\b(on-?site|in-?office|in\s+office|in-person)\s+(\d|one|two|three|four|five)\s+days?\b/i,
  /\bmust\s+(be\s+able\s+to\s+)?(work|report|be)\s+(on-?site|in-?office|in\s+the\s+office|in-person|from\s+(our|the)\s+office)/i,
  /\b(on-?site|in-?office|in-person)\s+(role|position|work\s+requirement|requirement|presence\s+(is\s+)?required)\b/i,
  /\bwithin\s+(a\s+)?(reasonable\s+)?commut(ing|able)\s+distance\b/i,
  /\blocal\s+(candidates|applicants)\s+only\b/i,
  /\bnot\s+(a\s+)?(fully\s+)?remote\b|\bremote\s+work\s+is\s+not\s+(available|an\s+option)\b|\bno\s+remote\b/i,
];
// Technical uses of the word "hybrid" that say nothing about the workplace.
const HYBRID_TECH_RE = /\bhybrid\s+(cloud|app|apps|application|mobile|search|infrastructure|architecture|retrieval|model(s)?\s+(of|for)\s+(ai|ml)|vehicle|ev|integration|multi-?cloud|deployment)/gi;

// Company-wide policy wording ("we embrace a hybrid work model") that doesn't say what THIS role is.
const GENERIC_POLICY_RES = [NOT_REMOTE_RES[0]];

/**
 * null if nothing says otherwise, else 'not_remote': the posting is hybrid or on-site.
 * locationSaysRemote: the job's own location field says "Remote" (e.g. "Remote - Canada"); then only
 * role-specific wording counts, not company-wide policy text.
 */
function notRemoteSignal(text, { locationSaysRemote = false } = {}) {
  const s = String(text || '').replace(HYBRID_TECH_RE, ' ');
  if (!s.trim()) return null;
  const res = locationSaysRemote ? NOT_REMOTE_RES.filter((re) => !GENERIC_POLICY_RES.includes(re)) : NOT_REMOTE_RES;
  return res.some((re) => re.test(s)) ? 'not_remote' : null;
}

// ---- no government jobs ----
// Government employers (US federal / state / county / city, military, Canadian governments…).
const GOV_EMPLOYER_RE = /\b(department of|dept\.? of|state of [a-z]+|county of|[a-z]+ county|city of|town of|village of|commonwealth of|government|gov't|federal reserve|u\.?s\.? (army|navy|air force|marine corps|coast guard|space force|postal service)|united states (army|navy|air force|marine corps|coast guard|space force|postal service|patent|census|secret service)|veterans affairs|nasa|national (guard|laboratory|laboratories|institutes? of health|security agency)|public schools?|school district|board of education|municipality|municipal|province of|ministry of|crown corporation|canada revenue agency|statistics canada|shared services canada|treasury board)\b/i;
// Federal / defense government contractors (their roles are government work).
const GOV_CONTRACTORS = /\b(booz allen|leidos|saic|science applications international|gdit|general dynamics( information technology)?|caci|mantech|peraton|northrop grumman|lockheed martin|raytheon|rtx|l3harris|bae systems|mitre|guidehouse|chenega|accenture federal|deloitte government|ibm federal|perspecta|parsons corporation|amentum|v2x|vectrus|kbr|sierra nevada corporation|maximus federal|icf federal|inflow federal|metaphase)\b/i;
// The work itself is for a government client.
const GOV_WORK_RE = /\b((federal|government|state|local|public[- ]sector) (agency|agencies|client|clients|customer|customers|program|programs|mission|missions)|department of (defense|homeland security|veterans affairs|energy|state|justice|treasury|health and human services|transportation|labor|agriculture|the (army|navy|air force))|\bdod\b|\bdhs\b|usajobs|\bgs-\d{1,2}\b|government of canada|serving (the )?(federal|u\.?s\.?) government|support(ing)? (the )?(federal|u\.?s\.?) government|federal (sector|space|civilian|health) (clients?|customers?|agencies)?)/i;
// Boilerplate many PRIVATE companies include ("as a federal contractor, we comply with…"): ignored.
const GOV_BOILERPLATE_RE = /(as a |we are a |is a )?(federal|government) contractor[^.]{0,200}(equal (employment )?opportunity|affirmative action|vevraa|section 503|comply|complies|compliance|e-verify)[^.]*\.?/gi;

/** Is the employer itself a government body or a government contractor? */
// Private organisations whose names only look governmental.
const NOT_GOVERNMENT = /\b(city of hope|county bank|public storage|state farm|state street|national instruments|national grid)\b/i;
const isGovernmentEmployer = (company) => {
  const c = String(company || '');
  if (NOT_GOVERNMENT.test(c)) return false;
  return GOV_EMPLOYER_RE.test(c) || GOV_CONTRACTORS.test(c);
};

/** 'security_clearance' | 'drug_test' | 'government' | null: does this posting require something you don't accept? */
/**
 * Labels for the board filters (2026-11-27: every job is kept and labelled instead of rejected).
 * Returns { clearance, drugTest, government } (true / false), from the title + description text and
 * the employer's name (government agencies and contractors).
 */
function requirementFlags(text, company) {
  let s = String(text || '');
  for (const re of NEGATED_RE) s = s.replace(re, ' ');
  const gov = s.replace(/voluntary self[- ]identification[\s\S]*$/i, ' ')
    .replace(/[^.]*\b(campaign badge|armed forces service medal|protected veterans?|recently separated veteran|active duty wartime|disabled veteran|vevraa)\b[^.]*\.?/gi, ' ')
    .replace(GOV_BOILERPLATE_RE, ' ');
  return {
    clearance: CLEARANCE_RE.test(s),
    drugTest: DRUG_RE.test(s),
    government: GOV_WORK_RE.test(gov) || isGovernmentEmployer(company),
  };
}

/**
 * Remote / Hybrid / Onsite for one job. Order: LinkedIn's own workplace field, then what the text says
 * (hybrid / on-site / in-office signals), then the source's value, then whether the page says remote.
 */
function workplaceOf(job, text, { linkedin = null, pageSaysRemote = false } = {}) {
  if (Array.isArray(linkedin) && linkedin.length) {
    if (linkedin.includes('Remote')) return 'Remote';
    if (linkedin.includes('Hybrid')) return 'Hybrid';
    return 'Onsite';
  }
  const all = `${job.title || ''}\n${job.location || ''}\n${text || ''}`;
  if (notRemoteSignal(all, { locationSaysRemote: /remote/i.test(job.location || '') })) {
    return /\bhybrid\b/i.test(all.replace(HYBRID_TECH_RE, ' ')) ? 'Hybrid' : 'Onsite';
  }
  if (/\bhybrid\b/i.test(`${job.title} ${job.location || ''}`)) return 'Hybrid';
  const w = String(job.workplace || '');
  if (/remote|telecommut/i.test(w)) return 'Remote';
  if (/hybrid/i.test(w)) return 'Hybrid';
  if (/on.?site|office|in.?person/i.test(w)) return 'Onsite';
  // Nothing says hybrid, on-site or in office: counted as Remote (user, 2026-11-27).
  void pageSaysRemote;
  return 'Remote';
}

/** Set job.workplace + job.flags (used by the fetcher, the LinkedIn checker and the link checker). */
function tagJob(job, extraText = '', opts = {}) {
  const text = `${job.title || ''}\n${job.descriptionText || ''}\n${extraText || ''}`;
  job.workplace = workplaceOf(job, `${job.descriptionText || ''}\n${extraText || ''}`, opts);
  const f = requirementFlags(text, job.company);
  // Once a flag is found it stays (a later, shorter text doesn't clear it).
  job.flags = { clearance: f.clearance || Boolean(job.flags?.clearance), drugTest: f.drugTest || Boolean(job.flags?.drugTest), government: f.government || Boolean(job.flags?.government) };
  return job;
}

function blockedRequirement(text) {
  let s = String(text || '');
  if (!s) return null;
  for (const re of NEGATED_RE) s = s.replace(re, ' ');
  if (CLEARANCE_RE.test(s)) return 'security_clearance';
  if (DRUG_RE.test(s)) return 'drug_test';
  // The standard US equal-opportunity / veterans self-identification form at the bottom of many
  // application pages (it defines 'protected veteran' using 'Department of Defense' etc.) is legal
  // paperwork, not government work: ignore it.
  const gov = s.replace(/voluntary self[- ]identification[\s\S]*$/i, ' ')
    .replace(/[^.]*\b(campaign badge|armed forces service medal|protected veterans?|recently separated veteran|active duty wartime|disabled veteran|vevraa)\b[^.]*\.?/gi, ' ')
    .replace(GOV_BOILERPLATE_RE, ' ');
  if (GOV_WORK_RE.test(gov)) return 'government';
  return null;
}

// ---- apply links: always the full job posting page (description + Apply), never a bare/embedded form ----
const TRACKING_PARAM = /^(utm_[a-z]+|gh_src|lever-source|lever-origin|ref|refId|trackingId|trk|jr_id|src|source|iisn|iis|mode)$/i;
/**
 * Turn an apply link into the job's normal posting page, which shows the description, has the
 * Apply button, and scrolls like a normal page:
 *  - Greenhouse "embed/job_app?for=X&token=N" (a bare form meant for an iframe) -> /X/jobs/N
 *  - Lever ".../apply", Ashby ".../application", Workday ".../apply…", Workable ".../apply/" -> the posting
 *  - iCIMS "?in_iframe=1&width=…" (the embedded version) -> the normal page
 *  - SmartRecruiters one-click form -> the posting
 * Tracking tags (utm_…, gh_src, …) are removed; ids such as gh_jid are kept.
 */
function canonicalJobUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return raw; }
  const host = u.hostname.toLowerCase();
  // Ad / tracking redirects that carry the real job page inside (recruitics rx_url=, appcast url=, …).
  const wrapped = u.searchParams.get('rx_url') || (/(recruitics|appcast|clickcast|jobs2careers|talent\.com|joveo|pandologic)/.test(host) && (u.searchParams.get('url') || u.searchParams.get('dest') || u.searchParams.get('redirect')));
  if (wrapped && /^https?:\/\//i.test(wrapped)) return canonicalJobUrl(wrapped);
  if (/(^|\.)greenhouse\.io$/.test(host)) {
    const f = u.searchParams.get('for');
    const t = u.searchParams.get('token');
    if (/\/embed\/job_app/.test(u.pathname) && f && t) return `https://job-boards.greenhouse.io/${f}/jobs/${t}`;
    u.pathname = u.pathname.replace(/\/apply\/?$/, '');
  }
  if (host === 'jobs.lever.co') u.pathname = u.pathname.replace(/\/apply\/?$/, '');
  if (host === 'jobs.ashbyhq.com') u.pathname = u.pathname.replace(/\/application\/?$/, '');
  if (/\.myworkdayjobs\.com$/.test(host)) u.pathname = u.pathname.replace(/\/apply(\/[^/]*)?\/?$/, '');
  if (host === 'apply.workable.com') u.pathname = u.pathname.replace(/\/apply\/?$/, '/');
  if (/(^|\.)icims\.com$/.test(host)) for (const k of ['in_iframe', 'mobile', 'width', 'height', 'bga', 'needsRedirect', 'jan1offset', 'jun1offset', 'hashed']) u.searchParams.delete(k);
  const sr = host === 'jobs.smartrecruiters.com' && u.pathname.match(/^\/oneclick-ui\/company\/([^/]+)\/publication\/([^/?]+)/);
  if (sr) return `https://jobs.smartrecruiters.com/${sr[1]}/${sr[2]}`;
  // Any other site: ".../<job>/apply" or ".../<job>/application" is the bare form; the posting is the page above it.
  if (!/(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|workable\.com|icims\.com)$/.test(host)) {
    u.pathname = u.pathname.replace(/\/(apply|application|apply-now)\/?$/i, '') || '/';
  }
  for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAM.test(k) || /^(lever-source|utm_|application_source)/i.test(k)) u.searchParams.delete(k);
  return u.toString();
}

/** Short tracker links (grnh.se, …): follow them to the real job page. */
async function resolveShortLink(raw) {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (!/^(grnh\.se|lnkd\.in|bit\.ly|t\.co|ow\.ly|tinyurl\.com|click\.appcast\.io)$/.test(host)) return raw;
    const res = await fetch(raw, { redirect: 'follow', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(12000) });
    try { await res.body?.cancel(); } catch { /* ignore */ }
    return res.url && res.url !== raw ? canonicalJobUrl(res.url) : raw;
  } catch { return raw; }
}

// ---- generic JSON helpers for sources without a documented API ----
function findArray(obj, depth = 0) {
  if (!obj || depth > 6) return null;
  if (Array.isArray(obj)) return obj.length && typeof obj[0] === 'object' ? obj : null;
  if (typeof obj !== 'object') return null;
  for (const k of ['jobs', 'results', 'jobList', 'items', 'data', 'list', 'hits', 'records', 'result']) {
    if (obj[k]) { const a = findArray(obj[k], depth + 1); if (a) return a; }
  }
  for (const v of Object.values(obj)) { const a = findArray(v, depth + 1); if (a) return a; }
  return null;
}

function pick(o, paths) {
  for (const p of paths) {
    const v = p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
    if (v != null && v !== '') return v;
  }
  return undefined;
}

function genericMap(o) {
  return {
    externalId: pick(o, ['id', 'jobId', 'job_id', 'uuid', '_id', 'slug']),
    title: pick(o, ['title', 'jobTitle', 'job_title', 'position', 'name']),
    company: pick(o, ['company.name', 'companyName', 'company_name', 'company', 'employer.name', 'employer', 'organization']),
    companyLogo: pick(o, ['company.logo', 'companyLogo', 'company_logo', 'logo', 'employer.logo']),
    location: pick(o, ['location', 'jobLocation', 'job_location', 'locations', 'city']),
    workplace: pick(o, ['workplace', 'workModel', 'workplaceType', 'workplace_type', 'remote_type', 'remote', 'isRemote']),
    employmentType: pick(o, ['employmentType', 'employment_type', 'jobType', 'job_type', 'type']),
    salaryText: pick(o, ['salary', 'salaryDesc', 'salary_range', 'compensation']),
    postedAt: pick(o, ['postedAt', 'posted_at', 'publishTime', 'datePosted', 'date_posted', 'publishedAt', 'published_at', 'createdAt', 'created_at', 'date']),
    url: pick(o, ['url', 'jobUrl', 'job_url', 'link', 'applyUrl', 'apply_url']),
    applyUrl: pick(o, ['applyUrl', 'apply_url', 'applyLink', 'apply_link', 'url']),
    descriptionHtml: pick(o, ['descriptionHtml', 'description_html', 'description', 'content', 'summary', 'jobSummary']),
    skills: pick(o, ['skills', 'tags']),
  };
}

module.exports = {
  UA, sleep, request, clean, hash, str, stripHtml, escapeHtml, textToHtml, sanitizeHtml, parseSalary, parseRelative, toISO,
  normWorkplace, detectWorkplace, normEmploymentType, extractSkills, containsTerm, findArray, pick, genericMap,
  detectCountry, applyTypeFor, decodeEntities, blockedRequirement, notRemoteSignal, isGovernmentEmployer,
  canonicalJobUrl, resolveShortLink, isReposter, isReposterCompany, requirementFlags, workplaceOf, tagJob,
};
