'use strict';

// Thin clients for the RaceMaster server's REST API: sign-in/accounts, datasets, users, and the
// Mobile Files endpoints (device histories, progress pages, beacon reports, adoptions). Each
// function is one request returning the parsed reply — no caching, no retry, no sync state; the
// offline-first dataset sync lives in storage.js. Split out of storage.js, which re-exports all of
// it, so existing `import ... from './storage.js'` callers are unchanged.

import { encodeBody } from './sync-delta.js';

// A JSON POST body, gzipped when it is big enough to be worth it (a device history push is a couple of
// megabytes of repetitive JSON): { headers, body } to spread into fetch()'s options. The server inflates it.
async function jsonPost(token, payload) {
  const enc = await encodeBody(JSON.stringify(payload));
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}`, ...enc.headers },
    body: enc.body,
  };
}

// Fetch with a hard timeout — a stalled response (e.g. reconnecting after being
// offline) must not hang the caller forever and leave the app stuck on "Loading…".
export async function fetchTimed(url, opts = {}, ms = 15000) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ---- Auth API calls ----

export async function apiLogin(username, password) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return res.json();
}

export async function apiCreateAccount(username, password) {
  const res = await fetch('/api/auth/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return res.json();
}

export async function apiListDatasets(token) {
  const res = await fetch('/api/datasets', {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  if (!res.ok) return [];
  return res.json();
}

export async function apiCreateDataset(token, name, visibility) {
  const res = await fetch('/api/datasets', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ name, visibility }),
  });
  return res.json();
}

export async function apiChangeVisibility(token, owner, fullName, visibility) {
  const res = await fetch(`/api/datasets/${owner}/${fullName}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ visibility }),
  });
  return res.json();
}

export async function apiRenameDataset(token, owner, fullName, newName) {
  const res = await fetch(`/api/datasets/${owner}/${fullName}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ name: newName }),
  });
  return res.json();
}

export async function apiCopyDataset(token, fromOwner, fromFullName, toName, visibility, toOwner) {
  const res = await fetch('/api/datasets/copy', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ fromOwner, fromFullName, toName, visibility, toOwner }),
  });
  return res.json();
}

export async function apiDeleteDataset(token, owner, fullName) {
  const res = await fetch(`/api/datasets/${owner}/${fullName}`, {
    method: 'DELETE',
    headers: { 'Authorization': `Bearer ${token}` },
  });
  return res.json();
}

export async function apiListMobileFiles(token) {
  const res = await fetch('/api/mobile', {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  if (!res.ok) return [];
  return res.json();
}

// Lightweight counterpart — same shape/scoping as apiListMobileFiles() above, but each device
// costs the server one fs.statSync (mtime+size) rather than a full read+parse, and the response
// carries no `lines` (see GET /api/mobile/status, server/routes/mobile.js). Used by the Mobile
// Files page's own background poll (js/views/mobile-files.js) to check "anything new" cheaply
// before paying for the full apiListMobileFiles() fetch.
// [maxAgeDays] (optional) limits it to the races inside that window — see js/race-window.js.
export async function apiGetMobileStatus(token, maxAgeDays = null) {
  const res = await fetch(`/api/mobile/status${maxAgeDays ? `?maxAgeDays=${encodeURIComponent(maxAgeDays)}` : ''}`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  if (!res.ok) return [];
  return res.json();
}

// A race's whole folded progress table (the listing only carries a summary of it), fetched when someone
// opens it. Throws on a failure, null if there is none.
export async function apiGetProgressView(token, owner, raceLabel) {
  const res = await fetch(`/api/mobile/${encodeURIComponent(owner)}/${encodeURIComponent(raceLabel)}/progress/view`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Progress fetch failed (${res.status})`);
  return res.json();
}

// The listing the Mobile Files page works from, windowed and as deltas: [maxAgeDays] keeps out races older
// than the window (null = every race), [have] says what is already held (js/mobile-listing.js's
// buildHave) so device files come back as only what is new. Throws on any failure, so the page falls
// back to its last known list rather than showing an empty one.
export async function apiGetMobileListing(token, { maxAgeDays = null, have = {}, haveProgress = {} } = {}) {
  const res = await fetch('/api/mobile/listing', await jsonPost(token, { maxAgeDays, have, haveProgress }));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function apiDeleteMobileFile(token, owner, raceLabel, deviceName) {
  const res = await fetch(`/api/mobile/${owner}/${encodeURIComponent(raceLabel)}/${encodeURIComponent(deviceName)}`, {
    method: 'DELETE',
    headers: { 'Authorization': `Bearer ${token}` },
  });
  return res.json();
}

// Same endpoint a phone's own WiFi sync posts to (server.js's POST /api/mobile/:raceLabel) —
// used to push a phone-pulled device file (see phone-wifi-connect.js) into the server exactly as if
// the phone had sent it directly.
// [authoritative]: these lines were pulled straight from that phone (not relayed through a mule)
// — the server then lets a changed generation from it replace what's stored even if older (see
// server/mobile.js's classifyPush).
// Given up on after PUSH_TIMEOUT_MS: a server that accepts the connection and never answers (a dongle
// that is up with no upstream) would otherwise hold this call, and the poll tick waiting on it, for as long
// as the browser cares to wait. A timeout throws like any other unreachable server, so the callers' existing
// "save it locally to push later" path takes over.
export const PUSH_TIMEOUT_MS = 8000;
export async function apiPushMobileSync(token, raceLabel, deviceName, lines, { authoritative = false } = {}) {
  const res = await fetchTimed(`/api/mobile/${encodeURIComponent(raceLabel)}`,
    await jsonPost(token, { devices: { [deviceName]: lines }, ...(authoritative ? { authoritative: [deviceName] } : {}) }),
    PUSH_TIMEOUT_MS);
  return res.json();
}

// Pushes progress-log pages ({author, from, upTo, records}, see docs/progress-log.md and
// js/progress-sync.js) to server.js's POST /api/mobile/:owner/:raceLabel/progress. An empty `pages`
// array is a status check: nothing is stored, the reply's `vector` says where the server's logs
// end, and the sender resumes from there. owner is the current dataset's own owner (not
// necessarily the logged-in user - an admin can push this for someone else's dataset), same as
// every other owner-scoped mobile/dataset route. Throws on any non-2xx so the caller stops and
// retries on the next change instead of treating an error body as a vector.
export async function apiPushProgressPages(token, owner, raceLabel, pages) {
  const res = await fetch(`/api/mobile/${owner}/${encodeURIComponent(raceLabel)}/progress`, await jsonPost(token, { pages }));
  if (!res.ok) throw new Error(`Progress push failed (${res.status})`);
  return res.json();
}

// One page-set of a race's progress from the server, beyond [vectorText] (the "author.line,…"
// form from progress-log.js encodeVector): {pages, more}, or null when the server holds none yet.
export async function apiGetProgressPages(token, raceLabel, vectorText) {
  const q = vectorText ? `?since=${encodeURIComponent(vectorText)}` : '';
  const res = await fetch(`/api/mobile/${encodeURIComponent(raceLabel)}/progress${q}`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Progress fetch failed (${res.status})`);
  return res.json();
}

// Reads a race's post-race beacon housekeeping report — server/routes/mobile.js's
// GET /api/mobile/:owner/:raceLabel/beacons (see js/views/mobile-files-beacons.js's "Read beacons
// report" server-read fallback). Returns null on a 404 (nothing reported yet) or any other
// non-2xx, rather than throwing — the caller treats "nothing yet" as a normal, expected state.
export async function apiReadBeaconsReport(token, owner, raceLabel) {
  const res = await fetch(`/api/mobile/${owner}/${encodeURIComponent(raceLabel)}/beacons`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return res.json();
}

// Pushes a beacons.json report to server/routes/mobile.js's
// POST /api/mobile/:owner/:raceLabel/beacons — used by a hand-built fixture today (the mobile
// app's own producer isn't built yet, see ToDo.MD), and by a future phone-pulled report once
// the phone's local API has a route to pull one from.
export async function apiPushBeaconsReport(token, owner, raceLabel, payload) {
  const res = await fetch(`/api/mobile/${owner}/${encodeURIComponent(raceLabel)}/beacons`, await jsonPost(token, payload));
  return res.json();
}

// Writes (or, with a null target, clears) a device's adoption marker — server/routes/mobile.js's
// POST /api/mobile/:owner/:raceLabel/adoptions. [owner]/[raceLabel] are the folder the device's
// own file lives in (its Devices-tab row), not the dataset. Throws on a non-2xx.
export async function apiSetAdoption(token, owner, raceLabel, deviceName, targetRaceLabel) {
  const res = await fetch(`/api/mobile/${owner}/${encodeURIComponent(raceLabel)}/adoptions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body: JSON.stringify({ deviceName, raceLabel: targetRaceLabel || null }),
  });
  if (!res.ok) throw new Error(`Adoption write failed (${res.status})`);
  return res.json();
}

export async function apiListUsers(token) {
  const res = await fetch('/api/users', { headers: { 'Authorization': `Bearer ${token}` } });
  return res.json();
}

export async function apiCreateUser(token, username, password) {
  const res = await fetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body: JSON.stringify({ username, password }),
  });
  return res.json();
}

export async function apiSetUserAdmin(token, username, makeAdmin) {
  const res = await fetch(`/api/users/${encodeURIComponent(username)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body: JSON.stringify({ isAdmin: makeAdmin }),
  });
  return res.json();
}

export async function apiDeleteUser(token, username) {
  const res = await fetch(`/api/users/${encodeURIComponent(username)}`, {
    method: 'DELETE',
    headers: { 'Authorization': `Bearer ${token}` },
  });
  return res.json();
}

export async function apiReadDataset(token, owner, fullName) {
  const res = await fetchTimed(`/api/data/${owner}/${fullName}`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
