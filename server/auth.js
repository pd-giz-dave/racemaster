'use strict';

import fs from 'fs';
import crypto from 'crypto';
import { USERS_FILE, ADMINS_FILE, SESSIONS_FILE, SESSION_TTL } from './config.js';

// User/session storage and auth: reads/writes the flat colon-delimited users.txt/admins.txt/
// sessions.txt files, and is the one place getAuthUser() (called by every protected route)
// checks a Bearer token against. `sessions` is an in-memory Map (keyed by token hash), persisted to SESSIONS_FILE on
// every change rather than re-read per request — deleteSessionsForUser() is the one way another
// module can reach into it (for revoking a deleted user's sessions). Also owns password hashing
// (salted scrypt, with transparent upgrade of legacy unsalted SHA-256 entries) and the in-memory
// login-attempt throttle — see those sections below.

// Sessions are keyed — in memory and in sessions.txt — by a SHA-256 of the bearer token, never the
// token itself, so a copy of that file (backup, log paste, stray read) is not a set of live logins.
// A bearer token is 256 random bits, so a plain unsalted hash is enough here (unlike a password,
// there is nothing to guess). Lines written before this held the raw token; loadSessions() hashes
// those on the way in so nobody is signed out by the upgrade, and the next save rewrites them.
const SESSION_KEY_PREFIX = 'sha256-';
const sessionKey = token => SESSION_KEY_PREFIX + crypto.createHash('sha256').update(token).digest('hex');

const sessions = new Map(); // sessionKey(token) → { username, expires }

export function loadSessions() {
  if (!fs.existsSync(SESSIONS_FILE)) return;
  const now = Date.now();
  for (const line of fs.readFileSync(SESSIONS_FILE, 'utf8').split('\n')) {
    const parts = line.split(':');
    if (parts.length !== 3) continue;
    const [tok, username, exp] = parts;
    const key = tok.trim();
    if (Number(exp) > now) sessions.set(key.startsWith(SESSION_KEY_PREFIX) ? key : sessionKey(key),
      { username: username.trim(), expires: Number(exp) });
  }
}

export function saveSessions() {
  const lines = [];
  for (const [tok, s] of sessions) lines.push(`${tok}:${s.username}:${s.expires}`);
  fs.writeFileSync(SESSIONS_FILE, lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
}

export function addSession(token, username) {
  sessions.set(sessionKey(token), { username, expires: Date.now() + SESSION_TTL });
  saveSessions();
}

// ---- Passwords ----
//
// Stored in users.txt as "scrypt$<salt hex>$<hash hex>": a per-user random salt and a memory-hard
// KDF, so a leaked file can't be reversed with a precomputed table and each guess is expensive.
// Accounts created before this still hold a bare 64-hex unsalted SHA-256 (the only format there
// used to be); verifyPassword() still accepts it and reports needsUpgrade so the login route can
// rewrite it in the new format the first time that user signs in — no forced password reset.
// Async (crypto.scrypt, not scryptSync) so a login never blocks every other request for the tens
// of milliseconds a hash takes.
const SCRYPT_KEYLEN = 64;
const scryptAsync = (pw, salt) => new Promise((res, rej) =>
  crypto.scrypt(pw, salt, SCRYPT_KEYLEN, (err, key) => (err ? rej(err) : res(key))));

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(pw, salt);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

const legacyHash = pw => crypto.createHash('sha256').update(pw).digest('hex');

const safeEqual = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);

// Resolves { ok, needsUpgrade }. [stored] may be undefined (no such user) — a dummy hash is still
// computed so an unknown username takes about as long to reject as a wrong password, rather than
// revealing which usernames exist by response time.
export async function verifyPassword(pw, stored) {
  const m = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/.exec(stored || '');
  if (m) {
    const key = await scryptAsync(pw, Buffer.from(m[1], 'hex'));
    return { ok: safeEqual(key, Buffer.from(m[2], 'hex')), needsUpgrade: false };
  }
  if (/^[0-9a-f]{64}$/.test(stored || '')) {
    return { ok: safeEqual(Buffer.from(legacyHash(pw)), Buffer.from(stored)), needsUpgrade: true };
  }
  await scryptAsync(pw, DUMMY_SALT);
  return { ok: false, needsUpgrade: false };
}
const DUMMY_SALT = Buffer.alloc(16);

// ---- Login throttling ----
//
// In memory only (a restart forgives everyone — fine for slowing online guessing). Keyed by
// client address + username rather than username alone, so a stranger hammering a name can't lock
// the real user out of their own account. After MAX_FAILURES wrong passwords the key is refused
// outright (HTTP 429) until LOCKOUT_MS after the latest failure; a successful login clears it.
const MAX_FAILURES = 5;
const LOCKOUT_MS   = 60 * 1000;
const failures = new Map(); // key → { count, last }

const throttleKey = (ip, username) => `${ip}|${username}`;

// Returns the seconds the caller must still wait, or 0 if an attempt is allowed.
export function loginRetryAfter(ip, username, now = Date.now()) {
  const f = failures.get(throttleKey(ip, username));
  if (!f || f.count < MAX_FAILURES) return 0;
  const left = f.last + LOCKOUT_MS - now;
  if (left <= 0) { failures.delete(throttleKey(ip, username)); return 0; }
  return Math.ceil(left / 1000);
}

export function recordLoginFailure(ip, username, now = Date.now()) {
  const key = throttleKey(ip, username);
  const f = failures.get(key);
  failures.set(key, { count: (f && now - f.last < LOCKOUT_MS ? f.count : 0) + 1, last: now });
  // Bound memory against a flood of distinct names: drop anything that has aged out.
  if (failures.size > 1000) for (const [k, v] of failures) if (now - v.last >= LOCKOUT_MS) failures.delete(k);
}

export function clearLoginFailures(ip, username) { failures.delete(throttleKey(ip, username)); }
export function resetLoginThrottleForTests() { failures.clear(); }
export function newToken() { return crypto.randomBytes(32).toString('hex'); }

export function readUsers() {
  if (!fs.existsSync(USERS_FILE)) return {};
  const out = {};
  for (const line of fs.readFileSync(USERS_FILE, 'utf8').split('\n')) {
    const colon = line.indexOf(':');
    if (colon > 0) out[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return out;
}

export function writeUsers(users) {
  fs.writeFileSync(USERS_FILE, Object.entries(users).map(([n, h]) => `${n}:${h}`).join('\n') + '\n', 'utf8');
}

export function readAdmins() {
  if (!fs.existsSync(ADMINS_FILE)) return new Set();
  return new Set(fs.readFileSync(ADMINS_FILE, 'utf8').split('\n').map(s => s.trim()).filter(Boolean));
}

export function writeAdmins(admins) {
  fs.writeFileSync(ADMINS_FILE, [...admins].join('\n') + '\n', 'utf8');
}

export function isAdmin(username) { return readAdmins().has(username); }

export function getAuthUser(req) {
  const h = req.headers['authorization'] || '';
  if (!h.startsWith('Bearer ')) return null;
  const key = sessionKey(h.slice(7));
  const s = sessions.get(key);
  if (!s) return null;
  if (s.expires < Date.now()) { sessions.delete(key); saveSessions(); return null; }
  return s.username;
}

// Used by the DELETE /api/users/:username route to revoke a deleted user's sessions —
// `sessions` itself stays a private module-level singleton (every request handler shares one
// in-memory session table, same as the original monolithic file), so this is the one place
// outside this module that needs to reach into it.
export function deleteSessionsForUser(username) {
  for (const [tok, s] of sessions) if (s.username === username) sessions.delete(tok);
}