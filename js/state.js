'use strict';

import { readTable, writeTable } from './storage.js';
import { FRA_CATEGORIES, WFRA_CATEGORIES } from './categories.js';
import { BUILTIN_ROLES } from './roles.js';
import { createCategory, createEvent } from './schema.js';

// ============================================================
// Single in-memory object holding all event data. Callers mutate state.* arrays/fields directly
// (there are no setters) and then call the matching save*() below to persist; state.dirty tracks
// which FILE keys still need pushing — see storage.js's debounced sync. Shapes come from
// schema.js's factory functions; loadAll() below populates everything at startup via
// storage.js's readTable().
// ============================================================

export const state = {
  event: createEvent(),
  people:           [],  // {name, gender, dob, club, fraNumber, lastSeen, seenTotal, lastHelped, helpedTotal, banned}
  // clubs derived from people — not persisted
  dibbers:          [],  // {shortCode, longCode, owner, lost, notes}
  beacons:          [],  // {number, owner, dateAcquired, totalHours, batteryLevel, lastUsed, lost,
                          // notes, status, asAt} — status/asAt cross race boundaries, see
                          // schema.js's createBeacon() doc and js/mobile-beacons.js
  categories:       [],  // {minAge, maleCat, femaleCat, ref, maxDist} — active set (derived from event setting)
  customCategories: [],  // user-defined custom categories (edited on the Custom tab)
  roles:            [],  // {role, description}
  preEntries:       [],  // {participantNumber, firstName, lastName, gender, dob, club, fraNumber, category, email, ...}
  entries:          [],  // {bibNumber, dibberNumber, fraNumber, name, club, gender, dob, category, course, preEntry}
  helpers:          [],  // {number, name, club, gender, dob, category, role}
  finishers:        [],  // {action, number, time} — manual stopwatch entry only, see js/finishers.js
  siResults:        [],  // dynamic - whatever comes from SI results CSV
  mobileCheckpoints: [], // {bibNumber, cpTimes: {'<n>': 'HH:MM:SS'}} — dynamic, see mobile-checkpoints.js
  mobileProgress:   [],  // {action, number, time} — Start/Finish/DNF/Clock/etc from Mobile Files'
                          // Update Progress, kept genuinely separate from finishers (manual entry
                          // only) so a mobile pull can never overwrite/clobber it — see js/mobile-progress.js
  beaconReports:    [],  // {raceLabel, processedAt, returned, missing, appliedCloseAt, closeCounts}
                          // — one entry per race, replaced wholesale each time Update Progress
                          // extracts Close-mode beacon data from the selected device files, see
                          // js/mobile-beacons.js
  mobileBeaconOps:  [],  // {beaconNumber, closedAt?, batteryPercent?, countedAt?} — the Close/
                          // Count-mode equivalent of mobileCheckpoints above, from racemaster-
                          // mobile's newer beacon-housekeeping recording modes, rebuilt wholesale
                          // by Update Progress alongside mobileProgress/mobileCheckpoints, see
                          // js/mobile-files-progress.js

  progressAdjust:   [],  // {bibNumber, kind, at, cp?, visit?, ref?} — the operator's own manual corrections to
                          // Mobile Files' Progress tab (a manual beacon count, a manual close/unclose of a
                          // runner's splits, a granted checkpoint visit, a splits slip already printed).
                          // Unlike the three derived tables above this is NEVER rebuilt by Update Progress,
                          // so it survives every run; only Clear previous event wipes it. See
                          // js/progress-adjust.js

  // Runtime-only (not persisted)
  finishNumbersMap: {},  // 'S101' -> ['5','7'] (course-prefix + bib -> array of finisher indices)
  dirty: new Set(),      // set of FILE keys that need saving
};

// ---- Load all data from CSV files ----

// Announced on window once every table is in, so the app can drop the session state that belongs to the
// dataset just replaced (see js/app.js). Not a dependency of state.js: nothing here knows who listens.
export const DATASET_LOADED_EVENT = 'rm:dataset-loaded';

export async function loadAll() {
  await Promise.all([
    loadEvent(),
    loadList('people'),
    loadList('dibbers'),
    loadList('beacons'),
    loadList('categories'),
    loadList('customCategories'),
    loadList('preEntries'),
    loadList('entries'),
    loadList('helpers'),
    loadList('finishers'),
    loadList('siResults'),
    loadList('mobileCheckpoints'),
    loadList('mobileProgress'),
    loadList('beaconReports'),
    loadList('mobileBeaconOps'),
    loadList('progressAdjust'),
    loadPreset('roles', BUILTIN_ROLES, r => ({ ...r })),
  ]);
  if (state.categories.length === 0) {
    const setting = (state.event.categories || 'FRA').toUpperCase();
    if (setting === 'WFRA') applyWFRACategories();
    else if (setting === 'CUSTOM') applyCustomCategories();
    else applyFRACategories();
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(DATASET_LOADED_EVENT));
  }
}

// The event is reset to a blank one first, then the dataset's own settings laid over it, so a field the
// dataset doesn't have (an older dataset with no logos or boiler-plate text, say, or one with no event
// row at all) comes back as its default instead of keeping the previous dataset's value. The reset is
// in place, so any module holding a reference to state.event keeps seeing the live object.
async function loadEvent() {
  const rows = await readTable('event');
  for (const k of Object.keys(state.event)) delete state.event[k];
  Object.assign(state.event, createEvent());
  if (rows.length > 0) {
    Object.assign(state.event, rows[0]);
    state.event.hasPairs          = !!rows[0].hasPairs;
    state.event.distance          = +state.event.distance || 0;
    state.event.firstBibNumber    = +state.event.firstBibNumber || 1;
    state.event.entryLimit        = +state.event.entryLimit || 200;
    state.event.juniorEntryLimit  = +state.event.juniorEntryLimit || 0;
    state.event.prizeDepthOverall            = +state.event.prizeDepthOverall            || 3;
    state.event.prizeDepthPerCategory        = +state.event.prizeDepthPerCategory        || 3;
    state.event.juniorPrizeDepthPerCategory  = +state.event.juniorPrizeDepthPerCategory  || 3;
  }
}

const categoryMapper = ([minAge, maleCat, femaleCat, ref, maxDist]) =>
  createCategory({ minAge, maleCat, femaleCat, ref, maxDist });

async function loadPreset(key, defaults, mapFn = categoryMapper) {
  const rows = await readTable(key);
  state[key] = (rows && rows.length > 0) ? rows : defaults.map(mapFn);
}

async function loadList(key) {
  const rows = await readTable(key);
  state[key] = Array.isArray(rows) ? rows : [];
}

// ---- Save individual tables ----

export async function saveEvent()            { await writeTable('event',           [state.event]); }
export async function savePeople()           { await writeTable('people',          state.people); }
export async function saveDibbers()          { await writeTable('dibbers',         state.dibbers); }
export async function saveBeacons()          { await writeTable('beacons',         state.beacons); }
export async function saveCategories()       { await writeTable('categories',      state.categories); }
export async function saveCustomCategories() { await writeTable('customCategories', state.customCategories); }
export async function saveRoles()            { await writeTable('roles',           state.roles); }
export async function savePreEntries()       { await writeTable('preEntries',      state.preEntries); }
export async function saveEntries()          { await writeTable('entries',         state.entries); }
export async function saveHelpers()          { await writeTable('helpers',         state.helpers); }
export async function saveFinishers()        { await writeTable('finishers',       state.finishers); }
export async function saveSIResults()        { await writeTable('siResults',       state.siResults); }
export async function saveMobileCheckpoints() { await writeTable('mobileCheckpoints', state.mobileCheckpoints); }
export async function saveMobileProgress()    { await writeTable('mobileProgress',    state.mobileProgress); }
export async function saveBeaconReports()     { await writeTable('beaconReports',     state.beaconReports); }
export async function saveMobileBeaconOps()   { await writeTable('mobileBeaconOps',   state.mobileBeaconOps); }
export async function saveProgressAdjust()    { await writeTable('progressAdjust',    state.progressAdjust); }

export function applyFRACategories() {
  _applyPreset(FRA_CATEGORIES);
}

export function applyWFRACategories() {
  _applyPreset(WFRA_CATEGORIES);
}

export function applyCustomCategories() {
  state.categories = state.customCategories.map(r => ({ ...r }));
}

function _applyPreset(preset) {
  state.categories = preset.map(categoryMapper);
}