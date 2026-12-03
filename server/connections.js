'use strict';
// Per-source "connected account" state (no secrets here: the session lives in the app browser profile).
//
// Lock (Settings > Link accounts > "Lock connections", 2026-12-01): while locked, nothing automatic can
// mark an account signed out (failed checks, expired-looking pages, fetch errors). Only the admin's
// "Sign out" button disconnects an account. Failed checks are still noted, so problems stay visible.
const store = require('./store');

const all = () => {
  if (!store.db.connections) store.db.connections = {};
  return store.db.connections;
};
const get = (id) => all()[id] || { connected: false };
const isLocked = () => Boolean(store.db.connectionsLocked);

/** Update an account. `byAdmin` = the admin signed it out / connected it (allowed even when locked). */
function set(id, patch, { byAdmin = false } = {}) {
  const cur = get(id);
  let p = patch;
  if (isLocked() && !byAdmin && cur.connected && patch.connected === false) {
    // Locked: stay connected; keep a note of what the automatic check said.
    const { connected, error, ...rest } = patch;
    p = { ...rest, lockedNote: error || 'A check could not confirm the sign-in', lockedNoteAt: new Date().toISOString() };
  }
  if (p.connected === true) p = { ...p, lockedNote: null, lockedNoteAt: null };
  all()[id] = { ...cur, ...p };
  store.save();
  return all()[id];
}

function setLocked(locked) {
  store.db.connectionsLocked = Boolean(locked);
  store.save();
  return isLocked();
}

module.exports = { get, set, isLocked, setLocked };
