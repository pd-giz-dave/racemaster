'use strict';

import { readBody, jsonReply, SMALL_BODY_BYTES } from '../http-utils.js';
import { sanitiseName } from '../datasets.js';
import {
  readUsers, writeUsers, readAdmins, writeAdmins, hashPassword, verifyPassword, newToken, addSession, isAdmin,
  loginRetryAfter, recordLoginFailure, clearLoginFailures,
} from '../auth.js';

// POST /api/auth/* route handlers — login (throttled: HTTP 429 after repeated failures) and self-service account creation. Mounted by
// server/router.js ahead of the other route groups; all credential/session logic itself lives
// in server/auth.js, this module only validates the request and shapes the response.

// Returns true if this request was matched and handled (a response was sent), false otherwise.
export async function handleAuthRoutes(req, res, pathname) {
  // POST /api/auth/login
  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const body = JSON.parse(await readBody(req, SMALL_BODY_BYTES));
    const users = readUsers();
    const username = (body.username || '').trim();
    const ip = req.socket?.remoteAddress || '';
    const wait = loginRetryAfter(ip, username);
    if (wait) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': String(wait) });
      res.end(JSON.stringify({ error: `Too many failed attempts — try again in ${wait}s` }));
      return true;
    }
    const { ok, needsUpgrade } = await verifyPassword(String(body.password || ''), users[username]);
    if (!ok) {
      recordLoginFailure(ip, username);
      jsonReply(res, 401, { error: 'Invalid username or password' });
      return true;
    }
    clearLoginFailures(ip, username);
    if (needsUpgrade) {
      // An old unsalted SHA-256 — re-store it salted now we briefly hold the real password. Re-read
      // so a concurrent change to users.txt isn't overwritten with this request's stale copy.
      const fresh = readUsers();
      if (fresh[username] === users[username]) {
        fresh[username] = await hashPassword(String(body.password));
        writeUsers(fresh);
      }
    }
    const token = newToken();
    addSession(token, username);
    jsonReply(res, 200, { token, username, isAdmin: isAdmin(username) });
    return true;
  }

  // POST /api/auth/create
  if (pathname === '/api/auth/create' && req.method === 'POST') {
    const body = JSON.parse(await readBody(req, SMALL_BODY_BYTES));
    const username = sanitiseName(body.username || '').slice(0, 32);
    const password = (body.password || '').trim();
    if (!username || password.length < 4) {
      jsonReply(res, 400, { error: 'Username required; password must be at least 4 characters' });
      return true;
    }
    // Hashed before reading users.txt: the read-check-write below must stay synchronous so two
    // simultaneous sign-ups can't overwrite each other's new account.
    const pwHash = await hashPassword(password);
    const users = readUsers();
    if (users[username]) { jsonReply(res, 409, { error: `Username "${username}" already exists` }); return true; }
    const admins = readAdmins();
    if (Object.keys(users).length === 0) { admins.add(username); writeAdmins(admins); }
    users[username] = pwHash;
    writeUsers(users);
    const token = newToken();
    addSession(token, username);
    console.log(`Account created: ${username}${admins.has(username) ? ' (admin)' : ''}`);
    jsonReply(res, 200, { token, username, isAdmin: admins.has(username) });
    return true;
  }

  return false;
}