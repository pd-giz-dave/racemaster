'use strict';

import { deriveRaceLabel } from './mobile-files-shared.js';
import { sanitiseName } from './mobile-stores.js';

// Device adoption — the Mobile Files Devices tab's own row tick, for a device whose race label
// isn't one of the loaded event's course labels (a phone set up with an arbitrary name, e.g.
// "unknown-26-09-23"), also tells that phone which real race it belongs to. Three routes out:
//   - the server's adoption marker in the folder the phone pushes to (server/mobile.js's
//     readAdoptions), which the phone polls over HTTP;
//   - a targeted progress delivery over the phone's WiFi link (js/phone-wifi-connect.js, using
//     adoptionTargetFor/adoptionFields below), direct or via a mule, which also lets a logged-in
//     mule write that same marker for us;
//   - progress, via the tick itself (it's the same selection Update Progress already reads).
// Identity is (owner, fromRaceLabel, deviceName) — rowKey()'s own triple — never a deviceId,
// which the server never learns. No DOM here; js/views/mobile-files.js does the wiring.

// Adoptions the server hasn't confirmed yet — ticked while offline, or a write that failed.
// { [key]: { owner, fromRaceLabel, deviceName, raceLabel|null } } (null = clear).
const PENDING_ADOPTIONS_KEY = 'racemaster-pending-adoptions';

export function adoptionKey(owner, fromRaceLabel, deviceName) {
  return `${owner} ${fromRaceLabel} ${deviceName}`;
}

export function loadPendingAdoptions() {
  try { return JSON.parse(localStorage.getItem(PENDING_ADOPTIONS_KEY) || '{}'); } catch { return {}; }
}

function savePendingAdoptions(map) {
  try { localStorage.setItem(PENDING_ADOPTIONS_KEY, JSON.stringify(map)); } catch { /* best effort */ }
}

export function setPendingAdoption(owner, fromRaceLabel, deviceName, raceLabel) {
  const map = loadPendingAdoptions();
  map[adoptionKey(owner, fromRaceLabel, deviceName)] = { owner, fromRaceLabel, deviceName, raceLabel: raceLabel || null };
  savePendingAdoptions(map);
}

export function clearPendingAdoption(owner, fromRaceLabel, deviceName) {
  const map = loadPendingAdoptions();
  delete map[adoptionKey(owner, fromRaceLabel, deviceName)];
  savePendingAdoptions(map);
}

// The loaded event's own per-course race labels — a row already under one of these needs no
// adoption, its tick only feeds progress.
export function eventCourseLabels(event, courses) {
  return courses.map(c => deriveRaceLabel(event, c)).filter(Boolean);
}

// Every adoption in effect, server-confirmed ones overlaid by any still-pending local change:
// [{ owner, fromRaceLabel, deviceName, raceLabel }].
export function effectiveAdoptions(races, pending = loadPendingAdoptions()) {
  const byKey = new Map();
  for (const race of races) {
    for (const [deviceName, a] of Object.entries(race.adoptions || {})) {
      if (a?.raceLabel) byKey.set(adoptionKey(race.owner, race.raceLabel, deviceName), { owner: race.owner, fromRaceLabel: race.raceLabel, deviceName, raceLabel: a.raceLabel });
    }
  }
  for (const [key, p] of Object.entries(pending)) {
    if (p.raceLabel) byKey.set(key, { owner: p.owner, fromRaceLabel: p.fromRaceLabel, deviceName: p.deviceName, raceLabel: p.raceLabel });
    else byKey.delete(key);
  }
  return [...byKey.values()];
}

export function adoptionFor(races, owner, fromRaceLabel, deviceName, pending = loadPendingAdoptions()) {
  return effectiveAdoptions(races, pending)
    .find(a => a.owner === owner && a.fromRaceLabel === fromRaceLabel && a.deviceName === deviceName)?.raceLabel ?? null;
}

// pullFromConnectedPhone's adoptedTargets. [stateFor] gives the progress-log state held for a target
// race label (null when none, which still sends an adoption-only payload) - looked up by the
// caller under the dataset owner, where this browser's own logs live (js/progress-store.js).
export function buildAdoptedTargets(races, stateFor = () => null, pending = loadPendingAdoptions()) {
  return effectiveAdoptions(races, pending).map(a => ({
    deviceName: a.deviceName, fromRaceLabel: a.fromRaceLabel, raceLabel: a.raceLabel,
    state: stateFor(a.raceLabel),
  }));
}

// Adoptions that have landed: the same device name now has a (server, not pending) file in the
// target race under the same owner — so its old file, the marker, and the tick can move over.
export function completedAdoptions(races, pending = loadPendingAdoptions()) {
  return effectiveAdoptions(races, pending).filter(a =>
    races.some(r => r.owner === a.owner && r.raceLabel === a.raceLabel &&
      r.devices.some(d => d.name === a.deviceName && !d.pending)));
}

// ---- Auto-deselect notices ----
//
// js/views/mobile-files.js's own finishCompletedAdoptions() used to carry a device's own
// Update-Progress tick straight across to its new row the moment an adoption landed — the right
// call for the real use case (a phone relocating mid-race genuinely renames once, and whatever
// was already ticked for it should keep feeding progress without the operator re-ticking it).
// Confirmed as actively wrong during rapid testing, though: repeatedly starting a fresh test
// race on the same physical phone re-adopts it (the server/pending marker from the previous
// round is still sitting there) every time, silently re-selecting a brand new generation's row
// the operator never looked at — exactly the kind of change that should NEVER happen without
// the operator noticing (see js/mobile-files-progress.js's own maybeAutoUpdateProgress(), which
// would then quietly start recomputing progress from a file nobody meant to include). The tick
// is now dropped instead of carried over, and this records why, persistently (localStorage, not
// just an in-memory flag) so a banner can keep showing it even if the operator was on a
// different Mobile Files tab, or away from the page entirely, when the adoption completed —
// same durability reasoning as PENDING_ADOPTIONS_KEY above, just for "tell the operator", not
// "retry the write". Keyed like rowKey() (owner/raceLabel/deviceName) — one notice per device
// per target race, so a device re-adopted into the same race twice in a row (another round of
// rapid test restarts) just refreshes its own single entry's `at` rather than piling up dupes.
const AUTO_DESELECT_NOTICES_KEY = 'racemaster-auto-deselect-notices';

export function loadAutoDeselectNotices() {
  try { return JSON.parse(localStorage.getItem(AUTO_DESELECT_NOTICES_KEY) || '[]'); } catch { return []; }
}

function saveAutoDeselectNotices(notices) {
  try { localStorage.setItem(AUTO_DESELECT_NOTICES_KEY, JSON.stringify(notices)); } catch { /* best effort */ }
}

export function addAutoDeselectNotice({ owner, raceLabel, deviceName, fromRaceLabel, at }) {
  const notices = loadAutoDeselectNotices()
    .filter(n => !(n.owner === owner && n.raceLabel === raceLabel && n.deviceName === deviceName));
  notices.push({ owner, raceLabel, deviceName, fromRaceLabel, at });
  saveAutoDeselectNotices(notices);
}

export function dismissAutoDeselectNotice(owner, raceLabel, deviceName) {
  saveAutoDeselectNotices(loadAutoDeselectNotices()
    .filter(n => !(n.owner === owner && n.raceLabel === raceLabel && n.deviceName === deviceName)));
}

// The adopted target, if any, for a device the phone link reports by (deviceName, raceLabel) — the
// identity the tick and the server's adoption marker use, since the server never learns a phone's
// deviceId. [adoptedTargets] is buildAdoptedTargets()'s list: [{ deviceName, fromRaceLabel, raceLabel,
// state|null }], all already sanitised.
export function adoptionTargetFor(adoptedTargets, deviceName, raceLabel) {
  const name = sanitiseName(deviceName || '');
  const label = sanitiseName(raceLabel || '');
  if (!name || !label) return null;
  return adoptedTargets.find(t => t.deviceName === name && t.fromRaceLabel === label) || null;
}

// The fields that mark a delivery as targeted at one device and, when [target] names a race, as an
// adoption signal. They ride on every page of the delivery (the phone applies the adoption on the
// first and ignores it on the rest), and on a page-less envelope when nothing is held yet for the
// target race.
export function adoptionFields(target, targetDeviceId) {
  return {
    targetDeviceId, targetRaceLabel: target.raceLabel,
    fromRaceLabel: target.fromRaceLabel, targetDeviceName: target.deviceName,
  };
}
