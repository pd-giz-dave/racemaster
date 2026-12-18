'use strict';

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { state } from '../js/state.js';
import { installLocalStorageMock, installWindowMock } from './helpers/mock-browser.js';
import { builtinFRARows } from '../js/categories.js';
import { setCpHeard } from '../js/cp-heard.js';
import { doubtfulKeys, doubtfulCps, CP_HEARD_GRACE_RATIO, CP_HEARD_MIN_GRACE_SECS } from '../js/cp-doubt.js';

// js/cp-doubt.js: which checkpoints a closed runner's slip prints as ??? - those with no crossing that the
// runner went on past, until that checkpoint's phones have been heard from beyond when they would have been there.

const T = (h, m = 0, s = 0) => h * 3600 + m * 60 + s;

describe('doubtfulKeys (the pure rule)', () => {
  const stops = (missTod = null) => [
    { key: 'start', cp: null, tod: T(9), candidate: false },
    { key: 1, cp: '1', tod: T(9, 10), candidate: false },
    { key: 2, cp: '2', tod: missTod, candidate: true },
    { key: 3, cp: '3', tod: T(9, 30), candidate: false },
    { key: 'finish', cp: null, tod: T(9, 40), candidate: false },
  ];

  it('is in doubt with no figure at all for that checkpoint (nobody has reported)', () => {
    assert.deepEqual(doubtfulKeys(stops(), {}), [2]);
  });

  // What the runner's time neighbours say: they would be at CP2 at 09:20, over a 10 minute leg (grace 50% = 5 min).
  const neighbours = (predicted = T(9, 20), leg = T(0, 10)) => () => ({ predicted, leg });

  it('with time neighbours, is in doubt until the checkpoint has been heard from past their predicted arrival plus 50% of their leg', () => {
    const need = T(9, 20) + CP_HEARD_GRACE_RATIO * T(0, 10); // 09:25
    assert.deepEqual(doubtfulKeys(stops(), { 2: T(9, 20) }, neighbours()), [2]);
    assert.deepEqual(doubtfulKeys(stops(), { 2: need - 1 }, neighbours()), [2]);
    assert.deepEqual(doubtfulKeys(stops(), { 2: need }, neighbours()), []);
  });

  it('a long leg earns a long grace and a short one only the floor (the pace of the runners around them sets it)', () => {
    // 40 minute leg: grace 20 min, so 09:40 is needed (the runner reached CP3 at 09:30, which caps it - see below)
    const wide = stops(); wide[3].tod = null; wide[4].tod = null; // nothing after: the cap does not apply
    assert.deepEqual(doubtfulKeys(wide, { 2: T(9, 39) }, neighbours(T(9, 20), T(0, 40))), [2]);
    assert.deepEqual(doubtfulKeys(wide, { 2: T(9, 40) }, neighbours(T(9, 20), T(0, 40))), []);
    // 2 minute leg: 50% would be 1 minute, so the floor of 2 minutes applies
    assert.deepEqual(doubtfulKeys(wide, { 2: T(9, 20) + CP_HEARD_MIN_GRACE_SECS - 1 }, neighbours(T(9, 20), T(0, 2))), [2]);
    assert.deepEqual(doubtfulKeys(wide, { 2: T(9, 20) + CP_HEARD_MIN_GRACE_SECS }, neighbours(T(9, 20), T(0, 2))), []);
  });

  it('never waits past their own next recorded time: heard from after it always proves the miss', () => {
    // the grace would need 09:40, but they were at CP3 at 09:30
    assert.deepEqual(doubtfulKeys(stops(), { 2: T(9, 29) }, neighbours(T(9, 20), T(0, 40))), [2]);
    assert.deepEqual(doubtfulKeys(stops(), { 2: T(9, 30) }, neighbours(T(9, 20), T(0, 40))), []);
  });

  it('with no neighbour recorded at the checkpoint yet, it falls back on halfway between their own times either side', () => {
    // 09:10 -> 09:30: halfway 09:20, grace 50% of the 20 minutes = 10 -> 09:30, which is also the cap
    assert.deepEqual(doubtfulKeys(stops(), { 2: T(9, 29, 59) }), [2]);
    assert.deepEqual(doubtfulKeys(stops(), { 2: T(9, 30) }), []);
  });

  it('a stop that is not a candidate is never in doubt, whatever has been heard', () => {
    const s = stops(); s[2].candidate = false;
    assert.deepEqual(doubtfulKeys(s, {}), []);
  });

  it('with only one known side it uses that time as the latest they could have been there', () => {
    const s = stops(); s[3].tod = null; s[4].tod = null;
    assert.deepEqual(doubtfulKeys(s, { 2: T(9, 10) }), [2]);
    assert.deepEqual(doubtfulKeys(s, { 2: T(9, 10) + CP_HEARD_MIN_GRACE_SECS }), []);
  });

  it('with no known times at all it cannot tell, so it is in doubt', () => {
    const s = stops().map(x => ({ ...x, tod: null }));
    assert.deepEqual(doubtfulKeys(s, { 2: T(23) }), [2]);
  });
});

describe('doubtfulCps (from the app data)', () => {
  beforeEach(() => {
    installLocalStorageMock(); installWindowMock();
    state.categories = builtinFRARows();
    state.event = { date: '30/08/2026', startTime: '09:00:00', juniorStartTime: '', juniorLimit: 'None', timingMethod: 'Beacons', courseDef: '', juniorCourseDef: '' };
    state.entries = [
      { bibNumber: '1', name: 'A', club: '', category: 'MSEN', course: 'Seniors', dibberNumber: 11 },
      { bibNumber: '2', name: 'B', club: '', category: 'MSEN', course: 'Seniors', dibberNumber: 12 },
      { bibNumber: '3', name: 'C', club: '', category: 'MSEN', course: 'Seniors', dibberNumber: 13 },
      { bibNumber: '4', name: 'J', club: '', category: 'MJUN', course: 'Juniors', dibberNumber: 14 },
    ];
    state.finishers = []; state.siResults = []; state.progressAdjust = []; state.mobileProgress = []; state.mobileBeaconOps = [];
    const row = (bib, tods) => ({
      bibNumber: bib,
      cpTimes: Object.fromEntries(Object.keys(tods).map(k => [k, '00:10:00'])),
      cpTimesOfDay: tods,
    });
    state.mobileCheckpoints = [
      row(1, { 1: '09:10:00', 2: '09:20:00', 3: '09:30:00' }),
      row(2, { 1: '09:12:00', 3: '09:32:00' }), // no CP2
      row(3, { 1: '09:14:00', 2: '09:24:00', 3: '09:34:00' }),
      row(4, { 1: '09:15:00', 4: '09:45:00' }), // a junior on a different route (CP4)
    ];
  });
  afterEach(() => { state.event = {}; });

  const opts = { finished: true, startTod: '09:00:00', finishTod: '09:40:00' };

  it('a finisher with no CP2 is in doubt until CP2 has been heard from beyond when they would have been there', () => {
    assert.deepEqual([...doubtfulCps(2, opts)], [2]);
    // Bob was at CP1 09:12. Alice (CP1 09:10, CP2 09:20) and Cy (CP1 09:14, CP2 09:24) were either side of him there and
    // both took 10 minutes to CP2, keeping the gap he had to each gives 09:22 either way; grace 50% of their 10 min leg = 5.
    setCpHeard({ 2: '09:21:00' });
    assert.deepEqual([...doubtfulCps(2, opts)], [2]);
    setCpHeard({ 2: '09:26:59' });
    assert.deepEqual([...doubtfulCps(2, opts)], [2]);
    setCpHeard({ 2: '09:27:00' });
    assert.deepEqual([...doubtfulCps(2, opts)], []);
  });

  it('one runner very different from the rest does not drag the prediction out (the median of the nearest few)', () => {
    // A very slow runner (7) reached CP1 an hour later and takes an hour to CP2.
    state.entries.push({ bibNumber: '7', name: 'Slow', club: '', category: 'MSEN', course: 'Seniors', dibberNumber: 17 });
    state.mobileCheckpoints.push({ bibNumber: 7, cpTimes: { 1: '01:00:00', 2: '02:00:00' }, cpTimesOfDay: { 1: '10:00:00', 2: '11:00:00' } });
    setCpHeard({ 2: '09:27:00' });
    assert.deepEqual([...doubtfulCps(2, opts)], []);
  });

  it('a runner who has not finished is only in doubt about checkpoints below the highest they reached', () => {
    state.mobileCheckpoints[1] = { bibNumber: 2, cpTimes: { 1: '00:12:00' }, cpTimesOfDay: { 1: '09:12:00' } };
    assert.deepEqual([...doubtfulCps(2, { finished: false, startTod: '09:00:00' })], []);
    state.mobileCheckpoints[1] = { bibNumber: 2, cpTimes: { 3: '00:32:00' }, cpTimesOfDay: { 3: '09:32:00' } };
    assert.deepEqual([...doubtfulCps(2, { finished: false, startTod: '09:00:00' })].sort(), [1, 2]);
  });

  it("another course's checkpoints are not this runner's to have missed", () => {
    assert.deepEqual([...doubtfulCps(2, opts)].includes(4), false);
    // the junior (course Juniors, no definition) is the only one seen at CP4 and CP1, so CP2/CP3 are not theirs
    assert.deepEqual([...doubtfulCps(4, { finished: true, startTod: '09:00:00', finishTod: '09:50:00' })], []);
  });

  it('is empty for a bib that is not an entry', () => {
    assert.deepEqual([...doubtfulCps(99, opts)], []);
  });
});
