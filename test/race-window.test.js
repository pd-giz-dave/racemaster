'use strict';

// js/race-window.js: the one definition of "recent enough", shared by the browser and the server.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DAY_MS, raceLabelAgeDays, raceLabelIsOld, parsePhoneTimestamp, latestLineTimestamp,
  msWithinDays, deviceHasRecentActivity, raceInWindow,
} from '../js/race-window.js';

const NOW = new Date(2026, 11, 13, 12, 0, 0).getTime(); // 2026-12-13 12:00 local

describe('race-window.js: raceLabelAgeDays / raceLabelIsOld', () => {
  it('reads the trailing -YY-MM-DD and counts days from local midnight of that date', () => {
    assert.equal(raceLabelAgeDays('hadden-26-12-11', NOW), 2.5);
    assert.equal(raceLabelAgeDays('hadden-26-12-13', NOW), 0.5);
  });

  it('is null (never old) for a label with no date, and negative for a future one', () => {
    assert.equal(raceLabelAgeDays('no-date', NOW), null);
    assert.equal(raceLabelAgeDays('', NOW), null);
    assert.ok(raceLabelAgeDays('later-27-01-01', NOW) < 0);
    assert.equal(raceLabelIsOld('no-date', 2, NOW), false);
    assert.equal(raceLabelIsOld('later-27-01-01', 2, NOW), false);
  });

  it('is old once its age reaches the window', () => {
    assert.equal(raceLabelIsOld('r-26-12-11', 2, NOW), true);  // 2.5 days
    assert.equal(raceLabelIsOld('r-26-12-12', 2, NOW), false); // 1.5 days
    assert.equal(raceLabelIsOld('r-26-12-12', 1, NOW), true);
  });
});

describe('race-window.js: line timestamps', () => {
  it('parses "yyyy/mm/dd HH:MM:SS" and rejects anything else', () => {
    assert.equal(parsePhoneTimestamp('2026/12/13 06:30:00'), new Date(2026, 11, 13, 6, 30, 0).getTime());
    assert.equal(parsePhoneTimestamp('not a time'), null);
    assert.equal(parsePhoneTimestamp(null), null);
  });

  it('latestLineTimestamp is the greatest timestamp, optionally among the lines passing a filter', () => {
    const lines = [{ timestamp: '2026/12/13 06:00:00' }, { timestamp: '2026/12/13 09:00:00', action: 'Ping' }, { timestamp: '2026/12/12 23:00:00' }];
    assert.equal(latestLineTimestamp(lines), '2026/12/13 09:00:00');
    assert.equal(latestLineTimestamp(lines, l => l.action !== 'Ping'), '2026/12/13 06:00:00');
    assert.equal(latestLineTimestamp([]), null);
  });

  it('msWithinDays / deviceHasRecentActivity compare against the window', () => {
    assert.equal(msWithinDays(NOW - DAY_MS, 2, NOW), true);
    assert.equal(msWithinDays(NOW - 3 * DAY_MS, 2, NOW), false);
    assert.equal(msWithinDays(null, 2, NOW), false);
    assert.equal(deviceHasRecentActivity([{ timestamp: '2026/12/13 06:00:00' }], 2, NOW), true);
    assert.equal(deviceHasRecentActivity([{ timestamp: '2026/12/01 06:00:00' }], 2, NOW), false);
    assert.equal(deviceHasRecentActivity([], 2, NOW), false);
  });
});

describe('race-window.js: raceInWindow', () => {
  const old = (devices) => ({ raceLabel: 'old-26-12-01', devices });
  it('keeps a young or undated race whatever its devices hold', () => {
    assert.equal(raceInWindow({ raceLabel: 'new-26-12-13', devices: [] }, 2, NOW), true);
    assert.equal(raceInWindow({ raceLabel: 'plain', devices: [{ lines: [] }] }, 2, NOW), true);
  });

  it('drops an old race with nothing recent in it', () => {
    assert.equal(raceInWindow(old([{ lines: [{ timestamp: '2026/12/01 10:00:00' }] }]), 2, NOW), false);
    assert.equal(raceInWindow(old([]), 2, NOW), false);
  });

  it('keeps an old-labelled race when any device has a recent line (a multi-day event)', () => {
    const race = old([{ lines: [{ timestamp: '2026/12/01 10:00:00' }] }, { lines: [{ timestamp: '2026/12/13 08:00:00' }] }]);
    assert.equal(raceInWindow(race, 2, NOW), true);
  });
});
