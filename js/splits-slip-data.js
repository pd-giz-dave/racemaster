'use strict';

import { state } from './state.js';
import { COURSE } from './constants.js';
import { ciEq, timeToSeconds, secondsToTime, isValidRaceTime } from './utils.js';
import { getEntry } from './entries.js';
import { formatResults, getSplitsRows } from './results.js';
import { buildProgressRows } from './mobile-files-progress.js';
import { doubtfulCps } from './cp-doubt.js';

// Everything one runner's splits slip prints, as plain data (js/forms/splits-slip.js turns it into the
// 8cm slip): who they are, their elapsed finish time (every correction already applied, since it is
// the Results page's own figure), time-of-day start and finish, each checkpoint visited with the
// elapsed time to it and the leg from the one before (a phone's time, or where the phones have none the SI
// results' time for that control, see js/si-progress.js; likewise the start and finish), and their position "so far" - among those who
// have finished by now - overall and in category, with the leading times. It reads the same sources as
// the Results page and the Progress tab (formatResults, getSplitsRows, buildProgressRows), so the slip
// can never disagree with them. Null for a bib that isn't an entry.
//
// A checkpoint the runner has no time at but went on past is either a miss or one whose phone hasn't got its data back
// yet; until that phone has been heard from beyond the moment they would have been there (js/cp-doubt.js) it is listed
// as ??? (unknown: true) rather than left off, and hasUnknownCp lets the slip explain why.
//
// status: 'finished' | 'dnf' | 'dsq' (the Event Settings course definition disqualified them, with dsqReason). A bib with no finish by the time its slip is wanted (a manual close, or a
// beacon closed with no finish scan) is a DNF, matching how Update Progress records the beacon case.

function legBetween(fromSecs, toSecs) {
  return toSecs >= fromSecs ? secondsToTime(toSecs - fromSecs) : '';
}

export function buildSplitsSlipData(bib) {
  const entry = getEntry(bib);
  if (!entry) return null;

  const results = formatResults();
  const all = [...results.seniors, ...results.juniors];
  const mine = all.find(r => +r.bibNumber === +bib) || null;
  const finished = !!mine && mine.position < 9999 && isValidRaceTime(mine.time);
  const course = entry.course || COURSE.SENIORS;

  const splits = getSplitsRows(results.seniors, results.juniors);
  const splitsRow = splits.rows.find(r => +r.bibNumber === +bib) || null;
  const prog = buildProgressRows().find(r => r.bibNumber === +bib) || null;

  // Checkpoints actually visited, in the splits table's own order, each with its elapsed time and the leg
  // from the previous visited point (the start for the first). A phone's time is used where there is one;
  // otherwise the SI results' time for that control (js/si-progress.js), so a runner with SI results still gets
  // their checkpoints listed. A CP with no usable time (never seen, or the 'Retire' marker) is left out - the
  // slip lists what was visited.
  const siCps = prog?.siTimes?.cps || {};
  const startTimeOfDay = prog?.startTimeOfDay || prog?.siTimes?.startTod || '';
  const finishTimeOfDay = prog?.finishTimeOfDay || prog?.siTimes?.finishTod || '';
  const doubtful = doubtfulCps(bib, { finished, startTod: startTimeOfDay, finishTod: finishTimeOfDay });
  const keys = [...splits.cpNumbers];
  const extra = Object.keys(siCps).map(Number).filter(n => Number.isFinite(n) && !keys.includes(n));
  const ordered = keys.some(k => typeof k === 'string') ? [...keys, ...extra.sort((a, b) => a - b)] : [...keys, ...extra].sort((a, b) => a - b);
  const cps = [];
  let prevSecs = 0;
  for (const n of ordered) {
    const phone = splitsRow?.cpTimes?.[n];
    const t = phone && isValidRaceTime(phone) ? phone : siCps[n]?.elapsed;
    if (!t || !isValidRaceTime(t)) {
      // No time: in doubt (shown as ???) or, once its phone has been heard from beyond them, a real miss (left off).
      // A ??? row leaves prevSecs alone, so the next leg still runs from the last known point.
      if (doubtful.has(n)) cps.push({ cp: n, label: splits.cpLabels?.[n] || `CP${n}`, elapsed: '???', leg: '???', unknown: true });
      continue;
    }
    const secs = timeToSeconds(t);
    cps.push({ cp: n, label: splits.cpLabels?.[n] || `CP${n}`, elapsed: t, leg: legBetween(prevSecs, secs) });
    prevSecs = secs;
  }
  const finishLeg = finished ? legBetween(prevSecs, timeToSeconds(mine.time)) : '';

  // Position so far and the leaders, among this course's finishers right now.
  const courseFinishers = all.filter(r => ciEq(r.course, course) && r.position < 9999 && isValidRaceTime(r.time));
  const sameCategory = courseFinishers.filter(r => !r.isPair && ciEq(r.category, entry.category));
  const leaderOverall = courseFinishers[0]?.time || '';
  const leaderInCategory = sameCategory[0]?.time || '';

  return {
    generatedOn: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), // for the slip's "Generated by RaceMaster" line
    eventName: state.event.name || '',
    eventDate: state.event.date || '',
    organisation: (state.event.organisation || '').trim(),
    bibNumber: +bib,
    name: entry.name || '',
    club: entry.club || '',
    category: entry.category || '',
    course,
    beaconNumber: prog?.beaconNumber || 0,
    status: finished ? 'finished' : mine?.courseDsq ? 'dsq' : 'dnf', // 'dsq': the course definition disqualified them
    dsqReason: mine?.courseDsq ? (mine.dsqReason || '') : '',
    finishElapsed: finished ? mine.time : '',
    startTimeOfDay,
    finishTimeOfDay,
    cps,
    hasUnknownCp: cps.some(c => c.unknown),
    finishLeg,
    positionOverall: finished ? mine.position : 0,
    finishersOverall: courseFinishers.length,
    leaderOverall,
    positionInCategory: finished && !mine.isPair ? mine.inCatPos : 0,
    finishersInCategory: sameCategory.length,
    leaderInCategory,
  };
}
