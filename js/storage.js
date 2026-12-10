'use strict';

import { formatCSV } from './csv.js';
import { callPhone } from './phone-bridge.js';

// ============================================================
// Offline-first server-backed storage.
//
// Startup  — push any pending local changes to the server, then
//            pull the full JSON state into localStorage.  Falls
//            back to the cached copy if the server is offline.
// Runtime  — all reads/writes hit localStorage immediately.
//            A debounced task syncs the full state to the server
//            2 s after the last write, whenever it is reachable.
//            A PUT whose own response is lost (dropped connection,
//            or our own timeout) is reconciled against the server
//            on the next retry rather than assumed to have failed —
//            see reconcileAmbiguousPush()'s own doc below. Only one
//            PUT is ever in flight (syncToServer()); a failed push is
//            retried after 10 s without waiting for another edit.
//
// Server endpoints (server.js):
//   POST /api/auth/login         { username, password } → { token, username }
//   POST /api/auth/create        { username, password } → { token, username }
//   GET  /api/datasets           → string[]
//   POST /api/datasets           { name } → { ok, name }
//   GET  /api/data/:dataset      → full JSON state
//   PUT  /api/data/:dataset      → replace full JSON state → { ok, version };
//                                  409 if the body's _version is not the server's current one
// ============================================================

const CACHE_KEY      = 'racemaster-data';       // localStorage: full state object
const DIRTY_KEY      = 'racemaster-dirty';      // localStorage: unsynced changes flag
const TOKEN_KEY      = 'racemaster-token';      // localStorage: auth token
const DATASET_KEY    = 'racemaster-dataset';    // localStorage: current dataset name
const USERNAME_KEY   = 'racemaster-username';   // localStorage: logged-in username
const IS_ADMIN_KEY   = 'racemaster-isadmin';    // localStorage: admin flag
const STANDALONE_KEY = 'racemaster-standalone'; // localStorage: standalone mode flag

let _syncTimer    = null;
let _conflicted   = false;

// Fetch with a hard timeout — a stalled response (e.g. reconnecting after being
// offline) must not hang the caller forever and leave the app stuck on "Loading…".
async function fetchTimed(url, opts = {}, ms = 15000) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ---- Session management ----

export function getSession() {
  const token   = localStorage.getItem(TOKEN_KEY);
  const dataset = localStorage.getItem(DATASET_KEY);
  if (!token || !dataset) return null;
  return { token, dataset };
}

export function setSession(token, dataset) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(DATASET_KEY, dataset);
  localStorage.removeItem(STANDALONE_KEY);
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(DATASET_KEY);
}

export function clearCredentials() {
  localStorage.removeItem(USERNAME_KEY);
  localStorage.removeItem(IS_ADMIN_KEY);
}

export function getUsername() { return localStorage.getItem(USERNAME_KEY) || ''; }
export function setUsername(u) { localStorage.setItem(USERNAME_KEY, u || ''); }
export function getIsAdmin()   { return localStorage.getItem(IS_ADMIN_KEY) === 'true'; }
export function setIsAdmin(v)  { localStorage.setItem(IS_ADMIN_KEY, v ? 'true' : 'false'); }

export function isDirty() {
  return localStorage.getItem(DIRTY_KEY) === 'true';
}

export function getVersion()     { return cacheLoad()._version || 0; }
export function isConflicted()  { return _conflicted; }

export function hasCachedData() {
  const data = cacheLoad();
  return Object.values(data).some(v => Array.isArray(v) && v.length > 0);
}

export function isStandalone() {
  return localStorage.getItem(STANDALONE_KEY) === 'true';
}

export function setStandalone(value) {
  if (value) localStorage.setItem(STANDALONE_KEY, 'true');
  else        localStorage.removeItem(STANDALONE_KEY);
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
export async function apiGetMobileStatus(token) {
  const res = await fetch('/api/mobile/status', {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  if (!res.ok) return [];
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
// used to push a Bluetooth-pulled device file (see mule-ble.js) into the server exactly as if
// the phone had sent it directly.
// [authoritative]: these lines were pulled straight from that phone (not relayed through a mule)
// — the server then lets a changed generation from it replace what's stored even if older (see
// server/mobile.js's classifyPush).
export async function apiPushMobileSync(token, raceLabel, deviceName, lines, { authoritative = false } = {}) {
  const res = await fetch(`/api/mobile/${encodeURIComponent(raceLabel)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body: JSON.stringify({ devices: { [deviceName]: lines }, ...(authoritative ? { authoritative: [deviceName] } : {}) }),
  });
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
  const res = await fetch(`/api/mobile/${owner}/${encodeURIComponent(raceLabel)}/progress`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body: JSON.stringify({ pages }),
  });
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
// app's own producer isn't built yet, see ToDo.MD), and by a future BT-pulled report once
// js/mule-ble.js's pullBeaconsReportFromConnectedPhone() has a real characteristic to pull from.
export async function apiPushBeaconsReport(token, owner, raceLabel, payload) {
  const res = await fetch(`/api/mobile/${owner}/${encodeURIComponent(raceLabel)}/beacons`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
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

// ---- Phone-WiFi API calls (racemaster-mobile's LocalHttpServer.kt — TODO.md's "Mule mode
// tweak") ----
//
// A separate, parallel set of functions rather than a mode flag threaded through the
// apiXxx/apiPushMobileSync functions above: the auth (a phone-pairing token, not this app's own
// login token), base path (/api/local/ vs /api/mobile/), and transport (postMessage via
// phone-bridge.js, not a same-origin fetch()) all differ enough that keeping them separate is
// clearer than making the existing functions polymorphic over "remote server vs phone" — mirrors
// how mule-ble.js's own Bluetooth path already sits alongside these as a third, independent way
// to reach a phone.

// GET /api/local/ping is deliberately the one unauthenticated route (LocalHttpServer.kt) — a
// reachability probe only. It ignores whatever token it's given, so a 200 here says nothing
// about whether that token is actually valid; only the auth-gated calls below can tell you that.
export async function apiLocalPing(token) {
  const { status, body } = await callPhone('GET', '/api/local/ping', token);
  return status === 200 && body?.ok === true;
}

// Every other /api/local/... route is bearer-gated against the phone's own local pairing token
// (requireLocalToken in LocalServerAuth.kt) — a 401 here means that token, not the connection
// itself; everything below surfaces that distinctly rather than a bare "Phone returned 401".
function throwOnLocalApiError(status) {
  if (status === 401) {
    throw new Error('The phone rejected this token — check it matches the one shown on its own "Connect via WiFi" screen.');
  }
  throw new Error(`Phone returned ${status}`);
}

export async function apiLocalStatus(token) {
  const { status, body } = await callPhone('GET', '/api/local/status', token);
  if (status !== 200) throwOnLocalApiError(status);
  return body; // { deviceId, deviceName, raceLabel, lastLineNumber }
}

// One page of the phone's own history past `since`: the phone sends at most a bounded number of
// records, lowest line first (LocalServerTuning.HISTORY_PAGE_RECORDS in the Android app), so a big
// backlog never has to survive one long transfer over a weak link. `more` is true when records past
// this page exist — the caller pulls again at once, from the highest line it received. A phone that
// predates the marker sends none, which reads as false (the whole history, as it always did).
export async function apiLocalGetHistory(token, raceLabel, since) {
  const { status, body } = await callPhone('GET', `/api/local/${encodeURIComponent(raceLabel)}/history?since=${since}`, token);
  if (status !== 200) throwOnLocalApiError(status);
  return { records: body.records || [], more: body.more === true };
}

export async function apiLocalPushSync(token, raceLabel, deviceName, records) {
  const { status, body } = await callPhone('POST', `/api/local/${encodeURIComponent(raceLabel)}`, token, { deviceName, records });
  if (status !== 200) throwOnLocalApiError(status);
  return body;
}

export async function apiLocalAck(token, raceLabel, lineNumbers) {
  const { status } = await callPhone('POST', `/api/local/${encodeURIComponent(raceLabel)}/ack`, token, { lineNumbers });
  return status === 200;
}

// A Mule phone with no active race of its own (pure relay duty) reports an empty raceLabel from
// apiLocalStatus — these three cover what apiLocalGetHistory/apiLocalAck never could: whatever
// it's separately holding on OTHER, genuinely different nearby phones' behalf after pulling it
// over BLE (LocalHttpServer.kt's relay routes, the WiFi twin of mule-ble.js's own relay-manifest
// pull). Without these, a web app connected over WiFi to a Mule only ever saw that Mule's own
// race — nothing it was relaying for anyone else ever made it through.
export async function apiLocalRelayManifest(token) {
  const { status, body } = await callPhone('GET', '/api/local/relay/manifest', token);
  if (status !== 200) throwOnLocalApiError(status);
  return body.entries || []; // [{ originDeviceId, originDeviceName, originRaceLabel, lastLineNumber }]
}

// One page, with the same `more` marker as apiLocalGetHistory.
export async function apiLocalRelayHistory(token, sourceDeviceId, sourceRaceLabel, since) {
  const path = `/api/local/relay/history?sourceDeviceId=${encodeURIComponent(sourceDeviceId)}&sourceRaceLabel=${encodeURIComponent(sourceRaceLabel)}&since=${since}`;
  const { status, body } = await callPhone('GET', path, token);
  if (status !== 200) throwOnLocalApiError(status);
  return { records: body.records || [], more: body.more === true };
}

export async function apiLocalRelayAck(token, sourceDeviceId, sourceRaceLabel, lineNumbers) {
  const { status } = await callPhone('POST', '/api/local/relay/ack', token, { sourceDeviceId, sourceRaceLabel, lineNumbers });
  return status === 200;
}

export async function apiLocalPushProgress(token, raceLabel, payload) {
  const { status } = await callPhone('POST', `/api/local/${encodeURIComponent(raceLabel)}/progress`, token, { payload });
  return status === 200;
}

// Progress addressed to a device this phone merely RELAYS for (payload.targetDeviceId set) — the
// WiFi twin of mule-ble.js's relay-forward over Bluetooth. A different route from
// apiLocalPushProgress because that one only stores into a race the phone itself holds, and a
// pure Mule holds none; this one makes the Mule cache it and hand it on to the target.
export async function apiLocalPushRelayProgress(token, payload) {
  const { status } = await callPhone('POST', '/api/local/relay/progress', token, { payload });
  return status === 200;
}

// One-way, best-effort: tells a connected phone which race(s) this browser currently has loaded
// (see phone-wifi-connect.js's announceCurrentRace) — the offline-safe substitute a Mule phone's
// own Setup Race picker falls back to when it can't ask the remote server, and which it also
// relays on over Bluetooth to its own nearby peers (LocalHttpServer.kt's
// POST /api/local/announce-race, MuleRepository.getAvailableRaces).
export async function apiLocalAnnounceRace(token, races) {
  const { status } = await callPhone('POST', '/api/local/announce-race', token, { races });
  return status === 200;
}

// ---- Bluetooth-pulled files pending an eventual server push (field use, no network) ----
//
// Keyed by owner (the signed-in user at pull time) + raceLabel + deviceName, same identity a
// server-stored file has, so a pending entry and its eventually-pushed server copy are never
// mistaken for two different files. Lives entirely in this browser — there is deliberately no
// server counterpart until it's actually pushed.

const PENDING_MOBILE_KEY = 'racemaster-pending-mobile';

function loadPendingMobileFiles() {
  try { return JSON.parse(localStorage.getItem(PENDING_MOBILE_KEY) || '[]'); } catch { return []; }
}

function storePendingMobileFiles(list) {
  localStorage.setItem(PENDING_MOBILE_KEY, JSON.stringify(list));
}

export function getPendingMobileFiles() {
  return loadPendingMobileFiles();
}

// Append-merges [lines] into any existing pending entry for this device (deduped by
// lineNumber), rather than replacing it outright — mule-ble.js's Bluetooth pulls now request
// only the delta since last time (see its own getLastPulledLineNumber), so a failed push after
// a second pull must not overwrite (and so silently lose) records from an earlier pull that
// never made it to the server yet. Same append-merge semantics as server.js's own POST
// /api/mobile/:raceLabel, which this is standing in for while the server's unreachable.
//
// deviceId (the true origin device's own stable id from mule-ble.js's pull result, never the
// connected Mule's for a relayed entry) is carried alongside purely so a later Discard can call
// mule-ble.js's resetLastPulledLineNumber — without it, discarding this copy would leave that
// delta cursor advanced past the very data just thrown away, and the next pull would only
// fetch what's new since then instead of the whole file again.
export function savePendingMobileFile(owner, raceLabel, deviceName, deviceId, lines) {
  const list = loadPendingMobileFiles();
  const existing = list.find(f => f.owner === owner && f.raceLabel === raceLabel && f.deviceName === deviceName);
  // A "NewRace" marker anywhere in this freshly-pulled batch (see the mobile app's
  // HistoryAction.NEW_RACE) means whatever's already pending for this exact identity is from a
  // different, since-superseded race that merely reused the same label — replace it outright
  // instead of append-merging, mirroring the server's own wipe-not-merge rule for the same
  // signal (server/routes/mobile.js) — this is exactly the local stand-in for that server-side
  // merge while it's unreachable, so it must not let stale content survive underneath it.
  const startingFresh = lines.some(l => l?.action === 'NewRace');
  if (existing && !startingFresh) {
    const seenLineNumbers = new Set(existing.lines.map(l => l.lineNumber).filter(n => Number.isFinite(n)));
    existing.lines = [...existing.lines, ...lines.filter(l => Number.isFinite(l.lineNumber) && !seenLineNumbers.has(l.lineNumber))];
    existing.deviceId = deviceId;
    existing.pulledAt = new Date().toISOString();
  } else if (existing) {
    existing.lines = lines;
    existing.deviceId = deviceId;
    existing.pulledAt = new Date().toISOString();
  } else {
    list.push({ owner, raceLabel, deviceName, deviceId, lines, pulledAt: new Date().toISOString() });
  }
  storePendingMobileFiles(list);
}

export function removePendingMobileFile(owner, raceLabel, deviceName) {
  storePendingMobileFiles(loadPendingMobileFiles().filter(f => !(f.owner === owner && f.raceLabel === raceLabel && f.deviceName === deviceName)));
}

// Scenario this exists for: web-app offline, phones also offline, a Bluetooth pull lands in
// the pending queue above because pullAndSyncConnectedPhone()'s own push attempt failed —
// then the web-app comes back online. Without this, that data only ever leaves the browser if
// someone remembers to click Push on the Mobile Files page. Called from connect.js's
// pingServerNow() on every successful ping, so it naturally retries each tick until it
// succeeds; reuses the exact same push call (and so the exact same delta data — the pending
// queue only ever holds what mule-ble.js pulled since its own last-pulled cursor) that the
// manual Push button and the initial BLE-pull push already use — just triggered automatically
// instead of by a click. flushInProgress guards against a slow flush still running when the
// next tick's ping succeeds again.
let flushInProgress = false;
export async function flushPendingMobileFiles() {
  if (flushInProgress) return;
  const session = getSession();
  if (!session) return;
  const owner = getUsername();
  const pending = loadPendingMobileFiles().filter(f => f.owner === owner);
  if (!pending.length) return;
  flushInProgress = true;
  try {
    for (const f of pending) {
      let result;
      try {
        result = await apiPushMobileSync(session.token, f.raceLabel, f.deviceName, f.lines);
      } catch {
        return; // server went unreachable again mid-flush — leave the rest queued for next tick
      }
      if (result.error) continue; // leave this one queued rather than silently dropping its data
      removePendingMobileFile(f.owner, f.raceLabel, f.deviceName);
    }
  } finally {
    flushInProgress = false;
  }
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

/** Create a new dataset and push the current local cache into it without switching. */
export async function saveAsDataset(token, owner, name, visibility) {
  const createRes = await fetch('/api/datasets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body: JSON.stringify({ name, visibility }),
  });
  const created = await createRes.json();
  if (created.error) return created;

  const saveData = cacheLoad();
  saveData._version = 1; // new dataset always starts at version 1
  const pushRes = await fetch(`/api/data/${owner}/${created.fullName}?force=true`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body: JSON.stringify(saveData),
  });
  if (!pushRes.ok) return { error: 'Dataset created but push failed' };
  return created;
}

// ---- Local cache ----

function cacheLoad() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

function notifyDirty() {
  window.dispatchEvent(new CustomEvent('racemaster-dirty-change'));
}

function cacheSaveTable(table, rows) {
  try {
    const cache = cacheLoad();
    cache[table] = rows;
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    localStorage.setItem(DIRTY_KEY, 'true');
    notifyDirty();
  } catch (e) {
    console.warn('localStorage write failed:', e.message);
  }
}

// ---- Server sync ----

function notifyConflict() {
  window.dispatchEvent(new CustomEvent('racemaster-conflict'));
}

// Flags a genuine conflict. Notifies only on the false -> true transition: several PUTs failing
// in a row (a flaky link, retries piling up) used to fire one 'racemaster-conflict' each, which
// stacked one "Show differences?" dialog per event.
function flagConflict(silent) {
  const already = _conflicted;
  _conflicted = true;
  if (!silent && !already) notifyConflict();
}

// Content (everything but _version) of recent PUT bodies whose outcome we never confirmed. A
// request that timed out or was dropped client-side can still be delivered and applied later, so
// when a later PUT is rejected 409 and the server's content turns out to be one of these, the
// "newer" server copy is just our own late-landing write, not another session's — see
// reconcileAfterConflict().
const MAX_UNCONFIRMED = 8;
let _unconfirmed = [];

function contentOf(json) {
  const { _version, ...rest } = typeof json === 'string' ? JSON.parse(json) : json;
  return JSON.stringify(rest);
}
function rememberUnconfirmed(body) {
  try { _unconfirmed.push(contentOf(body)); } catch { return; }
  if (_unconfirmed.length > MAX_UNCONFIRMED) _unconfirmed.shift();
}

// A 409 for a single user is usually our own earlier PUT landing late. Fetches the server's
// copy: if its content is exactly one of our own unconfirmed writes, adopt its version as the
// new baseline (cache stays dirty and is resent on top of it) and report it as not a conflict.
// Returns true (our own write — carry on), false (a genuine conflict — never silently
// overwritten: server content is not ours, or the check itself got a non-OK reply), or null
// (the server couldn't be reached to check — not evidence of a conflict, so the caller retries).
async function reconcileAfterConflict(session) {
  let serverData;
  try {
    const res = await fetchTimed(`/api/data/${session.dataset}`, { headers: { 'Authorization': `Bearer ${session.token}` } });
    if (!res.ok) return false;
    serverData = await res.json();
  } catch {
    return null; // couldn't tell — not evidence of a genuine conflict
  }
  if (!_unconfirmed.includes(contentOf(serverData))) return false;
  const cache = cacheLoad();
  cache._version = serverData._version;
  localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  localStorage.setItem(DIRTY_KEY, 'true');
  notifyDirty();
  return true;
}

// A PUT whose response we never saw — a dropped connection, or our own fetchTimed() timeout
// firing moments before a slow reply would otherwise have arrived — is NOT the same as a PUT
// that never reached the server at all. On a flaky connection it may well have landed and been
// applied, bumping the server's own `_version`, while we still (wrongly) believe we're still at
// our old version and still dirty. Left unreconciled, the next write's own debounced retry
// resends an even-more-current cache still tagged with that stale `_version`, and the server
// correctly rejects it as a 409 "conflict" — except the version it reports as "ahead" is
// actually the STALE snapshot from the lost-response write, and our own current cache (reported
// as "behind") is actually the more complete, more recent one. Confirmed in the field: a
// single-user race, a dodgy connection, and a conflict dialog reporting the server a revision
// ahead while its own data was visibly behind what had just been entered.
//
// A quick reconciling GET after any such ambiguous failure tells the difference: if the
// server's own content (ignoring `_version` itself) exactly matches what we just tried to PUT,
// that write was unmistakably ours landing without its ack — adopt the server's version as our
// own new baseline (JSON.stringify equality, the same deep-equal idiom mobile-files-progress.js's
// own applyComputedResults() already uses for "did anything actually change") so the next save
// compares against the truth instead of stale bookkeeping, and only clear the dirty flag if
// nothing's been typed since (the cache may already have moved on while we were retrying, in
// which case it's still correctly dirty and goes out on the very next tick, now against the
// right baseline). Anything else — content that doesn't match, or no server-side version change
// at all — is left exactly as it already was: either a genuine external conflict (flagged the
// same way an ordinary 409 already is, never silently overwritten — that would reintroduce the
// silent-conflict-discard bug this sync already guards against elsewhere) or a write that truly
// never reached the server, retried on the next write same as before.
async function reconcileAmbiguousPush(session, sentBody, silent) {
  let res;
  try {
    res = await fetchTimed(`/api/data/${session.dataset}`, { headers: { 'Authorization': `Bearer ${session.token}` } });
  } catch {
    return; // still unreachable — dirty flag persists, retried on the next write
  }
  if (!res.ok) return; // 401/etc — left to the usual paths (restoreDirectory, pingServerNow)
  const serverData = await res.json();
  let sentData;
  try { sentData = JSON.parse(sentBody); } catch { return; }
  if ((serverData._version || 0) <= (sentData._version || 0)) return; // genuinely never landed

  const { _version: _sv, ...sentRest }   = sentData;
  const { _version: _rv, ...serverRest } = serverData;
  if (JSON.stringify(serverRest) !== JSON.stringify(sentRest)) {
    // Not this write — but may still be an earlier unconfirmed one of ours landing late.
    if (_unconfirmed.includes(JSON.stringify(serverRest))) {
      const cache = cacheLoad();
      cache._version = serverData._version;
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
      notifyDirty();
      return;
    }
    // A real external write landed instead — same as an ordinary 409, never silently adopted.
    flagConflict(silent);
    return;
  }

  const cache = cacheLoad();
  cache._version = serverData._version;
  localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  const { _version: _cv, ...cacheRest } = cache;
  if (JSON.stringify(cacheRest) === JSON.stringify(sentRest)) localStorage.removeItem(DIRTY_KEY);
  notifyDirty();
}

// One PUT at a time. On a slow link a second sync used to start while the first was still in
// flight, both carrying the same stale _version — the server applied the first and 409'd the
// second, so a lone user "conflicted" with themselves. A request arriving mid-flight just marks
// the cache for another pass once the current one settles.
let _syncInFlight = null;
let _syncAgain = false;

function syncToServer(force = false, silent = false) {
  if (_syncInFlight) {
    _syncAgain = true;
    return _syncInFlight;
  }
  _syncInFlight = (async () => {
    try {
      do {
        _syncAgain = false;
        await syncOnce(force, silent);
      } while (_syncAgain && !_conflicted && localStorage.getItem(DIRTY_KEY) === 'true');
    } finally {
      _syncInFlight = null;
    }
  })();
  return _syncInFlight;
}

async function syncOnce(force, silent) {
  if (_conflicted) return;
  if (localStorage.getItem(DIRTY_KEY) !== 'true') return;
  const session = getSession();
  if (!session) return;
  const body = localStorage.getItem(CACHE_KEY) || '{}';
  rememberUnconfirmed(body);
  try {
    const url = `/api/data/${session.dataset}${force ? '?force=true' : ''}`;
    const res = await fetchTimed(url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.token}`,
      },
      body,
    });
    if (res.ok) {
      const { version } = await res.json();
      const current = localStorage.getItem(CACHE_KEY) || '{}';
      const cache = cacheLoad();
      cache._version = version;
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
      // Only clean if nothing was typed while the PUT was in flight — otherwise those edits are
      // still unsent and the next pass must carry them.
      if (current === body) {
        localStorage.removeItem(DIRTY_KEY);
        _unconfirmed = [];
      } else {
        _syncAgain = true;
      }
      notifyDirty();
    } else if (res.status === 409) {
      const own = await reconcileAfterConflict(session);
      if (own) _syncAgain = true;
      else if (own === null) scheduleSyncRetry(); // couldn't reach the server to check — try again shortly
      else flagConflict(silent);
    } else {
      // 5xx from a proxy/tunnel etc. — the write may still have reached the server.
      await reconcileAmbiguousPush(session, body, silent);
      scheduleSyncRetry();
    }
  } catch {
    // Server unreachable, or our own timeout fired — see reconcileAmbiguousPush's own doc for
    // why that's not necessarily the same as "this write never landed".
    await reconcileAmbiguousPush(session, body, silent);
    scheduleSyncRetry();
  }
}

// A failed push used to wait for the next edit to be retried — on a link that drops for seconds
// at a time, that could leave the last few edits unsynced indefinitely.
function scheduleSyncRetry() {
  if (localStorage.getItem(DIRTY_KEY) !== 'true' || _conflicted) return;
  clearTimeout(_syncTimer);
  _syncTimer = setTimeout(syncToServer, 10000);
  _syncTimer?.unref?.(); // Node (tests) only — lets the process exit; a browser timer id is just a number
}

function scheduleSyncToServer() {
  clearTimeout(_syncTimer);
  _syncTimer = setTimeout(syncToServer, 2000);
}

// ---- Public API ----

/**
 * On startup: push any pending local changes, then pull fresh state from server.
 * Always returns true — the app always proceeds using whatever data is available.
 * Standalone mode (no session): uses localStorage cache as-is.
 * On 401 (token expired / server restarted): clears session, uses cache.
 * On network error: falls back to cache.
 */
// Returns true if the server was actually reached (or there was no session to reach it with),
// false if it fell back to the local cache because the server was unreachable — callers that
// need to tell a genuine connect from a silent offline fallback (e.g. datasets.js's Connect
// button) can use this; callers that don't care (e.g. app.js's own startup load) can ignore it.
export async function restoreDirectory() {
  const session = getSession();
  if (!session) return true; // standalone — use localStorage cache

  if (localStorage.getItem(DIRTY_KEY) === 'true') {
    await syncToServer(false); // not silent — a 409 here must surface to the user
    // Conflict: another session already saved a newer version. Do NOT fall through
    // to the GET below — that would silently overwrite these unsynced local edits.
    // Leave the cache dirty and let the conflict dialog (connect.js) decide.
    if (_conflicted) return true;
  }
  try {
    const res = await fetchTimed(`/api/data/${session.dataset}`, {
      headers: { 'Authorization': `Bearer ${session.token}` },
    });
    if (res.status === 401) {
      clearSession(); // token expired — fall through to cache
    } else if (res.ok) {
      const serverData = await res.json();
      localStorage.setItem(CACHE_KEY, JSON.stringify(serverData));
      localStorage.removeItem(DIRTY_KEY);
      _conflicted = false;
    }
  } catch {
    // Server unreachable (or timed out) — use localStorage cache as-is
    return false;
  }
  return true;
}

/** Explicitly discard unsynced local edits after a conflict, so the next
 *  restoreDirectory() pulls a clean copy from the server instead of retrying
 *  a push that will just conflict again. */
export function discardConflict() {
  localStorage.removeItem(DIRTY_KEY);
  _conflicted = false;
  _unconfirmed = [];
  clearTimeout(_syncTimer);
  _syncTimer = null;
}

/** Resolve a conflict the other way: force-push the local cache over the server's newer copy.
 *  Returns true on success; on failure (e.g. server unreachable) stays conflicted. */
export async function overwriteServer() {
  _conflicted = false;
  localStorage.setItem(DIRTY_KEY, 'true');
  await syncToServer(true, true);
  if (localStorage.getItem(DIRTY_KEY) === 'true') {
    _conflicted = true;
    return false;
  }
  return true;
}

/**
 * Switch to a different dataset.
 * pushFirst=true: push any dirty local state to the target dataset before fetching.
 * pushFirst=false (default): discard local cache and fetch fresh from server.
 * dataset is stored as 'owner/fullName' where fullName = 'name-private' | 'name-public'.
 */
export async function switchDataset(token, owner, fullName, { pushFirst = false } = {}) {
  setSession(token, `${owner}/${fullName}`);
  if (!pushFirst) {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(DIRTY_KEY);
  }
  return restoreDirectory();
}

/** Read a table from the local cache by name. Returns [] if not found. */
export async function readTable(table) {
  const data = cacheLoad()[table];
  return Array.isArray(data) ? data : [];
}

/** Write a table to the local cache immediately, then schedule a server sync. */
export async function writeTable(table, rows) {
  cacheSaveTable(table, rows);
  scheduleSyncToServer();
}

/** Return the full cache as a plain object (all tables that exist). */
export function dumpState() { return cacheLoad(); }

/** Replace the full cache with the given object and push to server. */
export async function restoreState(data) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  localStorage.setItem(DIRTY_KEY, 'true');
  notifyDirty();
  await syncToServer(true); // force — intentional overwrite from imported file
}

/** Download rows as a CSV file to the local filesystem */
export function downloadCSV(filename, rows, fields) {
  const text = formatCSV(rows, fields);
  const blob = new Blob([text], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}