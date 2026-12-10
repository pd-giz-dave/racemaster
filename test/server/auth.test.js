'use strict';

import './helpers/setup-root.js';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import crypto from 'crypto';

import { ensureDirs, USERS_FILE, ADMINS_FILE, SESSIONS_FILE } from '../../server/config.js';
import {
  hashPassword, verifyPassword, loginRetryAfter, recordLoginFailure, clearLoginFailures,
  resetLoginThrottleForTests, newToken, readUsers, writeUsers, readAdmins, writeAdmins, isAdmin,
  loadSessions, saveSessions, addSession, getAuthUser, deleteSessionsForUser,
} from '../../server/auth.js';

beforeEach(() => {
  ensureDirs();
  for (const f of [USERS_FILE, ADMINS_FILE, SESSIONS_FILE]) {
    try { fs.unlinkSync(f); } catch { /* not present */ }
  }
});

describe('server/auth.js:hashPassword / verifyPassword / newToken', () => {
  it('hashPassword is salted: the same password hashes differently each time, in scrypt$salt$hash form', async () => {
    const h1 = await hashPassword('secret');
    const h2 = await hashPassword('secret');
    assert.match(h1, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.notEqual(h1, h2);
  });

  it('verifyPassword accepts the right password and rejects a wrong one', async () => {
    const h = await hashPassword('secret');
    assert.deepEqual(await verifyPassword('secret', h), { ok: true, needsUpgrade: false });
    assert.deepEqual(await verifyPassword('Secret', h), { ok: false, needsUpgrade: false });
  });

  it('verifyPassword still accepts a legacy unsalted sha256 hash, flagging it for upgrade', async () => {
    const legacy = crypto.createHash('sha256').update('secret').digest('hex');
    assert.deepEqual(await verifyPassword('secret', legacy), { ok: true, needsUpgrade: true });
    assert.deepEqual(await verifyPassword('nope', legacy), { ok: false, needsUpgrade: true });
  });

  it('verifyPassword rejects an unknown user or a malformed stored value', async () => {
    assert.equal((await verifyPassword('secret', undefined)).ok, false);
    assert.equal((await verifyPassword('secret', 'deadbeef')).ok, false);
    assert.equal((await verifyPassword('', '')).ok, false);
  });

  it('newToken produces a 64-char hex random string, different each time', () => {
    const t1 = newToken();
    const t2 = newToken();
    assert.match(t1, /^[0-9a-f]{64}$/);
    assert.notEqual(t1, t2);
  });
});

describe('server/auth.js:readUsers / writeUsers', () => {
  it('round-trips a users map through the file', () => {
    writeUsers({ alice: 'hash1', bob: 'hash2' });
    assert.deepEqual(readUsers(), { alice: 'hash1', bob: 'hash2' });
  });

  it('returns {} when the file does not exist', () => {
    assert.deepEqual(readUsers(), {});
  });
});

describe('server/auth.js:readAdmins / writeAdmins / isAdmin', () => {
  it('round-trips an admin set through the file', () => {
    writeAdmins(new Set(['alice']));
    assert.deepEqual(readAdmins(), new Set(['alice']));
    assert.equal(isAdmin('alice'), true);
    assert.equal(isAdmin('bob'), false);
  });

  it('returns an empty set when the file does not exist', () => {
    assert.deepEqual(readAdmins(), new Set());
  });
});

describe('server/auth.js:sessions (loadSessions / saveSessions / addSession / getAuthUser)', () => {
  function fakeReq(token) {
    return { headers: token ? { authorization: `Bearer ${token}` } : {} };
  }

  it('addSession makes the token immediately usable via getAuthUser', () => {
    addSession('tok1', 'alice');
    assert.equal(getAuthUser(fakeReq('tok1')), 'alice');
  });

  it('getAuthUser returns null for a missing/malformed Authorization header', () => {
    assert.equal(getAuthUser(fakeReq(null)), null);
    assert.equal(getAuthUser({ headers: { authorization: 'NotBearer xyz' } }), null);
  });

  it('getAuthUser returns null for an unknown token', () => {
    assert.equal(getAuthUser(fakeReq('never-issued')), null);
  });

  it('addSession persists to SESSIONS_FILE, and loadSessions repopulates from it (e.g. after a restart)', () => {
    addSession('tok2', 'bob');
    assert.equal(fs.existsSync(SESSIONS_FILE), true);
    const raw = fs.readFileSync(SESSIONS_FILE, 'utf8');
    assert.match(raw, /^sha256-[0-9a-f]{64}:bob:\d+$/m);
    assert.doesNotMatch(raw, /tok2/, 'the raw token must never be written to disk');
    loadSessions();
    assert.equal(getAuthUser(fakeReq('tok2')), 'bob');
  });

  it('loadSessions accepts a legacy raw-token line (so an upgrade signs nobody out) and rewrites it hashed', () => {
    const future = Date.now() + 60_000;
    fs.writeFileSync(SESSIONS_FILE, `legacy-tok:gina:${future}\n`, 'utf8');
    loadSessions();
    assert.equal(getAuthUser(fakeReq('legacy-tok')), 'gina');
    saveSessions();
    const raw = fs.readFileSync(SESSIONS_FILE, 'utf8');
    assert.doesNotMatch(raw, /legacy-tok/);
    assert.match(raw, /^sha256-[0-9a-f]{64}:gina:\d+$/m);
  });

  it('presenting the stored hash itself as the bearer token does not log in', () => {
    addSession('tok-real', 'hank');
    const hash = fs.readFileSync(SESSIONS_FILE, 'utf8').split(':')[0];
    assert.equal(getAuthUser(fakeReq(hash)), null);
  });

  it('loadSessions skips already-expired entries from the file', () => {
    const past = Date.now() - 1000;
    fs.writeFileSync(SESSIONS_FILE, `expired-tok:carol:${past}\n`, 'utf8');
    loadSessions();
    assert.equal(getAuthUser(fakeReq('expired-tok')), null);
  });

  it('getAuthUser evicts and rejects a token that has since passed its expiry', () => {
    // Directly seed an expired session by writing the file and reloading, rather than waiting.
    const past = Date.now() - 1000;
    fs.writeFileSync(SESSIONS_FILE, `stale-tok:dave:${past}\n`, 'utf8');
    loadSessions();
    assert.equal(getAuthUser(fakeReq('stale-tok')), null);
  });

  it('deleteSessionsForUser removes every session belonging to that user, leaving others intact', () => {
    addSession('tokA', 'eve');
    addSession('tokB', 'eve');
    addSession('tokC', 'frank');
    deleteSessionsForUser('eve');
    saveSessions();
    assert.equal(getAuthUser(fakeReq('tokA')), null);
    assert.equal(getAuthUser(fakeReq('tokB')), null);
    assert.equal(getAuthUser(fakeReq('tokC')), 'frank');
  });
});

describe('server/auth.js:login throttling', () => {
  beforeEach(() => resetLoginThrottleForTests());

  it('allows attempts until the fifth failure, then locks that address+user out for 60s', () => {
    const t = 1_000_000;
    for (let i = 0; i < 4; i++) recordLoginFailure('1.2.3.4', 'alice', t);
    assert.equal(loginRetryAfter('1.2.3.4', 'alice', t), 0);
    recordLoginFailure('1.2.3.4', 'alice', t);
    assert.equal(loginRetryAfter('1.2.3.4', 'alice', t), 60);
    assert.equal(loginRetryAfter('1.2.3.4', 'alice', t + 59_000), 1);
    assert.equal(loginRetryAfter('1.2.3.4', 'alice', t + 60_000), 0);
  });

  it('does not lock out the same user from a different address, or another user from the same one', () => {
    for (let i = 0; i < 5; i++) recordLoginFailure('1.2.3.4', 'alice', 1000);
    assert.equal(loginRetryAfter('5.6.7.8', 'alice', 1000), 0);
    assert.equal(loginRetryAfter('1.2.3.4', 'bob', 1000), 0);
  });

  it('a successful login clears the failure count', () => {
    for (let i = 0; i < 4; i++) recordLoginFailure('1.2.3.4', 'alice', 1000);
    clearLoginFailures('1.2.3.4', 'alice');
    recordLoginFailure('1.2.3.4', 'alice', 1000);
    assert.equal(loginRetryAfter('1.2.3.4', 'alice', 1000), 0);
  });

  it('failures older than the lockout window start counting again from one', () => {
    for (let i = 0; i < 4; i++) recordLoginFailure('1.2.3.4', 'alice', 1000);
    recordLoginFailure('1.2.3.4', 'alice', 1000 + 61_000);
    assert.equal(loginRetryAfter('1.2.3.4', 'alice', 1000 + 61_000), 0);
  });
});
