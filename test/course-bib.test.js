'use strict';

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { state } from '../js/state.js';
import { installLocalStorageMock, installWindowMock } from './helpers/mock-browser.js';
import { builtinFRARows } from '../js/categories.js';
import { formatResults, getSplitsRows } from '../js/results.js';
import { cpColumns, courseDefFor, evaluateBib, unreportedPositions, courseSlots } from '../js/course-bib.js';
import { grantVisit } from '../js/progress-adjust.js';

// js/course-bib.js and the course rules in js/results.js: a text course definition from Event Settings turns a
// missed compulsory checkpoint into a DSQ, takes excluded time off the runner's time, and gives the Splits
// tab one column per course position.

// results-html.js pulls in ui.js, which attaches a document listener at load: give it a stub, then import.
installWindowMock();
globalThis.document ??= { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
const { buildSplitsColumns, buildSplitsBodyHTML, buildSeniorsBodyHTML } = await import('../js/forms/results-html.js');

const COURSE = 's-cp1-cp2-2-cp3-cp2-f'; // out to cp3 and back through cp2; up to 2 minutes of the cp2->cp3 leg not counted

beforeEach(() => {
  installLocalStorageMock(); installWindowMock();
  state.entries = [];
  state.finishers = [];
  state.mobileProgress = [];
  state.mobileCheckpoints = [];
  state.progressAdjust = [];
  state.siResults = [];
  state.helpers = [];
  state.people = [];
  state.finishNumbersMap = {};
  state.categories = builtinFRARows();
  state.event = {
    date: '15/06/2026', startTime: '09:00:00', juniorStartTime: '', juniorLimit: 'None', timingMethod: 'Stopwatch',
    prizeDepthOverall: 3, prizeDepthPerCategory: 1, juniorPrizeDepthPerCategory: 6, courseDef: COURSE, juniorCourseDef: '',
  };
});
afterEach(() => { state.event = {}; });

const entry = (bib, extra = {}) => ({ bibNumber: String(bib), name: `Runner ${bib}`, category: 'MSEN', course: 'Seniors', gender: 'Male', ...extra });
const finish = (bib, time) => ({ action: 'Finish', number: String(bib), time });

// A runner's crossings: cp1 at 10:00, cp2 at 20:00 (out) and 50:00 (back), cp3 at 21:30 (90s after cp2).
function fullRun(bib, { skipCp3 = false } = {}) {
  const tod = (m, s = 0) => `09:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  const cpTimes = { 1: '00:10:00', 2: '00:20:00', 3: '00:21:30' };
  const cpTimesOfDay = { 1: tod(10), 2: tod(20), 3: tod(21, 30) };
  if (skipCp3) { delete cpTimes[3]; delete cpTimesOfDay[3]; }
  return { bibNumber: bib, cpTimes, cpTimesOfDay, cpVisits: { 2: [{ tod: tod(20), elapsed: '00:20:00' }, { tod: tod(50), elapsed: '00:50:00' }] } };
}

describe('course-bib.js: definitions and columns', () => {
  it('courseDefFor gives the parsed definition per course, null when empty or invalid', () => {
    assert.equal(courseDefFor('Seniors').positions.length, 4);
    assert.equal(courseDefFor('Juniors'), null);
    state.event.courseDef = 's-cp1-cp1-f';
    assert.equal(courseDefFor('Seniors'), null);
  });

  it('with no course defined, the columns are the CP numbers that have data', () => {
    state.event.courseDef = '';
    state.mobileCheckpoints = [{ bibNumber: 1, cpTimes: { 2: 'x', 1: 'y' } }];
    assert.deepEqual(cpColumns(), { keys: [1, 2], labels: {} });
  });

  it('with a course, one column per position in course order even with no data, repeats labelled CPn(#)', () => {
    const { keys, labels } = cpColumns();
    assert.deepEqual(keys, ['1#1', '2#1', '3#1', '2#2']);
    assert.deepEqual(keys.map(k => labels[k]), ['CP1', 'CP2(1)', 'CP3', 'CP2(2)']);
  });

  it('a CP with data that no course mentions follows as a plain column', () => {
    state.mobileCheckpoints = [{ bibNumber: 1, cpTimes: { 9: '00:05:00' } }];
    assert.deepEqual(cpColumns().keys, ['1#1', '2#1', '3#1', '2#2', 9]);
  });

  it('unreportedPositions lists course checkpoints nobody has a crossing for', () => {
    state.mobileCheckpoints = [{ bibNumber: 1, cpTimes: { 1: '00:10:00', 2: '00:20:00' } }];
    assert.deepEqual(unreportedPositions('Seniors'), ['CP3']);
  });
});

describe('results.js: course rules in formatResults', () => {
  it('takes the excluded time off the runner\'s time and re-ranks on the corrected times', () => {
    state.entries = [entry(1), entry(2)];
    state.finishers = [finish(1, '01:00:00'), finish(2, '01:00:20')];
    // Runner 1 spends 90s on the cp2->cp3 leg: all of it excluded -> 00:58:30.
    // Runner 2 spends 4 minutes on it: only the 2 minute allowance is excluded -> 00:58:20, which beats runner 1
    // even though their raw finish was 20s later.
    const slowCp3 = { ...fullRun(2), cpTimes: { 1: '00:10:00', 2: '00:20:00', 3: '00:24:00' }, cpTimesOfDay: { 1: '09:10:00', 2: '09:20:00', 3: '09:24:00' } };
    state.mobileCheckpoints = [fullRun(1), slowCp3];
    const { seniors } = formatResults();
    assert.deepEqual(seniors.map(r => [r.bibNumber, r.time]), [[2, '00:58:20'], [1, '00:58:30']]);
  });

  it('a missed compulsory checkpoint is a DSQ: unplaced, labelled DSQ, with the reason', () => {
    state.entries = [entry(1), entry(2)];
    state.finishers = [finish(1, '01:00:00'), finish(2, '00:50:00')];
    state.mobileCheckpoints = [fullRun(1), fullRun(2, { skipCp3: true })];
    const { seniors } = formatResults();
    const dsq = seniors.find(r => r.bibNumber === '2');
    assert.equal(dsq.position, 9999);
    assert.equal(dsq.time, 'DSQ');
    assert.equal(dsq.courseDsq, true);
    assert.equal(dsq.dsqReason, 'Missed CP3');
    assert.equal(seniors.find(r => r.bibNumber === 1).position, 1); // the faster DSQ does not take position 1
    assert.equal(seniors.find(r => r.bibNumber === 1).inCatPos, 1);
  });

  it('a runner with a recorded Finish only: nobody is DSQ\'d for a checkpoint nobody has any crossing at', () => {
    state.entries = [entry(1)];
    state.finishers = [finish(1, '01:00:00')];
    state.mobileCheckpoints = [fullRun(1, { skipCp3: true })]; // only runner, cp3 has zero crossings from anyone
    const { seniors, warnings } = formatResults();
    assert.equal(seniors[0].position, 1);
    assert.ok(warnings.some(w => /nothing has been recorded at CP3/.test(w)));
  });

  it('a granted checkpoint clears the DSQ', () => {
    state.entries = [entry(1), entry(2)];
    state.finishers = [finish(1, '01:00:00'), finish(2, '00:50:00')];
    state.mobileCheckpoints = [fullRun(1), fullRun(2, { skipCp3: true })];
    grantVisit(2, 3, 1);
    const { seniors } = formatResults();
    assert.equal(seniors.find(r => r.bibNumber === '2' || r.bibNumber === 2).position, 1);
  });

  it('no course definition: nothing changes', () => {
    state.event.courseDef = '';
    state.entries = [entry(1)];
    state.finishers = [finish(1, '01:00:00')];
    state.mobileCheckpoints = [fullRun(1, { skipCp3: true })];
    assert.equal(formatResults().seniors[0].time, '01:00:00');
  });

  it('the results table labels a course DSQ as DSQ, not DNF', () => {
    state.entries = [entry(1)];
    state.finishers = [finish(1, '01:00:00')];
    state.mobileCheckpoints = [fullRun(1, { skipCp3: true }), { bibNumber: 7, cpTimes: { 3: '00:30:00' } }];
    const html = buildSeniorsBodyHTML(formatResults().seniors);
    assert.match(html, /results-dsq-badge" title="Missed CP3">DSQ/);
    assert.doesNotMatch(html, />DNF</);
  });
});

describe('results.js: course columns in getSplitsRows', () => {
  it('fills each position from the evaluation, net of excluded time, with repeat visits in their own column', () => {
    state.entries = [entry(1)];
    state.finishers = [finish(1, '01:00:00')];
    state.mobileCheckpoints = [fullRun(1)];
    const { seniors, juniors } = formatResults();
    const { cpNumbers, cpLabels, rows } = getSplitsRows(seniors, juniors);
    assert.deepEqual(cpNumbers, ['1#1', '2#1', '3#1', '2#2']);
    assert.deepEqual(cpNumbers.map(k => cpLabels[k]), ['CP1', 'CP2(1)', 'CP3', 'CP2(2)']);
    assert.equal(rows[0].cpTimes['1#1'], '00:10:00');
    assert.equal(rows[0].cpTimes['2#1'], '00:20:00');
    assert.equal(rows[0].cpTimes['3#1'], '00:20:00'); // 00:21:30 less the 90s excluded on cp2->cp3
    assert.equal(rows[0].cpTimes['2#2'], '00:48:30'); // 00:50:00 less the same 90s (the way back has no allowance)
  });

  it('a DSQ runner has a dsq row with their missed positions blank', () => {
    state.entries = [entry(1), entry(2)];
    state.finishers = [finish(1, '01:00:00'), finish(2, '00:50:00')];
    state.mobileCheckpoints = [fullRun(1), fullRun(2, { skipCp3: true })];
    const { seniors, juniors } = formatResults();
    const { rows } = getSplitsRows(seniors, juniors);
    const r2 = rows.find(r => r.bibNumber === 2);
    assert.equal(r2.status, 'dsq');
    assert.equal(r2.cpTimes['3#1'], undefined);
  });

  it('a granted position shows Granted', () => {
    state.entries = [entry(1)];
    state.finishers = [finish(1, '01:00:00')];
    state.mobileCheckpoints = [fullRun(1, { skipCp3: true }), { bibNumber: 7, cpTimes: { 3: '00:30:00' } }];
    grantVisit(1, 3, 1);
    const { seniors, juniors } = formatResults();
    const { rows } = getSplitsRows(seniors, juniors);
    assert.equal(rows.find(r => r.bibNumber === 1).cpTimes['3#1'], 'Granted');
  });

  it('an SI race shows its split columns only, the beacon columns are not repeated after them', () => {
    const cols = buildSplitsColumns(3, ['1', '2', '3'], {});
    assert.deepEqual(cols.map(c => c.id).filter(id => /^(split|cp)_/.test(id)), ['split_1', 'split_2', 'split_3']);
    const row = { position: 1, bibNumber: 1, name: 'x', club: '', category: '', splits: [{ cumulative: '00:10:00' }, { cumulative: '00:20:00' }, { cumulative: '00:30:00' }], finishTime: { cumulative: '00:40:00' }, cpTimes: { 1: '00:11:00', 2: '00:21:00', 3: '00:31:00' } };
    const html = buildSplitsBodyHTML([row], 3, ['1', '2', '3']);
    assert.equal((html.match(/<td/g) || []).length, 5 + 3 + 1, 'position, bib, name, club, cat, three splits, finish');
    assert.ok(!html.includes('00:11:00'));
  });

  it('a beacon race (no SI splits) still shows its checkpoint columns', () => {
    const cols = buildSplitsColumns(0, ['1', '2'], {});
    assert.deepEqual(cols.filter(c => c.id.startsWith('cp_')).map(c => c.label), ['CP1', 'CP2']);
  });

  it('the column headers and DSQ label render', () => {
    const cols = buildSplitsColumns(0, ['2#1', '2#2'], { '2#1': 'CP2(1)', '2#2': 'CP2(2)' });
    assert.deepEqual(cols.filter(c => c.id.startsWith('cp_')).map(c => c.label), ['CP2(1)', 'CP2(2)']);
    const html = buildSplitsBodyHTML([{ position: Number.MAX_SAFE_INTEGER, bibNumber: 2, name: 'x', club: '', category: '', splits: [], finishTime: {}, cpTimes: {}, status: 'dsq' }], 0, ['2#1']);
    assert.match(html, /<td>DSQ<\/td>/);
  });
});

describe('course-bib.js: courseSlots (Progress tab)', () => {
  it('marks a missed position grantable once the runner has finished or been seen later', () => {
    state.entries = [entry(1)];
    state.mobileCheckpoints = [fullRun(1, { skipCp3: true })];
    const slots = courseSlots(1, true);
    assert.equal(slots['3#1'].status, 'missing');
    assert.equal(slots['3#1'].grantable, true);
    assert.equal(slots['1#1'].status, 'ok');
  });

  it('a position the runner has not reached yet is not grantable', () => {
    state.entries = [entry(1)];
    state.mobileCheckpoints = [{ bibNumber: 1, cpTimes: { 1: '00:10:00' }, cpTimesOfDay: { 1: '09:10:00' } }];
    const slots = courseSlots(1, false);
    assert.equal(slots['2#1'].grantable, false);
  });

  it('evaluateBib is null for a bib with no course definition', () => {
    state.event.courseDef = '';
    state.entries = [entry(1)];
    assert.equal(evaluateBib(1), null);
  });
});
