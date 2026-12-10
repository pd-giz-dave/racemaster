'use strict';

import { state, saveEvent, saveEntries, saveHelpers, saveFinishers, saveCategories, saveSIResults, saveBeaconReports, applyCustomCategories } from '../state.js';
import { applyFRAPreset, applyWFRAPreset, builtinFRARows, builtinWFRARows, categoryFromDistance, coursesInUse } from '../categories.js';
import { reapplyEntryCategories } from '../entries.js';
import { clearSIEntries } from '../si-entries.js';
import { clearProgressData } from '../mobile-files-progress.js';
import { resetResolvedBeaconStatus, isBeaconUnavailable } from '../mobile-beacons.js';
import { clearSelectedKeys, clearServerProgress, deriveRaceLabel } from '../mobile-files-shared.js';
import { pushProgressNow } from '../progress-sync.js';
import { val, fillForm, showConfirmDialog, showStatus, updateBannerEventName, on } from '../ui.js';
import { showBusy, normaliseDate, normaliseTime } from '../utils.js';
import { renderHome } from './home.js';
import { resetEntryForm } from './entries.js';
import { resetHelperForm } from './helpers.js';
import { resetFinisherForm } from './finishers.js';

// Renders the Event Settings screen — the race-wide config form (name, date, category scheme,
// handicap/pairs mode, bib/fob numbering start, prize depths, etc). Saving here can cascade:
// switching category scheme reapplies every entry's category (entries.js), and changing
// numbering/forms/finishers config resets those views' own in-progress edit state so stale
// field references don't linger.

function populateJuniorLimitDropdown() {
  const el = document.getElementById('ev-junior-limit');
  if (!el) return;
  const catSel = (document.getElementById('ev-categories')?.value || 'FRA').toUpperCase();
  const preset = catSel === 'WFRA' ? builtinWFRARows()
               : catSel === 'CUSTOM' ? state.customCategories
               : builtinFRARows();
  const current = el.value;
  const seen = new Set();
  const opts = preset
    .map(r => r.maleCat || '')
    .filter(c => /^U\d+[BG]?$/i.test(c))
    .map(c => /[BG]$/i.test(c) ? c.slice(0, -1) : c)
    .filter(c => { const k = c.toUpperCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)));
  el.innerHTML = `<option value="None">None</option>` +
    opts.map(c => `<option value="${c}">${c}</option>`).join('');
  el.value = opts.includes(current) ? current : 'None';
}

export function renderEvent() {
  const ev = state.event;
  populateJuniorLimitDropdown();
  fillForm('event-form', {
    'ev-name':               ev.name,
    'ev-date':               ev.date,
    'ev-distance':           ev.distance,
    'ev-start-time':         ev.startTime,
    'ev-categories':         ev.categories || 'FRA',
    'ev-first-bib':          ev.firstBibNumber,
    'ev-first-dibber':       ev.firstDibberNumber,
    'ev-entry-limit':        ev.entryLimit,
    'ev-timing-method':      ev.timingMethod,
    'ev-junior-limit':       ev.juniorLimit,
    'ev-junior-timing':      ev.juniorTimingMethod,
    'ev-junior-limit-n':     ev.juniorEntryLimit,
    'ev-junior-start-time':  ev.juniorStartTime,
    'ev-prize-overall':      ev.prizeDepthOverall,
    'ev-prize-per-cat':      ev.prizeDepthPerCategory,
    'ev-prize-junior-cat':   ev.juniorPrizeDepthPerCategory,
    'ev-male-record':        ev.maleRecord,
    'ev-female-record':      ev.femaleRecord,
    'ev-organisation':       ev.organisation,
    'ev-handicap-target':    ev.handicapTargetTime,
    'ev-handicap-dsq':       ev.handicapDsqThreshold,
    'ev-clear-previous':     false,
  });
  const raceMode = ev.hasPairs ? 'pairs' : ev.isHandicap ? 'handicap' : 'solo';
  const modeEl = document.querySelector(`input[name="ev-race-mode"][value="${raceMode}"]`);
  if (modeEl) modeEl.checked = true;
  updateHandicapFieldsVisibility();
}

function getRaceMode() {
  return document.querySelector('input[name="ev-race-mode"]:checked')?.value || 'solo';
}

function updateHandicapFieldsVisibility() {
  const fields = document.getElementById('ev-handicap-fields');
  if (fields) fields.hidden = getRaceMode() !== 'handicap';
}

export async function saveEventForm() {
  const ev = state.event;
  const newName       = val('ev-name');
  const newCategories = val('ev-categories');
  const doClear       = document.getElementById('ev-clear-previous')?.checked || false;
  const oldCategories = ev.categories || 'FRA';
  // Captured before ev.name/ev.date/ev.juniorLimit are overwritten below — the race(s) actually
  // being left behind, not whatever's being configured next (same label when the operator keeps
  // the event name and just reruns the same date, which is exactly the case clearServerProgress()
  // needs to reach).
  const oldRaceLabels = doClear ? coursesInUse().map(c => deriveRaceLabel(ev, c)).filter(Boolean) : [];

  // Validate: dibbers requires a non-empty dibber list
  if (state.dibbers.length === 0) {
    const seniorDibbers = val('ev-timing-method') === 'Dibbers';
    const juniorDibbers = val('ev-junior-timing') === 'Dibbers';
    if (seniorDibbers || juniorDibbers) {
      const which = seniorDibbers && juniorDibbers ? 'Senior and Junior timing are both set to Dibbers'
                  : seniorDibbers ? 'Senior timing is set to Dibbers'
                  : 'Junior timing is set to Dibbers';
      showStatus(`${which} but no dibber list has been imported. Either change the timing method or import a dibber list via the Dibbers page.`, true);
      return;
    }
  }

  // Validate: beacons requires a non-empty beacon list
  if (state.beacons.length === 0) {
    const seniorBeacons = val('ev-timing-method') === 'Beacons';
    const juniorBeacons = val('ev-junior-timing') === 'Beacons';
    if (seniorBeacons || juniorBeacons) {
      const which = seniorBeacons && juniorBeacons ? 'Senior and Junior timing are both set to Beacons'
                  : seniorBeacons ? 'Senior timing is set to Beacons'
                  : 'Junior timing is set to Beacons';
      showStatus(`${which} but no beacon list has been imported. Either change the timing method or import a beacon list via the Beacons page.`, true);
      return;
    }
  }

  // Validate: a handicap race needs a real elapsed target time and a positive DSQ threshold
  const raceMode   = getRaceMode();
  const isHandicap = raceMode === 'handicap';
  if (isHandicap) {
    if (!normaliseTime(val('ev-handicap-target'))) {
      showStatus('Handicap race: enter a valid target time (HH:MM:SS).', true);
      document.getElementById('ev-handicap-target')?.focus();
      return;
    }
    if (!(+val('ev-handicap-dsq') > 0)) {
      showStatus('Handicap race: DSQ threshold must be a positive percentage.', true);
      document.getElementById('ev-handicap-dsq')?.focus();
      return;
    }
  }

  // Validate: Custom requires non-empty custom categories
  if (newCategories === 'Custom' && state.customCategories.length === 0) {
    showStatus('Custom categories are empty — add some on the Categories page first.', true);
    return;
  }

  // Validate: event date, if entered, must be a real date (D/M/YY or D/M/YYYY)
  const rawDate = val('ev-date').trim();
  const newDate = rawDate ? normaliseDate(rawDate) : '';
  if (rawDate && !newDate) {
    showStatus('Event date is not a valid date — enter it as D/M/YY or D/M/YYYY.', true);
    document.getElementById('ev-date')?.focus();
    return;
  }

  // ToDo.MD: "when a new race is setup ... the operator should be warned if any beacons are
  // still in an 'issued' or 'on-course' state" — these are real beacons genuinely still out with
  // a runner (or confirmed on-course but not yet closed) from before the clear. Checked against
  // the catalogue's own persisted status (schema.js's createBeacon() doc), not
  // issuedBeaconNumbers() — that needs state.entries, which this same clear is about to wipe.
  // Surfaced as its own dialog, before the general save-confirmation one below — a wall of other
  // clear-related text is too easy to skim past for something that needs a physical check, not
  // just an acknowledgement. isBeaconUnavailable() (mobile-beacons.js) is the exact same
  // definition js/data.js's getNextBeaconNumber() now uses to skip these during auto-issue on the
  // Entries page, so this warning and the actual allocator behaviour never disagree.
  if (doClear) {
    const outstanding = state.beacons.filter(isBeaconUnavailable).sort((a, b) => +a.number - +b.number);
    if (outstanding.length) {
      const msg = `${outstanding.length} beacon${outstanding.length === 1 ? '' : 's'} still marked `
        + `issued/on-course, not yet returned: ${outstanding.map(b => b.number).join(', ')}.\n\n`
        + `Before starting the new race, either mark each one lost on the Beacons list (if it's `
        + `genuinely missing) or returned on the Mobile Files Beacons tab (if it's actually back) `
        + `— whichever applies.\n\nAny left as issued/on-course will be treated as unavailable and `
        + `skipped when entries are registered for the new race, until resolved.`;
      if (!await showConfirmDialog(msg, 'Continue')) return;
    }
  }

  // Build confirmation message
  const lines = [`Save settings for "${newName || '(unnamed event)'}"?`];

  if (newCategories !== oldCategories) {
    if (newCategories === 'Custom') {
      lines.push(`\nCategories will change from ${oldCategories} to Custom — your custom categories will be used.`);
    } else {
      lines.push(`\nCategories will change from ${oldCategories} to ${newCategories} — active categories will be updated and all existing entry categories will be recalculated.`);
    }
  }

  if (doClear) {
    const counts = [
      ['Entries',     state.entries.length],
      ['Pre-entries', state.preEntries.length],
      ['Finishers',   state.finishers.length],
      ['Helpers',     state.helpers.length],
      ['SI Results',  state.siResults.length],
      ['Mobile Progress', state.mobileProgress.length],
    ].filter(([, n]) => n > 0);
    if (counts.length) {
      lines.push('\nThe following will be permanently cleared:');
      counts.forEach(([label, n]) => lines.push(`  • ${label}: ${n}`));
      lines.push('\nThis cannot be undone.');
    }
  }

  if (!await showConfirmDialog(lines.join('\n'), 'Save', doClear)) return;

  // Apply fields
  ev.name                       = newName;
  ev.categories                 = newCategories;
  ev.date                       = newDate;
  ev.distance                   = +val('ev-distance');
  ev.startTime                  = val('ev-start-time');
  ev.juniorStartTime            = val('ev-junior-start-time');
  ev.firstBibNumber             = +val('ev-first-bib');
  ev.firstDibberNumber          = +val('ev-first-dibber');
  ev.entryLimit                 = +val('ev-entry-limit');
  ev.timingMethod               = val('ev-timing-method');
  ev.juniorLimit                = val('ev-junior-limit');
  ev.juniorTimingMethod         = val('ev-junior-timing');
  ev.juniorEntryLimit           = +val('ev-junior-limit-n');
  ev.prizeDepthOverall             = +val('ev-prize-overall');
  ev.prizeDepthPerCategory         = +val('ev-prize-per-cat');
  ev.juniorPrizeDepthPerCategory   = +val('ev-prize-junior-cat');
  ev.maleRecord                 = val('ev-male-record');
  ev.femaleRecord               = val('ev-female-record');
  ev.organisation               = val('ev-organisation');
  ev.hasPairs                   = raceMode === 'pairs';
  ev.isHandicap                 = isHandicap;
  ev.handicapTargetTime         = isHandicap ? normaliseTime(val('ev-handicap-target')) : '';
  ev.handicapDsqThreshold       = isHandicap ? +val('ev-handicap-dsq') : ev.handicapDsqThreshold;

  showBusy('Saving…');

  // Apply category preset if changed, then re-evaluate all entry categories
  if (newCategories !== oldCategories) {
    if (newCategories === 'WFRA') applyWFRAPreset();
    else if (newCategories === 'Custom') applyCustomCategories();
    else applyFRAPreset();
    await saveCategories();
    await reapplyEntryCategories();
  }

  // Clear previous race data if requested
  if (doClear) {
    state.entries   = [];  state.finishers = [];
    state.helpers   = [];  state.finishNumbersMap = {};
    state.siResults = [];
    state.beaconReports = [];
    await Promise.all([
      saveEntries(), saveHelpers(), saveFinishers(),
      clearSIEntries(), saveSIResults(), saveCategories(),
      // mobileProgress/mobileCheckpoints/mobileBeaconOps together — same set Clear Progress
      // itself wipes (clearProgressData()'s own doc) — rather than hand-rolling a subset here
      // that silently drifts out of sync with it, which is exactly how mobileBeaconOps got left
      // behind the first time this block was written.
      clearProgressData(), saveBeaconReports(), resetResolvedBeaconStatus(),
    ]);
    document.getElementById('ev-clear-previous').checked = false;
    // Also drop any dirty, not-yet-submitted text sitting in the race-day "add a record"
    // forms — the data behind them is now gone, so stale typed-but-unsaved text shouldn't survive.
    resetEntryForm();
    resetHelperForm();
    resetFinisherForm();
    // And any mobile files still ticked from the race just cleared — see clearSelectedKeys()'s
    // own doc for why leaving them ticked is a real risk, not just stale UI.
    clearSelectedKeys();
    // And the previous race's own progress.json(es) on the server — see clearServerProgress()'s
    // own doc for why Mobile Files' "active" banner otherwise keeps reading stale/misleading.
    await clearServerProgress(oldRaceLabels);
    // New race's own label(s) — computed here, not alongside oldRaceLabels near the top, because
    // ev.name/ev.date aren't overwritten with the new values until the mutation block above runs.
    const newRaceLabels = coursesInUse().map(c => deriveRaceLabel(ev, c)).filter(Boolean);
    // Wipe any stale progress already sitting at the NEW label too (e.g. a name+date collision with
    // an earlier race) - on the server and in this browser - before starting it fresh, so it can
    // never read "active" with someone else's data.
    await clearServerProgress(newRaceLabels);
    // Then start it fresh and empty immediately - this is the one place a progress log is ever
    // created from nothing (replacing the old manual Activate Race button): the author log gets its
    // race header and is pushed, so Mobile Files reads "active, 0 bibs issued" right after Save.
    // Best-effort and silent: off-line, the log is kept here and goes out with the next change.
    await pushProgressNow({ force: true, only: newRaceLabels });
  }

  await saveEvent();
  updateBannerEventName(state.event.name);
  showBusy('');
  showStatus('Event saved' + (doClear ? ' — race data cleared.' : '.'));
  renderHome();
  setTimeout(() => window.dispatchEvent(new CustomEvent('rm:navigate', { detail: 'home' })), 2000);
}

export function wireEvent() {
  on('btn-save-event',  'click', saveEventForm);
  on('ev-categories',   'change', populateJuniorLimitDropdown);
  document.querySelectorAll('input[name="ev-race-mode"]').forEach(el => {
    el.addEventListener('change', updateHandicapFieldsVisibility);
  });
  const distEl = document.getElementById('ev-distance');
  if (distEl) {
    distEl.addEventListener('change', () => {
      const dist = +distEl.value || 0;
      if (!dist) return;
      const limitEl = document.getElementById('ev-junior-limit');
      if (limitEl) limitEl.value = categoryFromDistance(dist);
    });
  }
}