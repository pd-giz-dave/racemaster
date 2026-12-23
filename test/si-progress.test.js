'use strict';

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { state } from '../js/state.js';
import { installLocalStorageMock, installWindowMock } from './helpers/mock-browser.js';
import { siProgressFor, siLastSeenCheckpoint } from '../js/si-progress.js';
import { buildProgressRows } from '../js/mobile-files-progress.js';
import { buildSplitsSlipData } from '../js/splits-slip-data.js';

// js/si-progress.js: the SI results' start, checkpoint and finish times, used for Safety Check's Last CP on a Dibbers
// course only. The Progress tab and the splits slip never use them: SI results only arrive after the event.

const siRow = (bib, extra = {}) => ({
  RaceNumber: String(bib), 'Name (Free Format)': 'X', Category: 'MSEN', Club: 'C', CourseClass: 'Seniors',
  RaceTime: '00:45:00', Position: '1', Status: '', StartTime: '09:00:00', FinishTime: '09:45:00',
  NumSplits: '2', Split: '00:12:00', Split_2: '00:30:00', ...extra,
});

beforeEach(() => {
  installLocalStorageMock();
  installWindowMock();
  state.event = { name: 'Race', date: '30/08/2026', startTime: '09:00:00', juniorStartTime: '', juniorLimit: 'None', timingMethod: 'Dibbers', courseDef: '', juniorCourseDef: '' };
  state.entries = [
    { bibNumber: '1', name: 'Alice', club: 'Hawks', category: 'FSEN', course: 'Seniors', dibberNumber: 11 },
    { bibNumber: '2', name: 'Bob', club: 'Owls', category: 'MSEN', course: 'Seniors', dibberNumber: 12 },
  ];
  state.finishers = []; state.siResults = []; state.progressAdjust = [];
  state.mobileProgress = []; state.mobileCheckpoints = []; state.mobileBeaconOps = [];
});
afterEach(() => { state.event = {}; });

describe('si-progress.js:siProgressFor', () => {
  it('is null for a bib with no SI row, or nothing usable in it', () => {
    assert.equal(siProgressFor(1), null);
    state.siResults = [siRow(2)];
    assert.equal(siProgressFor(1), null);
    state.siResults = [{ RaceNumber: '1', StartTime: '', FinishTime: '', NumSplits: '0' }];
    assert.equal(siProgressFor(1), null);
  });

  it('gives SI\'s own start and finish times of day, and each control as an elapsed time and a time of day', () => {
    state.siResults = [siRow(1)];
    assert.deepEqual(siProgressFor(1), {
      startTod: '09:00:00', finishTod: '09:45:00',
      cps: { 1: { elapsed: '00:12:00', tod: '09:12:00' }, 2: { elapsed: '00:30:00', tod: '09:30:00' } },
    });
  });

  it('counts from SI\'s own StartTime, not the scheduled start', () => {
    state.siResults = [siRow(1, { StartTime: '09:05:00' })];
    assert.equal(siProgressFor(1).cps[1].tod, '09:17:00');
  });

  it('with no StartTime in the row, counts from the course\'s scheduled start but shows no start of its own', () => {
    state.siResults = [siRow(1, { StartTime: '' })];
    const r = siProgressFor(1);
    assert.equal(r.startTod, '');
    assert.equal(r.cps[1].tod, '09:12:00');
  });

  it('works the finish out from the start and RaceTime when FinishTime is blank', () => {
    state.siResults = [siRow(1, { FinishTime: '' })];
    assert.equal(siProgressFor(1).finishTod, '09:45:00');
  });

  it('leaves a control with no usable time out, and a DNF with no RaceTime shows only what it has', () => {
    state.siResults = [siRow(1, { Split_2: '', RaceTime: '', Status: 'mp', FinishTime: '09:50:00' })];
    const r = siProgressFor(1);
    assert.deepEqual(Object.keys(r.cps), ['1']);
    assert.equal(r.finishTod, '09:50:00');
  });

  it('takes control N as the Nth position of the runner\'s course definition, keyed like the course columns', () => {
    state.event.courseDef = 's-cp3-cp1-f';
    state.siResults = [siRow(1)];
    assert.deepEqual(Object.keys(siProgressFor(1).cps), ['3#1', '1#1']);
    assert.equal(siProgressFor(1).cps['3#1'].elapsed, '00:12:00');
  });

  it('ignores controls beyond the end of the course definition', () => {
    state.event.courseDef = 's-cp1-f';
    state.siResults = [siRow(1)];
    assert.deepEqual(Object.keys(siProgressFor(1).cps), ['1#1']);
  });
});

describe('si-progress.js: SI results on other timing methods and in the live views', () => {
  it('ignores SI results unless the runner\'s course is Dibbers-timed', () => {
    state.siResults = [siRow(1)];
    assert.notEqual(siProgressFor(1), null);
    assert.notEqual(siLastSeenCheckpoint(1), null);
    for (const method of ['Stopwatch', 'Beacons']) {
      state.event.timingMethod = method;
      assert.equal(siProgressFor(1), null, method);
      assert.equal(siLastSeenCheckpoint(1), null, method);
    }
  });

  it('decides per course: Seniors on Dibbers use SI, Juniors on a stopwatch do not', () => {
    state.event.juniorLimit = 'U16'; state.event.juniorTimingMethod = 'Stopwatch';
    state.entries.push({ bibNumber: '3', name: 'Cy', club: 'Kites', category: 'MU14', course: 'Juniors', dibberNumber: 13 });
    state.siResults = [siRow(1), siRow(3, { CourseClass: 'Juniors' })];
    assert.notEqual(siProgressFor(1), null);
    assert.equal(siProgressFor(3), null);
  });

  it('a Progress row never carries SI times, even on a Dibbers course', () => {
    state.siResults = [siRow(1)];
    const row = buildProgressRows().find(r => r.bibNumber === 1);
    assert.equal(row.siTimes, undefined);
    assert.equal(row.startTimeOfDay, '');
    assert.equal(row.finishTimeOfDay, '');
    assert.deepEqual(row.cpTimesOfDay, {});
  });

  it('the splits slip never lists SI start, finish or controls', () => {
    state.siResults = [siRow(1)];
    const d = buildSplitsSlipData(1);
    assert.deepEqual(d.cps, []);
    assert.equal(d.finishTimeOfDay, '');
    assert.equal(d.startTimeOfDay, '09:00:00'); // the Event Settings start, not SI's StartTime
  });
});

describe('si-progress.js:siLastSeenCheckpoint', () => {
  it('is the control with the longest elapsed time, with its time of day', () => {
    state.siResults = [siRow(1)];
    assert.deepEqual(siLastSeenCheckpoint(1), { cp: 2, time: '00:30:00', timeOfDay: '09:30:00' });
  });

  it('reports the checkpoint number, not the course position key, when a course is defined', () => {
    state.event.courseDef = 's-cp3-cp1-f';
    state.siResults = [siRow(1)];
    assert.equal(siLastSeenCheckpoint(1).cp, 1);
  });

  it('is null for a bib with no SI row or no controls', () => {
    assert.equal(siLastSeenCheckpoint(1), null);
    state.siResults = [siRow(1, { NumSplits: '0', Split: '', Split_2: '' })];
    assert.equal(siLastSeenCheckpoint(1), null);
  });
});
