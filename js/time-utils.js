'use strict';

import { state } from './state.js';
import { COURSE } from './constants.js';
import { normaliseTime, timeToSeconds, secondsToTime, ciEq } from './utils.js';

// Timing-method lookups and the core "adjusted finish time" calculation — converts a raw finish
// time into elapsed race time for Stopwatch/Beacons courses by resolving the nearest Start/Clock/
// category marker above it in state.finishers (falling back to state.mobileProgress when there's
// no manual entry at all). Dibbers courses skip all of this: a dibber read is already elapsed
// time. See adjustedFinishTime()'s own doc comment below for the full source-priority list.

/** Returns the timing method string ('Stopwatch', 'Dibbers', or 'None') for a course. */
export function getTimingMethod(course) {
  const isJunior = course && ciEq(course, COURSE.JUNIORS);
  const raw = isJunior ? state.event.juniorTimingMethod : state.event.timingMethod;
  return raw || 'Stopwatch';
}

/** Returns the Event Settings scheduled start time ('HH:MM:SS') for a course — Seniors'
 *  state.event.startTime, or Juniors' own state.event.juniorStartTime. Used as a fallback
 *  reference for computing an elapsed duration from a raw device time-of-day when there's no
 *  device-recorded Start moment to anchor against directly (see results.js's getSplitsRows()
 *  checkpoint fallback, utils.js's own timeOfDayToElapsed()). May be '' if unset. */
export function getEventStartTime(course) {
  const isJunior = course && ciEq(course, COURSE.JUNIORS);
  return (isJunior ? state.event.juniorStartTime : state.event.startTime) || '';
}

/** The mass-start marker action ('Male' or 'Female') that applies to a senior entry, from which column of the
 *  categories list its category sits in (anything not found counts as 'Male'). Used to pick which marker
 *  gives a runner their start (see adjustedFinishTime(), js/mobile-files-progress.js). */
export function genderActionFor(entry) {
  const catRow = state.categories.find(c => ciEq(c.maleCat, entry.category) || ciEq(c.femaleCat, entry.category));
  return catRow && ciEq(catRow.femaleCat, entry.category) ? 'Female' : 'Male';
}

/** Return true if the given course uses dibbers */
export function usingDibbers(course) {
  return ciEq(getTimingMethod(course), 'Dibbers');
}

/** Return true if the given course uses beacons. Only used for fob allocation (js/entries.js,
 *  js/data.js) and Event Settings validation/threshold UI — deliberately NOT referenced by
 *  adjustedFinishTime() below: a beacon detection reaches this app as an ordinary
 *  mobile-recorded time (like Stopwatch/Bibs mode), not a direct instant-elapsed punch the way a
 *  Dibbers read is, so it must fall through that function's default path, not short-circuit. */
export function usingBeacons(course) {
  return ciEq(getTimingMethod(course), 'Beacons');
}

// state.mobileProgress (mobile-recorded Clock/Start/category/etc markers — see js/mobile-progress.js)
// has no position relative to state.finishers, so it can't be searched "nearest above" a given
// index — instead this takes the last matching record in the mobile file's own chronological
// order (state.mobileProgress preserves lineNumber order), used as a fallback only when the
// manual (state.finishers) search above finds nothing at all.
function findLastMobileProgress(pred) {
  for (let i = state.mobileProgress.length - 1; i >= 0; i--) {
    if (pred(state.mobileProgress[i])) return state.mobileProgress[i];
  }
  return null;
}

/**
 * Compute a runner's race time from their raw finish time.
 * Pass the finisher record (from state.finishers) so the lookup walks backward
 * from that position; if omitted the first matching Finish record for the bib is used.
 *
 * Clock modes (nearest Clock record above the finisher):
 *   no Clock record, or Clock with no time → relative, ref = 0
 *   Clock with h = 0 (mm:ss or ss)         → relative, ref = Clock.time (late-start offset)
 *   Clock with h > 0 (hh:mm:ss)            → time-of-day, ref = Clock.time
 *
 * Start time sources (nearest above, priority order — each also falls back to a mobile-recorded
 * equivalent in state.mobileProgress when state.finishers has none at all, since a mobile-only
 * race has no manual entries to search):
 *   1. Start finisher record for this bib
 *   2. Category finisher record (action === entry.category)
 *   3. Male / Female finisher record (seniors only; gender derived from categories list)
 *   4. Seniors / Juniors finisher record for the course
 *   default: clock reference (elapsed = finishTime − clockRef)
 *
 * Race time = finishTime − startRef  (clockRef cancels when both are in the same frame)
 */
export function adjustedFinishTime(entry, finishTime, finisherRecord = null) {
  const course = entry.course || COURSE.SENIORS;
  if (ciEq(getTimingMethod(course), 'Dibbers')) return finishTime;

  const normFinishTime = normaliseTime(finishTime);
  if (!normFinishTime) return finishTime;
  const finishSecs = timeToSeconds(normFinishTime);

  const bib = +entry.bibNumber;
  const finishIdx = finisherRecord
    ? state.finishers.indexOf(finisherRecord)
    : state.finishers.findIndex(f => f.action === 'Finish' && +f.number === bib);
  const searchFrom = finishIdx >= 0 ? finishIdx : state.finishers.length;

  // Nearest Clock record above
  let clockRecord = null;
  for (let i = searchFrom - 1; i >= 0; i--) {
    if (state.finishers[i].action === 'Clock') { clockRecord = state.finishers[i]; break; }
  }
  if (!clockRecord) clockRecord = findLastMobileProgress(f => f.action === 'Clock');
  const clockTime   = clockRecord !== null ? clockRecord.time : '';
  const isTOD       = clockTime ? +clockTime.split(':')[0] > 0 : false;
  const clockOffset = clockTime ? timeToSeconds(normaliseTime(clockTime)) : 0;

  // In time-of-day mode startRef defaults to the clock reference (elapsed = finish − clockRef).
  // In relative offset mode startRef defaults to 0; the offset is subtracted from finish directly.
  let startRef = isTOD ? clockOffset : 0;

  // Source 1: nearest bib-specific Start record above
  let bibStart = null;
  for (let i = searchFrom - 1; i >= 0; i--) {
    const f = state.finishers[i];
    if (f.action === 'Start' && +f.number === bib) { bibStart = f; break; }
  }
  if (!bibStart) bibStart = findLastMobileProgress(f => f.action === 'Start' && +f.number === bib);

  if (bibStart !== null && bibStart.time) {
    startRef = timeToSeconds(normaliseTime(bibStart.time));
  } else {
    let found = false;

    // Source 2: nearest category record above (action === runner's category)
    if (entry.category) {
      for (let i = searchFrom - 1; i >= 0; i--) {
        const f = state.finishers[i];
        if (ciEq(f.action, entry.category) && f.time) { startRef = timeToSeconds(normaliseTime(f.time)); found = true; break; }
      }
      if (!found) {
        const f = findLastMobileProgress(f => ciEq(f.action, entry.category) && f.time);
        if (f) { startRef = timeToSeconds(normaliseTime(f.time)); found = true; }
      }
    }

    if (!found && !ciEq(course, COURSE.JUNIORS)) {
      // Source 3: nearest Male / Female record above (seniors only)
      // Derive gender from which column the category sits in the categories list
      const genderAction = genderActionFor(entry);
      for (let i = searchFrom - 1; i >= 0; i--) {
        const f = state.finishers[i];
        if (f.action === genderAction && f.time) { startRef = timeToSeconds(normaliseTime(f.time)); found = true; break; }
      }
      if (!found) {
        const f = findLastMobileProgress(f => f.action === genderAction && f.time);
        if (f) { startRef = timeToSeconds(normaliseTime(f.time)); found = true; }
      }
    }

    if (!found) {
      // Source 4: nearest Seniors / Juniors course-start record above
      const courseAction = ciEq(course, COURSE.JUNIORS) ? 'Juniors' : 'Seniors';
      for (let i = searchFrom - 1; i >= 0; i--) {
        const f = state.finishers[i];
        if (f.action === courseAction && f.time) { startRef = timeToSeconds(normaliseTime(f.time)); found = true; break; }
      }
      if (!found) {
        const f = findLastMobileProgress(f => f.action === courseAction && f.time);
        if (f) startRef = timeToSeconds(normaliseTime(f.time));
      }
    }
  }

  // Time-of-day: race time = finish − startRef (startRef is an absolute time-of-day value)
  // Relative: race time = (finish + clockOffset) − startRef (late-start offset added to finish)
  let secs = isTOD ? (finishSecs - startRef) : (finishSecs + clockOffset - startRef);
  if (secs < 0) secs = 1;
  if (secs >= 86400) secs = 86399;
  return secondsToTime(secs);
}
