'use strict';

// Orchestration root for the Mobile Files view — the server fetch that feeds every tab, the
// wiring that ties the split-out modules together, and the handful of Devices-tab row actions
// (delete/push/discard) that need to trigger a fresh renderMobileFiles() themselves. The pure,
// DOM-free logic behind this whole feature lives up in js/mobile-files-shared.js,
// js/mobile-files-devices.js and js/mobile-files-progress.js (see their own doc comments) —
// this file and its DOM-layer siblings (mobile-files-devices.js, mobile-files-all.js,
// mobile-files-progress.js, mobile-files-ble.js, all here in js/views/) are the thin rendering/
// wiring layer on top of that.
//
// mobile-files-progress.js and mobile-files-ble.js both need to call back into this file's own
// renderMobileFiles() — including real await-ordering dependencies (e.g. Compute Results
// explicitly refreshes before validating a transfer) — while this file needs to import their
// own handler/wire functions to hook up buttons. A plain `import { renderMobileFiles } from
// './mobile-files.js'` in either of those two would make that a real circular import. Native ES
// modules handle circular imports correctly for this exact shape (nothing touched at
// module-evaluation time, only inside function bodies called later), but this instead injects
// renderMobileFiles into each of them once, via initProgressActions()/initBle() below — the
// injected function is the literal same renderMobileFiles, called at the exact same points, so
// there's no behavior difference, and it keeps the import graph a clean DAG with the added
// benefit that both modules become independently importable/testable without needing this whole
// file's own module graph to load.

import {
  getSession, getIsAdmin, getUsername, apiListMobileFiles, apiGetMobileStatus, apiDeleteMobileFile,
  apiPushMobileSync, getPendingMobileFiles, removePendingMobileFile, apiTouchProgress, apiSetAdoption,
} from '../storage.js';
import {
  eventCourseLabels, adoptionFor, completedAdoptions, loadPendingAdoptions, setPendingAdoption, clearPendingAdoption,
  loadAutoDeselectNotices, addAutoDeselectNotice, dismissAutoDeselectNotice,
} from '../mobile-files-adoption.js';
import { escHtml } from '../utils.js';
import { showConfirmDialog, showChoiceDialog, showStatus, wireTabBar, getEl } from '../ui.js';
import { isBluetoothAvailable, resetLastPulledLineNumber, resetAllLastPulledLineNumbers } from '../mule-ble.js';
import {
  rowKey, selectedKeys, saveSelectedKeys, computeIncorporationStatus, mergePendingIntoRaces, restoreSelectedKeysOnce,
  getServerPollIntervalSeconds, setServerPollIntervalSeconds, hasNewMobileData, filterStaleRaces, deriveRaceLabel, formatDateTime,
  isProgressRecent, saveCachedProgressRaces, loadCachedProgressRaces,
} from '../mobile-files-shared.js';
import { state } from '../state.js';
import { coursesInUse } from '../categories.js';
import { getEntriesOnCourse } from '../entries.js';
import { renderRaceList, currentRows, showDeviceModal, showRawModal } from './mobile-files-devices.js';
import { deviceViewOptions, anyRowNewlyOffline } from '../mobile-files-devices.js';
import { renderAllFilesList, currentAllFilesRows, showProgressFileModal } from './mobile-files-all.js';
import {
  renderMobileProgressTable, wireProgressTab, initProgressActions, autoUpdateProgress, maybeAutoUpdateProgress,
} from './mobile-files-progress.js';
import { initBle, wireBleControls, updateConnectButtonLabel } from './mobile-files-ble.js';
import { initPhoneWifi, wirePhoneWifiControls } from '../phone-wifi-connect.js';
import { initBeaconsTab, wireBeaconsTab, renderMobileBeaconsTab } from './mobile-files-beacons.js';

export { autoUpdateProgress };

// The last successfully-fetched server race list — kept so a transient failed refresh (the
// server going offline, e.g. via the Datasets page's "Hide Server" toggle) falls back to it
// instead of wiping the list down to only locally-pulled pending files. mobile-files-ble.js
// reads this via the getLastKnownRaces getter passed to initBle() below, for its own
// refreshDevicesTableFromCache() fast path.
let lastKnownRaces = [];

// lastKnownRaces itself, unless this is a genuinely fresh page load with nothing fetched yet
// this session at all (a reload while offline, or the app opened offline from the start) — then
// falls back to the persisted, dataset-scoped progress cache (mobile-files-shared.js's own
// saveCachedProgressRaces/loadCachedProgressRaces) instead of an empty array. That cache only
// ever holds {owner, raceLabel, raceDate, progress} — never device lines — so every caller of
// this getter keeps working exactly as before for anything device-related (nothing to merge in),
// while the All Files tab's progress.json row, updateActivateStatus()'s own status line, and
// mule-ble.js's currentRaceProgressContext() (what to deliver to a connected phone over BLE) all
// gain a real answer instead of silently reading "nothing" the moment the page has been reloaded
// without ever reaching the server this session.
function progressRaces() {
  return lastKnownRaces.length ? lastKnownRaces : loadCachedProgressRaces();
}

// Whether the most recent renderMobileFiles() call actually reached the server (true) or fell
// back to lastKnownRaces after a failed fetch (false) — updateActivateStatus() above reads this
// to tell "confirmed not active" apart from "can't currently confirm either way, but this browser
// has data ready to send the moment it's back online".
let lastFetchOk = true;

// A race can still be listed by the server with zero devices — e.g. progress was pushed for it
// (server/mobile.js's writeProgress()) but every device file has since been deleted, which leaves
// the race's own directory non-empty (progress.json) so it's never cleaned up. That's a
// legitimate state, but it shouldn't inflate the header count sitting above the Devices tab — so
// this only counts races that actually have a device row to show there.
function formatRaceCount(races) {
  const n = races.filter(r => r.devices.length > 0).length;
  return `${n} race${n === 1 ? '' : 's'}`;
}

// r.device.name is 'progress' (literal) for a progress row (see flattenAllFiles() in
// js/mobile-files-devices.js) — that's what makes apiDeleteMobileFile below resolve to the right
// file with no server change needed; this is only for what's shown to the user.
function fileLabel(r) {
  return r.kind === 'progress' ? 'Progress' : r.device.name;
}

// The actual server delete, with no confirm dialog and no user-facing status message of its own
// — both deleteRow() (one file, one confirm) and deleteFromHere() (a batch, one combined confirm)
// own those themselves. Returns null on success, or a short error string on failure.
async function deleteFileOnServer(r) {
  const session = getSession();
  let result;
  try {
    result = await apiDeleteMobileFile(session.token, r.owner, r.raceLabel, r.device.name);
  } catch {
    // Server unreachable (e.g. offline in the field, or the Datasets "Hide Server" test toggle)
    // — fetch() itself rejects rather than resolving with an {error} shape, and this row has no
    // local-only fallback the way a pending row's Discard does, so there's genuinely nothing
    // more to do here than tell the caller to try again once the server's back.
    return 'server unreachable';
  }
  if (result.error) return result.error;
  // Without this, mule-ble.js's own delta cursor stays advanced past the data just deleted from
  // the server, so a later Bluetooth pull from this same device would only fetch what's new
  // since then — silently skipping everything that used to be there, even though the server no
  // longer has it either. A server-known device row never carries its own protocol deviceId
  // (that's only ever tracked for a BLE-pulled pending file — see savePendingMobileFile), so
  // there's no way to target just this one device's cursor; clearing every cursor is the same
  // fallback discardPendingRow() uses for the equivalent no-deviceId case. None of this applies
  // to a progress delete — it has nothing to do with what a phone has already pulled.
  if (r.kind !== 'progress') {
    if (r.device.deviceId) resetLastPulledLineNumber(r.device.deviceId, r.raceLabel);
    else resetAllLastPulledLineNumbers();
  }
  return null;
}

// Each of these re-renders the list *before* announcing its own outcome, not after —
// renderMobileFiles() does its own server fetch and shows its own status ("Loading…", then
// "Server unreachable…" if that fails, the expected case out in the field with no network),
// which would otherwise immediately overwrite the specific confirmation below it.
async function deleteRow(r) {
  const label = fileLabel(r);
  // Naming the owner too when admin: this is the one page an admin can see two different users'
  // similarly-named races side by side, so the plain race/file name alone isn't always enough to
  // be sure which one's about to be deleted. One row is always exactly one server file (see
  // mobile-files-devices.js's own flattenDevices()) — even a device that's relocated mid-race and
  // now lists more than one Where value is still just this one file, so deleting it removes every
  // location it's ever recorded at, not just the one currently shown.
  if (!await showConfirmDialog(
    `Delete "${label}" from "${r.raceLabel}"${getIsAdmin() ? ` (owner: ${r.owner})` : ''}? This cannot be undone.`,
    'Delete', true
  )) return;
  const error = await deleteFileOnServer(r);
  if (error) {
    showStatus(error === 'server unreachable'
      ? 'Server unreachable — cannot delete right now, try again once back online.'
      : error, true);
    return;
  }
  await renderMobileFiles();
  showStatus(`"${label}" deleted.`);
}

// "Delete from here" — an All Files tab row that's already stale (see mobile-files-all.js's own
// `stale` field on each row) offers this alongside its ordinary Delete. Bulk-deletes the clicked
// row and every OTHER stale row *after* it in the tab's current order (newest-first by each row's
// own last-activity date — see flattenAllFiles()'s own doc in js/mobile-files-devices.js), quietly
// skipping any fresh row in between rather than stopping at it. One combined confirm dialog names
// every file up front — a batch like this can easily run to double digits, so a per-file confirm
// would be both tedious and easy to click through without really reading.
async function deleteFromHere(startRow) {
  const idx = currentAllFilesRows.indexOf(startRow);
  if (idx < 0) return;
  const toDelete = currentAllFilesRows.slice(idx).filter(r => r.stale);
  if (!toDelete.length) return; // the button only ever appears on an already-stale row

  const list = toDelete.map(r => `${r.raceLabel} — ${fileLabel(r)}`).join('\n');
  const message = `Delete this file and every other stale file below it in the current `
    + `(newest-first) list — any fresh file in between is left alone. ${toDelete.length} `
    + `file${toDelete.length === 1 ? '' : 's'} will be permanently removed:\n\n${list}\n\n`
    + `This cannot be undone.`;
  if (!await showConfirmDialog(message, `Delete ${toDelete.length}`, true)) return;

  const failed = [];
  for (const r of toDelete) {
    const error = await deleteFileOnServer(r);
    if (error) failed.push(`${fileLabel(r)} (${error})`);
  }
  await renderMobileFiles();
  showStatus(
    failed.length
      ? `Deleted ${toDelete.length - failed.length} of ${toDelete.length} — failed: ${failed.join('; ')}`
      : `Deleted ${toDelete.length} stale file${toDelete.length === 1 ? '' : 's'}.`,
    !!failed.length
  );
}

async function pushPendingRow(r) {
  const session = getSession();
  if (!session) { showStatus('Sign in first.', true); return; }
  let result;
  try {
    // r.device.lines, not resolvedLines — uploads exactly what was pulled, matching the real wire
    // shape (no client-computed `location` field of its own — see flattenDevices()'s own doc in
    // mobile-files-devices.js).
    result = await apiPushMobileSync(session.token, r.raceLabel, r.device.name, r.device.lines);
  } catch {
    // Server unreachable — fetch() itself rejects. The file stays right where it is, still
    // pending, so this is just "not yet", not a failure — Push again once back online.
    showStatus('Server unreachable — still saved locally, try Push again once back online.', true);
    return;
  }
  if (result.error) { showStatus(result.error, true); return; }
  removePendingMobileFile(r.owner, r.raceLabel, r.device.name);
  await renderMobileFiles();
  showStatus(`"${r.device.name}" pushed to the server.`);
}

async function discardPendingRow(r) {
  if (!await showConfirmDialog(
    `Discard the locally-pulled "${r.device.name}" from "${r.raceLabel}"? This only removes it from this browser — you can pull it from the phone again later.`,
    'Discard', true
  )) return;
  removePendingMobileFile(r.owner, r.raceLabel, r.device.name);
  // Without this, mule-ble.js's own delta cursor stays advanced past the very data just
  // thrown away, so the next Bluetooth pull from this device would only fetch what's new
  // since then instead of the whole file again — "pull it from the phone again later" above
  // would otherwise be a lie for anything already synced past the discarded copy. A pending
  // entry saved before deviceId was tracked at all has no precise cursor to target, so falls
  // back to clearing every cursor rather than silently doing nothing.
  if (r.device.deviceId) resetLastPulledLineNumber(r.device.deviceId, r.raceLabel);
  else resetAllLastPulledLineNumbers();
  await renderMobileFiles();
  showStatus(`"${r.device.name}" discarded.`);
}

// Persistent (not the usual 10s showStatus() toast) per-course "is this race actually live right
// now" indicator, next to the Activate Race button — recomputed on every renderMobileFiles() call
// (Refresh, a poll tick, after any action here), not just right after a click, so it always
// reflects reality rather than trusting whatever a past activateRace() click happened to report.
// A course reads "active" only when a progress.json genuinely exists for it — on the server
// (race.progress, from the last successful fetch) — with a generatedAt inside the "Skip races
// older than" staleness window right now (isProgressRecent(), mobile-files-shared.js); "no
// progress.json at all" and "a stale one" both read the same as "not active". When the last fetch
// couldn't reach the server at all, every in-use course reads "pending" rather than flatly "not
// active" — this browser simply can't confirm the server's own state right now (offline), not
// that there's genuinely nothing there.
//
// Which courses to report on comes from coursesInUse() (categories.js) — Event Settings alone,
// never state.entries: a phone may need to be set up, and a race director may want to confirm
// activation, before registration has even opened.
function updateActivateStatus() {
  const el = getEl('mf-activate-status');
  if (!el) return;
  const session = getSession();
  const owner = session?.dataset?.split('/')[0];
  const parts = [];
  let anyActive = false;
  for (const course of coursesInUse()) {
    const raceLabel = deriveRaceLabel(state.event, course);
    if (!raceLabel) continue;
    // The event's own name alongside the course — raceLabel passing the check above guarantees
    // state.event.name is set — so this reads as "<event name> <course>", not just the course,
    // which otherwise left no way to tell which race a given "Seniors active" actually meant.
    const label = `${state.event.name} ${course}`;
    const race = owner && progressRaces().find(r => r.owner === owner && r.raceLabel === raceLabel);
    if (race?.progress && isProgressRecent(race.progress)) {
      anyActive = true;
      // getEntriesOnCourse() here is purely informational (how many bibs this course has handed
      // out so far) — it plays no part in deciding `anyActive`/active-vs-not above, so this still
      // doesn't contradict this function's own "never state.entries" doc for THAT decision.
      const bibsIssued = getEntriesOnCourse(course);
      parts.push(`${label} active (${formatDateTime(race.progress.generatedAt)}) — ${bibsIssued} bib${bibsIssued === 1 ? '' : 's'} issued`);
    } else if (!lastFetchOk) {
      parts.push(`${label} pending — offline, can't confirm`);
    } else {
      parts.push(`${label} not active`);
    }
  }
  el.textContent = parts.join('   ·   ');
  el.hidden = parts.length === 0;
  el.className = anyActive ? 'entry-status status-ok' : 'entry-status';
}

// "Activate Race" — refreshes (or, if none exists yet, creates) progress.json's own generatedAt
// for this event's own race label(s) only (server/mobile.js's touchProgress via
// POST .../progress/touch), the signal a mobile phone's own setup-time server scan uses to find/
// rank recent races. Deliberately never touches any other race — it only ever derives labels from
// state.event, the same way js/progress-sync.js's own push does, so there's no way for this to
// reach a past or unrelated event's race folder. NOT dependent on Update Progress having been
// run, NOR on anyone having registered yet: unlike the background auto-push (progress-sync.js),
// which deliberately never creates a file from nothing (so an idle/cleared dataset doesn't spawn
// stray ones — see its own doc), touchProgress() itself now creates an empty progress.json when
// none exists — this is the one deliberate, explicit action that's allowed to, precisely so a
// phone can be set up, and this button used, before registration opens.
async function activateRace() {
  const session = getSession();
  if (!session) { showStatus('Not signed in — nothing to activate.', true); return; }
  const [owner] = session.dataset.split('/');
  let touched = 0;
  let failed = 0;
  for (const course of coursesInUse()) {
    const raceLabel = deriveRaceLabel(state.event, course);
    if (!raceLabel) continue;
    try {
      const result = await apiTouchProgress(session.token, owner, raceLabel);
      if (result?.ok) touched++;
      else failed++;
    } catch { failed++; }
  }
  // Silent refresh — pulls the just-touched generatedAt back down so updateActivateStatus() (run
  // as part of renderMobileFiles() itself) reflects it immediately, without this toast getting
  // stomped by renderMobileFiles()'s own "Loading…"/"No mobile files…" messages (see its own
  // `silent` option's doc).
  await renderMobileFiles({ silent: true });
  if (touched) showStatus('Activation requested — see status below.');
  else if (failed) showStatus('Could not activate — server unreachable or you\'re not signed in.', true);
  else showStatus('Nothing to activate — set the event name and date first.', true);
}

// "View" on a device row — a relocated device's file can hold more than one location's own
// records, and a device that's switched mode without an intervening Reset can have more than one
// mode genuinely open at once too (see mobile-files-devices.js's own buildSegmentView() doc) —
// the modal itself only ever shows one location+mode combination at a time (ToDo.MD: "I want the
// devices view to be split by location + mode ... these should be options on the view selector
// not sub-sections within the view"), so this asks first whenever deviceViewOptions() finds more
// than one. Reads `r.device.resolvedLines` (the current, interpreted picture — each row's own
// `.location` already resolved by flattenDevices()'s own withResolvedLocations() call), never
// `r.device.lines` (the genuinely raw array — see that function's own doc for why the two are
// kept apart).
async function viewDeviceRow(r) {
  const options = deviceViewOptions(r.device.resolvedLines);
  // No location+mode combination found at all (a brand-new device with nothing pulled yet) —
  // same graceful "show whatever's there" fallback showDeviceModal() already has for an empty
  // file, rather than a dialog with nothing to actually choose between.
  if (!options.length) { showDeviceModal(r.owner, r.raceLabel, r.device.name, r.device.resolvedLines); return; }
  let chosen = options[0];
  if (options.length > 1) {
    const choices = options.map(o => ({ label: o.label, value: o }));
    chosen = await showChoiceDialog(`View which for ${r.device.name}?`, choices, { vertical: true });
    if (chosen === null) return;
  }
  showDeviceModal(r.owner, r.raceLabel, r.device.name, chosen.lines, chosen.mode);
}

export function wireMobileFiles() {
  initBle({ renderAll: renderMobileFiles, getLastKnownRaces: progressRaces });
  initPhoneWifi({ renderAll: renderMobileFiles });
  initProgressActions({ renderAll: renderMobileFiles });
  initBeaconsTab({ renderAll: renderMobileFiles });
  wireBleControls();
  wirePhoneWifiControls();
  wireProgressTab();
  wireBeaconsTab();
  wireTabBar('mobile-files-tab-bar', 'mobile-files-tab-', 'data-mf-tab');
  document.getElementById('btn-activate-race')?.addEventListener('click', activateRace);
  document.getElementById('mf-auto-deselect-notices')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-action="dismiss-auto-deselect"]');
    if (!btn) return;
    dismissAutoDeselectNotice(btn.dataset.owner, btn.dataset.raceLabel, btn.dataset.deviceName);
    renderAutoDeselectNotices();
  });
  document.getElementById('mobile-files-tbody')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const r = currentRows[+btn.closest('[data-idx]')?.dataset.idx];
    if (!r) return;
    if (btn.dataset.action === 'view')          viewDeviceRow(r);
    else if (btn.dataset.action === 'raw')      showRawModal(r.owner, r.raceLabel, r.device.name, r.device.lines);
    else if (btn.dataset.action === 'push')     pushPendingRow(r);
    else if (btn.dataset.action === 'discard')  discardPendingRow(r);
  });
  // All Files tab — the one place View/Raw/Delete are all still offered, for either a device
  // file or a race's progress file (see currentAllFilesRows' own `kind` field, set by
  // flattenAllFiles() in js/mobile-files-devices.js).
  document.getElementById('mobile-files-all-tbody')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const r = currentAllFilesRows[+btn.closest('[data-idx]')?.dataset.idx];
    if (!r) return;
    if (btn.dataset.action === 'view') {
      if (r.kind === 'progress') showProgressFileModal(r.owner, r.raceLabel, r.progress);
      else viewDeviceRow(r);
    } else if (btn.dataset.action === 'raw') {
      showRawModal(r.owner, r.raceLabel, r.device.name, r.device.lines);
    } else if (btn.dataset.action === 'delete') {
      deleteRow(r);
    } else if (btn.dataset.action === 'delete-from-here') {
      deleteFromHere(r);
    }
  });
  document.getElementById('mobile-files-tbody')?.addEventListener('change', e => {
    const cb = e.target.closest('input.mobile-file-select');
    if (!cb) return;
    const r = currentRows[+cb.dataset.idx];
    if (!r) return;
    if (cb.checked) selectedKeys.add(rowKey(r)); else selectedKeys.delete(rowKey(r));
    saveSelectedKeys();
    void syncRowAdoption(r, cb.checked);
    // Colour is selection-driven now — reflect the change immediately rather than waiting for
    // the next full re-render (a fresh fetch or a Refresh/Update Progress click).
    r.incorporationStatus = computeIncorporationStatus(r);
    const tr = cb.closest('tr');
    if (tr) {
      tr.classList.remove('row-outstanding', 'row-incorporated');
      if (r.incorporationStatus === 'outstanding') tr.classList.add('row-outstanding');
      else if (r.incorporationStatus === 'incorporated') tr.classList.add('row-incorporated');
    }
  });
  const pollSecondsInput = document.getElementById('mobile-files-poll-seconds');
  if (pollSecondsInput) {
    pollSecondsInput.value = String(getServerPollIntervalSeconds());
    // Same 'change'-not-'input' / reflect-back-whatever-actually-saved pattern as
    // #mobile-files-stale-days (see mobile-files-ble.js) — restartServerPoll() re-schedules
    // immediately so an edited interval takes effect on the spot, not on the next page load.
    pollSecondsInput.addEventListener('change', () => {
      const seconds = parseInt(pollSecondsInput.value, 10);
      if (Number.isFinite(seconds) && seconds >= 5) setServerPollIntervalSeconds(seconds);
      pollSecondsInput.value = String(getServerPollIntervalSeconds());
      restartServerPoll();
    });
  }
  restartServerPoll();
}

// Genuinely awaitable (not fire-and-forget) so a caller — e.g. mobile-files-progress.js's own
// updateProgress() wanting the latest data before validating a transfer — can wait for it to
// finish. Resolves true if the server fetch succeeded, false if it fell back to a local/offline
// view (with its own status message already shown either way, so callers don't need to notify
// separately on top of it).
//
// silent (used only by pollServerForChanges() below): suppresses every showStatus() call in
// this function. A background poll tick can fire while the operator is looking at a completely
// different page — showStatus() writes to the app's one global status bar (see ui.js), so
// "Loading…" flashing there, or a "Server unreachable…" toast every N seconds purely because
// this tick happened to catch a transient blip, would stomp on whatever that page's own last
// message was for no reason the operator asked for. The header's own online/offline indicator
// (js/connect.js's pingServerNow()) already covers connectivity; this function's job on a
// silent tick is just to quietly update the data.
// The Devices tab's row tick doubles as adoption (see js/mobile-files-adoption.js): a device whose
// race label isn't one of the loaded event's own course labels gets told which real race it is —
// ticking adopts (asking which course when there's more than one), unticking clears it. Recorded
// locally first so an offline tick isn't lost; flushPendingAdoptions() delivers it to the server.
async function syncRowAdoption(r, checked) {
  const courseLabels = eventCourseLabels(state.event, coursesInUse());
  if (!courseLabels.length || courseLabels.includes(r.raceLabel)) return;
  const current = adoptionFor(progressRaces(), r.owner, r.raceLabel, r.device.name);
  let target = null;
  if (checked) {
    target = courseLabels.length === 1 ? courseLabels[0]
      : await showChoiceDialog(`Adopt "${r.device.name}" into which race?`, courseLabels.map(l => ({ label: l, value: l })));
    if (!target) {
      selectedKeys.delete(rowKey(r));
      saveSelectedKeys();
      await renderMobileFiles({ silent: true });
      return;
    }
    if (target === current) return;
  } else if (!current) {
    return;
  }
  setPendingAdoption(r.owner, r.raceLabel, r.device.name, target);
  showStatus(target ? `Adopting "${r.device.name}" into "${target}"…` : `Un-adopting "${r.device.name}"…`);
  await renderMobileFiles({ silent: true });
}

async function flushPendingAdoptions(token) {
  for (const p of Object.values(loadPendingAdoptions())) {
    try {
      await apiSetAdoption(token, p.owner, p.fromRaceLabel, p.deviceName, p.raceLabel);
      clearPendingAdoption(p.owner, p.fromRaceLabel, p.deviceName);
    } catch {
      return; // offline or refused — left pending for the next render
    }
  }
}

// Once an adopted phone has re-pushed under its real race label, its old file and marker are
// redundant (the phone no longer pushes to the old folder) — remove both. The tick is
// deliberately NOT carried across to the new row any more (it used to be) — see
// addAutoDeselectNotice's own doc in js/mobile-files-adoption.js for the real-world testing
// scenario that made silently auto-re-selecting a brand new row the wrong call. Returns whether
// anything changed.
async function finishCompletedAdoptions(token, races) {
  const done = completedAdoptions(races);
  for (const a of done) {
    try {
      await apiSetAdoption(token, a.owner, a.fromRaceLabel, a.deviceName, null);
      const oldRace = races.find(r => r.owner === a.owner && r.raceLabel === a.fromRaceLabel);
      if (oldRace?.devices.some(d => d.name === a.deviceName)) {
        await apiDeleteMobileFile(token, a.owner, a.fromRaceLabel, a.deviceName);
      }
      const wasSelected = selectedKeys.delete(rowKey({ owner: a.owner, raceLabel: a.fromRaceLabel, device: { name: a.deviceName } }));
      // Defensive, not redundant: a leftover key here (from an earlier round of exactly this
      // same re-adoption churn) would otherwise show the new row as already ticked with no
      // notice at all, since it was never ticked just now.
      selectedKeys.delete(rowKey({ owner: a.owner, raceLabel: a.raceLabel, device: { name: a.deviceName } }));
      // Only worth telling the operator about when there was actually a tick to lose — an
      // adoption completing for a device nobody had selected for progress is routine and silent,
      // same as before.
      if (wasSelected) {
        addAutoDeselectNotice({
          owner: a.owner, raceLabel: a.raceLabel, deviceName: a.deviceName,
          fromRaceLabel: a.fromRaceLabel, at: new Date().toISOString(),
        });
      }
    } catch { /* not permitted or offline — retried on the next render */ }
  }
  if (done.length) saveSelectedKeys();
  return done.length > 0;
}

// Persistent, not a showStatus() toast — the whole point (see addAutoDeselectNotice's own doc
// in js/mobile-files-adoption.js) is that the operator may not be looking at the Devices tab, or
// even this page, at the moment a re-adoption drops their tick, so this has to still be visible
// whenever they do come back. Lives above the tab bar (index.html), outside every tab-panel, so
// it stays shown across Devices/Progress/Beacons/All Files rather than only on whichever tab
// happened to be open when it appeared. Purely local (loadAutoDeselectNotices() reads
// localStorage, no server round trip), so this is safe to call unconditionally, even before
// renderMobileFiles()'s own session/fetch logic below has done anything.
function renderAutoDeselectNotices() {
  const el = document.getElementById('mf-auto-deselect-notices');
  if (!el) return;
  const notices = loadAutoDeselectNotices();
  if (!notices.length) { el.innerHTML = ''; return; }
  el.innerHTML = notices.map(n => `
    <div class="mf-auto-deselect-notice" style="background:var(--row-error-bg);color:var(--danger);border-left:3px solid var(--danger);padding:4px 8px;margin-bottom:4px;font-size:0.8rem;display:flex;align-items:center;gap:8px">
      <span>⚠ "${escHtml(n.deviceName)}" was de-selected for Update Progress — it was ticked under "${escHtml(n.fromRaceLabel)}", which has just been adopted into "${escHtml(n.raceLabel)}". Re-tick it on the Devices tab if this new file should keep feeding progress.</span>
      <button type="button" class="btn-sm" data-action="dismiss-auto-deselect" data-owner="${escHtml(n.owner)}" data-race-label="${escHtml(n.raceLabel)}" data-device-name="${escHtml(n.deviceName)}" style="margin-left:auto;white-space:nowrap">Dismiss</button>
    </div>`).join('');
}

export async function renderMobileFiles({ silent = false } = {}) {
  // A real page reload (F5) starts selectedKeys empty with no route back to what was ticked
  // before — see restoreSelectedKeysOnce()'s own doc in mobile-files-shared.js for why this is
  // needed here specifically (previously only autoUpdateProgress() ever restored it, and only
  // when the Results page happened to be opened).
  restoreSelectedKeysOnce();
  renderAutoDeselectNotices();
  const session  = getSession();
  const count    = getEl('mobile-files-count');
  const connectBtn = getEl('btn-connect-phone');
  if (connectBtn) connectBtn.hidden = !isBluetoothAvailable();
  updateConnectButtonLabel();
  if (!session) {
    if (!silent) showStatus('Sign in on the Datasets page to view mobile files.');
    renderRaceList([], false);
    renderAllFilesList([], false);
    renderMobileProgressTable();
    renderMobileBeaconsTab();
    if (count) count.textContent = '0';
    lastFetchOk = true; // not signed in isn't "offline" — don't leave a stale "pending" reading
    updateActivateStatus();
    return false;
  }
  const isAdminUser = getIsAdmin();
  const pending = getPendingMobileFiles().filter(f => f.owner === getUsername());
  if (!silent) showStatus('Loading…');
  try {
    await flushPendingAdoptions(session.token);
    let races = await apiListMobileFiles(session.token);
    if (Array.isArray(races) && await finishCompletedAdoptions(session.token, races)) {
      races = await apiListMobileFiles(session.token);
    }
    lastKnownRaces = Array.isArray(races) ? races : [];
    saveCachedProgressRaces(lastKnownRaces);
    const merged = filterStaleRaces(mergePendingIntoRaces(lastKnownRaces, pending));
    if (count) count.textContent = formatRaceCount(merged);
    renderRaceList(merged, isAdminUser);
    // Deliberately NOT `merged` — the All Files tab is the one place that skips both
    // filterStaleRaces() and mergePendingIntoRaces() on purpose, see its own module doc.
    renderAllFilesList(lastKnownRaces, isAdminUser);
    renderMobileProgressTable();
    renderMobileBeaconsTab();
    lastFetchOk = true;
    updateActivateStatus();
    if (!silent) showStatus(merged.length ? '' : 'No mobile files uploaded yet.');
    await maybeAutoUpdateProgress();
    return true;
  } catch {
    // Server unreachable — keep showing whatever was last successfully loaded rather than
    // wiping the list down to only locally-pulled pending files. progressRaces() (not the raw
    // lastKnownRaces variable) so a genuinely fresh page load with nothing fetched yet this
    // session — not just "went offline mid-session" — still has the persisted progress cache to
    // fall back to (see its own doc in mobile-files-shared.js); harmless for the Devices tab
    // either way, since a cached race never carries real device lines of its own.
    const races = progressRaces();
    const merged = filterStaleRaces(mergePendingIntoRaces(races, pending));
    if (count) count.textContent = formatRaceCount(merged);
    renderRaceList(merged, isAdminUser);
    renderAllFilesList(races, isAdminUser);
    renderMobileProgressTable();
    renderMobileBeaconsTab();
    lastFetchOk = false;
    updateActivateStatus();
    if (!silent) {
      showStatus(merged.length
        ? 'Server unreachable — showing the last known list plus anything pulled locally.'
        : 'Server unreachable, and no locally-pulled files yet.', !merged.length);
    }
    // Auto-update reads whatever's already local (state + any pending Bluetooth pulls) — it
    // doesn't need the server, so a failed fetch here shouldn't skip it: new data can still have
    // arrived locally even while offline.
    await maybeAutoUpdateProgress();
    return false;
  }
}

// ---- Background server poll (ToDo.MD line 42's server-side half) ----
//
// Keeps every tab on this page current with whatever the server actually has — a phone's own
// direct WiFi sync, another admin's upload, a Mule delivering someone else's data — none of
// which "this browser did something" alone would ever notice; without this, the operator saw
// stale device lists/progress/All Files rows until some unrelated action here happened to call
// renderMobileFiles() again. Polls the server every getServerPollIntervalSeconds() while online,
// but cheaply: GET /api/mobile/status (server/routes/mobile.js) costs one fs.statSync per device
// file, no content read — hasNewMobileData() compares that against lastKnownRaces, and only then
// is the full renderMobileFiles({silent:true}) actually worth calling.
//
// Deliberately NOT gated on #mf-auto-progress (mobile-files-progress.js) — that used to gate
// this whole function outright, on the theory that refreshing the page was only ever worth doing
// to feed auto-progress's own recompute. Confirmed as a real bug in the field: with Auto-update
// progress left unticked (its own default, and the common case for an operator who's never
// unlocked it), the "Poll server every" setting silently did nothing at all, no matter how low
// it was set, even though its own label promises nothing about that checkbox — a phone's genuine
// server update just never appeared here until a manual Refresh. renderMobileFiles()'s own
// trailing maybeAutoUpdateProgress() call already re-checks isProgressAutoEnabled() itself before
// doing anything progress-specific, so removing the gate here only restores the plain "keep this
// page's own tables fresh" behavior the setting's own name describes — it doesn't make auto-
// progress recomputation itself any less opt-in than it already was.
async function pollServerForChanges() {
  const session = getSession();
  if (!session) return;
  let status = null;
  // A failed fetch here must NOT skip the staleness check below — going offline is exactly when a
  // device the operator's already watching is most likely to also cross its own Offline threshold,
  // and that's purely a function of elapsed time, not of anything the server has to say about it.
  try { status = await apiGetMobileStatus(session.token); } catch { /* offline — checked below regardless */ }
  const dataChanged = Array.isArray(status) && hasNewMobileData(status, lastKnownRaces);
  if (!dataChanged && !anyRowNewlyOffline(currentRows)) return;
  await renderMobileFiles({ silent: true });
}

// Not page-scoped — started once at wire time (see wireMobileFiles() below) and keeps ticking
// for the app's whole life, same one-time-at-init, app-wide convention startServerPing() uses
// (js/connect.js, wired from js/app.js's init()), not tied to which view happens to be showing.
// Cleared and rescheduled (rather than left running at a stale period) whenever the interval
// setting itself changes, via the #mobile-files-poll-seconds 'change' handler below.
let pollTimer = null;
function restartServerPoll() {
  if (pollTimer !== null) clearInterval(pollTimer);
  pollTimer = setInterval(pollServerForChanges, getServerPollIntervalSeconds() * 1000);
}
