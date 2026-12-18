'use strict';

import { getSession, getUsername } from './session.js';
import { apiPushMobileSync } from './server-api.js';

// Device files pulled from phones over WiFi while the server was unreachable, held in this
// browser's localStorage until they can be pushed (see flushPendingMobileFiles()). Split out of
// storage.js, which re-exports all of it, so existing `import ... from './storage.js'` callers are
// unchanged.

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
// lineNumber), rather than replacing it outright — a WiFi pull only requests the delta since
// last time (see phone-wifi-connect.js's delta cursors), so a failed push after
// a second pull must not overwrite (and so silently lose) records from an earlier pull that
// never made it to the server yet. Same append-merge semantics as server.js's own POST
// /api/mobile/:raceLabel, which this is standing in for while the server's unreachable.
//
// deviceId (the origin device's own id, or its name over WiFi; never the connected Mule's for a
// relayed entry) is carried alongside for reference. A later Discard forgets the delta cursors of
// the whole race (phone-wifi-connect.js's resetPhoneCursors) — without that, discarding this copy
// would leave the cursor advanced past the very data just thrown away, and the next pull would
// only fetch what's new since then instead of the whole file again.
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

// Forgets just [lineNumbers] of one device's pending file (the file itself once none are left). For lines a
// push has now delivered, when the file may hold others that have not gone yet: removing the whole file
// there would lose them.
export function removePendingLines(owner, raceLabel, deviceName, lineNumbers) {
  const gone = new Set(lineNumbers);
  const list = loadPendingMobileFiles();
  const file = list.find(f => f.owner === owner && f.raceLabel === raceLabel && f.deviceName === deviceName);
  if (!file) return;
  file.lines = file.lines.filter(l => !gone.has(l.lineNumber));
  storePendingMobileFiles(file.lines.length ? list : list.filter(f => f !== file));
}

export function removePendingMobileFile(owner, raceLabel, deviceName) {
  storePendingMobileFiles(loadPendingMobileFiles().filter(f => !(f.owner === owner && f.raceLabel === raceLabel && f.deviceName === deviceName)));
}

// Scenario this exists for: web-app offline, phones also offline, a WiFi pull lands in
// the pending queue above because phone-wifi-connect.js's own push attempt failed —
// then the web-app comes back online. Without this, that data only ever leaves the browser if
// someone remembers to click Push on the Mobile Files page. Called from connect.js whenever the
// server is reachable again (a successful ping, or the live event stream (re)connecting); reuses
// the exact same push call (and so the exact same delta data — the pending queue only ever holds
// what was pulled since the delta cursor) that the manual Push button and the pull's own push
// already use — just triggered automatically instead of by a click. flushInProgress guards
// against a slow flush still running when the next trigger arrives.
//
// The ping that used to retry this every 30s now runs only every few minutes, so a flush that
// leaves anything queued (the server dropped out again mid-flush, or rejected one file) schedules
// its own retry, FLUSH_RETRY_MIN_MS doubling to FLUSH_RETRY_MAX_MS, and stops as soon as the
// queue is empty. Queued phone data therefore reaches the server within seconds of the link
// coming back rather than waiting for the next ping.
export const FLUSH_RETRY_MIN_MS = 10_000;
export const FLUSH_RETRY_MAX_MS = 60_000;
let flushInProgress = false;
let flushRetryTimer = null;
let flushRetryDelayMs = FLUSH_RETRY_MIN_MS;

function scheduleFlushRetry() {
  if (flushRetryTimer !== null) return;
  flushRetryTimer = setTimeout(() => { flushRetryTimer = null; flushPendingMobileFiles(); }, flushRetryDelayMs);
  flushRetryTimer.unref?.(); // never keep a Node test process alive for a retry
  flushRetryDelayMs = Math.min(FLUSH_RETRY_MAX_MS, flushRetryDelayMs * 2);
}

// Drops any scheduled retry and resets the backoff (a test seam, and what a sign-out would want).
export function cancelFlushRetry() {
  if (flushRetryTimer !== null) { clearTimeout(flushRetryTimer); flushRetryTimer = null; }
  flushRetryDelayMs = FLUSH_RETRY_MIN_MS;
}

export async function flushPendingMobileFiles() {
  if (flushInProgress) return;
  const session = getSession();
  if (!session) return;
  const owner = getUsername();
  const pending = loadPendingMobileFiles().filter(f => f.owner === owner);
  if (!pending.length) { flushRetryDelayMs = FLUSH_RETRY_MIN_MS; return; }
  flushInProgress = true;
  try {
    for (const f of pending) {
      let result;
      try {
        result = await apiPushMobileSync(session.token, f.raceLabel, f.deviceName, f.lines);
      } catch {
        return; // server went unreachable again mid-flush — leave the rest queued; the retry below runs
      }
      if (result.error) continue; // leave this one queued rather than silently dropping its data
      removePendingMobileFile(f.owner, f.raceLabel, f.deviceName);
    }
  } finally {
    flushInProgress = false;
    if (loadPendingMobileFiles().some(f => f.owner === owner)) scheduleFlushRetry();
    else flushRetryDelayMs = FLUSH_RETRY_MIN_MS;
  }
}
