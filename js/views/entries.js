'use strict';

import { state } from '../state.js';
import {
  findEntryByBib, findEntryByDibber, getEntry,
  submitEntry, updateEntry, clearAllEntries, deleteEntryAndRenumber, insertEntryAndRenumber,
  getSortedEntries, exportSITimingCSV, isEntryBanned, getEntryName,
} from '../entries.js';
import { SI } from '../si-schema.js';

import { getNextBibNumber, getNextDibberNumber, getNextBeaconNumber } from '../data.js';
import { calculateCategory, calculateCourse, calculatePairCategory, derivePairGender } from '../categories.js';
import { COURSE } from '../constants.js';
import { cleanName, capitalise, showBusy, normaliseClub, normaliseGender, escHtml } from '../utils.js';
import { usingDibbers, usingBeacons } from '../time-utils.js';
import {
  val, fillForm, clearForm, on, setHTML, showStatus, showConfirmDialog,
  populateCategoryDropdown, populateGenderDropdown, updateDatalistNames, updateDatalistClubs,
  downloadText, sanitise, wireFormFocusTrap, clearRowEditing, wireNameTypeahead, wireClubTypeahead,
  renderTable, tableColumns,
} from '../ui.js';
import { TABLES } from '../strings.js';
import { renderHome } from './home.js';
import { openStartSlipPreview, computeHandicapStart } from '../forms/handicap-start-slip.js';

// Renders the Entries screen — add/edit/delete runners and renumber bibs, including the
// pairs-race case where an entry carries a second "partner" runner shown stacked under the
// primary in each cell. Category/course are recalculated here (categories.js) on every edit
// rather than trusted from stored data, and handicap races route through
// forms/handicap-start-slip.js for the printable start slip.

const ENTRY_COLS = tableColumns(TABLES.entries, {
  bib:     e => e.bibNumber,
  name:    e => {
    const primary = escHtml(e.name || '') + (isEntryBanned(e) ? ' (banned)' : '');
    if (!e.partner) return primary;
    return `${primary}<br><span style="color:var(--muted);font-size:0.85em">${escHtml(e.partner.name || '')}</span>`;
  },
  club:    e => {
    if (!e.partner || !e.partner.club || e.partner.club === e.club) return escHtml(e.club || '');
    return `${escHtml(e.club || '')}<br><span style="color:var(--muted);font-size:0.85em">${escHtml(e.partner.club)}</span>`;
  },
  dob:     e => {
    if (!e.partner) return e.dob || '';
    return `${e.dob || ''}<br><span style="color:var(--muted);font-size:0.85em">${e.partner.dob || ''}</span>`;
  },
  cat:     e => {
    if (!e.partner) return e.category || '';
    return `${e.category || ''} ${derivePairGender(e.gender, e.partner.gender)}`.trim();
  },
  course:  e => e.course || '',
  dibber:  e => e.dibberNumber || '',
  pre_no:  e => e.preEntry || '',
  predicted: e => e.predictedTime || '',
  start:     e => e.predictedTime ? computeHandicapStart(e) : '',
  actions: () => `
      <button class="btn-sm btn-edit" data-action="edit">Edit</button>
      <button class="btn-sm btn-insert-above-entry" data-action="ins">Ins ↑</button>
      <button class="btn-sm btn-delete-entry" data-action="del">Del</button>`,
});

// ---- Module state ----

export let editingBib  = 0;
let insertingAtBib = 0;
let overrideBan    = false;
let lastSubmittedBib = 0;  // handicap start-slip reprint target, right after a fresh Register

// ---- Pair mode helpers ----

function isPairMode() {
  return !!state.event.hasPairs && val('entry-form-type') === 'pair';
}

function updatePairMode() {
  const pair = isPairMode();
  document.getElementById('entry-form-fields')?.classList.toggle('entry-form-pair', pair);
  document.getElementById('view-entries')?.classList.toggle('pair-active', pair);
  const p2 = document.getElementById('entry-pair-p2');
  if (p2) p2.hidden = !pair;
  const p1label = document.getElementById('entry-p1-label');
  if (p1label) p1label.hidden = !pair;
  const catEl = document.getElementById('entry-form-category');
  if (catEl) catEl.disabled = pair;
}

// ---- Render ----

export function renderEntries() {
  const entries = getSortedEntries();
  renderTable('entries-tbody', ENTRY_COLS, entries, {
    rowAttrs: e => ({
      'data-bib': e.bibNumber,
      class: isEntryBanned(e) ? 'row-banned' : '',
    }),
  });

  const juniorCount  = entries.filter(e => e.course === COURSE.JUNIORS).length;
  const seniorCount  = entries.length - juniorCount;
  setHTML('entry-senior-count', seniorCount);
  setHTML('entry-junior-count', juniorCount);
  populateCategoryDropdown('entry-form-category', '');
  populateCategoryDropdown('entry-edit-category', '');
  populateGenderDropdown('entry-form-gender', '');
  populateGenderDropdown('entry-form-gender2', '');
  updateDatalistNames();
  updateDatalistClubs();

  // Show / hide pair UI based on event setting
  const hasPairs = !!state.event.hasPairs;
  const typeField = document.getElementById('entry-form-type-field');
  const topRow    = document.getElementById('entry-form-toprow');
  if (typeField) typeField.hidden = !hasPairs;
  if (topRow) topRow.classList.toggle('has-type', hasPairs);

  const bibEl = document.getElementById('entry-form-bib');
  if (bibEl && document.activeElement !== bibEl && !editingBib) bibEl.value = getNextBibNumber();
  const dibEl = document.getElementById('entry-form-dibber');
  if (dibEl && document.activeElement !== dibEl && !editingBib) updateDibberField();

  const activeBib = editingBib || insertingAtBib;
  if (activeBib) {
    document.querySelector(`#entries-tbody tr[data-bib="${activeBib}"]`)?.classList.add('row-editing');
  }

  const predictedField = document.getElementById('entry-form-predicted-field');
  if (predictedField) predictedField.hidden = !state.event.isHandicap;
  // Keep the submit button's label in sync with race mode even on a plain navigation into this
  // view (fillFormForEdit()/fillFormForInsert() already set their own label when active, and
  // resetEntryForm() does too, but a bare renderEntries() call — e.g. right after toggling
  // Handicap on in Event Settings — wouldn't otherwise refresh it).
  if (!editingBib && !insertingAtBib) {
    document.getElementById('btn-submit-entry').textContent =
      state.event.isHandicap ? 'Register and Print Start Slip' : 'Register';
  }
  updateStartSlipButton();
}

// A fresh Register/Insert always prints via the submit button itself (see its label, set in
// resetEntryForm()/fillFormForInsert()) — this separate button is only for a manual *reprint*:
// either of the entry currently being edited (needs a save first — see its click handler) or,
// right after a fresh Register, the one just created, before the form resets for the next
// entrant. Shown whenever it's a handicap race and there's a relevant entry in context, even
// with no predicted time yet (the organiser may be about to type one in while editing).
function updateStartSlipButton() {
  const btn = document.getElementById('btn-print-start-slip');
  if (!btn) return;
  const isEditing = !!editingBib;
  const bib = editingBib || lastSubmittedBib;
  const show = !!state.event.isHandicap && !!bib;
  btn.style.display = show ? '' : 'none';
  btn.textContent = isEditing ? 'Update and Re-print Start Slip' : 'Re-print Start Slip';
  btn.dataset.bib = bib || '';
}

// ---- Entry form helpers ----

export function autoFillCategory() {
  const dob    = val('entry-form-dob');
  const gender = val('entry-form-gender');
  if (!dob || !gender) return;

  if (isPairMode()) {
    const dob2    = val('entry-form-dob2');
    const gender2 = val('entry-form-gender2');
    if (!dob2 || !gender2) return;
    const { category } = calculatePairCategory(dob, gender, dob2, gender2);
    if (category) {
      const catEl = document.getElementById('entry-form-category');
      if (catEl) catEl.value = category;
      const courseEl = document.getElementById('entry-form-course');
      if (courseEl) courseEl.value = calculateCourse(category, dob);
      updateDibberField();
    }
    return;
  }

  const cat = calculateCategory(dob, gender);
  if (cat) {
    const catEl = document.getElementById('entry-form-category');
    if (catEl) catEl.value = cat;
    const courseEl = document.getElementById('entry-form-course');
    if (courseEl) courseEl.value = calculateCourse(cat, dob);
    updateDibberField();
  }
}

export function updateDibberField() {
  const dibEl = document.getElementById('entry-form-dibber');
  if (!dibEl || document.activeElement === dibEl || editingBib) return;
  const course = val('entry-form-course') || COURSE.SENIORS;
  dibEl.value = usingDibbers(course) ? (getNextDibberNumber()?.number ?? '')
              : usingBeacons(course) ? (getNextBeaconNumber()?.number ?? '')
              : '';
}

export function fillFormForEdit(bib) {
  const e = getEntry(bib);
  if (!e) return;
  editingBib = bib;

  const typeEl = document.getElementById('entry-form-type');
  if (typeEl) typeEl.value = e.partner ? 'pair' : 'solo';
  updatePairMode();

  fillForm('', {
    'entry-form-peno':     '',
    'entry-form-bib':      e.bibNumber,
    'entry-form-dibber':   e.dibberNumber || '',
    'entry-form-name':     e.name      || '',
    'entry-form-gender':   normaliseGender(e.gender),
    'entry-form-dob':      e.dob       || '',
    'entry-form-club':     e.club      || '',
    'entry-form-fra':      e.fraNumber || '',
    'entry-form-category': e.category  || '',
    'entry-form-course':   e.course    || '',
    'entry-form-predicted': e.predictedTime || '',
  });
  if (e.partner) {
    fillForm('', {
      'entry-form-name2':   e.partner.name      || '',
      'entry-form-gender2': normaliseGender(e.partner.gender),
      'entry-form-dob2':    e.partner.dob       || '',
      'entry-form-club2':   e.partner.club      || '',
      'entry-form-fra2':    e.partner.fraNumber || '',
    });
  }
  document.getElementById('entry-form-bib')?.removeAttribute('tabindex');
  document.getElementById('entry-form-dibber')?.removeAttribute('tabindex');
  document.getElementById('btn-submit-entry').textContent = 'Update';
  document.getElementById('btn-cancel-edit').style.display = '';
  updateStartSlipButton();
  focusFirstEntryField();
  const editRow = document.querySelector(`#entries-tbody tr[data-bib="${bib}"]`);
  editRow?.classList.add('row-editing');
  editRow?.scrollIntoView({ block: 'nearest' });
}

export function resetEntryForm() {
  editingBib = 0;
  insertingAtBib = 0;
  lastSubmittedBib = 0;
  clearRowEditing('entries-tbody');
  clearForm('entry-form-fields');
  const typeEl = document.getElementById('entry-form-type');
  if (typeEl) typeEl.value = 'solo';
  updatePairMode();
  fillForm('', {
    'entry-form-name2': '', 'entry-form-gender2': '',
    'entry-form-dob2':  '', 'entry-form-club2':   '', 'entry-form-fra2': '',
  });
  const bibEl = document.getElementById('entry-form-bib');
  if (bibEl) { bibEl.value = getNextBibNumber(); bibEl.setAttribute('tabindex', '-1'); }
  const dibEl = document.getElementById('entry-form-dibber');
  if (dibEl) dibEl.setAttribute('tabindex', '-1');
  updateDibberField();
  document.getElementById('btn-submit-entry').textContent =
    state.event.isHandicap ? 'Register and Print Start Slip' : 'Register';
  const cancelBtn = document.getElementById('btn-cancel-edit');
  if (cancelBtn) { cancelBtn.style.display = 'none'; cancelBtn.textContent = 'Cancel Edit'; }
  updateStartSlipButton();
  focusFirstEntryField();
}

function focusFirstEntryField() {
  const id = state.event.hasPairs ? 'entry-form-type' : 'entry-form-peno';
  document.getElementById(id)?.focus();
}


// ---- Insert before row ----

function fillFormForInsert(bib) {
  const insertedAtEntry = state.entries.find(e => +e.bibNumber === bib);
  const freeDibber = insertedAtEntry?.dibberNumber || '';
  insertingAtBib = bib;
  clearForm('entry-form-fields');
  const typeEl = document.getElementById('entry-form-type');
  if (typeEl) typeEl.value = 'solo';
  updatePairMode();
  const bibEl = document.getElementById('entry-form-bib');
  if (bibEl) { bibEl.value = bib; bibEl.setAttribute('tabindex', '-1'); }
  const dibEl = document.getElementById('entry-form-dibber');
  if (dibEl) { dibEl.value = freeDibber; dibEl.setAttribute('tabindex', '-1'); }
  document.getElementById('btn-submit-entry').textContent =
    state.event.isHandicap ? 'Insert and Print Start Slip' : 'Insert';
  const cancelBtn = document.getElementById('btn-cancel-edit');
  if (cancelBtn) { cancelBtn.style.display = ''; cancelBtn.textContent = 'Cancel Insert'; }
  focusFirstEntryField();
  document.querySelector(`#entries-tbody tr[data-bib="${bib}"]`)?.classList.add('row-editing');
}

function insertBefore(bib) {
  renderEntries();
  fillFormForInsert(bib);
  showStatus(`Fill in the form for bib ${bib} and submit to confirm.`);
}

// ---- Delete from row ----

async function deleteEntryAndRenumberHandler(bib) {
  const e = getEntry(bib);
  if (!e) return;
  const nameDisplay = getEntryName(e);
  if (!await showConfirmDialog(
    `Delete bib ${bib} (${nameDisplay}) and renumber all subsequent entries?`,
    'Delete & Renumber', true)) return;
  showBusy('Deleting…');
  const result = await deleteEntryAndRenumber(bib);
  showBusy('');
  if (result.error) { showStatus(result.error, true); return; }
  showStatus(`Bib ${bib} deleted; subsequent entries renumbered.`);
  renderEntries();
  renderHome();
  focusFirstEntryField();
}

// ---- Main submit ----

export async function submitEntryForm() {
  // Existing-bib / existing-dibber checks — may redirect to edit mode before anything else
  if (!editingBib && !insertingAtBib) {
    const typedBib = +val('entry-form-bib') || 0;
    if (typedBib > 0 && findEntryByBib(typedBib) >= 0) {
      if (await showConfirmDialog(`Bib ${typedBib} is already registered. Edit that entry?`, 'Edit')) {
        fillFormForEdit(typedBib);
      } else {
        document.getElementById('entry-form-bib').value = getNextBibNumber();
      }
      return;
    }
    const typedFob = +val('entry-form-dibber') || 0;
    const formCourse = val('entry-form-course') || COURSE.SENIORS;
    if (typedFob > 0 && usingBeacons(formCourse)) {
      const beaconEntryIdx = findEntryByDibber(typedFob);
      if (beaconEntryIdx >= 0) {
        const clashBib = state.entries[beaconEntryIdx].bibNumber;
        if (await showConfirmDialog(`Beacon ${typedFob} is already assigned to bib ${clashBib}. Edit that entry?`, 'Edit')) {
          fillFormForEdit(clashBib);
        } else {
          document.getElementById('entry-form-dibber').value = getNextBeaconNumber()?.number ?? '';
        }
        return;
      }
    } else if (typedFob > 0) {
      const dibberEntryIdx = findEntryByDibber(typedFob);
      if (dibberEntryIdx >= 0) {
        const clashBib = state.entries[dibberEntryIdx].bibNumber;
        if (await showConfirmDialog(`Dibber ${typedFob} is already assigned to bib ${clashBib}. Edit that entry?`, 'Edit')) {
          fillFormForEdit(clashBib);
        } else {
          document.getElementById('entry-form-dibber').value = getNextDibberNumber()?.number ?? '';
        }
        return;
      }
    }
  }

  // Skip-bib confirmation (new entries only)
  if (!editingBib && !insertingAtBib) {
    const typedBib = +val('entry-form-bib') || 0;
    const next = getNextBibNumber();
    if (typedBib > next && !await showConfirmDialog(`Bib ${typedBib} skips ${typedBib - next} number(s). Confirm?`, 'Confirm')) {
      document.getElementById('entry-form-bib').value = next;
      return;
    }
  }

  if (isPairMode()) autoFillCategory();

  const formData = {
    name:        val('entry-form-name'),
    gender:      val('entry-form-gender'),
    dob:         val('entry-form-dob'),
    club:        normaliseClub(val('entry-form-club')),
    fraNumber:   val('entry-form-fra'),
    category:    val('entry-form-category'),
    course:      val('entry-form-course'),
    preEntry:    val('entry-form-peno'),
    predictedTime: val('entry-form-predicted'),
    bibOverride:    +val('entry-form-bib')    || 0,
    // One shared value for either pool — js/entries.js disambiguates by the course's own timing
    // method (usingDibbers/usingBeacons), see its own doc on why there's no separate key here.
    dibberOverride: +val('entry-form-dibber') || 0,
    overrideBan,
    partner: isPairMode() ? {
      name:      val('entry-form-name2'),
      gender:    val('entry-form-gender2'),
      dob:       val('entry-form-dob2'),
      club:      normaliseClub(val('entry-form-club2')),
      fraNumber: val('entry-form-fra2'),
    } : null,
  };
  overrideBan = false;
  const isEdit   = editingBib > 0;
  const isInsert = insertingAtBib > 0;
  showBusy(isEdit ? 'Updating…' : isInsert ? 'Inserting…' : 'Registering…');
  const result = isEdit
    ? await updateEntry(editingBib, formData)
    : isInsert
      ? await insertEntryAndRenumber(insertingAtBib, formData)
      : await submitEntry(formData);
  showBusy('');
  if (result.bannedWarning) {
    const name = formData.name || '';
    const ok = await showConfirmDialog(
      `${name} is banned until ${result.bannedWarning}.\n\nThey may enter but will be excluded from results and the Race Organiser must be informed.\n\nContinue?`,
      'Enter anyway',
      true,
    );
    if (!ok) return;
    overrideBan = true;
    return submitEntryForm();
  }
  if (result.error) {
    showStatus(result.error, true);
    focusEntryErrorField(result.error);
  } else {
    const bib = isEdit ? editingBib : result.bibNumber;
    const baseMsg = isEdit ? `Bib ${bib} updated.` : isInsert ? `Bib ${bib} inserted; subsequent entries renumbered.` : `Bib ${bib} registered.`;
    showStatus(result.lostWarning ? `${baseMsg} ${result.lostWarning}` : baseMsg, !!result.lostWarning);
    resetEntryForm();
    lastSubmittedBib = bib;
    // Fully automatic on a fresh Register or Insert — the submit button's own label says so
    // (see resetEntryForm()/fillFormForInsert()), and this fires regardless of how the form was
    // committed (click or Enter — see wireFormFocusTrap below), so the label is never a lie.
    // Not re-fired on an edit/reprint; the "Re-print Start Slip" button stays available for that.
    if (!isEdit && state.event.isHandicap) {
      const newEntry = getEntry(bib);
      if (newEntry) openStartSlipPreview(newEntry);
    }
    renderEntries();
    document.querySelector(`#entries-tbody tr[data-bib="${bib}"]`)?.scrollIntoView({ block: 'nearest' });
    renderHome();
  }
}

// ---- SI Timing export ----

async function runExportSITiming() {
  const { formatCSV } = await import('../csv.js');
  let rows;
  try {
    rows = exportSITimingCSV(getSortedEntries());
  } catch (err) {
    showStatus(err.message, true);
    return;
  }
  const csv = formatCSV(rows, Object.values(SI.timingExport));
  downloadText(csv, `${sanitise(state.event.name)}_registrations.csv`);
  showStatus('SI timing file downloaded.');
}

function focusEntryErrorField(error) {
  let id = 'entry-form-name';
  if      (/partner name/i.test(error))          id = 'entry-form-name2';
  else if (/partner gender/i.test(error))        id = 'entry-form-gender2';
  else if (/partner date|partner.*birth/i.test(error)) id = 'entry-form-dob2';
  else if (/partner/i.test(error))               id = 'entry-form-name2';
  else if (/gender/i.test(error))                id = 'entry-form-gender';
  else if (/birth|dob/i.test(error))             id = 'entry-form-dob';
  else if (/predicted time/i.test(error))        id = 'entry-form-predicted';
  else if (/\bbib\b/i.test(error))               id = 'entry-form-bib';
  else if (/dibber|beacon/i.test(error))         id = 'entry-form-dibber';
  document.getElementById(id)?.focus();
}

// ---- Wire ----

export function wireEntries() {
  on('btn-submit-entry', 'click', submitEntryForm);

  on('btn-cancel-edit', 'click', () => {
    resetEntryForm();
  });

  on('btn-reset-entry', 'click', () => {
    resetEntryForm();
  });

  on('btn-print-start-slip', 'click', async () => {
    if (editingBib) {
      // "Update and Re-print Start Slip" — save via the same path as the plain Update button,
      // then print the freshly saved entry so an in-progress edit (e.g. a just-typed predicted
      // time) is never printed stale. A validation error leaves editingBib unchanged — skip
      // printing in that case.
      const bib = editingBib;
      await submitEntryForm();
      if (editingBib === bib) return;
      const entry = getEntry(bib);
      if (entry) openStartSlipPreview(entry);
      return;
    }
    const bib = +document.getElementById('btn-print-start-slip')?.dataset.bib || 0;
    const entry = bib ? getEntry(bib) : null;
    if (!entry) return;
    openStartSlipPreview(entry);
  });

  // SI Timing export
  on('btn-export-entries-si', 'click', runExportSITiming);

  on('btn-clear-all-entries', 'click', async () => {
    const n = getSortedEntries().length;
    if (!n) return;
    if (!await showConfirmDialog(`Clear all ${n} entries? This cannot be undone.`, 'Clear All', true)) return;
    if (!await showConfirmDialog(`Delete all ${n} entries permanently?`, 'Yes, delete all', true, true)) return;
    await clearAllEntries();
    resetEntryForm();
    renderEntries();
    renderHome();
    showStatus('All entries cleared.');
  });

  // Pre-entry number field: redirect to name on first letter, else lookup pre-entry
  const penoEl = document.getElementById('entry-form-peno');
  if (penoEl) {
    penoEl.addEventListener('keydown', e => {
      // If nothing typed yet and a letter key is pressed, jump to name field with that char
      if (penoEl.value === '' && e.key.length === 1 && /[a-zA-Z]/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        const nameField = document.getElementById('entry-form-name');
        if (nameField) {
          nameField.value = e.key;
          nameField.focus();
          nameField.dispatchEvent(new Event('input'));
        }
      }
    });
    penoEl.addEventListener('input', () => {
      const num = penoEl.value.trim();
      const pe = (num && /^\d+$/.test(num))
        ? state.preEntries.find(p => String(p.participantNumber).trim() === num)
        : null;
      if (!pe) {
        fillForm('', {
          'entry-form-name': '', 'entry-form-gender': '',
          'entry-form-dob':  '', 'entry-form-club':   '', 'entry-form-fra': '',
        });
        return;
      }
      const name = cleanName(`${pe.firstName || ''} ${pe.lastName || ''}`.trim());
      const gender = normaliseGender(pe.gender);
      fillForm('', {
        'entry-form-name':     name,
        'entry-form-gender':   gender,
        'entry-form-dob':      pe.dob        || '',
        'entry-form-club':     pe.club       || '',
        'entry-form-fra':      pe.fraNumber  || '',
      });
      autoFillCategory();
    });
  }

  // Name field: live typeahead against people database; ↓ opens disambiguation list for duplicate names
  const entryFields = { 'entry-form-gender': '', 'entry-form-dob': '', 'entry-form-club': '', 'entry-form-fra': '' };
  const fillEntryFromPerson = p => {
    fillForm('', {
      'entry-form-gender': normaliseGender(p.gender),
      'entry-form-dob':    p.dob       || '',
      'entry-form-club':   p.club      || '',
      'entry-form-fra':    p.fraNumber || '',
    });
    autoFillCategory();
  };
  wireNameTypeahead(document.getElementById('entry-form-name'), {
    onSelect:  fillEntryFromPerson,
    onClear:   () => fillForm('', entryFields),
  });

  const partnerFields = { 'entry-form-gender2': '', 'entry-form-dob2': '', 'entry-form-club2': '', 'entry-form-fra2': '' };
  wireNameTypeahead(document.getElementById('entry-form-name2'), {
    onSelect: p => {
      fillForm('', {
        'entry-form-gender2': normaliseGender(p.gender),
        'entry-form-dob2':    p.dob       || '',
        'entry-form-club2':   p.club      || '',
        'entry-form-fra2':    p.fraNumber || '',
      });
      autoFillCategory();
    },
    onClear: () => fillForm('', partnerFields),
  });
  wireClubTypeahead(document.getElementById('entry-form-club'));
  wireClubTypeahead(document.getElementById('entry-form-club2'));

  // Auto-capitalise name and club fields as the user types
  for (const id of ['entry-form-name', 'entry-form-club', 'entry-form-name2', 'entry-form-club2']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.addEventListener('input', () => {
      const s = el.selectionStart, e = el.selectionEnd;
      el.value = capitalise(el.value);
      el.setSelectionRange(s, e);
    });
  }

  // Club field: autofill when typed text becomes unambiguous
  const clubEl = document.getElementById('entry-form-club');
  if (clubEl) {
    let clubDeleting = false;
    clubEl.addEventListener('keydown', e => { clubDeleting = (e.key === 'Backspace' || e.key === 'Delete'); });
    clubEl.addEventListener('input', () => {
      const raw   = clubEl.value;
      const typed = raw.trim();
      if (!typed) { clubDeleting = false; return; }
      const low = typed.toLowerCase();
      const clubs = [...new Set(state.people.map(p => p.club).filter(Boolean))];
      const matches = clubs.filter(c => c.toLowerCase().startsWith(low));
      if (matches.length === 1 && !clubDeleting && !raw.endsWith(' ') && typed.length < matches[0].length) {
        const s = clubEl.selectionStart;
        clubEl.value = matches[0];
        clubEl.setSelectionRange(s, matches[0].length);
      }
      clubDeleting = false;
    });
  }

  // Category auto-fill in entry form
  on('entry-form-dob',    'change', autoFillCategory);
  on('entry-form-gender', 'change', autoFillCategory);
  on('entry-form-course', 'change', updateDibberField);
  on('entry-form-dob2',    'change', autoFillCategory);
  on('entry-form-gender2', 'change', autoFillCategory);
  on('entry-form-type',    'change', () => { updatePairMode(); autoFillCategory(); });

  document.getElementById('entry-form-type')?.addEventListener('keydown', e => {
    const key = e.key;
    const typeEl = document.getElementById('entry-form-type');
    if (key === '-') {
      e.preventDefault();
      typeEl.value = 'solo';
      typeEl.dispatchEvent(new Event('change'));
    } else if (key === '=') {
      e.preventDefault();
      typeEl.value = 'pair';
      typeEl.dispatchEvent(new Event('change'));
    } else if (/^\d$/.test(key)) {
      e.preventDefault();
      const target = document.getElementById('entry-form-peno');
      if (target) { target.focus(); target.value = key; target.dispatchEvent(new Event('input')); }
    } else if (/^[a-zA-Z]$/.test(key) && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const target = document.getElementById('entry-form-name');
      if (target) { target.focus(); target.value = key; target.dispatchEvent(new Event('input')); }
    }
  });

  // Entry form keyboard handling: Enter=submit, Esc=home if clean, Tab=wrap focus
  wireFormFocusTrap('entry-form-fields', submitEntryForm);

  document.getElementById('entries-tbody')?.addEventListener('click', async e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const bib = +btn.closest('[data-bib]')?.dataset.bib;
    switch (btn.dataset.action) {
      case 'edit':
        fillFormForEdit(bib);
        break;
      case 'ins':
        insertBefore(bib);
        break;
      case 'del':
        deleteEntryAndRenumberHandler(bib);
        break;
    }
  });
}