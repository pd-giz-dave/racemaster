'use strict';

import { state, savePeople } from '../state.js';
import { createPerson } from '../schema.js';
import { CSV } from '../csv-schema.js';
import { on, showStatus, showConfirmDialog, showChoiceDialog, showInputDialog, setHTML, downloadText, pickFile, sanitise, wireClubTypeahead, populateGenderDropdown, renderTable, tableColumns } from '../ui.js';
import { TABLES } from '../strings.js';
import { formatCSV, parseCSV } from '../csv.js';
import { toISODate, fromISODate, normaliseClub, normaliseGender, findSimilarPairs, escHtml } from '../utils.js';
import { isBanned } from '../entries.js';
import { laterDate, normalisePeopleRows } from '../data.js';
import { getSession, apiListDatasets, apiReadDataset } from '../storage.js';

// People tab — the master roster of everyone who's appeared at a race (entrants, helpers, parents
// etc.), tracking banned status and lastSeen/lastHelped/seenTotal/helpedTotal tallies that live
// only here, not on any one role record. personEditCells()/readPersonCells() are reused by
// clubs.js's own inline editor, and pre-entries.js calls renderPeople() directly after merging new
// SI entries in — this file's row markup/IDs are relied on from outside too.

const PEOPLE_COLS = tableColumns(TABLES.people, {
  select:       () => '<input type="checkbox" class="person-select">',
  name:         ({ p }) => escHtml(p.name || '') + (isBanned(p) ? ' (banned)' : ''),
  gender:       ({ p }) => p.gender || '',
  dob:          ({ p }) => p.dob || '',
  club:         ({ p }) => escHtml(p.club || ''),
  fra:          ({ p }) => p.fraNumber || '',
  last_seen:    ({ p }) => p.lastSeen || '',
  seen:         ({ p }) => p.seenTotal || '',
  last_helped:  ({ p }) => p.lastHelped || '',
  helped:        ({ p }) => p.helpedTotal || '',
  last_seen_any: ({ p }) => laterDate(p.lastSeen, p.lastHelped) || '',
  banned_until:  ({ p }) => p.banned || '',
  actions:      () => `<button class="btn-sm btn-edit" data-action="edit">Edit</button>`,
});

let peopleFilter    = '';
let showBannedOnly  = false;
let showAll         = false;
let sortCol         = null;
let sortDir         = 1;   // 1 = asc, -1 = desc

const SORT_KEYS = {
  name:         r => (r.p.name        || '').toLowerCase(),
  gender:       r => (r.p.gender      || '').toLowerCase(),
  dob:          r => toISODate(r.p.dob        || '') || '9999-99-99',
  club:         r => (r.p.club        || '').toLowerCase(),
  fra:          r => (r.p.fraNumber   || '').toLowerCase(),
  last_seen:    r => toISODate(r.p.lastSeen   || '') || '',
  seen:         r => +(r.p.seenTotal  || 0),
  last_helped:   r => toISODate(r.p.lastHelped || '') || '',
  helped:        r => +(r.p.helpedTotal || 0),
  last_seen_any: r => toISODate(laterDate(r.p.lastSeen, r.p.lastHelped) || '') || '',
  banned_until:  r => toISODate(r.p.banned     || '') || '',
};

export function renderPeople() {
  const tbody = document.getElementById('people-tbody');
  if (!tbody) return;
  const filterEl = document.getElementById('people-filter');
  if (filterEl) filterEl.value = peopleFilter;
  const bannedEl = document.getElementById('people-show-banned');
  if (bannedEl) bannedEl.checked = showBannedOnly;
  const showAllBtn = document.getElementById('btn-show-all-people');
  if (showAllBtn) showAllBtn.classList.toggle('btn-active', showAll);
  const total = state.people.length;
  const low = peopleFilter.trim().toLowerCase();
  if (!low && !showBannedOnly && !showAll) {
    tbody.innerHTML = '';
    setHTML('people-count', `${total} people`);
    return;
  }
  let visible = state.people.map((p, i) => ({ p, i })).filter(({ p }) => {
    if (showBannedOnly && !isBanned(p)) return false;
    if (!low) return true;
    return (p.name || '').toLowerCase().includes(low) ||
           (p.club || '').toLowerCase().includes(low);
  });
  if (sortCol && SORT_KEYS[sortCol]) {
    const key = SORT_KEYS[sortCol];
    visible.sort((a, b) => { const av = key(a), bv = key(b); return av < bv ? -sortDir : av > bv ? sortDir : 0; });
  }
  renderTable('people-tbody', PEOPLE_COLS, visible, {
    rowAttrs: ({ p, i }) => ({
      id: `person-row-${i}`,
      'data-idx': i,
      class: isBanned(p) ? 'row-banned' : '',
    }),
  });
  setHTML('people-count', `${visible.length} of ${total} people`);
  wirePeopleSort();
}

// `full` adds placeholder cells for the two columns only the People tab's own table has
// (select, last_seen_any) — clubs.js's member table lacks both, so its own CLUB_MEMBER_COLS
// is one cell shorter and must NOT get them, or its columns would shift out of alignment.
// The gender <select> is left empty here — populateGenderDropdown(`${prefix}-gender`, ...)
// (ui.js, the same Male/Female option list Entries/Helpers use) must be called once this
// markup is actually in the DOM, same as wireClubTypeahead() for the club field below.
export function personEditCells(prefix, p, full = false) {
  return `
    ${full ? '<td></td>' : ''}
    <td><input id="${prefix}-name"        type="text"   value="${escHtml(p.name || '')}"           style="width:130px"></td>
    <td><select id="${prefix}-gender"           style="width:88px"></select></td>
    <td><input id="${prefix}-dob"         type="date"   value="${toISODate(p.dob || '')}"></td>
    <td><input id="${prefix}-club"        type="text"   value="${escHtml(p.club || '')}"           style="width:110px" autocomplete="off"></td>
    <td><input id="${prefix}-fra"         type="text"   value="${escHtml(p.fraNumber || '')}"      style="width:70px"></td>
    <td><input id="${prefix}-lastseen"    type="date"   value="${toISODate(p.lastSeen || '')}"></td>
    <td><input id="${prefix}-count"       type="number" value="${p.seenTotal || 0}"                style="width:50px" min="0"></td>
    <td><input id="${prefix}-lasthelped"  type="date"   value="${toISODate(p.lastHelped || '')}"></td>
    <td><input id="${prefix}-helpedcount" type="number" value="${p.helpedTotal || 0}"              style="width:50px" min="0"></td>
    ${full ? `<td>${laterDate(p.lastSeen, p.lastHelped) || ''}</td>` : ''}
    <td><input id="${prefix}-banned"      type="date"   value="${toISODate(p.banned || '')}"></td>`;
}

export function readPersonCells(prefix, p) {
  p.name        = document.getElementById(`${prefix}-name`)?.value.trim()                     || p.name;
  p.gender      = document.getElementById(`${prefix}-gender`)?.value                          || p.gender;
  p.dob         = fromISODate(document.getElementById(`${prefix}-dob`)?.value)                || p.dob;
  p.club        = normaliseClub(document.getElementById(`${prefix}-club`)?.value);
  p.fraNumber   = document.getElementById(`${prefix}-fra`)?.value.trim()                      || '';
  p.lastSeen    = fromISODate(document.getElementById(`${prefix}-lastseen`)?.value)           || '';
  p.seenTotal   = parseInt(document.getElementById(`${prefix}-count`)?.value, 10)             || 0;
  p.lastHelped  = fromISODate(document.getElementById(`${prefix}-lasthelped`)?.value)         || '';
  p.helpedTotal = parseInt(document.getElementById(`${prefix}-helpedcount`)?.value, 10)       || 0;
  p.banned      = fromISODate(document.getElementById(`${prefix}-banned`)?.value)             || '';
}

export function editPersonRow(idx) {
  const p = state.people[idx];
  if (!p) return;
  const row = document.getElementById(`person-row-${idx}`);
  if (!row) return;
  const prefix = `per-${idx}`;
  row.innerHTML = `${personEditCells(prefix, p, true)}
    <td>
      <button class="btn-sm btn-save">Save</button>
      <button class="btn-sm btn-secondary">Cancel</button>
    </td>`;
  wireClubTypeahead(document.getElementById(`${prefix}-club`));
  populateGenderDropdown(`${prefix}-gender`, normaliseGender(p.gender));
  row.querySelector('.btn-save').addEventListener('click', () => savePersonRow(idx));
  row.querySelector('.btn-secondary').addEventListener('click', () => renderPeople());
  document.getElementById(`${prefix}-name`)?.focus();
}

export async function savePersonRow(idx) {
  const p = state.people[idx];
  if (!p) return;
  readPersonCells(`per-${idx}`, p);
  await savePeople();
  showStatus(`${p.name} updated.`);
  renderPeople();
}


export async function deletePersonRow(idx) {
  const p = state.people[idx];
  if (!p || !await showConfirmDialog(`Delete ${p.name}?`, 'Delete', true)) return;
  state.people.splice(idx, 1);
  await savePeople();
  showStatus(`${p.name} deleted.`);
  renderPeople();
}

// ---- Duplicate finder ----

let dupesExactOnly = false;

function findDuplicatePairs() {
  return findSimilarPairs(state.people, p => p.name, { exactOnly: dupesExactOnly });
}

function renderDupes(pairs) {
  const panel = document.getElementById('people-dupes-panel');
  if (!panel) return;
  setHTML('people-dupes-count', `${pairs.length} pair${pairs.length !== 1 ? 's' : ''} found`);
  const tbody = document.getElementById('people-dupes-tbody');
  if (!pairs.length) {
    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;color:var(--muted)">No potential duplicates found.</td></tr>';
    return;
  }
  tbody.innerHTML = pairs.map(({ a, b, exact }) => {
    const pa = state.people[a], pb = state.people[b];
    if (!pa || !pb) return '';
    return `<tr>
      <td class="dupe-a">${escHtml(pa.name)}</td><td class="dupe-a">${pa.dob || ''}</td><td class="dupe-a">${escHtml(pa.club || '')}</td><td class="dupe-a">${pa.lastSeen || ''}</td>
      <td style="text-align:center;color:var(--muted);font-size:1.1em">${exact ? '=' : '≈'}</td>
      <td class="dupe-b">${escHtml(pb.name)}</td><td class="dupe-b">${pb.dob || ''}</td><td class="dupe-b">${escHtml(pb.club || '')}</td><td class="dupe-b">${pb.lastSeen || ''}</td>
      <td style="white-space:nowrap">
        <button class="btn-dupe-a" data-keep="${a}" data-drop="${b}">Keep A</button>
        <button class="btn-dupe-b" data-keep="${b}" data-drop="${a}">Keep B</button>
      </td>
    </tr>`;
  }).join('');
}

async function mergePersonPair(keepIdx, dropIdx) {
  const keep = state.people[keepIdx];
  const drop = state.people[dropIdx];
  if (!keep || !drop) return;
  if (!await showConfirmDialog(
    `Merge "${drop.name}" (${drop.dob || 'no dob'}) into "${keep.name}" (${keep.dob || 'no dob'})?`,
    'Merge', true
  )) return;

  keep.gender      = keep.gender      || drop.gender;
  keep.club        = keep.club        || drop.club;
  keep.fraNumber   = keep.fraNumber   || drop.fraNumber;
  keep.lastSeen    = laterDate(keep.lastSeen,   drop.lastSeen);
  keep.seenTotal   = (keep.seenTotal  || 0) + (drop.seenTotal  || 0);
  keep.lastHelped  = laterDate(keep.lastHelped, drop.lastHelped);
  keep.helpedTotal = (keep.helpedTotal || 0) + (drop.helpedTotal || 0);
  keep.banned      = keep.banned || drop.banned;

  state.people.splice(dropIdx, 1);
  await savePeople();
  showStatus(`Merged "${drop.name}" into "${keep.name}".`);

  const pairs = findDuplicatePairs();
  if (pairs.length) {
    renderDupes(pairs);
  } else {
    document.getElementById('people-dupes-panel').hidden = true;
    document.getElementById('people-main-table').hidden = false;
  }
  renderPeople();
}

// ---- Import / Export / Merge ----

function exportPeople() {
  const csv = formatCSV(state.people, CSV.people.fields);
  downloadText(csv, `${sanitise(state.event?.name || 'people')}_people.csv`);
}

async function applyPeopleMerge(rows) {
  let added = 0, updated = 0;
  const originalPeople = state.people.slice();
  for (const row of rows) {
    const name = (row.name || '').trim();
    if (!name) continue;
    const existing = originalPeople.find(p =>
      p.name.toLowerCase() === name.toLowerCase() && (p.dob || '') === (row.dob || ''));
    if (existing) {
      const merged = {
        gender:      row.gender      || existing.gender,
        dob:         row.dob         || existing.dob,
        club:        row.club        || existing.club,
        fraNumber:   row.fraNumber   || existing.fraNumber,
        lastSeen:    row.lastSeen    || existing.lastSeen,
        seenTotal:   Math.max(+row.seenTotal  || 0, existing.seenTotal  || 0),
        lastHelped:  row.lastHelped  || existing.lastHelped,
        helpedTotal: Math.max(+row.helpedTotal || 0, existing.helpedTotal || 0),
        banned:      row.banned      || existing.banned,
      };
      const changed = Object.keys(merged).some(k => {
        const a = existing[k], b = merged[k];
        return typeof b === 'number' ? a !== b : (a || '').toLowerCase() !== (b || '').toLowerCase();
      });
      Object.assign(existing, merged);
      if (changed) updated++;
    } else {
      state.people.push(createPerson({
        name,
        gender:      row.gender     || '',
        dob:         row.dob        || '',
        club:        row.club       || '',
        fraNumber:   row.fraNumber  || '',
        lastSeen:    row.lastSeen   || '',
        seenTotal:   +row.seenTotal  || 0,
        lastHelped:  row.lastHelped  || '',
        helpedTotal: +row.helpedTotal || 0,
        banned:      row.banned      || '',
      }));
      added++;
    }
  }
  await savePeople();
  renderPeople();
  return { added, updated };
}

async function importPeople() {
  const text = await pickFile('.csv');
  if (!text) return;
  const rows = normalisePeopleRows(parseCSV(text));
  if (!rows) { showStatus('People CSV missing required columns: name, gender, dob (or Date of Birth)', true); return; }
  const { added, updated } = await applyPeopleMerge(rows);
  showStatus(`People import: ${added} added, ${updated} updated.`);
}

function setMergeStatus(msg, isError = false) {
  const el = document.getElementById('people-merge-status');
  if (!el) return;
  el.textContent = msg;
  el.style.color = isError ? 'var(--danger)' : 'var(--success,#1a6e3c)';
}

async function mergeFromFile() {
  const text = await pickFile('.json');
  if (!text) return;
  let data;
  try { data = JSON.parse(text); } catch { setMergeStatus('Not valid JSON.', true); return; }
  if (!Array.isArray(data?.people)) { setMergeStatus('JSON file has no people array.', true); return; }
  setMergeStatus('Merging…');
  const { added, updated } = await applyPeopleMerge(data.people);
  setMergeStatus(`Done: ${added} added, ${updated} updated.`);
}

async function mergeFromDataset(path) {
  const session = getSession();
  if (!session) { setMergeStatus('Not signed in.', true); return; }
  setMergeStatus('Fetching…');
  try {
    const [owner, fullName] = path.split('/');
    const data = await apiReadDataset(session.token, owner, fullName);
    if (!Array.isArray(data?.people)) { setMergeStatus('No people in that dataset.', true); return; }
    const { added, updated } = await applyPeopleMerge(data.people);
    setMergeStatus(`Done: ${added} added, ${updated} updated.`);
  } catch (e) {
    setMergeStatus('Error: ' + e.message, true);
  }
}

function openMergePanel() {
  const panel = document.getElementById('people-merge-panel');
  if (!panel) return;
  panel.hidden = false;
  setMergeStatus('');

  const session = getSession();
  const dsRow = document.getElementById('people-merge-ds-row');
  if (!dsRow) return;

  if (!session) {
    dsRow.hidden = true;
    return;
  }

  dsRow.hidden = false;
  const sel = document.getElementById('people-merge-ds-select');
  sel.innerHTML = '<option value="">Loading…</option>';
  sel.disabled = true;

  apiListDatasets(session.token).then(datasets => {
    const current = session.dataset;
    const opts = datasets
      .filter(d => `${d.owner}/${d.fullName}` !== current)
      .map(d => `<option value="${escHtml(d.owner)}/${escHtml(d.fullName)}">${escHtml(d.name)} (${escHtml(d.owner)})</option>`);
    sel.innerHTML = '<option value="">— select dataset —</option>' + opts.join('');
    sel.disabled = false;
  }).catch(() => {
    sel.innerHTML = '<option value="">Could not load datasets</option>';
    sel.disabled = true;
  });
}

async function removeOldPeople() {
  const iso = await showInputDialog(
    'Remove people not seen since (inclusive cutoff):',
    { type: 'date' }
  );
  if (!iso) return;
  const cutoff = iso;  // YYYY-MM-DD for direct comparison with toISODate output
  const toRemove = state.people.filter(p => {
    const last = toISODate(laterDate(p.lastSeen, p.lastHelped) || '');
    return !last || last < cutoff;
  });
  if (!toRemove.length) { showStatus('No people to remove before that date.'); return; }
  if (!await showConfirmDialog(
    `Remove ${toRemove.length} people last seen before ${iso}? This cannot be undone.`,
    'Remove', true
  )) return;
  const removeSet = new Set(toRemove);
  state.people = state.people.filter(p => !removeSet.has(p));
  await savePeople();
  showStatus(`Removed ${toRemove.length} people.`);
  renderPeople();
}

async function removeSelectedPeople() {
  const checked = [...document.querySelectorAll('#people-tbody input.person-select:checked')];
  if (!checked.length) { showStatus('No people selected.', true); return; }
  const indices = new Set(checked.map(cb => +cb.closest('[data-idx]')?.dataset.idx));
  if (!await showConfirmDialog(
    `Delete ${indices.size} selected ${indices.size === 1 ? 'person' : 'people'}? This cannot be undone.`,
    'Delete', true
  )) return;
  state.people = state.people.filter((_, i) => !indices.has(i));
  await savePeople();
  showStatus(`Deleted ${indices.size} ${indices.size === 1 ? 'person' : 'people'}.`);
  renderPeople();
}

async function clearPeople() {
  if (!await showConfirmDialog(`Clear all ${state.people.length} people?`, 'Clear All', true)) return;
  state.people.length = 0;
  await savePeople();
  showStatus('People list cleared.');
  renderPeople();
}

function wirePeopleSort() {
  const ths = [...document.querySelectorAll('#people-main-table thead th')];
  PEOPLE_COLS.forEach((col, idx) => {
    const th = ths[idx];
    if (!th || !SORT_KEYS[col.id]) return;
    th.classList.add('p-sortable');
    th.dataset.sortDir = col.id === sortCol ? (sortDir === 1 ? 'asc' : 'desc') : '';
    th.addEventListener('click', () => {
      sortDir = sortCol === col.id ? -sortDir : 1;
      sortCol = col.id;
      renderPeople();
    });
  });
}

export function wirePeople() {
  on('btn-export-people',      'click', exportPeople);
  on('btn-import-people',      'click', importPeople);
  on('btn-remove-old-people',      'click', removeOldPeople);
  on('btn-remove-selected-people', 'click', removeSelectedPeople);
  on('btn-clear-people',           'click', clearPeople);

  on('btn-show-all-people', 'click', () => {
    showAll = !showAll;
    if (showAll) { peopleFilter = ''; showBannedOnly = false; }
    renderPeople();
  });

  on('btn-find-dupes', 'click', async () => {
    const mode = await showChoiceDialog(
      'Fuzzy also catches near-misses — names a letter or two off, like a typo. ' +
      'Exact only flags names that are identical once case and punctuation (apostrophes, ' +
      'hyphens, etc.) are ignored, nothing more.',
      [{ label: 'Fuzzy', value: 'fuzzy' }, { label: 'Exact', value: 'exact' }]
    );
    if (!mode) return;
    dupesExactOnly = mode === 'exact';
    const panel = document.getElementById('people-dupes-panel');
    if (!panel) return;
    panel.hidden = false;
    document.getElementById('people-main-table').hidden = true;
    renderDupes(findDuplicatePairs());
  });
  on('btn-close-dupes', 'click', () => {
    document.getElementById('people-dupes-panel').hidden = true;
    document.getElementById('people-main-table').hidden = false;
  });
  document.getElementById('people-dupes-tbody')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-keep]');
    if (!btn) return;
    mergePersonPair(+btn.dataset.keep, +btn.dataset.drop);
  });

  on('btn-merge-people',    'click', openMergePanel);
  on('btn-cancel-merge',    'click', () => { document.getElementById('people-merge-panel').hidden = true; });
  on('btn-merge-from-file', 'click', mergeFromFile);
  on('btn-do-merge-ds', 'click', () => {
    const path = document.getElementById('people-merge-ds-select')?.value;
    if (!path) { setMergeStatus('Select a dataset first.', true); return; }
    mergeFromDataset(path);
  });

  document.getElementById('people-filter')?.addEventListener('input', e => {
    peopleFilter = e.target.value;
    showAll = false;
    renderPeople();
  });

  document.getElementById('people-show-banned')?.addEventListener('change', e => {
    showBannedOnly = e.target.checked;
    renderPeople();
  });

  document.getElementById('people-tbody')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const idx = +btn.closest('[data-idx]')?.dataset.idx;
    if (btn.dataset.action === 'edit') editPersonRow(idx);
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'f' && e.ctrlKey && !document.getElementById('view-people')?.hidden) {
      e.preventDefault();
      document.getElementById('people-filter')?.focus();
    }
  });

  document.getElementById('view-people')?.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const view = document.getElementById('view-people');
    const focusable = [...view.querySelectorAll(
      'input:not([disabled]), button:not([disabled])'
    )].filter(el => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  });
}