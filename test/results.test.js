'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { state } from '../js/state.js';
import { builtinFRARows } from '../js/categories.js';
import { formatResults, getSplitsRows, getResultsForCourse, computeAvgTop10 } from '../js/results.js';

beforeEach(() => {
  state.entries           = [];
  state.finishers          = [];
  state.mobileProgress     = [];
  state.mobileCheckpoints  = [];
  state.siResults          = [];
  state.helpers            = [];
  state.people             = [];
  state.finishNumbersMap   = {};
  state.categories         = builtinFRARows();
  state.event = {
    date: '15/06/2026', maleRecord: '', femaleRecord: '',
    prizeDepthOverall: 3, prizeDepthPerCategory: 1, juniorPrizeDepthPerCategory: 6,
  };
});

function entry(bib, { name = `Runner ${bib}`, category = 'MSEN', course = 'Seniors', ...rest } = {}) {
  return { bibNumber: String(bib), name, category, course, gender: 'Male', ...rest };
}

describe('results.js:formatResults', () => {
  it('orders finishers by adjusted time and assigns sequential positions', () => {
    state.entries = [entry(1), entry(2), entry(3)];
    state.finishers = [
      { action: 'Finish', number: '2', time: '01:10:00' },
      { action: 'Finish', number: '1', time: '01:00:00' },
      { action: 'Finish', number: '3', time: '01:20:00' },
    ];
    const { seniors } = formatResults();
    assert.deepEqual(seniors.map(r => r.bibNumber), [1, 2, 3]); // bibNumber comes out numeric (+f.number)
    assert.deepEqual(seniors.map(r => r.position), [1, 2, 3]);
  });

  it('appends DNF entries at the end with position 9999 and no time-based fields', () => {
    state.entries = [entry(1), entry(2)];
    state.finishers = [
      { action: 'Finish', number: '1', time: '01:00:00' },
      { action: 'DNF',    number: '2' },
    ];
    const { seniors } = formatResults();
    const dnfRow = seniors.find(r => r.bibNumber === '2');
    assert.equal(dnfRow.position, 9999);
    assert.equal(dnfRow.time, 'DNF');
  });

  it('excludes a banned entrant entirely from results', () => {
    state.entries = [entry(1)];
    state.people  = [{ name: 'Runner 1', dob: '', banned: '01/01/2099' }];
    state.finishers = [{ action: 'Finish', number: '1', time: '01:00:00' }];
    const { seniors } = formatResults();
    assert.deepEqual(seniors, []);
  });

  it('computes in-category position separately per category', () => {
    state.entries = [
      entry(1, { category: 'MSEN' }), entry(2, { category: 'M40' }), entry(3, { category: 'MSEN' }),
    ];
    state.finishers = [
      { action: 'Finish', number: '1', time: '01:00:00' }, // MSEN #1
      { action: 'Finish', number: '2', time: '01:05:00' }, // M40 #1
      { action: 'Finish', number: '3', time: '01:10:00' }, // MSEN #2
    ];
    const { seniors } = formatResults();
    const byBib = Object.fromEntries(seniors.map(r => [r.bibNumber, r.inCatPos]));
    assert.deepEqual(byBib, { '1': 1, '2': 1, '3': 2 });
  });

  it('separates seniors and juniors by course', () => {
    state.entries = [entry(1, { course: 'Seniors' }), entry(10, { course: 'Juniors', category: 'U12B' })];
    state.finishers = [
      { action: 'Finish', number: '1',  time: '01:00:00' },
      { action: 'Finish', number: '10', time: '00:20:00' },
    ];
    const { seniors, juniors } = formatResults();
    assert.equal(seniors.length, 1);
    assert.equal(juniors.length, 1);
    assert.equal(juniors[0].bibNumber, 10);
  });

  it('warns and drops the mobile result when a bib has both stopwatch and mobile results', () => {
    state.entries = [entry(1)];
    state.finishers      = [{ action: 'Finish', number: '1', time: '01:00:00' }];
    state.mobileProgress = [{ action: 'Finish', number: '1', time: '01:00:05' }];
    const { warnings, seniors } = formatResults();
    assert.equal(seniors.length, 1);
    assert.ok(warnings.some(w => /stopwatch says finished, mobile says finished/.test(w)));
  });

  // Priority is SI, then stopwatch, then mobile (resolveFinishSources() in results.js) — an SI
  // import is treated as the most authoritative source, so it wins over a stopwatch/manual entry
  // even though a stopwatch entry alone would win over mobile (the test above).
  it('SI wins over a stopwatch result for the same bib, with a warning', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.entries   = [entry(1)];
    state.siResults = [{ RaceNumber: '1', RaceTime: '00:59:00', CourseClass: 'Seniors' }];
    state.finishers = [{ action: 'Finish', number: '1', time: '01:00:00' }];
    const { warnings, seniors } = formatResults();
    assert.equal(seniors.length, 1);
    assert.equal(seniors[0].time, '00:59:00');
    assert.ok(warnings.some(w => /SI says finished, stopwatch says finished/.test(w)));
  });

  it('SI wins over a mobile result for the same bib, with a warning', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.entries        = [entry(1)];
    state.siResults      = [{ RaceNumber: '1', RaceTime: '00:59:00', CourseClass: 'Seniors' }];
    state.mobileProgress = [{ action: 'Finish', number: '1', time: '01:00:05' }];
    const { warnings, seniors } = formatResults();
    assert.equal(seniors.length, 1);
    assert.equal(seniors[0].time, '00:59:00');
    assert.ok(warnings.some(w => /SI says finished, mobile says finished/.test(w)));
  });

  it('when all three sources have the same bib, SI wins and both others are warned about separately', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.entries        = [entry(1)];
    state.siResults      = [{ RaceNumber: '1', RaceTime: '00:59:00', CourseClass: 'Seniors' }];
    state.finishers       = [{ action: 'Finish', number: '1', time: '01:00:00' }];
    state.mobileProgress  = [{ action: 'Finish', number: '1', time: '01:00:05' }];
    const { warnings, seniors } = formatResults();
    assert.equal(seniors.length, 1);
    assert.equal(seniors[0].time, '00:59:00');
    assert.ok(warnings.some(w => /SI says finished, stopwatch says finished/.test(w)));
    assert.ok(warnings.some(w => /SI says finished, mobile says finished/.test(w)));
  });

  // A conflict isn't only two sources disagreeing on a Finish *time* — one source recording a
  // Finish while a higher-priority one records a DNF/retirement for the very same bib is exactly
  // the same "which do I trust" problem (a real field scenario: a phone's Update Progress run
  // picked up a bib that was actually retired at the finish line, recorded there on the
  // stopwatch/manually instead). Stopwatch outranks mobile, so the bib must show as DNF, not
  // Finished, and the warning must say so.
  it('a stopwatch DNF beats a mobile Finish for the same bib — the bib is DNF, not finished', () => {
    state.entries        = [entry(1)];
    state.finishers       = [{ action: 'DNF', number: '1', time: '-' }];
    state.mobileProgress  = [{ action: 'Finish', number: '1', time: '01:00:05' }];
    const { warnings, seniors } = formatResults();
    assert.equal(seniors.length, 1);
    assert.equal(+seniors[0].bibNumber, 1);
    assert.equal(seniors[0].time, 'DNF');
    assert.ok(warnings.some(w => /stopwatch says retired, mobile says finished/.test(w)));
  });

  // Update Progress no longer rejects a bib with no matching Entry — it's flagged instead (see
  // mobile-files-progress.js's validateAndCompute()/buildProgressRows()) — but must still never
  // reach Results: getSortedMobileProgress(course) (js/mobile-progress.js) is course-filtered via
  // the same getEntry() lookup, so a bib with no Entry has no course to match at all.
  it('ignores a mobile Finish/DNF for a bib with no matching entry', () => {
    state.entries = [entry(1)];
    state.finishers      = [];
    state.mobileProgress = [
      { action: 'Finish', number: '1', time: '01:00:00' },
      { action: 'Finish', number: '999', time: '00:30:00' },
      { action: 'DNF',    number: '998', time: '' },
    ];
    const { seniors } = formatResults();
    assert.equal(seniors.length, 1);
    assert.equal(seniors[0].bibNumber, 1);
    assert.ok(!seniors.some(r => r.bibNumber === 999 || r.bibNumber === 998));
  });

  it('builds a top-N overall prize list, split by gender', () => {
    state.entries = [
      entry(1, { category: 'MSEN' }), entry(2, { category: 'WSEN', gender: 'Female' }),
      entry(3, { category: 'MSEN' }), entry(4, { category: 'MSEN' }),
    ];
    state.finishers = [
      { action: 'Finish', number: '1', time: '01:00:00' },
      { action: 'Finish', number: '2', time: '01:02:00' },
      { action: 'Finish', number: '3', time: '01:05:00' },
      { action: 'Finish', number: '4', time: '01:10:00' },
    ];
    const { prizes } = formatResults();
    const overall = prizes.filter(p => p.section === 'Senior Overall');
    assert.equal(overall.length, 3); // prizeDepthOverall
    assert.equal(overall[0].name, 'Runner 1');
    assert.ok(prizes.some(p => p.section === 'Senior Female Overall' && p.name === 'Runner 2'));
  });

  it('produces a helpersReport row per helper, with category derived from dob/gender when available', () => {
    state.helpers = [{ name: 'Helper One', role: 'MARSHAL', dob: '01/01/1990', gender: 'Male', club: 'Dark Peak' }];
    const { helpersReport } = formatResults();
    assert.equal(helpersReport.length, 1);
    assert.equal(helpersReport[0].role, 'MARSHAL');
    assert.equal(helpersReport[0].cat, 'MSEN');
  });
});

describe('results.js: SI results only count on a Dibbers-timed course', () => {
  const setup = (seniorsMethod, juniorsMethod = 'Stopwatch') => {
    state.event.timingMethod = seniorsMethod; state.event.juniorTimingMethod = juniorsMethod;
    state.entries = [entry(1), entry(2, { category: 'MU14', course: 'Juniors' })];
    state.finishers = [{ action: 'Finish', number: '1', time: '01:00:00' }, { action: 'Finish', number: '2', time: '00:40:00' }];
    state.siResults = [
      { RaceNumber: '1', RaceTime: '00:50:00', CourseClass: 'Seniors', NumSplits: '1', Split: '00:25:00' },
      { RaceNumber: '2', RaceTime: '00:30:00', CourseClass: 'Juniors', NumSplits: '1', Split: '00:15:00' },
    ];
  };

  it('a Stopwatch course ignores its SI rows: the stopwatch time stands and nothing clashes', () => {
    setup('Stopwatch');
    const { seniors, juniors, warnings } = formatResults();
    assert.equal(seniors[0].time, '01:00:00');
    assert.equal(juniors[0].time, '00:40:00');
    assert.deepEqual(warnings, []);
  });

  it('decides per course: Seniors on Dibbers use SI, Juniors on a stopwatch do not', () => {
    setup('Dibbers', 'Stopwatch');
    const { seniors, juniors } = formatResults();
    assert.equal(seniors[0].time, '00:50:00');
    assert.equal(juniors[0].time, '00:40:00');
  });

  it('the Splits tab has no SI columns or rows for a non-Dibbers course', () => {
    setup('Stopwatch');
    const { seniors, juniors } = formatResults();
    assert.deepEqual(getSplitsRows(seniors, juniors), { maxSplits: 0, maxCp: 0, cpNumbers: [], cpLabels: {}, rows: [] });
  });
});

describe('results.js:formatResults — handicap mode', () => {
  it('places finishers by raw crossing time, not elapsed race time, once isHandicap is set', () => {
    state.event.isHandicap = true;
    state.entries = [entry(1), entry(2)];
    state.finishers = [
      { action: 'Start',  number: '1', time: '00:05:00' },
      { action: 'Start',  number: '2', time: '00:00:00' },
      { action: 'Finish', number: '1', time: '00:30:00' }, // elapsed 00:25:00 — faster, but crosses later
      { action: 'Finish', number: '2', time: '00:28:00' }, // elapsed 00:28:00 — slower, but crosses first
    ];
    const { seniors } = formatResults();
    assert.deepEqual(seniors.map(r => r.bibNumber), [2, 1]); // raw crossing order, not elapsed-time order
    assert.equal(seniors[0].time, '00:28:00');
    assert.equal(seniors[1].time, '00:25:00');
  });

  it('flags a DSQ once deviation exceeds the threshold, keeping their crossing position but dropping them from prizes', () => {
    state.event.isHandicap = true;
    state.event.handicapDsqThreshold = 10;
    state.entries = [
      entry(1, { predictedTime: '00:25:00' }),
      entry(2, { predictedTime: '00:10:00' }),
    ];
    state.finishers = [
      { action: 'Start',  number: '1', time: '00:00:00' },
      { action: 'Start',  number: '2', time: '00:00:00' },
      { action: 'Finish', number: '2', time: '00:24:00' }, // predicted 10:00, actual 24:00 — 140% over, DSQ, but crosses first
      { action: 'Finish', number: '1', time: '00:26:00' }, // predicted 25:00, actual 26:00 — 4% over, fine
    ];
    const { seniors, prizes, dsqPrizeRows } = formatResults();
    const bib2 = seniors.find(r => r.bibNumber === 2);
    const bib1 = seniors.find(r => r.bibNumber === 1);
    assert.equal(bib2.position, 1);     // still placed first — crossed the line first
    assert.equal(bib2.dsq, true);
    assert.equal(bib2.deviationPct, 140);
    assert.equal(bib1.dsq, false);
    assert.equal(bib1.deviationPct, 4);
    assert.ok(!prizes.some(p => p.bibNumber === 2)); // excluded from prizes despite 1st place
    assert.equal(dsqPrizeRows.length, 1);
    assert.equal(dsqPrizeRows[0].bibNumber, 2);
    assert.equal(dsqPrizeRows[0].section, 'Disqualified');
    assert.equal(dsqPrizeRows[0].category, 'Disqualified');
    assert.equal(dsqPrizeRows[0].deviationPct, 140);
    assert.equal(dsqPrizeRows[0].isJunior, false);
    assert.equal(dsqPrizeRows[0].recordBreaker, false);
  });

  it('carries deviationPct on prize rows in a handicap race', () => {
    state.event.isHandicap = true;
    state.event.handicapDsqThreshold = 50;
    state.entries = [entry(1, { predictedTime: '00:25:00' })];
    state.finishers = [
      { action: 'Start',  number: '1', time: '00:00:00' },
      { action: 'Finish', number: '1', time: '00:26:00' },
    ];
    const { prizes } = formatResults();
    const row = prizes.find(p => p.bibNumber === 1);
    assert.equal(row.deviationPct, 4);
  });

  it('returns an empty dsqPrizeRows array when nobody is disqualified', () => {
    state.entries = [entry(1)];
    state.finishers = [{ action: 'Finish', number: '1', time: '00:10:00' }];
    const { dsqPrizeRows } = formatResults();
    assert.deepEqual(dsqPrizeRows, []);
  });

  it('includes DSQ\'d juniors in dsqPrizeRows, ordered juniors-then-seniors by position', () => {
    state.event.isHandicap = true;
    state.event.handicapDsqThreshold = 10;
    state.entries = [
      entry(1, { predictedTime: '00:25:00' }),                                              // senior, DSQ
      entry(5, { course: 'Juniors', category: 'U12', predictedTime: '00:10:00' }),           // junior, DSQ
    ];
    state.finishers = [
      { action: 'Start',  number: '1', time: '00:00:00' },
      { action: 'Start',  number: '5', time: '00:00:00' },
      { action: 'Finish', number: '1', time: '00:40:00' }, // 60% over
      { action: 'Finish', number: '5', time: '00:20:00' }, // 100% over
    ];
    const { dsqPrizeRows } = formatResults();
    assert.deepEqual(dsqPrizeRows.map(r => r.bibNumber), [5, 1]); // junior before senior
    assert.equal(dsqPrizeRows[0].isJunior, true);
    assert.equal(dsqPrizeRows[0].entryCategory, 'U12');
    assert.equal(dsqPrizeRows[1].isJunior, false);
  });

  it('uses the SI punch\'s own FinishTime (time-of-day), not RaceTime, to order SI-timed handicap finishers', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.event.isHandicap = true;
    state.entries = [entry(1), entry(2)];
    state.siResults = [
      { RaceNumber: '1', RaceTime: '00:20:00', FinishTime: '19:30:00', CourseClass: 'Seniors' }, // slow elapsed, crosses first
      { RaceNumber: '2', RaceTime: '00:05:00', FinishTime: '19:35:00', CourseClass: 'Seniors' }, // fast elapsed, crosses later
    ];
    const { seniors } = formatResults();
    assert.deepEqual(seniors.map(r => r.bibNumber), [1, 2]);
  });
});

describe('results.js:getResultsForCourse', () => {
  it('filters by course and sorts by position', () => {
    const results = [
      { course: 'Seniors', position: 2 }, { course: 'Juniors', position: 1 }, { course: 'Seniors', position: 1 },
    ];
    assert.deepEqual(getResultsForCourse('Seniors', results).map(r => r.position), [1, 2]);
  });
});

describe('results.js:computeAvgTop10', () => {
  it('averages the top-10 finishers\' times, rounded to a whole second', () => {
    const results = [
      { position: 1, time: '01:00:00' },
      { position: 2, time: '01:02:00' },
      { position: 9999, time: 'DNF' }, // excluded
    ];
    assert.equal(computeAvgTop10(results), '01:01:00');
  });

  it('returns empty string when there are no timed finishers', () => {
    assert.equal(computeAvgTop10([]), '');
  });
});

describe('results.js:getSplitsRows', () => {
  it('returns an empty result when there are no SI splits and no mobile checkpoints', () => {
    assert.deepEqual(getSplitsRows([], []), { maxSplits: 0, maxCp: 0, cpNumbers: [], cpLabels: {}, rows: [] });
  });

  it('builds one row per SI result that carries splits, joined against the computed result', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.entries = [entry(1)];
    const seniorsResults = [{ bibNumber: '1', position: 1, name: 'Runner 1', club: 'Mercia FR', category: 'MSEN', time: '01:00:00' }];
    state.siResults = [{ RaceNumber: '1', RaceTime: '01:00:00', NumSplits: '1', Split: '00:30:00' }];
    const { maxSplits, rows } = getSplitsRows(seniorsResults, []);
    assert.equal(maxSplits, 1);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].bibNumber, 1);
    assert.equal(rows[0].club, 'Mercia FR');
    assert.equal(rows[0].splits[0].cumulative, '00:30:00');
    assert.equal(rows[0].finishTime.cumulative, '01:00:00');
  });

  // Same "flagged, not rejected" change as formatResults() above — a checkpoint sighting for a
  // bib with no matching Entry must still never reach the Splits tab: the explicit
  // `if (!entry) continue` below already handles it, this just locks that in.
  it('ignores a mobile checkpoint sighting for a bib with no matching entry', () => {
    state.entries = [entry(1)];
    const seniorsResults = [{ bibNumber: '1', position: 1, name: 'Runner 1', category: 'MSEN', time: '01:00:00' }];
    state.mobileCheckpoints = [
      { bibNumber: 1, cpTimes: { 1: '00:10:00' } },
      { bibNumber: 999, cpTimes: { 1: '00:12:00' } },
    ];
    const { rows } = getSplitsRows(seniorsResults, []);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].bibNumber, 1);
  });

  // No Finish file exists yet (validateAndCompute() no longer requires one), so computeCpTimes()
  // never had a device Start timestamp to compute an elapsed value against — cpTimes[n] is ''.
  // The Splits tab still wants *something*: it falls back to the crossing's own raw device
  // time-of-day (cpTimesOfDay) minus Event Settings' own scheduled start time for the bib's
  // course, rather than leaving the CP column blank until a Finish file eventually turns up.
  it('falls back to the event start time for the bib\'s course when a checkpoint has no device-anchored elapsed time', () => {
    state.entries = [entry(1)];
    state.event.startTime = '19:30:00';
    state.mobileCheckpoints = [
      { bibNumber: 1, cpTimes: { 1: '' }, cpTimesOfDay: { 1: '19:40:00' } },
    ];
    const { rows } = getSplitsRows([], []);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].cpTimes[1], '00:10:00');
  });

  it('uses the junior start time for a junior bib\'s own fallback', () => {
    state.entries = [entry(1, { course: 'Juniors', category: 'U12B' })];
    state.event.startTime = '19:30:00';
    state.event.juniorStartTime = '18:50:00';
    state.mobileCheckpoints = [
      { bibNumber: 1, cpTimes: { 1: '' }, cpTimesOfDay: { 1: '19:00:00' } },
    ];
    const { rows } = getSplitsRows([], []);
    assert.equal(rows[0].cpTimes[1], '00:10:00');
  });

  it('prefers the real device-anchored elapsed time over the event-start fallback when both exist', () => {
    state.entries = [entry(1)];
    state.event.startTime = '19:30:00';
    state.mobileCheckpoints = [
      { bibNumber: 1, cpTimes: { 1: '00:05:00' }, cpTimesOfDay: { 1: '19:40:00' } },
    ];
    const { rows } = getSplitsRows([], []);
    assert.equal(rows[0].cpTimes[1], '00:05:00'); // not the fallback's 00:10:00
  });

  it('leaves the CP column blank when neither a device-anchored elapsed time nor an event start time is available', () => {
    state.entries = [entry(1)];
    state.event.startTime = '';
    state.mobileCheckpoints = [
      { bibNumber: 1, cpTimes: { 1: '' }, cpTimesOfDay: { 1: '19:40:00' } },
    ];
    const { rows } = getSplitsRows([], []);
    assert.equal(rows[0].cpTimes[1], undefined);
  });

  it('still shows CP_RETIRE unchanged rather than trying to compute a fallback for it', () => {
    state.entries = [entry(1)];
    state.event.startTime = '19:30:00';
    state.mobileCheckpoints = [
      { bibNumber: 1, cpTimes: { 1: 'Retire' }, cpTimesOfDay: { 1: '19:40:00' } },
    ];
    const { rows } = getSplitsRows([], []);
    assert.equal(rows[0].cpTimes[1], 'Retire');
  });

  it('shows SI split data reached before retiring for a DNF bib, at the bottom of the list', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.entries = [entry(1), entry(2)];
    const seniorsResults = [
      { bibNumber: '1', position: 1, name: 'Runner 1', category: 'MSEN', time: '01:00:00' },
      { bibNumber: '2', position: 9999, name: 'Runner 2', category: 'MSEN', time: 'DNF' },
    ];
    state.siResults = [
      { RaceNumber: '1', RaceTime: '01:00:00', NumSplits: '1', Split: '00:30:00' },
      { RaceNumber: '2', RaceTime: '', Status: 'DNF', NumSplits: '1', Split: '00:20:00' },
    ];
    const { rows } = getSplitsRows(seniorsResults, []);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].bibNumber, 2);
    assert.equal(rows[1].status, 'dnf');
    assert.equal(rows[1].splits[0].cumulative, '00:20:00');
    assert.equal(rows[1].finishTime.cumulative, '');
  });

  // Matches real SI export data (e.g. data/mercia/master-public.json bibs 450_/470_): a DNF from
  // a mispunch (missed a control) still crossed the finish line, so RaceTime (elapsed) is blank
  // but FinishTime (time-of-day) is present — the finish leg is derived from FinishTime and the
  // event's own start time for the bib's course, same as the mobile-checkpoint fallback.
  it('shows the finish leg for a DNF who crossed the line but is DNF for another reason (e.g. a mispunch), derived from FinishTime', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.entries = [entry(1)];
    state.event.startTime = '11:05:00';
    const seniorsResults = [
      { bibNumber: '1', position: 9999, name: 'Runner 1', category: 'MSEN', time: 'DNF', course: 'Seniors' },
    ];
    state.siResults = [
      { RaceNumber: '1', RaceTime: '', FinishTime: '12:05:00', Status: 'Mispunch', NumSplits: '1', Split: '00:30:00' },
    ];
    const { rows } = getSplitsRows(seniorsResults, []);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'dnf');
    assert.equal(rows[0].splits[0].cumulative, '00:30:00');
    assert.equal(rows[0].finishTime.cumulative, '01:00:00');
  });

  // Real data has shown Event Settings' own start time can drift stale while SI's own per-row
  // StartTime stays correct — prefer SI's when the row carries one.
  it('prefers SI\'s own StartTime over Event Settings\' when computing a DNF\'s finish leg from FinishTime', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.entries = [entry(1)];
    state.event.startTime = '00:11:00'; // stale/wrong
    const seniorsResults = [
      { bibNumber: '1', position: 9999, name: 'Runner 1', category: 'MSEN', time: 'DNF', course: 'Seniors' },
    ];
    state.siResults = [
      { RaceNumber: '1', RaceTime: '', StartTime: '11:05:00', FinishTime: '12:05:00', Status: 'DNF', NumSplits: '1', Split: '00:30:00' },
    ];
    const { rows } = getSplitsRows(seniorsResults, []);
    assert.equal(rows[0].finishTime.cumulative, '01:00:00');
  });

  it('merges mobile CP times onto a DNF row that already has SI split data', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.entries = [entry(2)];
    const seniorsResults = [
      { bibNumber: '2', position: 9999, name: 'Runner 2', category: 'MSEN', time: 'DNF' },
    ];
    state.siResults = [
      { RaceNumber: '2', RaceTime: '', Status: 'DNF', NumSplits: '1', Split: '00:20:00' },
    ];
    state.mobileCheckpoints = [{ bibNumber: 2, cpTimes: { 1: '00:10:00' } }];
    const { rows } = getSplitsRows(seniorsResults, []);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].splits[0].cumulative, '00:20:00');
    assert.equal(rows[0].cpTimes[1], '00:10:00');
  });

  it('includes a DNF with no checkpoint sighting at all, at the bottom of the list', () => {
    state.event.timingMethod = 'Dibbers'; state.event.juniorTimingMethod = 'Dibbers'; // SI results only count on a Dibbers course
    state.entries = [entry(1), entry(2)];
    const seniorsResults = [
      { bibNumber: '1', position: 1, name: 'Runner 1', category: 'MSEN', time: '01:00:00' },
      { bibNumber: '2', position: 9999, name: 'Runner 2', category: 'MSEN', time: 'DNF' },
    ];
    state.siResults = [{ RaceNumber: '1', RaceTime: '01:00:00', NumSplits: '1', Split: '00:30:00' }];
    const { rows } = getSplitsRows(seniorsResults, []);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].bibNumber, 1);
    assert.equal(rows[1].bibNumber, 2);
    assert.equal(rows[1].status, 'dnf');
  });

  it('does not duplicate a DNF already surfaced via a checkpoint sighting', () => {
    state.entries = [entry(2)];
    const seniorsResults = [
      { bibNumber: '2', position: 9999, name: 'Runner 2', category: 'MSEN', time: 'DNF' },
    ];
    state.finishers = [{ number: '2', action: 'DNF', time: '' }];
    state.mobileCheckpoints = [{ bibNumber: 2, cpTimes: { 1: '00:10:00' } }];
    const { rows } = getSplitsRows(seniorsResults, []);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].bibNumber, 2);
    assert.equal(rows[0].status, 'dnf');
    assert.equal(rows[0].cpTimes[1], '00:10:00');
  });
});
