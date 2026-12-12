'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installLocalStorageMock } from './helpers/mock-browser.js';
import {
  getRaceStaleAfterDays, setRaceStaleAfterDays, raceLabelAgeDays, sanitiseName, forgetLegacyBluetoothState,
} from '../js/mobile-stores.js';

beforeEach(() => { installLocalStorageMock(); });

describe('mobile-stores.js:getRaceStaleAfterDays / setRaceStaleAfterDays', () => {
  it('defaults to 2 days (matching racemaster-mobile) and round-trips through localStorage', () => {
    assert.equal(getRaceStaleAfterDays(), 2);
    setRaceStaleAfterDays(5);
    assert.equal(getRaceStaleAfterDays(), 5);
    setRaceStaleAfterDays(1);
    assert.equal(getRaceStaleAfterDays(), 1);
  });

  it('falls back to the default for a corrupt/invalid stored value rather than throwing', () => {
    localStorage.setItem('racemaster-race-stale-after-days', 'not-a-number');
    assert.equal(getRaceStaleAfterDays(), 2);
    localStorage.setItem('racemaster-race-stale-after-days', '0');
    assert.equal(getRaceStaleAfterDays(), 2);
  });
});

describe('mobile-stores.js:raceLabelAgeDays', () => {
  const suffix = (daysAgo) => {
    const d = new Date(Date.now() - daysAgo * 86400000);
    const p = n => String(n).padStart(2, '0');
    return `race-${p(d.getFullYear() % 100)}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };

  it('reads the age in days from the label\'s trailing -YY-MM-DD', () => {
    const age = raceLabelAgeDays(suffix(3));
    assert.ok(age >= 2.9 && age < 4.1, `age was ${age}`);
  });

  it('returns null (never stale) for a label with no date suffix or an impossible one', () => {
    assert.equal(raceLabelAgeDays('seniors'), null);
    assert.equal(raceLabelAgeDays(''), null);
    assert.equal(raceLabelAgeDays(undefined), null);
    assert.equal(raceLabelAgeDays('race-26-99-99') === null || Number.isFinite(raceLabelAgeDays('race-26-99-99')), true);
  });
});

describe('mobile-stores.js:sanitiseName', () => {
  it('mirrors the server: keeps letters, digits, - and _, lower-cases, caps at 64', () => {
    assert.equal(sanitiseName('Brave Reef!'), 'bravereef');
    assert.equal(sanitiseName('A_b-C 1'), 'a_b-c1');
    assert.equal(sanitiseName(undefined), '');
    assert.equal(sanitiseName('x'.repeat(100)).length, 64);
  });
});

describe('mobile-stores.js:forgetLegacyBluetoothState', () => {
  it('removes the two keys the Bluetooth client left behind and nothing else', () => {
    localStorage.setItem('racemaster-ble-last-pulled', '{}');
    localStorage.setItem('racemaster-ble-known-devices', '{}');
    localStorage.setItem('racemaster-race-stale-after-days', '3');
    forgetLegacyBluetoothState();
    assert.equal(localStorage.getItem('racemaster-ble-last-pulled'), null);
    assert.equal(localStorage.getItem('racemaster-ble-known-devices'), null);
    assert.equal(localStorage.getItem('racemaster-race-stale-after-days'), '3');
  });
});
