'use strict';
// Admin lock for connected accounts.
//
// - First start: the server creates a ONE-TIME setup code, shown only on the computer running the
//   platform (server console + data/ADMIN-SETUP-CODE.txt). Whoever has that code sets the admin
//   password once; the code is then destroyed.
// - After that, connecting accounts (and changing settings) needs the admin password, and the
//   password can only be changed by someone who knows the current one.
// Passwords are stored as salted scrypt hashes, never in plain text.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const CODE_FILE = path.join(path.dirname(store.FILE), 'ADMIN-SETUP-CODE.txt');
const SESSION_MS = 12 * 36e5;
const sessions = new Map(); // token -> expiry
const attempts = new Map(); // ip -> [timestamps]

const st = () => {
  if (!store.db.admin) store.db.admin = {};
  return store.db.admin;
};
const hashWith = (secret, salt) => crypto.scryptSync(String(secret), salt, 64).toString('hex');
const equal = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const err = (status, message) => Object.assign(new Error(message), { status });

const passwordSet = () => Boolean(st().passwordHash);

/** On startup: if no admin password yet, make a fresh one-time setup code. */
function init() {
  if (passwordSet()) {
    try { fs.unlinkSync(CODE_FILE); } catch { /* already gone */ }
    return;
  }
  const code = String(crypto.randomInt(0, 1e8)).padStart(8, '0');
  const salt = crypto.randomBytes(16).toString('hex');
  st().setupSalt = salt;
  st().setupHash = hashWith(code, salt);
  store.save();
  fs.writeFileSync(CODE_FILE, `Job Bid Platform: one-time admin setup code\n\n    ${code}\n\nUse it once to create the admin password (Accounts > Admin). It stops working after that,\nand a new code is made only while no admin password exists.\n`);
  console.log(`\n[admin] No admin password yet. One-time setup code: ${code}  (also saved in ${CODE_FILE})\n`);
}

function throttle(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60000);
  if (list.length >= 8) throw err(429, 'Too many attempts. Wait 10 minutes and try again.');
  list.push(now);
  attempts.set(ip, list);
}

function newSession() {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, Date.now() + SESSION_MS);
  return token;
}

function checkPassword(password) {
  const a = st();
  return Boolean(a.passwordHash) && equal(hashWith(password, a.passwordSalt), a.passwordHash);
}

function setPassword(password) {
  if (String(password || '').length < 8) throw err(400, 'The password must be at least 8 characters');
  const salt = crypto.randomBytes(16).toString('hex');
  Object.assign(st(), { passwordSalt: salt, passwordHash: hashWith(password, salt), changedAt: new Date().toISOString() });
  delete st().setupHash;
  delete st().setupSalt;
  store.save();
  try { fs.unlinkSync(CODE_FILE); } catch { /* already gone */ }
}

function setup(ip, code, password) {
  if (passwordSet()) throw err(409, 'The admin password is already set. Only the admin can change it.');
  throttle(ip);
  const a = st();
  if (!a.setupHash || !equal(hashWith(String(code || '').trim(), a.setupSalt), a.setupHash)) throw err(403, 'That setup code is not correct');
  setPassword(password);
  sessions.clear();
  return newSession();
}

function login(ip, password) {
  if (!passwordSet()) throw err(409, 'No admin password yet. Use the one-time setup code first.');
  throttle(ip);
  if (!checkPassword(password)) throw err(403, 'Wrong admin password');
  attempts.delete(ip);
  return newSession();
}

function changePassword(ip, current, next) {
  throttle(ip);
  if (!checkPassword(current)) throw err(403, 'The current admin password is not correct');
  setPassword(next);
  sessions.clear(); // everyone must sign in again with the new password
  return newSession();
}

function isAdmin(req) {
  const token = req.get('x-admin-token');
  const exp = token && sessions.get(token);
  if (!exp) return false;
  if (exp < Date.now()) { sessions.delete(token); return false; }
  return true;
}

function requireAdmin(req, _res, next) {
  if (!passwordSet()) return next(err(403, 'Set up the admin password first (Accounts > Admin)'));
  if (!isAdmin(req)) return next(err(401, 'Admin sign-in required'));
  next();
}

const logout = (req) => sessions.delete(req.get('x-admin-token'));

/** Re-enter the admin password before saving a setting (throws 403 if wrong). */
function confirmPassword(ip, password) {
  throttle(ip);
  if (!checkPassword(password)) throw err(403, 'Wrong admin password: the settings were not saved');
  attempts.delete(ip);
}

module.exports = { init, passwordSet, setup, login, changePassword, isAdmin, requireAdmin, logout, confirmPassword };
