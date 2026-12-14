'use strict';

import { state } from './state.js';
import { COURSE } from './constants.js';
import { ciEq, timeToSeconds, timeOfDayToElapsed, isValidRaceTime } from './utils.js';
import { getEntry } from './entries.js';
import { adjustedFinishTime, getEventStartTime } from './time-utils.js';
import { CP_RETIRE, getMobileCheckpointNumbers, getMobileCheckpointBib } from './mobile-checkpoints.js';
import { parseCourse } from './course-def.js';
import { evaluateCourse } from './course-eval.js';
import { grantedSlots } from './progress-adjust.js';

// Course definitions applied to the app's own data: the bridge between the pure parser/evaluator
// (js/course-def.js, js/course-eval.js) and Event Settings, the checkpoint rows from Update Progress, the
// operator's grants (js/progress-adjust.js) and each runner's corrected times. Used by the Results
// pipeline (excluded time and DSQ, js/results.js), the Splits tab, and the Progress tab's per-position
// columns and Grant buttons (js/mobile-files-progress.js).
//
// A course is defined per course (Seniors and Juniors each have a string in Event Settings). No string, or
// one that doesn't parse, means no course for that runner and everything behaves as it always did.

/** The parsed definition for a course ('Seniors'/'Juniors'), or null when it has none (or an invalid one). */
export function courseDefFor(course) {
  const text = ciEq(course, COURSE.JUNIORS) ? state.event.juniorCourseDef : state.event.courseDef;
  const parsed = parseCourse(text);
  return parsed.ok && !parsed.empty ? parsed : null;
}

/**
 * The checkpoint columns the Progress and Splits tabs show: { keys, labels }. With no course defined at all
 * it is just the CP numbers that have data (as ever, keys are numbers, labels empty - the caller labels them
 * CPn). When a course is defined, one column per checkpoint POSITION in course order whether or not any data
 * exists yet (so Grant can be used on an empty slot), keyed 'cp#visit' and labelled CP2, or CP2(1)/CP2(2) for
 * a checkpoint passed more than once; a CP number with data that no course mentions follows, as a plain number.
 */
export function cpColumns() {
  const dataNumbers = getMobileCheckpointNumbers();
  const defs = [COURSE.SENIORS, COURSE.JUNIORS].map(courseDefFor).filter(Boolean);
  if (!defs.length) return { keys: dataNumbers, labels: {} };
  const keys = [], labels = {}, inCourse = new Set();
  for (const d of defs) {
    for (const p of d.positions) {
      inCourse.add(p.cp);
      if (!(p.key in labels)) { keys.push(p.key); labels[p.key] = p.label; }
    }
  }
  for (const n of dataNumbers) if (!inCourse.has(n)) keys.push(n);
  return { keys, labels };
}

/** The label for one column key from cpColumns(): its own label, else CP<key>. */
export function cpLabel(key, labels = {}) {
  return labels[key] || `CP${key}`;
}

// A bib's own checkpoint row, if it has one.
function checkpointRow(bib) {
  return state.mobileCheckpoints.find(r => getMobileCheckpointBib(r) === +bib) || null;
}

// Every crossing a runner has at each checkpoint, as course-eval.js wants them: { cp: [{ord, secs, tod}] }.
// `secs` is the elapsed time with every correction applied (adjustedFinishTime, the same as the Splits tab) -
// from the crossing's own elapsed figure, or failing that its time of day measured from the course's
// scheduled start; `ord` orders crossings by their device time of day.
function visitsFor(entry, row, finisherRecord) {
  const out = {};
  if (!row) return out;
  const times = row.cpTimes || {}, tods = row.cpTimesOfDay || {};
  for (const cp of Object.keys(times)) {
    if (times[cp] === CP_RETIRE) continue; // retiring at a checkpoint isn't passing it
    const list = row.cpVisits?.[cp] || [{ tod: tods[cp] || '', elapsed: times[cp] }];
    out[cp] = list.map(v => {
      const raw = v.elapsed ? v.elapsed : (v.tod ? timeOfDayToElapsed(v.tod, getEventStartTime(entry.course)) : '');
      const adj = raw ? adjustedFinishTime(entry, raw, finisherRecord) : '';
      const secs = adj && isValidRaceTime(adj) ? timeToSeconds(adj) : null;
      return { ord: v.tod ? timeToSeconds(v.tod) : (secs ?? 0), secs, tod: v.tod || '' };
    }).sort((a, b) => a.ord - b.ord);
  }
  return out;
}

/**
 * Judges one bib against its course's definition: the evaluateCourse() result (positions with their
 * status/time, missing ones, dsq, reason, excludedSecs) with the `def` it was judged against, or null when
 * the bib isn't an entry or its course has no definition. `finishSecs` is the runner's corrected elapsed
 * finish time in seconds if known (needed for the excluded time of a leg ending at the finish).
 */
export function evaluateBib(bib, finishSecs = null) {
  const entry = getEntry(bib);
  if (!entry) return null;
  const def = courseDefFor(entry.course || COURSE.SENIORS);
  if (!def) return null;
  const finisherRecord = state.finishers.find(f => +f.number === +bib && (f.action === 'Finish' || f.action === 'DNF')) || null;
  const visits = visitsFor(entry, checkpointRow(bib), finisherRecord);
  const ev = evaluateCourse(def, visits, { granted: grantedSlots(bib), startSecs: 0, finishSecs });
  return { def, ...ev };
}

/**
 * Checkpoint positions with no crossing from ANYONE, for a course: nobody can be disqualified for missing
 * one (no phone has reported there yet, or the checkpoint was never staffed), so DSQ ignores them and the
 * results list warns instead. Returns the position labels.
 */
export function unreportedPositions(course) {
  const def = courseDefFor(course);
  if (!def) return [];
  const seenCps = new Set();
  for (const r of state.mobileCheckpoints) for (const cp of Object.keys(r.cpTimes || {})) if (r.cpTimes[cp] !== CP_RETIRE) seenCps.add(+cp);
  const labels = [];
  for (const p of def.positions) if (!seenCps.has(p.cp) && !labels.includes(`CP${p.cp}`)) labels.push(`CP${p.cp}`);
  return labels;
}

/**
 * The Progress tab's view of one bib's course slots: { [key]: { status, tod, grantable } } or null with no
 * course. `grantable` is true for a missing slot where a Grant makes sense - the runner has finished, or has
 * been seen at a LATER position (so this one was genuinely skipped or mis-recorded), not merely hasn't got
 * there yet.
 */
export function courseSlots(bib, hasFinished) {
  const ev = evaluateBib(bib, null);
  if (!ev) return null;
  const slots = {};
  ev.positions.forEach((p, i) => {
    const laterReached = ev.positions.slice(i + 1).some(q => q.status !== 'missing');
    slots[p.position.key] = { status: p.status, tod: p.tod, grantable: p.status === 'missing' && (hasFinished || laterReached) };
  });
  return slots;
}
