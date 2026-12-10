'use strict';

import { getSession, getUsername } from './session.js';
import { apiPushMobileSync } from './server-api.js';

// Device files pulled over Bluetooth/WiFi while the server was unreachable, held in this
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
