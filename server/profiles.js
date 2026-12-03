'use strict';
const store = require('./store');
const { badRequest } = require('./settings');

const s = (v, max = 300) => (v == null ? '' : String(v).trim().slice(0, max));
const arr = (v, max = 60) => {
  const list = Array.isArray(v) ? v : String(v || '').split(',');
  const seen = new Set();
  return list.map((x) => s(x, 120)).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, max);
};
const TYPES = ['Full-time', 'Part-time', 'Contract', 'Internship'];

function sanitize(input = {}, existing = {}) {
  const p = input.preferences || {};
  const links = input.links || {};
  const out = {
    name: s(input.name ?? existing.name, 80),
    headline: s(input.headline ?? existing.headline, 120),
    fullName: s(input.fullName ?? existing.fullName, 120),
    email: s(input.email ?? existing.email, 160),
    phone: s(input.phone ?? existing.phone, 40),
    location: s(input.location ?? existing.location, 200),
    timezone: s(input.timezone ?? existing.timezone, 60),
    summary: s(input.summary ?? existing.summary, 4000),
    links: {
      linkedin: s(links.linkedin ?? existing.links?.linkedin, 300),
      github: s(links.github ?? existing.links?.github, 300),
      portfolio: s(links.portfolio ?? existing.links?.portfolio, 300),
      other: s(links.other ?? existing.links?.other, 300),
    },
    skills: arr(input.skills ?? existing.skills, 80),
    preferences: {
      titles: arr(p.titles ?? existing.preferences?.titles, 10),
      locations: arr(p.locations ?? existing.preferences?.locations, 10),
      remoteOnly: Boolean(p.remoteOnly ?? existing.preferences?.remoteOnly),
      employmentTypes: arr(p.employmentTypes ?? existing.preferences?.employmentTypes, 4).filter((t) => TYPES.includes(t)),
      minSalary: Number(p.minSalary ?? existing.preferences?.minSalary) > 0 ? Math.round(Number(p.minSalary ?? existing.preferences?.minSalary)) : null,
      excludeKeywords: arr(p.excludeKeywords ?? existing.preferences?.excludeKeywords, 40),
      excludeCompanies: arr(p.excludeCompanies ?? existing.preferences?.excludeCompanies, 100),
    },
    archived: Boolean(input.archived ?? existing.archived),
  };
  if (!out.name) throw badRequest('Profile name is required');
  if (out.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.email)) throw badRequest('Email address looks invalid');
  return out;
}

function completion(p) {
  const checks = [p.fullName, p.email, p.phone, p.location, p.headline, p.summary, p.links?.linkedin, p.skills?.length >= 3, p.preferences?.titles?.length, p.preferences?.locations?.length];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

function appliedLast7(profileId) {
  const days = [];
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  for (let i = 6; i >= 0; i--) days.push({ date: new Date(start.getTime() - i * 864e5), count: 0 });
  for (const a of store.db.applications) {
    if (a.profileId !== profileId || !a.appliedAt) continue;
    const t = Date.parse(a.appliedAt);
    for (let i = days.length - 1; i >= 0; i--) {
      if (t >= days[i].date.getTime()) { if (t < days[i].date.getTime() + 864e5) days[i].count++; break; }
    }
  }
  return days.map((d) => ({ date: d.date.toISOString(), count: d.count }));
}

const withStats = (p) => {
  const apps = store.db.applications.filter((a) => a.profileId === p.id);
  return {
    ...p,
    completion: completion(p),
    appliedLast7: appliedLast7(p.id),
    counts: {
      applied: apps.filter((a) => a.appliedAt).length,
      saved: apps.filter((a) => a.status === 'saved').length,
      interviewing: apps.filter((a) => a.status === 'interviewing').length,
    },
  };
};

const get = (id) => (id ? store.db.profiles.find((p) => p.id === id) || null : null);

function create(input) {
  const now = new Date().toISOString();
  const p = { id: store.id(), ...sanitize(input), createdAt: now, updatedAt: now };
  store.db.profiles.push(p);
  store.save();
  return p;
}

function update(id, input) {
  const p = get(id);
  if (!p) { const e = new Error('Profile not found'); e.status = 404; throw e; }
  Object.assign(p, sanitize(input, p), { updatedAt: new Date().toISOString() });
  store.save();
  return p;
}

function remove(id) {
  const db = store.db;
  const before = db.profiles.length;
  db.profiles = db.profiles.filter((p) => p.id !== id);
  db.applications = db.applications.filter((a) => a.profileId !== id);
  store.save();
  return before !== db.profiles.length;
}

module.exports = { get, create, update, remove, withStats, completion };
