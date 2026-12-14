'use strict';

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { state } from '../js/state.js';
import { installLocalStorageMock, installWindowMock } from './helpers/mock-browser.js';
import {
  manualCountedAt, addManualCount, closedState, closeBib, uncloseBib, isSlipPrinted, markSlipPrinted,
  grantedSlots, isGranted, grantVisit, revokeVisit, clearProgressAdjust,
} from '../js/progress-adjust.js';
import { buildProgressRows, applyComputedResults } from '../js/mobile-files-progress.js';

// js/progress-adjust.js: the operator's own manual corrections to the Progress tab (state.progressAdjust),
// which Update Progress never rebuilds.

const T1 = new Date(2026, 7, 30, 9, 40, 0);
const T2 = new Date(2026, 7, 30, 9, 50, 0);

beforeEach(() => {
  installLocalStorageMock();
  installWindowMock();
  state.progressAdjust = [];
  state.mobileProgress = []; state.mobileCheckpoints = []; state.mobileBeaconOps = [];
  state.finishers = []; state.siResults = [];
  state.event = { date: '30/08/2026', startTime: '09:00:00', juniorStartTime: '', juniorLimit: 'None', timingMethod: 'Beacons' };
  state.entries = [
    { bibNumber: '1', name: 'Alice', category: 'MSEN', course: 'Seniors', dibberNumber: 11 },
    { bibNumber: '2', name: 'Bob',   category: 'MSEN', course: 'Seniors', dibberNumber: 12 },
  ];
});
afterEach(() => { state.event = {}; });

describe('progress-adjust.js: manual count', () => {
  it('records a count once, with a phone-style timestamp', async () => {
    await addManualCount(1, T1);
    await addManualCount(1, T2);
    assert.equal(manualCountedAt(1), '2026/08/30 09:40:00');
    assert.equal(state.progressAdjust.filter(r => r.kind === 'count').length, 1);
    assert.equal(manualCountedAt(2), '');
  });

  it('stands in for a Count-mode sighting on the Progress tab, and clears "not seen"', async () => {
    // Count mode ran (another beacon counted) but not for bib 2's beacon: it reads "not seen"...
    state.mobileBeaconOps = [{ beaconNumber: 11, countedAt: '2026/08/30 08:50:00' }];
    assert.equal(buildProgressRows().find(r => r.bibNumber === 2).beaconCountNotSeen, true);
    // ...until the operator counts it by hand.
    await addManualCount(2, T1);
    const row = buildProgressRows().find(r => r.bibNumber === 2);
    assert.equal(row.beaconCountedAt, '2026/08/30 09:40:00');
    assert.equal(row.beaconCountedManual, true);
    assert.equal(row.beaconCountNotSeen, false);
  });

  it('never overrides a genuine Count-mode sighting', async () => {
    state.mobileBeaconOps = [{ beaconNumber: 11, countedAt: '2026/08/30 08:50:00' }];
    await addManualCount(1, T1);
    const row = buildProgressRows().find(r => r.bibNumber === 1);
    assert.equal(row.beaconCountedAt, '2026/08/30 08:50:00');
    assert.equal(row.beaconCountedManual, false);
  });

  it('ignores a count for a runner whose course is not beacon-timed', async () => {
    state.event.timingMethod = 'Stopwatch';
    await addManualCount(1, T1);
    assert.equal(buildProgressRows().find(r => r.bibNumber === 1).beaconCountedAt, '');
  });
});

describe('progress-adjust.js: closed state', () => {
  it('is open with nothing recorded, and closed when the Close phone has the beacon', () => {
    assert.equal(closedState(1, '').closed, false);
    const c = closedState(1, '2026/08/30 09:30:00');
    assert.deepEqual([c.closed, c.source, c.key], [true, 'beacon', 'b:2026/08/30 09:30:00']);
  });

  it('a manual close stands, and keys on its own time', async () => {
    await closeBib(2, T1);
    const c = closedState(2, '');
    assert.deepEqual([c.closed, c.source, c.at], [true, 'manual', '2026/08/30 09:40:00']);
    assert.match(c.key, /^m:\d+-\d+$/); // unique per close, not just per second
  });

  it('an unclose reopens a manual close', async () => {
    await closeBib(2, T1);
    await uncloseBib(2, '', T2);
    assert.equal(closedState(2, '').closed, false);
  });

  it('an unclose reopens a beacon close, until the Close phone records a DIFFERENT close', async () => {
    await uncloseBib(1, '2026/08/30 09:30:00', T1);
    assert.equal(closedState(1, '2026/08/30 09:30:00').closed, false);
    const again = closedState(1, '2026/08/30 09:45:00');
    assert.deepEqual([again.closed, again.source], [true, 'beacon']);
  });

  it('closing again after an unclose is a new close, so its slip prints again', async () => {
    await closeBib(2, T1);
    const first = closedState(2, '').key;
    await markSlipPrinted(2, first, T1);
    await uncloseBib(2, '', T2);
    await closeBib(2, new Date(2026, 7, 30, 10, 0, 0));
    const second = closedState(2, '').key;
    assert.notEqual(second, first);
    assert.equal(isSlipPrinted(2, first), true);
    assert.equal(isSlipPrinted(2, second), false);
  });

  it('shows on the Progress tab rows', async () => {
    await closeBib(2, T1);
    state.mobileBeaconOps = [{ beaconNumber: 11, closedAt: '2026/08/30 09:30:00', batteryPercent: 80 }];
    const rows = buildProgressRows();
    assert.equal(rows.find(r => r.bibNumber === 1).closedState.source, 'beacon');
    assert.equal(rows.find(r => r.bibNumber === 2).closedState.source, 'manual');
  });
});

describe('progress-adjust.js: printed slips', () => {
  it('remembers a slip is printed once, per close key', async () => {
    assert.equal(isSlipPrinted(1, 'b:x'), false);
    await markSlipPrinted(1, 'b:x');
    await markSlipPrinted(1, 'b:x');
    assert.equal(isSlipPrinted(1, 'b:x'), true);
    assert.equal(isSlipPrinted(1, 'b:y'), false);
    assert.equal(isSlipPrinted(2, 'b:x'), false);
    assert.equal(state.progressAdjust.length, 1);
  });
});

describe('progress-adjust.js: granted visits', () => {
  it('grants and revokes one visit of one checkpoint, independently of the others', async () => {
    await grantVisit(1, 2, 1);
    await grantVisit(1, 2, 2);
    await grantVisit(1, 3, 1);
    assert.deepEqual([...grantedSlots(1)].sort(), ['2#1', '2#2', '3#1']);
    await revokeVisit(1, 2, 1);
    assert.equal(isGranted(1, 2, 1), false);
    assert.equal(isGranted(1, 2, 2), true);
    assert.equal(isGranted(2, 2, 2), false);
  });

  it('a repeated grant is stored once', async () => {
    await grantVisit(1, 2);
    await grantVisit(1, 2);
    assert.equal(state.progressAdjust.length, 1);
  });
});

describe('progress-adjust.js: survives Update Progress', () => {
  it('applyComputedResults rebuilds the derived tables but leaves every manual adjustment alone', async () => {
    await addManualCount(1, T1);
    await closeBib(2, T1);
    await grantVisit(1, 2, 1);
    await markSlipPrinted(2, 'm:x');
    const before = JSON.stringify(state.progressAdjust);
    await applyComputedResults([{ action: 'Finish', number: 1, time: '00:20:00' }], new Map(), []);
    assert.equal(JSON.stringify(state.progressAdjust), before);
    assert.equal(buildProgressRows().find(r => r.bibNumber === 1).beaconCountedManual, true);
  });

  it('only Clear previous event (clearProgressAdjust) empties them', async () => {
    await addManualCount(1, T1);
    await clearProgressAdjust();
    assert.deepEqual(state.progressAdjust, []);
  });
});
