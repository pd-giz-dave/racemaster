'use strict';

import { state } from './state.js';
import { createFinisher } from './schema.js';
import { saveFinishers } from './state.js';
import { COURSE } from './constants.js';
import { ciEq, normaliseTime } from './utils.js';
import { getEntry } from './entries.js';
import { getSIAccountedBibs } from './si-results.js';

// Stopwatch/manual finisher-time recording and lookup. SPECIAL_BIB_LABELS are the non-bib rows a
// timekeeper can log alongside real splits (Clock, Seniors/Juniors/Male/Female start, Ignore).
// buildFinishNumbersMap()/buildSplitNumbers() key every finisher by course+bib so repeat splits
// for the same runner resolve to one entry. Deliberately kept separate from mobile-progress.js's
// mobile-derived records (see that file's own header) so neither source can clobber the other.
// Besides deleting a line outright, clearFinisherTime()/clearFinisherTimesFrom() blank just the time and keep
// the bib, so Time mode asks for it again (the Del dialog's default when a line has a time).

export const SPECIAL_BIB_LABELS = [
  ['Clock',   'No time=relative to 0; ss or mm:ss=late-start offset; hh:mm:ss=time of day'],
  ['Seniors', 'Record actual stopwatch time for seniors race start'],
  ['Juniors', 'Record actual stopwatch time for juniors race start'],
  ['Male',    'Record start time for all male seniors (overrides Seniors)'],
  ['Female',  'Record start time for all female seniors (overrides Seniors)'],
  ['Ignore',  'Mark accidental stopwatch trigger (is a split but ignored)'],
];


/**
 * Build the finishNumbersMap: maps 'S101' → [finisher_index, ...] etc.
 * Key is course-prefix + bib number. Called after loading or modifying finishers.
 */
export function buildFinishNumbersMap() {
  state.finishNumbersMap = {};
  for (let i = 0; i < state.finishers.length; i++) {
    const f = state.finishers[i];
    const bib = +f.number;
    if (!bib) continue;
    const entry = getEntry(bib);
    if (!entry?.course) continue;
    const key = courseKey(entry.course, bib);
    if (!state.finishNumbersMap[key]) state.finishNumbersMap[key] = [];
    state.finishNumbersMap[key].push(i);
  }
  buildSplitNumbers();
}

const NO_SPLIT_ACTIONS = new Set(['DNF', 'Clock']);

/** Assign sequential splitNumber (1-based) to each finisher; DNF/NoStart/Offset/Clock/Time get null. */
export function buildSplitNumbers() {
  let n = 1;
  for (const f of state.finishers) {
    f.splitNumber = NO_SPLIT_ACTIONS.has(f.action) ? null : n++;
  }
}

function courseKey(course, bibNumber) {
  const prefix = (course || COURSE.SENIORS).toUpperCase().charAt(0);
  return `${prefix}${bibNumber}`;
}

/** Get all finisher indices for a given bib and course */
export function getFinisherIndices(bibNumber, course) {
  return state.finishNumbersMap[courseKey(course || COURSE.SENIORS, bibNumber)] || [];
}

/** Get the primary (first) finisher record for a bib+course */
export function getFinisher(bibNumber, course) {
  const idxs = getFinisherIndices(bibNumber, course);
  return idxs.length > 0 ? state.finishers[idxs[0]] : null;
}

/**
 * Record a finisher.
 * bibNumber: the race number (or 0 for unknown)
 * timeStr: raw finish time string (HH:MM:SS or clock time)
 * course: COURSE.SENIORS or COURSE.JUNIORS
 * action: FINISHER.NORMAL, FINISHER.DNF, FINISHER.DSQ, etc.
 * Returns {position, error}
 */
export async function recordFinisher(bibNumber, timeStr, action) {
  action = action || 'Finish';
  const bib = +bibNumber;
  const entry = bib > 0 ? getEntry(bib) : null;

  // Reject illegal bibs outright — bib must exist in entries
  if (bib > 0 && !entry) {
    return { line: state.finishers.length, error: `Bib ${bib} not in entries` };
  }

  // Reject duplicate bibs: no two starts for same bib; no two finish/retire for same bib
  if (bib > 0) {
    const isStartAction = action === 'Start';
    const dupIdx = state.finishers.findIndex(f => {
      if (+f.number !== bib) return false;
      return isStartAction
        ? f.action === 'Start'
        : (f.action === 'Finish' || f.action === 'DNF');
    });
    if (dupIdx >= 0) {
      const dup = state.finishers[dupIdx];
      const ref = dup.splitNumber !== null && dup.splitNumber !== undefined ? dup.splitNumber : `[${dupIdx}]`;
      return { line: state.finishers.length, error: `Bib ${bib} already recorded at split ${ref}` };
    }
  }

  const idx = state.finishers.length;
  state.finishers.push(createFinisher({ action, number: bib || '', time: timeStr || '' }));

  if (bib > 0 && entry?.course) {
    const key = courseKey(entry.course, bib);
    if (!state.finishNumbersMap[key]) state.finishNumbersMap[key] = [];
    state.finishNumbersMap[key].push(idx);
  }

  buildSplitNumbers();
  await saveFinishers();
  return { line: idx, error: '' };
}

/**
 * Update a finisher record (e.g. correct bib number or time).
 * Returns {error}
 */
export async function updateFinisher(idx, updates) {
  if (idx < 0 || idx >= state.finishers.length) return { error: 'Invalid index' };
  const f = state.finishers[idx];
  if (updates.number !== undefined) f.number = updates.number;
  if (updates.time   !== undefined) f.time   = updates.time;
  if (updates.action !== undefined) f.action = updates.action;
  buildFinishNumbersMap();
  await saveFinishers();
  return { error: '' };
}

/** Delete the finisher at stateIdx and all that follow it. */
/** Delete all finishers. */
export async function clearAllFinishers() {
  state.finishers = [];
  buildFinishNumbersMap();
  await saveFinishers();
}

export async function deleteFinishersFrom(stateIdx) {
  if (stateIdx < 0 || stateIdx >= state.finishers.length) return { error: 'Finisher not found', deleted: 0 };
  const deleted = state.finishers.length - stateIdx;
  state.finishers.splice(stateIdx);
  buildFinishNumbersMap();
  await saveFinishers();
  return { error: '', deleted };
}

/**
 * Does this finisher line carry a time? A '-' counts: it is a deliberate "no time for this one" mark, not a
 * blank. A Clock line's '0' is just its default reference (stopwatch started at zero), so it only counts
 * when it holds something else.
 */
export function finisherHasTime(f) {
  if (!f || !f.time) return false;
  return f.action === 'Clock' ? f.time !== '0' : true;
}

// What a line's time goes back to when cleared: untimed, or for Clock its default zero reference.
function clearedTime(f) {
  return f.action === 'Clock' ? '0' : '';
}

/**
 * Clear one line's time but keep the line (bib and action), so Time mode asks for its time again.
 * Returns { error, cleared } where cleared is 0 when the line had no time to clear.
 */
export async function clearFinisherTime(stateIdx) {
  if (stateIdx < 0 || stateIdx >= state.finishers.length) return { error: 'Finisher not found', cleared: 0 };
  const f = state.finishers[stateIdx];
  if (!finisherHasTime(f)) return { error: '', cleared: 0 };
  f.time = clearedTime(f);
  await saveFinishers();
  return { error: '', cleared: 1 };
}

/** Clear the time of this line and every line below it, keeping all the lines. */
export async function clearFinisherTimesFrom(stateIdx) {
  if (stateIdx < 0 || stateIdx >= state.finishers.length) return { error: 'Finisher not found', cleared: 0 };
  let cleared = 0;
  for (let i = stateIdx; i < state.finishers.length; i++) {
    const f = state.finishers[i];
    if (!finisherHasTime(f)) continue;
    f.time = clearedTime(f);
    cleared++;
  }
  if (cleared) await saveFinishers();
  return { error: '', cleared };
}

// Bibs accounted for as finished or retired — finishers list, mobile progress, and SI results
// (a Dibbers/SI-timed race has its finishers in SI results, with few or no finishers-list rows).
// The one definition of "accounted for": safety.js re-exports it as getFinishedBibs() (that
// module imports this one, so the shared code has to live here rather than there).
export function finishedOrRetiredBibs() {
  const bibs = new Set(
    [...state.finishers, ...state.mobileProgress]
      .filter(f => f.action === 'Finish' || f.action === 'DNF')
      .map(f => +f.number)
      .filter(n => n > 0)
  );
  // SI-accounted-for lookup — alias-aware (RaceNumber/BibNumber/Bib/..., RaceTime/
  // "Race time"/Time/...) and digit-extracting, unlike a literal "RACENUMBER"/"RACETIME" column
  // name match, so an SI import using any of those other column aliases is recognized here too.
  for (const bib of getSIAccountedBibs()) bibs.add(bib);
  return bibs;
}

function countEntriesOnCourse(course, finished) {
  const done = finishedOrRetiredBibs();
  return state.entries.filter(e => {
    if (!ciEq(e.course, course)) return false;
    const bib = +e.bibNumber;
    return bib && done.has(bib) === finished;
  }).length;
}

/** Count entries on a course that have not finished (NORMAL) or retired (DNF) in the finishers list, mobile progress or SI results. */
export function getOutstandingCount(course) {
  return countEntriesOnCourse(course, false);
}

/** Count entries on a course that have finished or retired, from the same sources as getOutstandingCount. */
export function getFinishedCount(course) {
  return countEntriesOnCourse(course, true);
}

/** Get finishers in recording order, optionally filtered by course (derived from entries). */
export function getSortedFinishers(course) {
  if (!course) return [...state.finishers];
  return state.finishers.filter(f => {
    const entry = +f.number > 0 ? getEntry(+f.number) : null;
    return ciEq(entry?.course || '', course);
  });
}

/** Delete a single finisher by index. */
export async function deleteFinisher(stateIdx) {
  if (stateIdx < 0 || stateIdx >= state.finishers.length) return { error: 'Invalid index' };
  state.finishers.splice(stateIdx, 1);
  buildFinishNumbersMap();
  await saveFinishers();
  return { error: '' };
}

/** Insert a blank finisher record above stateIdx. */
export async function insertFinisherAbove(stateIdx) {
  if (stateIdx < 0 || stateIdx > state.finishers.length) return { error: 'Invalid index', newIdx: -1 };
  state.finishers.splice(stateIdx, 0, { action: 'Finish', number: '', time: '' });
  buildFinishNumbersMap();
  await saveFinishers();
  return { error: '', newIdx: stateIdx };
}

/**
 * Insert newTime at stateIdx by cascading every time from stateIdx onward down one
 * line — corrects for a stopwatch time accidentally skipped during entry, where the
 * bib call-out order is right but every time recorded from that point on has been one
 * line out ever since. No line is added or removed and bib numbers/actions never move;
 * only the trailing line's time is displaced (it becomes untimed again).
 */
export async function insertTimeAbove(stateIdx, newTime) {
  if (stateIdx < 0 || stateIdx >= state.finishers.length) return { error: 'Invalid index' };
  for (let i = state.finishers.length - 1; i > stateIdx; i--) {
    state.finishers[i].time = state.finishers[i - 1].time;
  }
  state.finishers[stateIdx].time = newTime;
  await saveFinishers();
  return { error: '' };
}

export function getCategorySpecials() {
  return [...new Set(state.entries.map(e => e.category).filter(Boolean))].sort()
    .map(c => [c, `Record start time for ${c} category`]);
}

export function getAllSpecials() {
  return [...SPECIAL_BIB_LABELS, ...getCategorySpecials()];
}

export function lineLabel(sidx) {
  const f = state.finishers[sidx];
  if (!f) return `[${sidx}]`;
  return f.splitNumber !== null ? String(f.splitNumber) : `[${sidx}]`;
}

export function getPrevTime(beforeIdx) {
  for (let i = beforeIdx - 1; i >= 0; i--) {
    const f = state.finishers[i];
    if (f.action === 'Clock') {
      if (f.time) {
        const h = +f.time.split(':')[0];
        if (h > 0) return f.time;
      }
      return '00:00:00';
    }
    if (f.time && f.time !== '-') return f.time;
  }
  return '';
}

export function parseFinishTime(input, prevTimeStr) {
  const parts = input.split(/\D+/).filter(Boolean);
  if (!parts.length || parts.length > 3 || parts.some(p => !/^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  let ih = 0, im = 0;
  if (prevTimeStr) {
    const norm = normaliseTime(prevTimeStr);
    if (norm) { const [ph, pm] = norm.split(':').map(Number); ih = ph; im = pm; }
  }
  let h, m, s;
  if (nums.length === 1)      { h = ih; m = im; s = nums[0]; }
  else if (nums.length === 2) { h = ih; m = nums[0]; s = nums[1]; }
  else                        { [h, m, s] = nums; }
  if (s > 59 || m > 59 || h > 24) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}