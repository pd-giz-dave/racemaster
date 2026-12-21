'use strict';

import { formatCSV } from './csv.js';
import { getSession, setSession, clearSession } from './session.js';
import { fetchTimed } from './server-api.js';
import { planPush, saveBaseline, encodeBody } from './sync-delta.js';

// ============================================================
// Offline-first server-backed storage of the dataset (cache + sync engine; see the re-exports
// below for the rest of what this module exposes).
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
//   PATCH /api/data/:dataset     { _version, tables: { name: rows } } → replace just those tables
//                                  → { ok, version }; same 409 rule, and 409 + needFull when the
//                                  server holds no saved version yet (then the whole state is PUT)
// Uploads are kept small (js/sync-delta.js): a save sends only the tables that changed since the
// last one the server confirmed, when it can tell which those are, and gzips whatever it sends.
// ============================================================

const CACHE_KEY      = 'racemaster-data';       // localStorage: full state object
const DIRTY_KEY      = 'racemaster-dirty';      // localStorage: unsynced changes flag

let _syncTimer    = null;
let _conflicted   = false;

// The session state, the server REST clients, the phone-WiFi API clients and the offline
// pending-file queue used to live in this one file. Each is now its own module and is
// re-exported here, so callers keep importing everything from './storage.js'. What stays here is
// the dataset itself: the localStorage cache, the sync engine and its public API.
export * from './session.js';
export * from './server-api.js';
export * from './phone-api.js';
export * from './pending-mobile.js';

export function isDirty() {
  return localStorage.getItem(DIRTY_KEY) === 'true';
}

export function getVersion()     { return cacheLoad()._version || 0; }
export function isConflicted()  { return _conflicted; }

export function hasCachedData() {
  const data = cacheLoad();
  return Object.values(data).some(v => Array.isArray(v) && v.length > 0);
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
  const enc = await encodeBody(JSON.stringify(saveData));
  const pushRes = await fetch(`/api/data/${owner}/${created.fullName}?force=true`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}`, ...enc.headers },
    body: enc.body,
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
  saveBaseline(session.dataset, serverData._version, serverData); // the server's state is what the next save is measured against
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
      saveBaseline(session.dataset, serverData._version, serverData);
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
  saveBaseline(session.dataset, serverData._version, serverData);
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

// What the engine has learned about this server during the page's life: it can't take a gzipped
// body (or a PATCH), so it stops trying; and it asked for a whole-dataset PUT (needFull).
let _gzipOff = false;
let _deltaOff = false;
let _needFull = false;

async function readJsonSafe(res) {
  try { return await res.json(); } catch { return {}; }
}

async function syncOnce(force, silent) {
  if (_conflicted) return;
  if (localStorage.getItem(DIRTY_KEY) !== 'true') return;
  const session = getSession();
  if (!session) return;
  const body = localStorage.getItem(CACHE_KEY) || '{}';
  rememberUnconfirmed(body);
  let snapshot = null;
  try { snapshot = JSON.parse(body); } catch { /* sent whole, as it is */ }
  const plan = snapshot && !_deltaOff
    ? planPush(snapshot, { dataset: session.dataset, version: snapshot._version || 0, bodyBytes: body.length, force: force || _needFull })
    : { mode: 'full' };
  _needFull = false;
  if (plan.mode === 'none') {
    // Dirty, but every table is what the server already holds (an edit that was undone): nothing to send.
    localStorage.removeItem(DIRTY_KEY);
    _unconfirmed = [];
    notifyDirty();
    return;
  }
  const delta = plan.mode === 'delta';
  try {
    const url = `/api/data/${session.dataset}${!delta && force ? '?force=true' : ''}`;
    const wire = delta ? JSON.stringify({ _version: snapshot._version || 0, tables: plan.tables }) : body;
    const enc = _gzipOff ? { body: wire, headers: {} } : await encodeBody(wire);
    const res = await fetchTimed(url, {
      method: delta ? 'PATCH' : 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.token}`,
        ...enc.headers,
      },
      body: enc.body,
    });
    if (res.ok) {
      const { version } = await res.json();
      const current = localStorage.getItem(CACHE_KEY) || '{}';
      const cache = cacheLoad();
      cache._version = version;
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
      if (snapshot) saveBaseline(session.dataset, version, snapshot); // what the server now holds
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
      if (delta && (await readJsonSafe(res)).needFull) {
        _needFull = true; // the server has no saved version to patch — send the whole dataset
        _syncAgain = true;
        return;
      }
      const own = await reconcileAfterConflict(session);
      if (own) _syncAgain = true;
      else if (own === null) scheduleSyncRetry(); // couldn't reach the server to check — try again shortly
      else flagConflict(silent);
    } else if (delta && (res.status === 404 || res.status === 405)) {
      _deltaOff = true; // a server without PATCH: send the whole dataset from now on
      _syncAgain = true;
    } else if (enc.headers['Content-Encoding'] && (res.status === 400 || res.status === 415)) {
      _gzipOff = true; // a server that can't read a gzipped body: send it plain from now on
      _syncAgain = true;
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
      saveBaseline(session.dataset, serverData._version || 0, serverData);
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
