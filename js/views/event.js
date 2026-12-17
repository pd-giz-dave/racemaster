'use strict';

import { clearProgressAdjust } from '../progress-adjust.js';
import { state, saveEvent, saveEntries, saveHelpers, saveFinishers, saveCategories, saveSIResults, saveBeaconReports, applyCustomCategories } from '../state.js';
import { applyFRAPreset, applyWFRAPreset, builtinFRARows, builtinWFRARows, categoryFromDistance, coursesInUse } from '../categories.js';
import { reapplyEntryCategories } from '../entries.js';
import { clearSIEntries } from '../si-entries.js';
import { clearProgressData } from '../mobile-files-progress.js';
import { resetResolvedBeaconStatus, isBeaconUnavailable } from '../mobile-beacons.js';
import { clearSelectedKeys, clearServerProgress, deriveRaceLabel } from '../mobile-files-shared.js';
import { pushProgressNow } from '../progress-sync.js';
import { val, fillForm, showConfirmDialog, showStatus, updateBannerEventName, on, wireTabBar } from '../ui.js';
import { showBusy, normaliseDate, normaliseTime } from '../utils.js';
import { prepareImageFile } from '../image-prep.js';
import { parseCourse } from '../course-def.js';
import { webLinkHref } from '../print-text.js';
import { renderHome } from './home.js';
import { resetEntryForm } from './entries.js';
import { resetHelperForm } from './helpers.js';
import { resetFinisherForm } from './finishers.js';

// Renders the Event Settings screen — the race-wide config form (name, date, category scheme,
// handicap/pairs mode, bib/fob numbering start, prize depths, etc). Saving here can cascade:
// switching category scheme reapplies every entry's category (entries.js), and changing
// numbering/forms/finishers config resets those views' own in-progress edit state so stale
// field references don't linger. The Course card (Mode, Course & Prizes tab) takes a text course definition per course,
// checked live and again at Save with js/course-def.js. The Print Images card (event and sponsor logos) holds a chosen or
// removed picture in pendingImages until Save, like every other field here; js/image-prep.js
// shrinks it and makes it a data URL stored in the event itself.
//
// The page is four tabs (Race, Mode, Course & Prizes, Printing, Save) over ONE form: every field on every tab
// is read by the single Save button on the last tab, so a validation failure has to bring the tab
// holding the bad field to the front before focusing it (focusEventField).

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

// The three picture fields (each with its own "don't print" tick box, skip/skipKey): the event property each fills and the elements of its card.
const IMAGE_FIELDS = [
  { key: 'logoImage',    label: 'Event logo',   file: 'ev-logo-file',    preview: 'ev-logo-preview',    info: 'ev-logo-info',    remove: 'btn-ev-logo-remove',
    skipKey: 'noLogoImage',     skip: 'ev-no-logo' },
  { key: 'sponsorImage', label: 'Sponsor logo 1', file: 'ev-sponsor-file', preview: 'ev-sponsor-preview', info: 'ev-sponsor-info', remove: 'btn-ev-sponsor-remove',
    skipKey: 'noSponsorImage',  skip: 'ev-no-sponsor' },
  { key: 'sponsorImage2', label: 'Sponsor logo 2', file: 'ev-sponsor2-file', preview: 'ev-sponsor2-preview', info: 'ev-sponsor2-info', remove: 'btn-ev-sponsor2-remove',
    skipKey: 'noSponsorImage2', skip: 'ev-no-sponsor2' },
];
// The four link boxes under the logos and organisation name: the property each fills. Checked as they are typed (a
// message under the box when the text is not a web address, which the published results would then leave out).
const LINK_FIELDS = [
  { id: 'ev-logo-link',         key: 'logoLink' },
  { id: 'ev-organisation-link', key: 'organisationLink' },
  { id: 'ev-sponsor-link',      key: 'sponsorLink' },
  { id: 'ev-sponsor2-link',     key: 'sponsorLink2' },
];

let pendingImages = {}; // { logoImage?, sponsorImage?, sponsorImage2? }: data URL chosen, or '' removed, not yet saved

// True once the operator has edited a field on this page since it was last filled from the saved event
// or saved (tracked from the page's own input/change events, not by diffing values, so e.g. the date
// being normalised on save can't look like an edit). A chosen or removed logo counts too. Navigating
// away with this set asks for confirmation (js/leave-guard.js, js/app.js).
let eventDirty = false;
export function hasUnsavedEventChanges() {
  return eventDirty || Object.keys(pendingImages).length > 0;
}

function showImageField(f) {
  const src = (f.key in pendingImages ? pendingImages[f.key] : state.event[f.key]) || '';
  const preview = document.getElementById(f.preview);
  const info    = document.getElementById(f.info);
  const kb = `${Math.max(1, Math.round(src.length / 1000))} KB`;
  if (preview) {
    preview.onload = () => { if (info && preview.getAttribute('src')) info.textContent = `${preview.naturalWidth}×${preview.naturalHeight} px, ${kb}`; };
    if (src) preview.src = src; else preview.removeAttribute('src');
    preview.hidden = !src;
  }
  if (info) info.textContent = src ? kb : 'None';
  const rm = document.getElementById(f.remove);
  if (rm) rm.disabled = !src;
}

async function onImageChosen(f) {
  const input = document.getElementById(f.file);
  const file = input?.files?.[0];
  if (!file) return;
  try {
    showBusy('Preparing picture…');
    const r = await prepareImageFile(file);
    pendingImages[f.key] = r.dataUrl;
    showImageField(f);
    showStatus(`${f.label} ready — press Save Event Settings to keep it.`);
  } catch (e) {
    showStatus(e.message || "That picture couldn't be used.", true);
  } finally {
    showBusy('');
    input.value = ''; // so choosing the same file again still fires 'change'
  }
}

export function renderEvent() {
  const ev = state.event;
  pendingImages = {};
  eventDirty = false;
  IMAGE_FIELDS.forEach(showImageField);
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
    'ev-logo-link':          ev.logoLink,
    'ev-organisation-link':  ev.organisationLink,
    'ev-sponsor-link':       ev.sponsorLink,
    'ev-sponsor2-link':      ev.sponsorLink2,
    'ev-boilerplate':        ev.boilerplate,
    'ev-no-logo':            !!ev.noLogoImage,
    'ev-no-sponsor':         !!ev.noSponsorImage,
    'ev-no-sponsor2':        !!ev.noSponsorImage2,
    'ev-no-boilerplate':     !!ev.noBoilerplate,
    'ev-course-def':         ev.courseDef,
    'ev-junior-course-def':  ev.juniorCourseDef,
    'ev-handicap-target':    ev.handicapTargetTime,
    'ev-handicap-dsq':       ev.handicapDsqThreshold,
    'ev-clear-previous':     false,
  });
  const raceMode = ev.hasPairs ? 'pairs' : ev.isHandicap ? 'handicap' : 'solo';
  const modeEl = document.querySelector(`input[name="ev-race-mode"][value="${raceMode}"]`);
  if (modeEl) modeEl.checked = true;
  updateHandicapFieldsVisibility();
  checkCourseFields();
  checkLinkFields();
}

// Brings the tab holding element `id` to the front and focuses it. A field on a hidden tab can't
// take focus, so without this a validation message would point at something the operator can't see.
function focusEventField(id) {
  const el = document.getElementById(id);
  const tab = el?.closest('.tab-panel')?.id.replace('event-tab-', '');
  if (tab) document.querySelector(`#event-tab-bar [data-ev-tab="${tab}"]`)?.click();
  el?.focus();
}

// The two course definition boxes: the property each fills. Checked as they are typed (a message under the
// box) and again at Save, which refuses an invalid one.
const COURSE_FIELDS = [
  { id: 'ev-course-def',        key: 'courseDef',       who: 'Seniors' },
  { id: 'ev-junior-course-def', key: 'juniorCourseDef', who: 'Juniors' },
];

// Shows the parse result under each course box, and hides the Juniors box when the event has no junior
// race. Returns the first invalid field's id, or '' when every box is empty or valid.
function checkCourseFields() {
  const juniors = (document.getElementById('ev-junior-limit')?.value || 'None').toUpperCase() !== 'NONE';
  const jf = document.getElementById('ev-junior-course-field');
  if (jf) jf.hidden = !juniors;
  let firstBad = '';
  for (const f of COURSE_FIELDS) {
    const msg = document.getElementById(`${f.id}-msg`);
    const text = document.getElementById(f.id)?.value || '';
    const r = parseCourse(text);
    if (msg) {
      msg.textContent = !r.ok ? r.error : r.empty ? '' : `${r.positions.length} checkpoint${r.positions.length === 1 ? '' : 's'} to visit`;
      msg.style.color = r.ok ? 'var(--text-muted, #666)' : 'var(--danger)';
    }
    if (!r.ok && !firstBad && (f.key !== 'juniorCourseDef' || juniors)) firstBad = f.id;
  }
  return firstBad;
}

// A message under each link box that holds text which is not a web address (it would be left out of the published
// results). Never blocks saving: a link is optional decoration, not data the race depends on.
function checkLinkFields() {
  for (const f of LINK_FIELDS) {
    const msg = document.getElementById(`${f.id}-msg`);
    if (!msg) continue;
    const text = document.getElementById(f.id)?.value || '';
    const bad = text.trim() !== '' && !webLinkHref(text);
    msg.textContent = bad ? "That isn't a web address, so it won't be made a link." : '';
    msg.style.color = 'var(--danger)';
  }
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
      focusEventField(seniorDibbers ? 'ev-timing-method' : 'ev-junior-timing');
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
      focusEventField(seniorBeacons ? 'ev-timing-method' : 'ev-junior-timing');
      return;
    }
  }

  // Validate: a course definition must parse (an empty one is fine - no course)
  const badCourse = checkCourseFields();
  if (badCourse) {
    const who = COURSE_FIELDS.find(f => f.id === badCourse).who;
    showStatus(`${who} course: ${parseCourse(val(badCourse)).error}`, true);
    focusEventField(badCourse);
    return;
  }

  // Validate: a handicap race needs a real elapsed target time and a positive DSQ threshold
  const raceMode   = getRaceMode();
  const isHandicap = raceMode === 'handicap';
  if (isHandicap) {
    if (!normaliseTime(val('ev-handicap-target'))) {
      showStatus('Handicap race: enter a valid target time (HH:MM:SS).', true);
      focusEventField('ev-handicap-target');
      return;
    }
    if (!(+val('ev-handicap-dsq') > 0)) {
      showStatus('Handicap race: DSQ threshold must be a positive percentage.', true);
      focusEventField('ev-handicap-dsq');
      return;
    }
  }

  // Validate: Custom requires non-empty custom categories
  if (newCategories === 'Custom' && state.customCategories.length === 0) {
    showStatus('Custom categories are empty — add some on the Categories page first.', true);
    focusEventField('ev-categories');
    return;
  }

  // Validate: event date, if entered, must be a real date (D/M/YY or D/M/YYYY)
  const rawDate = val('ev-date').trim();
  const newDate = rawDate ? normaliseDate(rawDate) : '';
  if (rawDate && !newDate) {
    showStatus('Event date is not a valid date — enter it as D/M/YY or D/M/YYYY.', true);
    focusEventField('ev-date');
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
  for (const f of LINK_FIELDS) ev[f.key] = val(f.id).trim();
  ev.boilerplate                = val('ev-boilerplate');
  for (const f of IMAGE_FIELDS) ev[f.skipKey] = !!document.getElementById(f.skip)?.checked;
  ev.noBoilerplate              = !!document.getElementById('ev-no-boilerplate')?.checked;
  ev.courseDef                  = val('ev-course-def').trim();
  ev.juniorCourseDef            = val('ev-junior-course-def').trim();
  ev.hasPairs                   = raceMode === 'pairs';
  ev.isHandicap                 = isHandicap;
  ev.handicapTargetTime         = isHandicap ? normaliseTime(val('ev-handicap-target')) : '';
  ev.handicapDsqThreshold       = isHandicap ? +val('ev-handicap-dsq') : ev.handicapDsqThreshold;
  for (const f of IMAGE_FIELDS) if (f.key in pendingImages) ev[f.key] = pendingImages[f.key];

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
      // The previous race's manual counts/closes/grants/printed-slip marks belong to it too.
      clearProgressAdjust(),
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
    // And the previous race's own progress logs on the server — see clearServerProgress()'s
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
  pendingImages = {};
  eventDirty = false;
  updateBannerEventName(state.event.name);
  showBusy('');
  showStatus('Event saved' + (doClear ? ' — race data cleared.' : '.'));
  renderHome();
  setTimeout(() => window.dispatchEvent(new CustomEvent('rm:navigate', { detail: 'home' })), 2000);
}

export function wireEvent() {
  wireTabBar('event-tab-bar', 'event-tab-', 'data-ev-tab');
  // Any edit on the page marks it unsaved. A file picker is left out: choosing a logo is counted by
  // pendingImages once the picture has actually been prepared (a refused picture changes nothing).
  const markDirty = e => { if (e.target.type !== 'file') eventDirty = true; };
  const evView = document.getElementById('view-event');
  evView?.addEventListener('input', markDirty);
  evView?.addEventListener('change', markDirty);
  on('btn-save-event',  'click', saveEventForm);
  for (const f of IMAGE_FIELDS) {
    document.getElementById(f.file)?.addEventListener('change', () => onImageChosen(f));
    on(f.remove, 'click', () => { pendingImages[f.key] = ''; showImageField(f); });
  }
  on('ev-categories',   'change', populateJuniorLimitDropdown);
  on('ev-junior-limit', 'change', checkCourseFields);
  for (const f of COURSE_FIELDS) on(f.id, 'input', checkCourseFields);
  for (const f of LINK_FIELDS) on(f.id, 'input', checkLinkFields);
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