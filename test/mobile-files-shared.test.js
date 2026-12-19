'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { state } from '../js/state.js';
import { installLocalStorageMock, installFetchMock, jsonResponse, flushMicrotasks } from './helpers/mock-browser.js';
import { setRaceStaleAfterDays } from '../js/mobile-stores.js';
import {
  selectedKeys, rowKey, loadSelectedKeys, saveSelectedKeys, currentDatasetContext,
  loadLastSynced, saveLastSynced, getLastSyncedLineNumber, setLastSyncedLineNumber, maxLineNumber,
  recordDeviceContact, getDeviceVia, getDeviceChannels, muleVia, muleNameFromVia,
  formatRaceDate, formatDateTime, formatStoredTimestamp, latestLineTimestamp, latestEntryTimestamp, latestLineIso,
  parseRaceLabelDate, raceNameOf, deriveRaceLabel, sortRaces, mergePendingIntoRaces,
  byLineNumber, computeIncorporationStatus,
  getServerPollIntervalSeconds, setServerPollIntervalSeconds, hasNewMobileData, filterStaleRaces,
  isDeviceStale, isProgressStale, isProgressRecent,
  saveCachedProgressRaces, loadCachedProgressRaces,
  clearServerProgress, announcementIsCurrent,
} from '../js/mobile-files-shared.js';

beforeEach(() => {
  installLocalStorageMock();
  selectedKeys.clear();
  state.event.name = '';
  state.event.date = '';
});

function row(overrides = {}) {
  return {
    owner: 'alice', raceLabel: 'test-race-26-08-30',
    device: { name: 'Phone One', lines: [] },
    ...overrides,
  };
}

describe('mobile-files-shared.js:rowKey', () => {
  it('combines owner, raceLabel and device name', () => {
    assert.equal(rowKey(row()), 'alice test-race-26-08-30 Phone One');
  });

  // One device file is always exactly one row, even once it's relocated mid-race and its own
  // rows span more than one location — device.name alone already identifies it; rawLocation
  // carries no weight in the key at all.
  it('ignores rawLocation entirely — device.name alone already identifies the row', () => {
    assert.equal(rowKey(row({ rawLocation: 'CP1' })), 'alice test-race-26-08-30 Phone One');
    assert.equal(rowKey(row({ rawLocation: 'CP2' })), 'alice test-race-26-08-30 Phone One');
  });
});

describe('mobile-files-shared.js:currentDatasetContext', () => {
  it('is "standalone" with no session', () => {
    assert.equal(currentDatasetContext(), 'standalone');
  });

  it('is the session\'s own owner/fullName dataset identity when signed in', () => {
    localStorage.setItem('racemaster-token', 'tok123');
    localStorage.setItem('racemaster-dataset', 'alice/race-2026');
    assert.equal(currentDatasetContext(), 'alice/race-2026');
  });
});

describe('mobile-files-shared.js:loadSelectedKeys / saveSelectedKeys', () => {
  it('round-trips the current selection plus the dataset identity it was saved under', () => {
    selectedKeys.add('alice test-race Phone One');
    saveSelectedKeys();
    assert.deepEqual(loadSelectedKeys(), {
      context: 'standalone', keys: ['alice test-race Phone One'],
    });
  });

  it('returns null when nothing has ever been saved, or the saved shape is corrupt', () => {
    assert.equal(loadSelectedKeys(), null);
    localStorage.setItem('racemaster-mobile-selected-keys', '{"not":"the right shape"}');
    assert.equal(loadSelectedKeys(), null);
    localStorage.setItem('racemaster-mobile-selected-keys', 'not even json');
    assert.equal(loadSelectedKeys(), null);
  });
});

describe('mobile-files-shared.js:saveCachedProgressRaces / loadCachedProgressRaces', () => {
  it('round-trips only the progress-bearing races, stripped down to owner/raceLabel/raceDate/progress/devices:[]', () => {
    const races = [
      { owner: 'alice', raceLabel: 'race-a', raceDate: { dd: '30', mm: '08', yy: '26' },
        progress: { generatedAt: '2026-08-30T10:00:00.000Z', entries: [] },
        devices: [{ name: 'Phone One', lines: [{ lineNumber: 1 }] }] },
      { owner: 'alice', raceLabel: 'race-b', raceDate: null, devices: [{ name: 'Phone Two', lines: [] }] }, // no progress — dropped
    ];
    saveCachedProgressRaces(races);
    assert.deepEqual(loadCachedProgressRaces(), [
      { owner: 'alice', raceLabel: 'race-a', raceDate: { dd: '30', mm: '08', yy: '26' },
        progress: { generatedAt: '2026-08-30T10:00:00.000Z', entries: [] }, devices: [] },
    ]);
  });

  it('returns [] when nothing has ever been cached, the cache is corrupt, or it belongs to a different dataset', () => {
    assert.deepEqual(loadCachedProgressRaces(), []);
    localStorage.setItem('racemaster-mobile-cached-progress-races', 'not even json');
    assert.deepEqual(loadCachedProgressRaces(), []);
    localStorage.setItem('racemaster-mobile-cached-progress-races', JSON.stringify({
      context: 'someone-else/race', races: [{ owner: 'bob', raceLabel: 'race-x', progress: {}, devices: [] }],
    }));
    assert.deepEqual(loadCachedProgressRaces(), []);
  });

  it('the cached devices:[] keeps a cached race a drop-in-compatible input to mergePendingIntoRaces()', () => {
    saveCachedProgressRaces([{ owner: 'alice', raceLabel: 'race-a', raceDate: null, progress: { generatedAt: 'x', entries: [] } }]);
    const cached = loadCachedProgressRaces();
    assert.doesNotThrow(() => mergePendingIntoRaces(cached, []));
  });
});

describe('mobile-files-shared.js:last-synced tracking', () => {
  it('getLastSyncedLineNumber defaults to 0 for a row never synced before', () => {
    assert.equal(getLastSyncedLineNumber(row()), 0);
  });

  it('setLastSyncedLineNumber records the highest lineNumber currently in the file', () => {
    const r = row({ device: { name: 'Phone One', lines: [{ lineNumber: 3 }, { lineNumber: 7 }, { lineNumber: 2 }] } });
    setLastSyncedLineNumber(r);
    assert.equal(getLastSyncedLineNumber(r), 7);
  });

  it('keys by owner+raceLabel+deviceName, not shared across different rows', () => {
    const r1 = row({ owner: 'alice', device: { name: 'Phone One', lines: [{ lineNumber: 5 }] } });
    const r2 = row({ owner: 'bob',   device: { name: 'Phone One', lines: [{ lineNumber: 5 }] } });
    setLastSyncedLineNumber(r1);
    assert.equal(getLastSyncedLineNumber(r1), 5);
    assert.equal(getLastSyncedLineNumber(r2), 0);
  });

  it('maxLineNumber treats a missing lineNumber as 0 and an empty array as 0', () => {
    assert.equal(maxLineNumber([]), 0);
    assert.equal(maxLineNumber([{ lineNumber: 4 }, {}, { lineNumber: 1 }]), 4);
  });

  it('loadLastSynced/saveLastSynced fall back to an empty map on corrupt storage', () => {
    localStorage.setItem('racemaster-mobile-last-synced', 'not json');
    assert.deepEqual(loadLastSynced(), {});
    saveLastSynced({ a: 1 });
    assert.deepEqual(loadLastSynced(), { a: 1 });
  });
});

describe('mobile-files-shared.js:formatRaceDate / formatDateTime / formatStoredTimestamp', () => {
  it('formatRaceDate renders dd/mm/yy, or an "Unknown" placeholder for a null date', () => {
    assert.equal(formatRaceDate({ dd: '30', mm: '08', yy: '26' }), '30/08/26');
    assert.match(formatRaceDate(null), /Unknown/);
  });

  it('formatDateTime renders a real ISO timestamp as local dd/mm/yy HH:MM, and placeholders for anything unparseable', () => {
    assert.match(formatDateTime(null), /—/);
    assert.match(formatDateTime('not a date'), /—/);
    assert.match(formatDateTime(new Date('2026-08-30T12:34:00Z').toISOString()), /^\d{2}\/\d{2}\/\d{2} \d{2}:\d{2}$/);
  });

  it('formatDateTime with {seconds: true} appends :SS', () => {
    assert.match(formatDateTime(new Date('2026-08-30T12:34:56Z').toISOString(), { seconds: true }), /^\d{2}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it('formatStoredTimestamp reformats the phone\'s own "yyyy/mm/dd HH:MM:SS" wire format', () => {
    assert.equal(formatStoredTimestamp('2026/08/30 12:34:56'), '30/08/26 12:34');
    assert.match(formatStoredTimestamp(''), /—/);
    assert.match(formatStoredTimestamp('garbage'), /—/);
  });
});

describe('mobile-files-shared.js:recordDeviceContact / getDeviceVia', () => {
  it('names the channel that last delivered a device\'s newest line, per owner/race/device', () => {
    assert.equal(getDeviceVia('alice', 'race', 'phone-a', 10), 'Server');
    recordDeviceContact('alice', 'race', 'phone-a', 'Bluetooth', 10);
    recordDeviceContact('alice', 'race', 'phone-b', 'WiFi', 7);
    assert.equal(getDeviceVia('alice', 'race', 'phone-a', 10), 'Bluetooth');
    assert.equal(getDeviceVia('alice', 'race', 'phone-b', 7), 'WiFi');
    assert.equal(getDeviceVia('bob', 'race', 'phone-a', 10), 'Server');
  });

  it('falls back to Server once the device\'s newest line is past what that channel delivered', () => {
    recordDeviceContact('alice', 'race', 'phone-c', 'WiFi', 5);
    assert.equal(getDeviceVia('alice', 'race', 'phone-c', 5), 'WiFi');
    assert.equal(getDeviceVia('alice', 'race', 'phone-c', 9), 'Server');
  });
});

describe('mobile-files-shared.js:getDeviceChannels (several routes at once)', () => {
  it('lists every channel that delivered the newest line, WiFi first', () => {
    installLocalStorageMock();
    recordDeviceContact('alice', 'race', 'leaf', muleVia('Pixel 7'), 12);
    recordDeviceContact('alice', 'race', 'leaf', 'WiFi', 12);
    assert.deepEqual(getDeviceChannels('alice', 'race', 'leaf', 12), ['WiFi', 'Mule Pixel 7']);
    assert.equal(getDeviceVia('alice', 'race', 'leaf', 12), 'WiFi, Mule Pixel 7');
  });
  it('drops a channel whose last delivery is behind the newest line', () => {
    installLocalStorageMock();
    recordDeviceContact('alice', 'race', 'leaf', 'WiFi', 9);
    recordDeviceContact('alice', 'race', 'leaf', muleVia('Pixel 7'), 12);
    assert.deepEqual(getDeviceChannels('alice', 'race', 'leaf', 12), ['Mule Pixel 7']);
    assert.deepEqual(getDeviceChannels('alice', 'race', 'leaf', 13), ['Server']);
  });
  it('keeps each channel separately, and reads an older single-channel record', () => {
    installLocalStorageMock();
    localStorage.setItem('racemaster-mobile-device-contact', JSON.stringify({ 'alice race old': { channel: 'WiFi', maxLine: 4 } }));
    assert.deepEqual(getDeviceChannels('alice', 'race', 'old', 4), ['WiFi']);
    recordDeviceContact('alice', 'race', 'old', muleVia('M'), 4);
    assert.deepEqual(getDeviceChannels('alice', 'race', 'old', 4), ['WiFi', 'Mule M']);
  });
});

describe('mobile-files-shared.js:latestEntryTimestamp / latestLineIso', () => {
  const lines = [
    { action: 'Finish', timestamp: '2026/09/25 10:00:00' },
    { action: 'Ping', timestamp: '2026/09/25 11:00:00' },
  ];

  it('Last Update ignores a later Ping heartbeat', () => {
    assert.equal(latestEntryTimestamp(lines), '2026/09/25 10:00:00');
  });

  it('Last Seen is the newest line of any kind, Pings included, as an ISO instant', () => {
    assert.equal(latestLineIso(lines), new Date(2026, 8, 25, 11, 0, 0).toISOString());
    assert.equal(latestLineIso([]), null);
  });
});

describe('mobile-files-shared.js:latestLineTimestamp', () => {
  it('returns the latest of every line\'s own timestamp, across the whole file not just what\'s visible', () => {
    const lines = [{ timestamp: '2026/08/30 10:00:00' }, { timestamp: '2026/08/30 12:00:00' }, { timestamp: '2026/08/30 11:00:00' }];
    assert.equal(latestLineTimestamp(lines), '2026/08/30 12:00:00');
  });

  it('falls back to timestampMillis for a pre-rename line, and null for an empty file', () => {
    assert.equal(latestLineTimestamp([]), null);
    assert.equal(latestLineTimestamp([{ timestampMillis: '2026/08/30 09:00:00' }]), '2026/08/30 09:00:00');
  });
});

describe('mobile-files-shared.js:parseRaceLabelDate / raceNameOf', () => {
  it('parses the trailing -yy-mm-dd date suffix', () => {
    assert.deepEqual(parseRaceLabelDate('dcn-test-Seniors-26-08-30'), { yy: '26', mm: '08', dd: '30' });
    assert.equal(parseRaceLabelDate('no-date-suffix-here'), null);
  });

  it('strips that same suffix back off to get the bare race name', () => {
    assert.equal(raceNameOf('dcn-test-Seniors-26-08-30'), 'dcn-test-Seniors');
    assert.equal(raceNameOf('no-date-suffix'), 'no-date-suffix');
  });
});

describe('mobile-files-shared.js:deriveRaceLabel', () => {
  it('derives "<name>-yy-mm-dd", not the event date\'s own dd/mm/yyyy order', () => {
    // 5 Dec 2026 — a label of "race-26-12-05" reads as 2026-12-05, not 2005-12-26 or nonsense.
    assert.equal(deriveRaceLabel({ name: 'Race', date: '05/12/2026' }), 'race-26-12-05');
  });

  it('sanitises the event name the same way a phone-recorded raceLabel already is', () => {
    assert.equal(deriveRaceLabel({ name: 'Test Fell Race', date: '15/06/2026' }), 'testfellrace-26-06-15');
  });

  it('returns "" when the event has no name or no date yet', () => {
    assert.equal(deriveRaceLabel({ name: '', date: '15/06/2026' }), '');
    assert.equal(deriveRaceLabel({ name: 'Race', date: '' }), '');
    assert.equal(deriveRaceLabel({ name: '', date: '' }), '');
  });

  // The actual fix behind "progress not getting to the server" (see git history) — a phone's own
  // race folder gets a course segment once one's chosen at Start time (racemaster-mobile's own
  // RaceLabels.kt); a caller that needs to reach one now passes it explicitly rather than getting
  // back a label that only ever matched a course-less folder.
  it('inserts a sanitised course segment between name and date when one is given', () => {
    assert.equal(deriveRaceLabel({ name: 'Race', date: '05/12/2026' }, 'Seniors'), 'race-seniors-26-12-05');
    assert.equal(deriveRaceLabel({ name: 'Race', date: '05/12/2026' }, 'Juniors'), 'race-juniors-26-12-05');
  });
});

describe('mobile-files-shared.js:sortRaces', () => {
  it('sorts newest date first, then by race name for same-day races', () => {
    const races = [
      { raceLabel: 'zzz-race-26-08-01' },
      { raceLabel: 'aaa-race-26-08-30' },
      { raceLabel: 'bbb-race-26-08-30' },
    ].map(r => ({ ...r, raceDate: parseRaceLabelDate(r.raceLabel) }));
    const sorted = sortRaces(races).map(r => r.raceLabel);
    assert.deepEqual(sorted, ['aaa-race-26-08-30', 'bbb-race-26-08-30', 'zzz-race-26-08-01']);
  });

  it('puts races with a real date ahead of races with none', () => {
    const races = [
      { raceLabel: 'no-date-race', raceDate: null },
      { raceLabel: 'dated-race-26-08-30', raceDate: parseRaceLabelDate('dated-race-26-08-30') },
    ];
    assert.deepEqual(sortRaces(races).map(r => r.raceLabel), ['dated-race-26-08-30', 'no-date-race']);
  });
});

describe('mobile-files-shared.js:mergePendingIntoRaces', () => {
  it('adds a pending device to an existing race, deduping already-known lines by lineNumber', () => {
    const races = [{
      owner: 'alice', raceLabel: 'race-a', raceDate: null,
      devices: [{ name: 'Phone One', lines: [{ lineNumber: 1 }] }],
    }];
    const pending = [{
      owner: 'alice', raceLabel: 'race-a', deviceName: 'Phone One', deviceId: 'dev1', pulledAt: '2026-08-30T10:00:00.000Z',
      lines: [{ lineNumber: 1 }, { lineNumber: 2 }],
    }];
    const merged = mergePendingIntoRaces(races, pending);
    assert.equal(merged.length, 1);
    const device = merged[0].devices.find(d => d.name === 'Phone One');
    assert.equal(device.lines.length, 2); // lineNumber 1 not duplicated, 2 added
    assert.equal(device.pending, true);
  });

  it('hides a device whose pending copy is a deletion tombstone, including the server\'s copy it replaces', () => {
    const races = [{
      owner: 'alice', raceLabel: 'race-a', raceDate: null,
      devices: [{ name: 'Phone One', lines: [{ action: 'NewRace', lineNumber: 1 }, { lineNumber: 2 }] }],
    }];
    const merged = mergePendingIntoRaces(races, [{
      owner: 'alice', raceLabel: 'race-a', deviceName: 'Phone One', deviceId: 'dev1', pulledAt: '2026-09-25T10:00:00.000Z',
      lines: [{ action: 'NewRace', note: 'Deleted', lineNumber: 1 }],
    }]);
    assert.deepEqual(merged[0].devices, []);
  });

  it('creates a brand-new race entry for a pending file the server has never seen', () => {
    const merged = mergePendingIntoRaces([], [{
      owner: 'alice', raceLabel: 'race-a-26-08-30', deviceName: 'Phone One', deviceId: 'dev1',
      pulledAt: '2026-08-30T10:00:00.000Z', lines: [{ lineNumber: 1 }],
    }]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].raceLabel, 'race-a-26-08-30');
    assert.deepEqual(merged[0].raceDate, { yy: '26', mm: '08', dd: '30' });
  });

  it('a NewRace marker in the pending entry ignores the server\'s stale lines instead of merging with them', () => {
    // The server's own copy here is from a different, since-superseded race that reused the
    // same label — its push hasn't landed yet (this device is still offline), so the server's
    // own reported lineNumber 1 must not mask the pending entry's own fresh NewRace marker at
    // the same number.
    const races = [{
      owner: 'alice', raceLabel: 'race-a', raceDate: null,
      devices: [{ name: 'Phone One', lines: [{ action: 'Reset', lineNumber: 1 }] }],
    }];
    const pending = [{
      owner: 'alice', raceLabel: 'race-a', deviceName: 'Phone One', deviceId: 'dev1', pulledAt: '2026-08-30T10:00:00.000Z',
      lines: [{ action: 'NewRace', lineNumber: 1 }, { action: 'Stop', lineNumber: 2 }],
    }];
    const merged = mergePendingIntoRaces(races, pending);
    const device = merged[0].devices.find(d => d.name === 'Phone One');
    assert.deepEqual(device.lines.map(l => l.action), ['NewRace', 'Stop']);
  });
});

describe('mobile-files-shared.js:byLineNumber', () => {
  it('sorts ascending by lineNumber, treating a missing one as 0', () => {
    const rows = [{ lineNumber: 3 }, {}, { lineNumber: 1 }];
    assert.deepEqual(rows.sort(byLineNumber).map(r => r.lineNumber), [undefined, 1, 3]);
  });
});

describe('mobile-files-shared.js:computeIncorporationStatus', () => {
  it('reports "none" for a row that is not currently selected, regardless of its lines', () => {
    const r = row({ device: { name: 'Phone One', lines: [{ lineNumber: 5 }] } });
    assert.equal(computeIncorporationStatus(r), 'none');
  });

  it('reports "outstanding" for a selected row with lines newer than its last-synced cursor', () => {
    const r = row({ device: { name: 'Phone One', lines: [{ lineNumber: 5 }] } });
    selectedKeys.add(rowKey(r));
    assert.equal(computeIncorporationStatus(r), 'outstanding');
  });

  it('reports "incorporated" for a selected row already fully synced', () => {
    const r = row({ device: { name: 'Phone One', lines: [{ lineNumber: 5 }] } });
    selectedKeys.add(rowKey(r));
    setLastSyncedLineNumber(r);
    assert.equal(computeIncorporationStatus(r), 'incorporated');
  });
});

describe('mobile-files-shared.js:getServerPollIntervalSeconds / setServerPollIntervalSeconds', () => {
  it('defaults to 30 seconds and round-trips through localStorage', () => {
    assert.equal(getServerPollIntervalSeconds(), 30);
    setServerPollIntervalSeconds(60);
    assert.equal(getServerPollIntervalSeconds(), 60);
    setServerPollIntervalSeconds(1);
    assert.equal(getServerPollIntervalSeconds(), 1);
  });

  it('falls back to the default for a corrupt, missing, or too-low stored value rather than throwing', () => {
    assert.equal(getServerPollIntervalSeconds(), 30);
    localStorage.setItem('racemaster-mobile-server-poll-seconds', 'not a number');
    assert.equal(getServerPollIntervalSeconds(), 30);
    localStorage.setItem('racemaster-mobile-server-poll-seconds', '0');
    assert.equal(getServerPollIntervalSeconds(), 30);
  });
});

describe('mobile-files-shared.js:hasNewMobileData', () => {
  function statusRace(devices) { return { owner: 'alice', raceLabel: 'race-26-08-30', devices }; }

  it('is false when the status response matches lastKnownRaces exactly', () => {
    const known  = [statusRace([{ name: 'PhoneA', lastSeen: '2026-08-30T10:00:00.000Z' }])];
    const status = [statusRace([{ name: 'PhoneA', mtime: '2026-08-30T10:00:00.000Z' }])];
    assert.equal(hasNewMobileData(status, known), false);
  });

  it('is true when a device\'s mtime differs from its known lastSeen', () => {
    const known  = [statusRace([{ name: 'PhoneA', lastSeen: '2026-08-30T10:00:00.000Z' }])];
    const status = [statusRace([{ name: 'PhoneA', mtime: '2026-08-30T11:00:00.000Z' }])];
    assert.equal(hasNewMobileData(status, known), true);
  });

  it('is true when a new device appears', () => {
    const known  = [statusRace([])];
    const status = [statusRace([{ name: 'PhoneA', mtime: '2026-08-30T10:00:00.000Z' }])];
    assert.equal(hasNewMobileData(status, known), true);
  });

  it('is true when a device disappears', () => {
    const known  = [statusRace([{ name: 'PhoneA', lastSeen: '2026-08-30T10:00:00.000Z' }])];
    const status = [statusRace([])];
    assert.equal(hasNewMobileData(status, known), true);
  });
});

describe('mobile-files-shared.js:filterStaleRaces', () => {
  // "…-YY-MM-DD" today's date — guaranteed never stale regardless of when this test runs, same
  // convention as any test needing a race that is guaranteed fresh.
  function todayRaceLabel(name) {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${name}-${pad(d.getFullYear() % 100)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function nowTimestamp() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  // 2020-01-01 — many years stale under any sane threshold.
  const OLD_LABEL = 'race-20-01-01';

  beforeEach(() => setRaceStaleAfterDays(2));

  it('drops a race whose label is old and has no device with recent activity', () => {
    const races = [{ owner: 'alice', raceLabel: OLD_LABEL, devices: [{ name: 'PhoneA', lines: [{ timestamp: '2020/01/01 10:00:00' }] }] }];
    assert.deepEqual(filterStaleRaces(races), []);
  });

  it('keeps an old-labelled race if any device has a recent line timestamp (a still-running multi-day event)', () => {
    const races = [{ owner: 'alice', raceLabel: OLD_LABEL, devices: [{ name: 'PhoneA', lines: [{ timestamp: nowTimestamp() }] }] }];
    assert.equal(filterStaleRaces(races).length, 1);
  });

  it('keeps a race with an unparseable label regardless of activity', () => {
    const races = [{ owner: 'alice', raceLabel: 'no-date-here', devices: [{ name: 'PhoneA', lines: [{ timestamp: '2020/01/01 10:00:00' }] }] }];
    assert.equal(filterStaleRaces(races).length, 1);
  });

  it('keeps a race whose label is younger than the threshold', () => {
    const races = [{ owner: 'alice', raceLabel: todayRaceLabel('race'), devices: [{ name: 'PhoneA', lines: [{ timestamp: '2020/01/01 10:00:00' }] }] }];
    assert.equal(filterStaleRaces(races).length, 1);
  });
});

describe('mobile-files-shared.js:isDeviceStale', () => {
  function todayRaceLabel(name) {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${name}-${pad(d.getFullYear() % 100)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function nowTimestamp() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  const OLD_LABEL = 'race-20-01-01';

  beforeEach(() => setRaceStaleAfterDays(2));

  it('is true for an old-labelled race whose device has no recent activity', () => {
    assert.equal(isDeviceStale(OLD_LABEL, { lines: [{ timestamp: '2020/01/01 10:00:00' }] }), true);
  });

  it('is false for an old-labelled race whose device DOES have recent activity', () => {
    assert.equal(isDeviceStale(OLD_LABEL, { lines: [{ timestamp: nowTimestamp() }] }), false);
  });

  it('is false for a young-labelled race regardless of device activity', () => {
    assert.equal(isDeviceStale(todayRaceLabel('race'), { lines: [{ timestamp: '2020/01/01 10:00:00' }] }), false);
  });

  it('is false for an unparseable label regardless of device activity', () => {
    assert.equal(isDeviceStale('no-date-here', { lines: [{ timestamp: '2020/01/01 10:00:00' }] }), false);
  });

  it('disagrees with filterStaleRaces on purpose: a race kept because ONE device is recent still flags its OTHER, individually-stale device', () => {
    const staleDevice = { name: 'Old', lines: [{ timestamp: '2020/01/01 10:00:00' }] };
    const freshDevice = { name: 'New', lines: [{ timestamp: nowTimestamp() }] };
    const races = [{ owner: 'alice', raceLabel: OLD_LABEL, devices: [staleDevice, freshDevice] }];
    // filterStaleRaces keeps the whole race (existing behaviour, covered above)...
    assert.equal(filterStaleRaces(races).length, 1);
    // ...but isDeviceStale still tells the two devices apart within it.
    assert.equal(isDeviceStale(OLD_LABEL, staleDevice), true);
    assert.equal(isDeviceStale(OLD_LABEL, freshDevice), false);
  });
});

describe('mobile-files-shared.js:isProgressStale', () => {
  function todayRaceLabel(name) {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${name}-${pad(d.getFullYear() % 100)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  const OLD_LABEL = 'race-20-01-01';

  beforeEach(() => setRaceStaleAfterDays(2));

  it('is true for an old-labelled race with an old generatedAt', () => {
    assert.equal(isProgressStale(OLD_LABEL, { generatedAt: '2020-01-01T10:00:00.000Z' }), true);
  });

  it('is false for an old-labelled race with a recent generatedAt', () => {
    assert.equal(isProgressStale(OLD_LABEL, { generatedAt: new Date().toISOString() }), false);
  });

  it('is false for a young-labelled race regardless of generatedAt', () => {
    assert.equal(isProgressStale(todayRaceLabel('race'), { generatedAt: '2020-01-01T10:00:00.000Z' }), false);
  });

  it('is true for an old-labelled race with a missing/invalid generatedAt — nothing proves it\'s fresh', () => {
    assert.equal(isProgressStale(OLD_LABEL, {}), true);
    assert.equal(isProgressStale(OLD_LABEL, { generatedAt: 'not a date' }), true);
  });
});

describe('mobile-files-shared.js:isProgressRecent', () => {
  // Existence AND recency together — a genuinely different question from isProgressStale() above,
  // which only ever flags an already-listed row and treats a young-labelled race as automatically
  // "not stale" even with no progress at all. Mobile Files' own Activate Race status
  // (js/views/mobile-files.js) needs "no progress.json" and "a stale one" to both read as
  // "not active", regardless of how new the race label itself is.
  beforeEach(() => setRaceStaleAfterDays(2));

  it('is true for a recent generatedAt', () => {
    assert.equal(isProgressRecent({ generatedAt: new Date().toISOString() }), true);
  });

  it('is false for an old generatedAt', () => {
    assert.equal(isProgressRecent({ generatedAt: '2020-01-01T10:00:00.000Z' }), false);
  });

  it('is false when there is no progress at all — unlike isProgressStale, not automatically "fine"', () => {
    assert.equal(isProgressRecent(undefined), false);
    assert.equal(isProgressRecent({}), false);
  });
});

describe('mobile-files-shared.js:clearServerProgress', () => {
  it('does nothing when not signed in', async () => {
    const fetchMock = installFetchMock(() => jsonResponse({ ok: true }));
    await clearServerProgress(['race-a-26-08-23']);
    assert.equal(fetchMock.calls.length, 0);
  });

  it('does nothing when raceLabels is empty', async () => {
    localStorage.setItem('racemaster-token', 'tok');
    localStorage.setItem('racemaster-dataset', 'alice/race');
    const fetchMock = installFetchMock(() => jsonResponse({ ok: true }));
    await clearServerProgress([]);
    assert.equal(fetchMock.calls.length, 0);
  });

  it('deletes the progress file for every race label, under the dataset\'s own owner', async () => {
    localStorage.setItem('racemaster-token', 'tok');
    localStorage.setItem('racemaster-dataset', 'alice/race');
    const fetchMock = installFetchMock(() => jsonResponse({ ok: true }));
    await clearServerProgress(['race-a-26-08-23', 'race-a-juniors-26-08-23']);
    assert.equal(fetchMock.calls.length, 2);
    assert(fetchMock.calls.every(c => c.opts.method === 'DELETE'));
    assert(fetchMock.calls.some(c => c.url === '/api/mobile/alice/race-a-26-08-23/progress'));
    assert(fetchMock.calls.some(c => c.url === '/api/mobile/alice/race-a-juniors-26-08-23/progress'));
  });

  it('is best-effort: a failing delete for one label does not throw or block the others', async () => {
    localStorage.setItem('racemaster-token', 'tok');
    localStorage.setItem('racemaster-dataset', 'alice/race');
    installFetchMock(url => {
      if (url.includes('race-a')) throw new Error('offline');
      return jsonResponse({ ok: true });
    });
    await assert.doesNotReject(clearServerProgress(['race-a-26-08-23', 'race-b-26-08-23']));
  });
});

describe('announcementIsCurrent', () => {
  const races = [
    { raceLabel: 'club-a', raceName: 'Club A', raceDate: '2026-12-10' },
    { raceLabel: 'club-b', raceName: 'Club A', raceDate: '2026-12-10' },
  ];

  it('is current when the phone reports the same races, in any order', () => {
    assert.equal(announcementIsCurrent([races[1], races[0]], races), true);
  });

  it('is not current when a name, a date, a label or the count differs', () => {
    assert.equal(announcementIsCurrent([{ ...races[0], raceName: 'Other' }, races[1]], races), false);
    assert.equal(announcementIsCurrent([{ ...races[0], raceDate: '2026-12-11' }, races[1]], races), false);
    assert.equal(announcementIsCurrent([races[0], { ...races[1], raceLabel: 'club-c' }], races), false);
    assert.equal(announcementIsCurrent([races[0]], races), false);
    assert.equal(announcementIsCurrent([], races), false);
  });

  it('is not current when the phone does not report it (an older build) or reports nothing', () => {
    assert.equal(announcementIsCurrent(undefined, races), false);
    assert.equal(announcementIsCurrent(null, races), false);
  });
});

describe('mobile-files-shared.js:muleVia / muleNameFromVia', () => {
  it('round-trips a mule name, whatever characters it has', () => {
    assert.equal(muleVia('Pixel 7'), 'Mule Pixel 7');
    assert.equal(muleNameFromVia(muleVia('Pixel 7')), 'Pixel 7');
    assert.equal(muleNameFromVia(muleVia('Mule Mule')), 'Mule Mule');
  });
  it('is null for the ordinary channels, a bare "Mule", or a non-string', () => {
    for (const via of ['Bluetooth', 'WiFi', 'Server', 'Mule', 'Mule ', '', undefined, null, 5]) assert.equal(muleNameFromVia(via), null, String(via));
  });
  it('is what a recorded relay contact reads back as', () => {
    installLocalStorageMock();
    recordDeviceContact('alice', 'race', 'leaf', muleVia('Pixel 7'), 12);
    assert.equal(getDeviceVia('alice', 'race', 'leaf', 12), 'Mule Pixel 7');
    assert.equal(getDeviceVia('alice', 'race', 'leaf', 13), 'Server', 'newer line than the mule delivered: it came some other way');
  });
});
