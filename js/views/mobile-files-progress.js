'use strict';

// Compute Results (formerly "Add to Finishers") + the Progress tab — DOM/orchestration only.
// The actual validation/computation logic lives in js/mobile-files-progress.js (no DOM at all);
// this file wires the buttons, shows confirm dialogs/status toasts, and renders the table.
//
// Needs to trigger mobile-files.js's own renderMobileFiles() — including a real await-ordering
// dependency in updateProgress() ("refresh first so validation runs against the latest data") —
// so rather than importing it directly (which would create a circular import: mobile-files.js
// needs to import updateProgress/clearProgress/autoUpdateProgress from here to wire buttons and
// re-export autoUpdateProgress, and this file would need renderMobileFiles back), the render
// function is injected once via initProgressActions() instead. See mobile-files.js's own doc on
// this for the full reasoning.

import { on, showConfirmDialog, showStatus, renderTable, tableColumns } from '../ui.js';
import { escHtml } from '../utils.js';
import { TABLES } from '../strings.js';
import { CP_RETIRE } from '../mobile-checkpoints.js';
import { courseSlots } from '../course-bib.js';
import { progressCpColumns } from '../si-progress.js';
import { state } from '../state.js';
import { selectedKeys, computeIncorporationStatus, loadSelectedKeys, currentDatasetContext } from '../mobile-files-shared.js';
import {
  validateAndCompute, clearProgressData, applyComputedResults,
  buildProgressColumns, buildProgressRows, closedCellInfo,
} from '../mobile-files-progress.js';
import { currentRows, repaintIncorporationStatus } from './mobile-files-devices.js';
import { pushProgressNow } from '../progress-sync.js';
import { addManualCount, grantVisit, revokeVisit } from '../progress-adjust.js';
import { isPrintSplitsEnabled, setPrintSplitsEnabled, printPendingSlips, describeBib, closeBibAndPrint, uncloseBibNow, reprintSlip } from '../splits-printing.js';

// Injected by mobile-files.js's own wireMobileFiles() — see this file's own top-of-file doc for
// why this is dependency-injected rather than imported directly.
let renderAll = null;
export function initProgressActions({ renderAll: r }) {
  renderAll = r;
}

function getSelectedRows() {
  return [...document.querySelectorAll('#mobile-files-tbody input.mobile-file-select:checked')]
    .map(cb => currentRows[+cb.dataset.idx])
    .filter(r => r && !r.phoneOnly); // a scanned phone with no file yet has nothing to compute from
}

// ---- Auto-update progress (ToDo.MD line 42) ----
//
// #mf-auto-progress starts disabled — there's nothing to trust it against until a manual
// Update Progress run has actually succeeded once, proving this dataset's own setup
// (categories, entries, etc.) is correct for it. There is exactly one of these — a single
// localStorage key holding the one dataset it's currently valid for (currentDatasetContext(),
// see mobile-files-shared.js — the dataset's own owner/fullName identity, NOT event name+date:
// that's only a heuristic, and two different datasets — a Copy of one, or two genuinely
// unrelated events — can easily share the same name and date). Switching to a different
// dataset just means the stored context no longer matches, so loadAutoProgressState() below
// returns null for it — nothing needs deleting or juggling per-dataset, there's only ever the
// one flag, valid for at most one dataset at a time.
const AUTO_PROGRESS_KEY = 'racemaster-mobile-auto-progress';

function loadAutoProgressState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(AUTO_PROGRESS_KEY) || 'null');
    if (!parsed || parsed.context !== currentDatasetContext()) return null;
    return parsed;
  } catch { return null; }
}
function saveAutoProgressState(patch) {
  try {
    const current = loadAutoProgressState() || { unlocked: false, enabled: false };
    localStorage.setItem(AUTO_PROGRESS_KEY, JSON.stringify({
      context: currentDatasetContext(), ...current, ...patch,
    }));
  } catch { /* storage unavailable/full — best effort only, same as other persisted state here */ }
}
// A failed attempt — for whatever reason: a bib not in Entries, a network error mid-validation,
// anything — is reason enough to distrust the unlock, not just leave it as-is: whatever gave it
// that trust clearly isn't holding any more, and #mf-auto-progress re-running unattended against
// the same broken state would just repeat the same failure indefinitely with nobody watching.
// Removing the key outright (rather than writing unlocked:false) means a stale entry for some
// other dataset can never accidentally read back as "locked, but valid" once this dataset
// reconnects — there's nothing to leave behind describing this one at all.
function clearAutoProgressState() {
  try { localStorage.removeItem(AUTO_PROGRESS_KEY); } catch { /* best effort */ }
}

export function isProgressAutoUnlocked() { return !!loadAutoProgressState()?.unlocked; }
export function isProgressAutoEnabled()  { return isProgressAutoUnlocked() && !!loadAutoProgressState()?.enabled; }
export function setProgressAutoEnabled(enabled) { saveAutoProgressState({ enabled }); }

// Reflects current unlocked/enabled state into the checkbox — called once at wire time and
// again every render (renderMobileProgressTable(), below), since which dataset is connected
// (and therefore whether it's unlocked) can change without a page reload.
function syncAutoProgressCheckbox() {
  const cb = document.getElementById('mf-auto-progress');
  if (!cb) return;
  const unlocked = isProgressAutoUnlocked();
  cb.disabled = !unlocked;
  cb.checked = unlocked && isProgressAutoEnabled();
  cb.title = unlocked
    ? 'Automatically re-run Update Progress whenever a ticked file\'s data changes — a Bluetooth pull, Refresh, Push, or Discard. Ticking this checks immediately too, to catch up on anything missed while it was off.'
    : 'Run Update Progress successfully at least once for this dataset to unlock this option';
  // #mf-auto-progress-status (updateAutoProgressStatus()'s own doc) only ever means anything
  // while the checkbox is actually ticked — hide it the moment it isn't, rather than leaving a
  // stale "as at" reading on screen once auto-update's been turned off or locked back down.
  const statusEl = document.getElementById('mf-auto-progress-status');
  if (statusEl && !cb.checked) statusEl.hidden = true;
}

// ToDo.MD: "when auto update progress is checked, show an indication that its happening, e.g.
// as at and a count" — called from maybeAutoUpdateProgress() every time it actually runs (not
// just renders), so an operator watching #mf-auto-progress-status can tell the background poll
// is genuinely still alive and ticking, not silently stalled, even on a tick that found nothing
// new to incorporate. Same "As at <time> — N record(s)" shape the Beacons tab's own status line
// (js/views/mobile-files-beacons.js) already uses for the same reassurance.
function updateAutoProgressStatus() {
  const el = document.getElementById('mf-auto-progress-status');
  if (!el) return;
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const count = state.mobileProgress.length;
  el.hidden = false;
  el.textContent = `As at ${time} — ${count} record${count === 1 ? '' : 's'}`;
}

export async function clearProgress() {
  if (!state.mobileProgress.length && !state.mobileCheckpoints.length) {
    showStatus('No computed progress to clear.');
    return;
  }
  const existingCount = state.mobileProgress.length;
  if (!await showConfirmDialog(
    `This deletes all ${existingCount} progress record(s) and all checkpoint data. Continue?`,
    'Clear Progress', true
  )) return;
  await clearProgressData();
  // Pushed immediately rather than left to the usual 2s debounce (see pushProgressNow's own
  // doc) — an explicit "clear" should reach the persisted progress.json right away, not whenever
  // the debounce next happens to fire.
  await pushProgressNow();
  // Deleting the computed data undermines the same trust a failed Update Progress attempt
  // would — see clearAutoProgressState()'s own doc above. renderMobileProgressTable() below
  // already calls syncAutoProgressCheckbox() itself, so the checkbox reflects this immediately.
  clearAutoProgressState();
  renderMobileProgressTable();
  showStatus('Progress cleared.');
}

export async function updateProgress() {
  // Refresh first so validation runs against the latest data — renderAll() already shows its
  // own status message if the fetch fails, falling back to whatever's currently loaded (server
  // unreachable is the expected case out in the field) rather than blocking.
  await renderAll();

  const selected = getSelectedRows();
  if (!selected.length) {
    showStatus('Select one or more mobile files first.', true);
    clearAutoProgressState();
    syncAutoProgressCheckbox();
    return;
  }

  const result = await validateAndCompute(selected);
  if (result.error) {
    showStatus(result.error, true);
    clearAutoProgressState();
    syncAutoProgressCheckbox();
    return;
  }
  const { finishRows, startRows, cpBuckets, expected, cpTimesByCp, cpTimeOfDayByCp, cpVisitsByCp, closeByBeacon, countByBeacon, cpHeard } = result;

  const existingCount = state.mobileProgress.length;
  // Built from parts, not a fixed "N Finish file(s)[ and checkpoint times from M CP file(s)]"
  // template — a Finish file is no longer required (a phone may not have relocated there yet),
  // so finishRows.length can genuinely be 0; omitting that clause entirely reads naturally
  // ("Add 3 progress record(s) from checkpoint times from 2 CP file(s)?") rather than saying
  // "from 0 Finish file(s)". closePart/countPart are the Close/Count-mode equivalent — a
  // selection can legitimately be nothing BUT Close/Count devices (expected.length === 0, nothing
  // Finish/Start/CP-derived at all), so these two are included in the same summary rather than
  // silently going unmentioned.
  const finishPart = finishRows.length ? `${finishRows.length} Finish file(s)` : null;
  const startPart = startRows.length ? `${startRows.length} Start file(s)` : null;
  const cpPart = cpBuckets.size ? `checkpoint times from ${cpBuckets.size} CP file(s)` : null;
  const closePart = closeByBeacon.size ? `${closeByBeacon.size} beacon close(s)` : null;
  const countPart = countByBeacon.size ? `${countByBeacon.size} beacon count(s)` : null;
  const sourceSummary = [finishPart, startPart, cpPart, closePart, countPart].filter(Boolean).join(' and ');
  const confirmMsg = existingCount
    ? `This replaces ${existingCount} existing progress record(s) with ${expected.length} from ${sourceSummary}. Continue?`
    : `Add ${expected.length} progress record(s) from ${sourceSummary}?`;
  if (!await showConfirmDialog(confirmMsg, 'Update Progress')) return;

  const { added } = await applyComputedResults(expected, cpTimesByCp, selected, cpTimeOfDayByCp, closeByBeacon, countByBeacon, cpVisitsByCp, cpHeard);

  // A successful manual run is exactly the proof #mf-auto-progress needs to unlock — see this
  // file's own AUTO_PROGRESS_KEY doc above. Set before the re-render below so
  // renderMobileProgressTable()'s own syncAutoProgressCheckbox() call reflects it immediately,
  // not on some later render.
  saveAutoProgressState({ unlocked: true });

  // Re-render so each transferred file's row immediately reflects its new incorporation status
  // (red/green) rather than waiting for the next Refresh/pull — see the ordering note above
  // mobile-files.js's own deleteRow() for why this comes before the specific outcome message,
  // not after.
  await renderAll();
  renderMobileProgressTable();
  document.querySelector('#mobile-files-tab-bar [data-mf-tab="progress"]')?.click();
  // A bib with no matching Entry is included, not rejected (see validateAndCompute()'s own doc) —
  // called out here so it isn't only discoverable by happening to spot the flagged row.
  const invalidCount = buildProgressRows().filter(r => r.invalid).length;
  showStatus(
    `Progress updated: ${added} record${added === 1 ? '' : 's'}`
      + `${cpBuckets.size ? `, checkpoint times computed for ${state.mobileCheckpoints.length} bib(s)` : ''}`
      + `${(closeByBeacon.size || countByBeacon.size) ? `, beacon status recorded for ${state.mobileBeaconOps.length} beacon(s)` : ''}`
      + `${invalidCount ? `. ${invalidCount} bib(s) not in Entries — flagged on Progress and Safety Check` : '.'}`
  );
}

// Silent counterpart to updateProgress(), called from the Results & Prize List page's own
// renderResults() (see js/views/results.js) whenever it's opened — no confirm dialog, no
// forced tab-switch, and any validation failure is logged rather than shown as an error, since
// this is a background convenience refresh, not a user action. Only ever runs the rebuild
// (applyComputedResults) when there's proof something genuinely changed since the last real run
// (computeIncorporationStatus() === 'outstanding', the same "new lines since last sync"
// mechanism the Devices tab's own red/green marker already uses) — an unconditional silent
// rebuild on every page visit would otherwise turn every Results page visit into a background
// stall for no reason. Since this only ever touches state.mobileProgress/state.mobileCheckpoints
// (never the manually-entered Finishers list), there's nothing here it could silently discard.
export async function autoUpdateProgress() {
  const persisted = loadSelectedKeys();
  if (!persisted || !persisted.keys.length) return;
  // Guards against the realistic case of switching datasets in place (via Datasets' Connect,
  // without a page reload) using a real dataset identity — see currentDatasetContext()'s own
  // doc in mobile-files-shared.js for why this isn't event name+date.
  if (persisted.context !== currentDatasetContext()) return;

  selectedKeys.clear();
  for (const k of persisted.keys) selectedKeys.add(k);

  await renderAll(); // rebuilds currentRows + reflects selectedKeys in the checkboxes
  const selected = getSelectedRows();
  if (!selected.length) return; // persisted files no longer exist
  if (!selected.some(r => computeIncorporationStatus(r) === 'outstanding')) return; // nothing new since the last run

  const result = await validateAndCompute(selected);
  if (result.error) { console.warn('[mobile-files] Progress auto-update skipped:', result.error); return; }

  await applyComputedResults(result.expected, result.cpTimesByCp, selected, result.cpTimeOfDayByCp, result.closeByBeacon, result.countByBeacon, result.cpVisitsByCp, result.cpHeard);
  renderMobileProgressTable();
  // See repaintIncorporationStatus()'s own doc — advancing the bookkeeping above is pointless to a
  // watching operator until the Devices tab's red/green actually reflects it.
  repaintIncorporationStatus();
}

// #mf-auto-progress's own trigger — called from mobile-files.js's own renderMobileFiles() once
// it's finished re-rendering, which happens after every action that can change a selected
// file's data (Refresh, Push, Discard, Delete, a Bluetooth pull that found something new — see
// that file's own doc) — that's what "whenever the selected files change, from any source"
// (ToDo.MD line 42) means in practice here. Deliberately not the same function as
// autoUpdateProgress() above: that one reloads the *persisted* selection and calls renderAll()
// itself, for the Results page's own case of arriving with nothing live rendered yet — calling
// it from here would recurse, since renderMobileFiles() has already just done both. This one
// instead trusts the selection already live on screen and does no rendering of its own beyond
// the progress table.
export async function maybeAutoUpdateProgress() {
  if (!isProgressAutoEnabled()) return;
  const selected = getSelectedRows();
  if (!selected.length) return; // nothing to check at all — no real check happened, so no "as at" claim below
  if (!selected.some(r => computeIncorporationStatus(r) === 'outstanding')) {
    // Stamped here, not unconditionally at the top of this function — this is the earliest point
    // a genuine conclusion has actually been reached ("checked, confirmed current"), so it's the
    // earliest point #mf-auto-progress-status can honestly claim an "as at" for. Stamping it as
    // soon as the enabled check passed (an earlier version of this function did) meant the very
    // first tick after opening Mobile Files — before selectedKeys/currentRows have necessarily
    // settled — could show "As at just now" despite this function bailing out right here or at
    // the `!selected.length` return above, having genuinely checked nothing at all yet.
    updateAutoProgressStatus();
    return; // nothing new since the last run
  }

  const result = await validateAndCompute(selected);
  if (result.error) {
    // Same "any failed attempt clears the trust" rule as updateProgress()'s own manual failure
    // paths — an unattended run that's started failing shouldn't just keep silently failing
    // again on every future change with nobody watching; lock it back down and let a manual
    // Update Progress re-prove it once whatever's wrong is fixed. Deliberately not stamped here
    // either — a failed attempt is not a successful "as at" to report.
    console.warn('[mobile-files] Progress auto-update skipped:', result.error);
    clearAutoProgressState();
    syncAutoProgressCheckbox();
    return;
  }

  await applyComputedResults(result.expected, result.cpTimesByCp, selected, result.cpTimeOfDayByCp, result.closeByBeacon, result.countByBeacon, result.cpVisitsByCp, result.cpHeard);
  renderMobileProgressTable();
  // See repaintIncorporationStatus()'s own doc — advancing the bookkeeping above is pointless to a
  // watching operator until the Devices tab's red/green actually reflects it.
  repaintIncorporationStatus();
  // Stamped only now that the run has genuinely succeeded, so the count reflects whatever it
  // actually just wrote.
  updateAutoProgressStatus();
}

// Exported for js/views/mobile-files-all.js's own showProgressFileModal() — a stored
// progress.json snapshot (viewed read-only from the All Files tab) carries exactly the row shape
// buildProgressRows() produces, minus the live-only display fields buildPayloadForCourse() strips
// before writing it (progress-sync.js's own doc: invalid/conflict/fobNumber/fobReturned/
// beaconCountNotSeen all go, beaconNumber/beaconClosedAt/beaconBatteryPercent/beaconCountedAt
// don't) — so building that modal's table from these same renderers, rather than a second
// hand-rolled one, is what keeps the two views honestly in sync instead of silently drifting apart
// (bug report: the All Files one was missing the Counted/Closed columns entirely, and showed raw
// elapsed Start/Finish instead of time-of-day). A row missing invalid/conflict/fobReturned/
// beaconCountNotSeen (every stored snapshot) reads as plain undefined — falsy, same as explicitly
// false here — so nothing below needs a snapshot-specific branch.
export function progressTableRenderers(cpNumbers, { interactive = false } = {}) {
  // Per-bib course slots (course-bib.js's courseSlots), worked out once per bib for this render.
  const slotCache = new Map();
  const slotsOf = r => {
    if (!slotCache.has(r.bibNumber)) slotCache.set(r.bibNumber, courseSlots(r.bibNumber, !!r.finishTime && r.finishTime !== 'DNF'));
    return slotCache.get(r.bibNumber);
  };
  const renderers = {
    bibNumber:  r => String(r.bibNumber),
    // A bib with real mobile activity but no matching Entry (buildProgressRows()'s own `invalid`)
    // would otherwise show a blank Name cell, easy to mistake for a rendering glitch rather than
    // the actual problem (nobody registered this bib) — spelled out instead.
    name:       r => escHtml(r.invalid ? '--entry missing--' : r.name),
    category:   r => escHtml(r.category),
    course:     r => escHtml(r.course),
    // fobNumber is just the bare allocated dibber/beacon number now — ToDo.MD: "Progress tab ...
    // should have separate columns for 'Counted' and 'Closed' ... use these instead of
    // annotating the fob column". Counted/closed status/detail (below) carries those instead.
    fobNumber:  r => r.fobNumber ? String(r.fobNumber) : '',
    // beaconCountedAt — racemaster-mobile's own Count-mode recording (buildProgressRows()'s own
    // doc) — straight device time-of-day, same convention start/finishTime below already use.
    // beaconCountNotSeen (buildProgressRows()'s own doc) highlights a beacon Count mode genuinely
    // ran for this race but never actually saw — same color:var(--danger) "needs attention"
    // convention Closed/the Beacons/Dibbers data pages already use.
    // A beacon counted by hand (the Count button, below — a late starter turning up after the Count
    // station had been re-deployed) shows its time with "(manual)"; an empty beacon-timed cell gets that
    // button, only in the live table (`interactive`), never the read-only All Files snapshot.
    counted:    r => {
      if (r.beaconCountedAt) {
        const t = escHtml(r.beaconCountedAt.split(' ')[1] || '');
        return r.beaconCountedManual ? `${t} <span title="Counted by hand on this page, not by a Count-mode phone">(manual)</span>` : t;
      }
      const notSeen = r.beaconCountNotSeen ? '<span style="color:var(--danger)">not seen</span>' : '';
      if (!interactive || !r.beaconNumber || r.invalid) return notSeen;
      return `${notSeen} <button type="button" class="btn-sm" data-action="count-beacon" data-bib="${r.bibNumber}" title="Count this runner's beacon by hand, as if a Count-mode phone had seen it — for a late starter who turned up after the count station had been re-deployed">Count</button>`.trim();
    },
    // beaconClosedAt/beaconBatteryPercent — racemaster-mobile's own Close-mode recording — take
    // priority over the older beacons.json-report-derived fobReturned (buildProgressRows()'s own
    // doc) whenever both exist, since they're the more current, more detailed source; fobReturned
    // alone only ever still matters for a beacon this run's own selection didn't touch. Highlighted
    // red while still outstanding — same color:var(--danger) convention the Beacons/Dibbers data
    // pages already use for their own "needs attention" cells.
    // A bib closed by hand with the Close box shows its time with "(manual)", like Counted; one whose close was
    // taken back with Unclose shows nothing (see closedCellInfo).
    closed:     r => {
      const c = closedCellInfo(r);
      if (c) {
        return c.manual
          ? `${escHtml(c.time)} <span title="Closed by hand on this page, not by the Close phone">(manual)</span>`
          : escHtml(`${c.time}${c.battery != null ? ` ${c.battery}%` : ''}`);
      }
      if (r.fobReturned === 'missing') return '<span style="color:var(--danger)">not returned</span>';
      if (r.fobReturned === 'returned') return 'returned';
      return '';
    },
    // Time-of-day, not elapsed — the raw device reading, straight out of the file (this tab's own
    // job, per buildProgressRows()'s doc; adjusted elapsed times are the Results & Prize List
    // Splits tab's job, not this one), same reasoning the CP columns just below already apply.
    // 'DNF' is the one exception: finishTime (not finishTimeOfDay) still carries that literal
    // text, and must keep showing as-is rather than being replaced by the retiring row's own
    // crossing time-of-day.
    // Where the phones recorded no start, checkpoint or finish, the SI results' time (r.siTimes, see
    // js/si-progress.js) is shown instead, with a tooltip saying so; a phone's own reading always wins.
    start:      r => r.startTimeOfDay ? escHtml(r.startTimeOfDay) : fromSI(r.siTimes?.startTod),
    finishTime: r => r.finishTime === 'DNF' ? 'DNF' : r.finishTimeOfDay ? escHtml(r.finishTimeOfDay) : fromSI(r.siTimes?.finishTod),
  };
  // Time-of-day, not elapsed — the raw device reading, straight out of the file (this tab's own
  // job, per buildProgressRows()'s doc; adjusted elapsed times are the Results & Prize List
  // Splits tab's job, not this one). CP_RETIRE is the one exception: cpTimes (not cpTimesOfDay)
  // still carries that literal sentinel text ('Retire'), and must keep showing as-is rather than
  // being replaced by the retiring row's own crossing time-of-day.
  for (const n of cpNumbers) {
    if (typeof n === 'string') { renderers[`cp_${n}`] = r => coursePositionCell(r, n, slotsOf(r), interactive); continue; }
    renderers[`cp_${n}`] = r => {
      const t = r.cpTimes?.[n];
      if (t === CP_RETIRE) return escHtml(CP_RETIRE);
      return r.cpTimesOfDay?.[n] ? escHtml(r.cpTimesOfDay[n]) : fromSI(r.siTimes?.cps?.[n]?.tod);
    };
  }
  return renderers;
}

// A time of day taken from the SI results rather than a phone, with a tooltip saying so; '' when there is none.
function fromSI(tod) {
  return tod ? `<span title="From the SI results">${escHtml(tod)}</span>` : '';
}

// One cell of a course position column ('2#1', see course-bib.js): the time of day of the crossing the course
// matched to this position; a granted one says so (with Revoke when interactive); a missing one a runner has
// plainly skipped or never been recorded at gets a Grant button (interactive only) - excusing it, e.g. a
// phone that missed the runner - which survives Update Progress. A retire marker lands on the first
// position of its checkpoint the runner never got a time for.
function coursePositionCell(r, key, slots, interactive) {
  const [cp, visit] = key.split('#');
  const attrs = `data-bib="${r.bibNumber}" data-cp="${cp}" data-visit="${visit}"`;
  if (!slots) { // this bib's course has no definition: just its first sighting at the checkpoint
    return visit === '1' ? escHtml(r.cpTimes?.[cp] === CP_RETIRE ? CP_RETIRE : (r.cpTimesOfDay?.[cp] || '')) : '';
  }
  const s = slots[key];
  if (!s) return '';
  if (s.status === 'ok') return escHtml(s.tod);
  // No phone crossing for this position: the SI results' control time, if SI has one, stands in for it.
  if (s.status === 'missing' && r.siTimes?.cps?.[key]?.tod) return fromSI(r.siTimes.cps[key].tod);
  if (s.status === 'granted') {
    const btn = interactive ? ` <button type="button" class="btn-sm" data-action="revoke-cp" ${attrs} title="Take the grant back: this checkpoint counts as missed again">Revoke</button>` : '';
    return `<span title="Excused by hand: counted as visited">Granted</span>${btn}`;
  }
  const firstMissing = Object.keys(slots).find(k => k.split('#')[0] === cp && slots[k].status === 'missing');
  if (r.cpTimes?.[cp] === CP_RETIRE && firstMissing === key) return escHtml(CP_RETIRE);
  if (interactive && s.grantable) {
    return `<button type="button" class="btn-sm" data-action="grant-cp" ${attrs} title="Count this checkpoint as visited without a recording (the phone missed the runner, say). Kept when Update Progress is run again.">Grant</button>`;
  }
  return '';
}

// Exported alongside progressTableRenderers() above for the same reason — see its own doc.
export function progressRowAttrs(r) {
  // See buildProgressRows()'s own doc on `invalid`/`conflict` — a bib with mobile activity but
  // no matching Entry, or one SI Results/Finishers/Mobile Files disagree about, same row-error
  // styling Finishers/Entries/Safety Check all use for either case. Mutually exclusive in
  // practice (a conflict is only ever resolved between sources for a bib that already has a
  // matching Entry), so there's no ambiguity about which tooltip applies.
  return {
    'data-bib': r.bibNumber,
    class: (r.invalid || r.conflict) ? 'row-error' : '',
    title: r.invalid
      ? 'Bib not found in Entries — check for a typo on the device, or add this bib as a new entry'
      : r.conflict
        ? 'SI Results, Finishers and/or Mobile Files disagree about this bib — see the conflict warning on Results & Prize List / Safety Check'
        : '',
  };
}

export function renderMobileProgressTable() {
  const { keys: cpNumbers, labels: cpLabels } = progressCpColumns(); // plain CP numbers, or course positions in course order, plus SI controls
  const rows = buildProgressRows();
  renderTable('mobile-progress-tbody', tableColumns(buildProgressColumns(TABLES['mobile-progress'], cpNumbers, cpLabels), progressTableRenderers(cpNumbers, { interactive: true })), rows, {
    rowAttrs: progressRowAttrs,
  });
  syncAutoProgressCheckbox();
  syncPrintSplitsCheckbox();
  refreshCloseBox(false); // the rebuilt rows lose the highlight; put it back (without scrolling again)
}

// ---- Close box (ToDo.MD: close a bib by hand, re-print its splits, or take the close back) ----
//
// Typing a bib scrolls the table to it as the number is entered, so the operator sees at once whether
// they have the right runner: an exact match is highlighted and enables the buttons that apply to its
// state (Close when open; Re-print and Unclose when closed); while the digits are still a prefix of
// one or more bibs it scrolls to the first of them (lighter highlight) without enabling anything.

function syncPrintSplitsCheckbox() {
  const cb = document.getElementById('mf-print-splits');
  if (cb) cb.checked = isPrintSplitsEnabled();
}

// A plain text box with a numeric keypad hint, like the other bib fields: a number box would have
// spinner buttons and let Up/Down or the mouse wheel change the bib by accident. Anything but digits
// reads as no bib.
function closeBoxBib() {
  const v = document.getElementById('mf-close-bib')?.value.trim();
  return /^\d+$/.test(v || '') ? +v : 0;
}

function setCloseInfo(text, isError = false) {
  const el = document.getElementById('mf-close-info');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('error', isError);
}

function refreshCloseBox(scroll) {
  const tbody = document.getElementById('mobile-progress-tbody');
  if (!tbody) return;
  tbody.querySelectorAll('.mf-bib-found, .mf-bib-near').forEach(tr => tr.classList.remove('mf-bib-found', 'mf-bib-near'));
  const btn = id => document.getElementById(id);
  const bib = closeBoxBib();
  btn('btn-close-bib').disabled = btn('btn-reprint-bib').disabled = btn('btn-unclose-bib').disabled = true;
  if (!bib) { setCloseInfo(''); return; }

  const d = describeBib(bib);
  let target = d.exists ? tbody.querySelector(`tr[data-bib="${bib}"]`) : null;
  if (target) {
    target.classList.add('mf-bib-found');
  } else {
    const prefix = String(bib);
    target = [...tbody.querySelectorAll('tr[data-bib]')].find(tr => tr.dataset.bib.startsWith(prefix)) || null;
    if (target) target.classList.add('mf-bib-near');
  }
  if (scroll && target) target.scrollIntoView({ block: 'center' });

  if (!d.exists) { setCloseInfo(target ? '' : `No bib ${bib}`, !target); return; }
  const when = (d.at.split(' ')[1] || '').trim();
  setCloseInfo(`${d.row.name || 'Bib ' + bib}: ${d.closed ? `closed ${when} (${d.source === 'beacon' ? 'by the Close phone' : 'here'})` : 'not closed'}`);
  btn('btn-close-bib').disabled = d.closed;
  btn('btn-reprint-bib').disabled = !d.closed;
  btn('btn-unclose-bib').disabled = !d.closed;
}

async function onCloseBoxAction(action) {
  const bib = closeBoxBib();
  const d = describeBib(bib);
  if (!d.exists) return;
  const input = document.getElementById('mf-close-bib');
  if (action === 'close') {
    await closeBibAndPrint(bib);
    setCloseInfo(`Closed bib ${bib}${isPrintSplitsEnabled() ? ' - slip printing' : ''}`);
    input.value = '';
    renderMobileProgressTable();
    input.focus();
  } else if (action === 'reprint') {
    await reprintSlip(bib);
    setCloseInfo(`Re-printing the splits for bib ${bib}`);
  } else if (action === 'unclose') {
    await uncloseBibNow(bib);
    setCloseInfo(`Bib ${bib} is no longer closed`);
    renderMobileProgressTable();
  }
}

export function wireProgressTab() {
  on('btn-update-progress', 'click', updateProgress);
  on('btn-clear-progress', 'click', clearProgress);
  // One delegated handler for the buttons inside the table's own cells (rebuilt on every render).
  document.getElementById('mobile-progress-tbody')?.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    if (btn.dataset.action === 'count-beacon') {
      await addManualCount(+btn.dataset.bib);
      renderMobileProgressTable();
    } else if (btn.dataset.action === 'grant-cp' || btn.dataset.action === 'revoke-cp') {
      const { bib, cp, visit } = btn.dataset;
      await (btn.dataset.action === 'grant-cp' ? grantVisit : revokeVisit)(+bib, +cp, +visit);
      renderMobileProgressTable();
      // The grant changes who is disqualified and what the Splits show: let the other views know.
      window.dispatchEvent(new CustomEvent('racemaster-progress-updated'));
    }
  });
  const closeInput = document.getElementById('mf-close-bib');
  closeInput?.addEventListener('input', () => {
    closeInput.value = closeInput.value.replace(/\D/g, ''); // digits only, as the old number box allowed
    refreshCloseBox(true);
  });
  closeInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !document.getElementById('btn-close-bib').disabled) { e.preventDefault(); onCloseBoxAction('close'); }
  });
  on('btn-close-bib', 'click', () => onCloseBoxAction('close'));
  on('btn-reprint-bib', 'click', () => onCloseBoxAction('reprint'));
  on('btn-unclose-bib', 'click', () => onCloseBoxAction('unclose'));
  document.getElementById('mf-print-splits')?.addEventListener('change', async e => {
    await setPrintSplitsEnabled(e.target.checked);
    showStatus(e.target.checked
      ? 'Splits slips will print as each runner is closed from now on. Runners already closed are not printed - use Re-print for them.'
      : 'Splits printing is off.');
  });
  // A progress update is what brings a Close phone's closed beacons in; print any slips it has made due.
  window.addEventListener('racemaster-progress-updated', async () => {
    if (await printPendingSlips()) renderMobileProgressTable();
  });
  document.getElementById('mf-auto-progress')?.addEventListener('change', async e => {
    setProgressAutoEnabled(e.target.checked);
    // Ticking this on doesn't just arm it for the *next* change — it also catches up on
    // whatever happened while it was off: a fresh server fetch (renderAll(), the same one
    // Refresh itself runs) picks up anything missed by the background poll not running, and
    // its own trailing maybeAutoUpdateProgress() call recomputes progress if any already-
    // selected file turns out to have unincorporated data waiting. Nothing to catch up on
    // (unticking, or nothing was actually missed) just costs one fetch — same as Refresh.
    if (e.target.checked) await renderAll();
  });
  syncAutoProgressCheckbox();
}
