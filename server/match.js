'use strict';
const { containsTerm } = require('./sources/util');

const tokens = (s) => String(s || '').toLowerCase().split(/[^a-z0-9+#.]+/).filter((t) => t.length > 1);
const STOP = new Set(['senior', 'sr', 'sr.', 'junior', 'jr', 'jr.', 'lead', 'staff', 'principal', 'ii', 'iii', 'iv', 'the', 'and', 'of', 'mid', 'level']);

/** Score 0–100: how well a job fits a profile (skills 55%, title 35%, preferences 10%). */
function scoreJob(job, profile) {
  if (!profile) return null;
  const skills = (profile.skills || []).map((s) => String(s).trim()).filter(Boolean);
  const hay = `${job.title} ${(job.skills || []).join(' ')} ${job.descriptionText || ''}`;

  const matched = [];
  const missing = [];
  for (const s of skills) (containsTerm(hay, s) ? matched : missing).push(s);
  const skillScore = skills.length ? Math.min(1, matched.length / Math.min(skills.length, 10)) : 0.5;

  const prefs = profile.preferences || {};
  const titles = prefs.titles && prefs.titles.length ? prefs.titles : [profile.headline || profile.name || ''];
  const jobTokens = new Set(tokens(job.title));
  let titleScore = 0;
  for (const t of titles) {
    const tt = tokens(t).filter((x) => !STOP.has(x));
    if (!tt.length) continue;
    titleScore = Math.max(titleScore, tt.filter((x) => jobTokens.has(x)).length / tt.length);
  }

  let pref = 1;
  if (prefs.remoteOnly && job.workplace && job.workplace !== 'Remote') pref -= 0.6;
  const annual = job.salaryPeriod === 'hour' ? (job.salaryMax || job.salaryMin) * 2080 : (job.salaryMax || job.salaryMin);
  if (prefs.minSalary && annual && annual < prefs.minSalary) pref -= 0.6;
  if (prefs.employmentTypes?.length && job.employmentType && !prefs.employmentTypes.includes(job.employmentType)) pref -= 0.4;

  const score = Math.round(100 * (0.55 * skillScore + 0.35 * titleScore + 0.1 * Math.max(0, pref)));
  return { score, matched, missing: missing.slice(0, 20) };
}

module.exports = { scoreJob };
