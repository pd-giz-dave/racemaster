'use strict';

import { state } from './state.js';
import { getEntry } from './entries.js';
import { getSIBib, getSIStartTime, getSIFinishTime, getSIRaceTime, getSINumSplits, getSISplitTime } from './si-results.js';
import { courseDefFor, cpColumns } from './course-bib.js';
import { getEventStartTime } from './time-utils.js';
import { timeToSeconds, secondsToTime, isValidRaceTime } from './utils.js';

// SI RESULTS ON THE PROGRESS TAB AND THE SPLITS SLIP: where a runner has a row in the imported SI results
// (state.siResults), its start, checkpoint and finish times fill the Progress tab's Start, CP and Finish
// columns wherever the phones recorded nothing, and the splits slip lists them. Pure arithmetic over state,
// no DOM, like js/progress-adjust.js, so the Progress tab and the slip read the same answers.
//
// What SI gives: StartTime and FinishTime as times of day, and one cumulative elapsed time per control
// (Split, Split_2 ...) in the order the runner punched them. The Progress tab shows times of day, so each
// control's time of day is the runner's start (SI's own StartTime, else the course's scheduled start in
// Event Settings) plus its elapsed time. SI numbers its controls by punch order, not by checkpoint number,
// so control N is taken to be the Nth position of the runner's course definition when it has one (the same
// 'cp#visit' column keys as js/course-bib.js), else checkpoint number N. A control with no usable time, or
// beyond the end of the course definition, is left out.

// A start time of day plus an elapsed time, as a time of day (wrapping past midnight).
function addToTimeOfDay(todStart, elapsed) {
  return secondsToTime((timeToSeconds(todStart) + timeToSeconds(elapsed)) % 86400);
}

// The Progress column key for a runner's Nth SI control: the course definition's Nth position, else N.
function keyForControl(course, n) {
  const def = courseDefFor(course);
  return def ? (def.positions[n - 1]?.key ?? null) : n;
}

/**
 * One bib's times from the SI results, or null when SI has no row for it or nothing usable in it:
 * { startTod, finishTod, cps: { [key]: { elapsed, tod } } }. startTod is SI's own StartTime only ('' when
 * the row has none: the scheduled start is used to work out the other times of day, not shown as the
 * runner's start). finishTod is SI's FinishTime, else the start plus RaceTime. tod is '' when no start is
 * known to count from.
 */
export function siProgressFor(bib) {
  const row = state.siResults.find(r => getSIBib(r) === +bib);
  if (!row) return null;
  const course = getEntry(bib)?.course;
  const startTod = getSIStartTime(row);
  const baseTod = isValidRaceTime(startTod) ? startTod : (getEventStartTime(course) || '');
  const haveBase = isValidRaceTime(baseTod);

  const cps = {};
  const n = getSINumSplits(row);
  for (let i = 1; i <= n; i++) {
    const elapsed = getSISplitTime(row, i);
    if (!isValidRaceTime(elapsed) || timeToSeconds(elapsed) <= 0) continue;
    const key = keyForControl(course, i);
    if (key == null) continue;
    cps[key] = { elapsed, tod: haveBase ? addToTimeOfDay(baseTod, elapsed) : '' };
  }

  const raceTime = getSIRaceTime(row);
  const finishTod = getSIFinishTime(row) || (haveBase && isValidRaceTime(raceTime) ? addToTimeOfDay(baseTod, raceTime) : '');
  if (!startTod && !finishTod && !Object.keys(cps).length) return null;
  return { startTod: isValidRaceTime(startTod) ? startTod : '', finishTod, cps };
}

/**
 * The Progress tab's checkpoint columns: js/course-bib.js's cpColumns() (course positions, or the CP numbers
 * the phones have data for) plus a plain CP number column for each SI control of a runner whose course has no
 * definition, so an SI-only race still gets its checkpoint columns. Course position keys keep their order,
 * followed by the plain numbers ascending.
 */
export function progressCpColumns() {
  const { keys, labels } = cpColumns();
  let controls = 0;
  for (const r of state.siResults) {
    const entry = getEntry(getSIBib(r));
    if (entry && !courseDefFor(entry.course)) controls = Math.max(controls, getSINumSplits(r));
  }
  const plain = keys.filter(k => typeof k === 'number');
  const extra = [];
  for (let i = 1; i <= controls; i++) if (!plain.includes(i)) extra.push(i);
  if (!extra.length) return { keys, labels };
  return { keys: [...keys.filter(k => typeof k === 'string'), ...[...plain, ...extra].sort((a, b) => a - b)], labels };
}

/**
 * The last control SI has for this bib as { cp, time, timeOfDay } (the same shape as js/mobile-checkpoints.js's
 * getLastSeenCheckpoint()), or null when SI has none. `cp` is the checkpoint NUMBER: with a course definition a
 * control's column key is 'cp#visit', so it is the part before the '#'. The last control is the one with the
 * longest elapsed time. timeOfDay is '' when no start is known to count from.
 */
export function siLastSeenCheckpoint(bib) {
  const si = siProgressFor(bib);
  let best = null;
  for (const [key, c] of Object.entries(si?.cps || {})) {
    const secs = timeToSeconds(c.elapsed);
    if (!best || secs > best.secs) best = { secs, cp: parseInt(key, 10), time: c.elapsed, timeOfDay: c.tod };
  }
  return best && { cp: best.cp, time: best.time, timeOfDay: best.timeOfDay };
}
