'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { state } from '../js/state.js';
import { installLocalStorageMock, installWindowMock } from './helpers/mock-browser.js';
import { cpHeardFrom, getCpHeard, setCpHeard, clearCpHeard } from '../js/cp-heard.js';
import { applyComputedResults, clearProgressData } from '../js/mobile-files-progress.js';

// js/cp-heard.js: how far each checkpoint's phones have been heard from (the newest line held, a Ping
// included; with several phones the oldest of their newest), kept in this browser and emptied with the
// progress data.

beforeEach(() => {
  installLocalStorageMock(); installWindowMock();
  state.mobileProgress = []; state.mobileCheckpoints = []; state.mobileBeaconOps = []; state.progressAdjust = [];
});

const line = (n, ts, action = 'Bib') => ({ lineNumber: n, timestamp: ts, action });

describe('cpHeardFrom', () => {
  it('is the time of day of the newest line held from the checkpoint, a Ping included', () => {
    const buckets = new Map([[3, [{ lines: [line(1, '2026/08/30 09:10:00'), line(2, '2026/08/30 09:25:30', 'Ping')] }]]]);
    assert.deepEqual(cpHeardFrom(buckets), { 3: '09:25:30' });
  });

  it('with several phones at one checkpoint it is the OLDEST of their newest lines', () => {
    const buckets = new Map([[2, [
      { lines: [line(1, '2026/08/30 09:40:00')] },
      { lines: [line(1, '2026/08/30 09:15:00', 'Ping')] },
    ]]]);
    assert.deepEqual(cpHeardFrom(buckets), { 2: '09:15:00' });
  });

  it('leaves out a checkpoint none of whose phones has a usable timestamp, and copes with no buckets', () => {
    assert.deepEqual(cpHeardFrom(new Map([[4, [{ lines: [line(1, 'garbage')] }]]])), {});
    assert.deepEqual(cpHeardFrom(null), {});
    assert.deepEqual(cpHeardFrom(new Map([[5, [{ lines: [] }]]])), {});
  });
});

describe('the stored figures', () => {
  it('round-trip, write only when changed, and clear', () => {
    assert.deepEqual(getCpHeard(), {});
    assert.equal(setCpHeard({ 1: '09:00:00' }), true);
    assert.equal(setCpHeard({ 1: '09:00:00' }), false);
    assert.deepEqual(getCpHeard(), { 1: '09:00:00' });
    clearCpHeard();
    assert.deepEqual(getCpHeard(), {});
  });

  it('applyComputedResults keeps them on every run, even one that changes nothing else (a Ping)', async () => {
    const rows = [{ action: 'Finish', number: 1, time: '00:20:00' }];
    await applyComputedResults(rows, new Map(), [], new Map(), new Map(), new Map(), new Map(), { 2: '09:10:00' });
    assert.deepEqual(getCpHeard(), { 2: '09:10:00' });
    // The identical rebuild with a later Ping: nothing to write to the dataset, but the figure still moves on.
    await applyComputedResults(rows, new Map(), [], new Map(), new Map(), new Map(), new Map(), { 2: '09:11:00' });
    assert.deepEqual(getCpHeard(), { 2: '09:11:00' });
  });

  it('clearProgressData (Clear Progress, Clear previous event, a dataset load) empties them', async () => {
    setCpHeard({ 1: '09:00:00' });
    await clearProgressData();
    assert.deepEqual(getCpHeard(), {});
  });
});
