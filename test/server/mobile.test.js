'use strict';

import './helpers/setup-root.js';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

import { ensureDirs, MOBILE_DIR } from '../../server/config.js';
import {
  mobileRaceDir, mobileDeviceFilePath, readMobileDeviceFile, writeMobileDeviceFile,
  progressDir, readProgress, readProgressState, applyProgressPages, progressPagesSince, PROGRESS_PAGE_RECORDS,
  parseRaceLabelDate,
  getMobileRacesForUser, getMobileRacesStatusForUser, getAvailableRacesForUser,
  beaconsFilePath, readBeacons, writeBeacons,
} from '../../server/mobile.js';
import { newProgressState, emitProgress, pageSince, vectorOf, foldView } from '../../js/progress-log.js';


// Seeds a race's progress through the real author path (an author log pushed as pages), so tests
// that only need "this race has progress, generated at <time>" stay short.
let seedCounter = 0;
function seedProgress(user, race, { raceName = 'X', raceDate = '', at = Date.now(), rows = [] } = {}) {
  const author = (0xaaaa0000 + ++seedCounter).toString(16);
  const state = newProgressState();
  emitProgress(state, author, { header: { raceName, raceDate, timingMethod: '' }, rows, now: at });
  applyProgressPages(user, race, pageSince(state, {}, 100000).pages);
  return { author, state };
}
const progressRow = (bib, extra = {}) => ({
  bibNumber: bib, name: `Runner ${bib}`, category: 'M', course: 'Seniors', startTime: '', finishTime: '',
  cpTimes: {}, beaconNumber: 0, beaconClosedAt: '', beaconBatteryPercent: null, beaconCountedAt: '', ...extra,
});

beforeEach(() => {
  fs.rmSync(MOBILE_DIR, { recursive: true, force: true });
  ensureDirs();
});

describe('server/mobile.js:path builders', () => {
  it('mobileRaceDir/mobileDeviceFilePath/progressDir nest under MOBILE_DIR/<user>/<race>/', () => {
    assert.equal(mobileRaceDir('alice', 'race-26-08-23'), path.join(MOBILE_DIR, 'alice', 'race-26-08-23'));
    assert.equal(mobileDeviceFilePath('alice', 'race-26-08-23', 'PhoneA'),
      path.join(MOBILE_DIR, 'alice', 'race-26-08-23', 'PhoneA.json'));
    assert.equal(progressDir('alice', 'race-26-08-23'),
      path.join(MOBILE_DIR, 'alice', 'race-26-08-23', 'progress'));
  });
});

describe('server/mobile.js:readMobileDeviceFile / writeMobileDeviceFile', () => {
  it('round-trips a device\'s line array, creating directories as needed', () => {
    const lines = [{ lineNumber: 1, action: 'Finish', bibNumber: 1 }];
    writeMobileDeviceFile('alice', 'race1', 'PhoneA', lines);
    assert.deepEqual(readMobileDeviceFile('alice', 'race1', 'PhoneA'), lines);
  });

  it('returns [] for a missing file', () => {
    assert.deepEqual(readMobileDeviceFile('alice', 'no-such-race', 'PhoneA'), []);
  });

  it('treats a non-array (old {time,bibs} shape) file as empty, not an error', () => {
    const dir = mobileRaceDir('alice', 'race1');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(mobileDeviceFilePath('alice', 'race1', 'PhoneA'), JSON.stringify({ time: [], bibs: [] }), 'utf8');
    assert.deepEqual(readMobileDeviceFile('alice', 'race1', 'PhoneA'), []);
  });

  it('returns [] for corrupt JSON rather than throwing', () => {
    const dir = mobileRaceDir('alice', 'race1');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(mobileDeviceFilePath('alice', 'race1', 'PhoneA'), 'not json', 'utf8');
    assert.deepEqual(readMobileDeviceFile('alice', 'race1', 'PhoneA'), []);
  });
});

describe('server/mobile.js:readBeacons / writeBeacons', () => {
  it('round-trips a beacons report payload', () => {
    const payload = {
      raceLabel: 'race1', generatedAt: '2026-08-23T10:00:00.000Z',
      powerOffBatch: [{ beaconNumber: 1, batteryLevel: 72, poweredOffAt: '2026-08-23T09:50:00.000Z' }],
    };
    writeBeacons('alice', 'race1', payload);
    assert.deepEqual(readBeacons('alice', 'race1'), payload);
  });

  it('returns null when there is no beacons report yet', () => {
    assert.equal(readBeacons('alice', 'no-such-race'), null);
  });

  it('is excluded from device enumeration, under its own file name', () => {
    writeBeacons('alice', 'race-26-08-23', { raceLabel: 'race-26-08-23', generatedAt: '', powerOffBatch: [] });
    const race = getMobileRacesForUser('alice').find(r => r.raceLabel === 'race-26-08-23');
    assert.equal(race.devices.some(d => d.name === 'beacons'), false);
  });
});

describe('server/mobile.js:progress author logs', () => {
  it('readProgress is null and nothing is created when nothing has been pushed', () => {
    assert.equal(readProgress('alice', 'race1'), null);
    assert.deepEqual(applyProgressPages('alice', 'race1', []), { applied: 0, rejected: 0, vector: {} });
    assert.equal(fs.existsSync(progressDir('alice', 'race1')), false);
    assert.equal(progressPagesSince('alice', 'race1', {}), null);
  });

  it('stores a pushed author log and reads it back as the folded view', () => {
    seedProgress('alice', 'race1', {
      raceName: 'Test Race', raceDate: '23/08/2026', at: Date.parse('2026-08-23T10:00:00Z'),
      rows: [progressRow(1, { finishTime: '00:20:00', cpTimes: { 1: '00:10:00' } }), progressRow(2)],
    });
    const view = readProgress('alice', 'race1');
    assert.equal(view.raceName, 'Test Race');
    assert.equal(view.raceDate, '23/08/2026');
    assert.equal(view.entries.length, 2);
    assert.deepEqual(view.entries[0].cpTimes, { 1: '00:10:00' });
    assert.equal(view.entries[0].finishTime, '00:20:00');
    assert.ok(view.generatedAt >= '2026-08-23T10:00:00');
  });

  it('only a changed value is a new record, and a re-push of the same pages changes nothing', () => {
    const { author, state } = seedProgress('alice', 'race1', { rows: [progressRow(1), progressRow(2)] });
    const again = applyProgressPages('alice', 'race1', pageSince(state, {}, 1000).pages);
    assert.equal(again.applied, 0);
    emitProgress(state, author, { header: { raceName: 'X', raceDate: '', timingMethod: '' }, rows: [progressRow(1, { cpTimes: { 4: '00:40:00' } }), progressRow(2)], now: Date.now() + 1000 });
    const delta = pageSince(state, vectorOf(readProgressState('alice', 'race1')), 1000);
    assert.equal(delta.pages[0].records.length, 1);
    const r = applyProgressPages('alice', 'race1', delta.pages);
    assert.equal(r.applied, 1);
    assert.deepEqual(readProgress('alice', 'race1').entries[0].cpTimes, { 4: '00:40:00' });
  });

  it('rejects a page that would leave a hole and reports where the stored log ends', () => {
    const { author, state } = seedProgress('alice', 'race1', { rows: [progressRow(1)] });
    const held = vectorOf(readProgressState('alice', 'race1'));
    emitProgress(state, author, { header: { raceName: 'X', raceDate: '', timingMethod: '' }, rows: [progressRow(1, { name: 'A' })], now: Date.now() + 1000 });
    emitProgress(state, author, { header: { raceName: 'X', raceDate: '', timingMethod: '' }, rows: [progressRow(1, { name: 'B' })], now: Date.now() + 2000 });
    const all = pageSince(state, held, 1000).pages[0];
    const skipFirst = { ...all, from: all.from + 1, records: all.records.slice(1) };
    const r = applyProgressPages('alice', 'race1', [skipFirst]);
    assert.equal(r.rejected, 1);
    assert.deepEqual(r.vector, held);
  });

  it('rejects an invalid page without storing any of it', () => {
    const r = applyProgressPages('alice', 'race1', [{ author: '../../x', from: 0, upTo: 1, records: [{ lineNumber: 1, stamp: 1, bib: 1, set: { name: 'x' } }] }]);
    assert.equal(r.rejected, 1);
    assert.equal(fs.existsSync(progressDir('alice', 'race1')), false);
  });

  it('merges two authors\' logs field by field, the newer stamp winning each field', () => {
    seedProgress('alice', 'race1', { at: 1000, rows: [progressRow(1, { name: 'Old', cpTimes: { 1: '00:10:00' } })] });
    seedProgress('alice', 'race1', { at: 2000, rows: [progressRow(1, { name: 'New' })] });
    const e = readProgress('alice', 'race1').entries[0];
    assert.equal(e.name, 'New');
    assert.deepEqual(e.cpTimes, { 1: '00:10:00' });
  });

  it('pages a big race at the server cap, `more` set until the follower has everything', () => {
    seedProgress('alice', 'race1', { rows: Array.from({ length: 400 }, (_, i) => progressRow(100 + i)) });
    const follower = newProgressState();
    let replies = 0;
    for (;;) {
      const reply = progressPagesSince('alice', 'race1', vectorOf(follower));
      replies++;
      assert.ok(reply.pages.reduce((n, p) => n + p.records.length, 0) <= PROGRESS_PAGE_RECORDS);
      for (const page of reply.pages) {
        const cur = follower.logs.get(page.author)?.at(-1)?.lineNumber ?? 0;
        assert.ok(page.from <= cur);
        follower.logs.set(page.author, [...(follower.logs.get(page.author) || []), ...page.records]);
      }
      if (!reply.more) break;
      assert.ok(replies < 20);
    }
    assert.equal(replies, 3);                                     // 401 records at 150 per reply
    assert.equal(JSON.stringify(foldView(follower)), JSON.stringify(readProgress('alice', 'race1')));
  });

  it('skips a corrupt author file instead of failing the race', () => {
    seedProgress('alice', 'race1', { rows: [progressRow(1)] });
    fs.writeFileSync(path.join(progressDir('alice', 'race1'), 'bbbb0002.json'), '{ not json', 'utf8');
    assert.equal(readProgress('alice', 'race1').entries.length, 1);
  });
});

describe('server/mobile.js:parseRaceLabelDate', () => {
  it('extracts yy/mm/dd from a label ending "-YY-MM-DD"', () => {
    assert.deepEqual(parseRaceLabelDate('test-race-26-08-23'), { yy: '26', mm: '08', dd: '23' });
  });

  it('returns null for a label with no trailing date', () => {
    assert.equal(parseRaceLabelDate('test-race'), null);
    assert.equal(parseRaceLabelDate(''), null);
    assert.equal(parseRaceLabelDate(null), null);
  });
});

describe('server/mobile.js:getMobileRacesForUser', () => {
  beforeEach(() => {
    writeMobileDeviceFile('alice', 'race-26-08-23', 'PhoneB', [{ lineNumber: 1 }]);
    writeMobileDeviceFile('alice', 'race-26-08-20', 'PhoneA', [{ lineNumber: 1 }, { lineNumber: 2 }]);
    writeMobileDeviceFile('bob',   'race-26-08-25', 'PhoneC', []);
  });

  it('lists only the requesting user\'s own races by default, newest race date first', () => {
    const races = getMobileRacesForUser('alice');
    assert.deepEqual(races.map(r => r.raceLabel), ['race-26-08-23', 'race-26-08-20']);
  });

  it('admin access includes every user\'s races', () => {
    const races = getMobileRacesForUser('alice', true);
    assert.ok(races.some(r => r.owner === 'bob'));
  });

  it('sorts devices within a race alphabetically and reports recordCount', () => {
    const race = getMobileRacesForUser('alice').find(r => r.raceLabel === 'race-26-08-20');
    assert.equal(race.devices[0].name, 'PhoneA');
    assert.equal(race.recordCount, 2);
  });

  it('excludes adoptions.json from device enumeration', () => {
    const dir = mobileRaceDir('alice', 'race-26-08-23');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'adoptions.json'), JSON.stringify({}), 'utf8');
    const race = getMobileRacesForUser('alice').find(r => r.raceLabel === 'race-26-08-23');
    assert.equal(race.devices.some(d => d.name === 'adoptions'), false);
  });

  it('excludes progress.json from device enumeration, but surfaces it via the progress field', () => {
    seedProgress('alice', 'race-26-08-23');
    const race = getMobileRacesForUser('alice').find(r => r.raceLabel === 'race-26-08-23');
    assert.equal(race.devices.some(d => d.name === 'progress'), false);
    assert.ok(race.progress);
  });

  it('a race label with no trailing date sorts after every dated race', () => {
    writeMobileDeviceFile('alice', 'undated-race', 'PhoneZ', []);
    const races = getMobileRacesForUser('alice');
    assert.equal(races[races.length - 1].raceLabel, 'undated-race');
  });
});

describe('server/mobile.js:getAvailableRacesForUser', () => {
  it('only lists races that have a progress.json at all', () => {
    writeMobileDeviceFile('alice', 'race-no-progress', 'PhoneA', []);
    seedProgress('alice', 'race-with-progress');
    const races = getAvailableRacesForUser('alice', 30);
    assert.deepEqual(races.map(r => r.raceLabel), ['race-with-progress']);
  });

  it('excludes a race whose generatedAt is older than maxAgeDays', () => {
    const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const recent = new Date().toISOString();
    seedProgress('alice', 'race-old', { raceName: 'Old', at: Date.parse(old) });
    seedProgress('alice', 'race-recent', { raceName: 'Recent', at: Date.parse(recent) });
    const races = getAvailableRacesForUser('alice', 2);
    assert.deepEqual(races.map(r => r.raceLabel), ['race-recent']);
  });

  it('sorts newest generatedAt first', () => {
    // Relative to now, not a fixed date — a hardcoded absolute date here previously drifted
    // outside the 30-day cutoff below as real time passed it, failing this test for a reason
    // that had nothing to do with the sort behavior it's actually meant to check.
    const older = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const newer = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();
    seedProgress('alice', 'race-a', { raceName: 'A', at: Date.parse(older) });
    seedProgress('alice', 'race-b', { raceName: 'B', at: Date.parse(newer) });
    const races = getAvailableRacesForUser('alice', 30);
    assert.deepEqual(races.map(r => r.raceLabel), ['race-b', 'race-a']);
  });

  it('returns the lean shape only — no devices/lines/recordCount', () => {
    writeMobileDeviceFile('alice', 'race-a', 'PhoneA', [{ lineNumber: 1 }]);
    seedProgress('alice', 'race-a', { raceName: 'A' });
    const race = getAvailableRacesForUser('alice', 30)[0];
    assert.deepEqual(Object.keys(race).sort(), ['generatedAt', 'raceDate', 'raceLabel', 'raceName']);
  });

  it('scopes to the requesting user\'s own races unless adminAccess is true', () => {
    seedProgress('alice', 'race-alice', { raceName: 'A' });
    seedProgress('bob', 'race-bob', { raceName: 'B' });
    assert.deepEqual(getAvailableRacesForUser('alice', 30).map(r => r.raceLabel), ['race-alice']);
    assert.ok(getAvailableRacesForUser('alice', 30, true).some(r => r.raceLabel === 'race-bob'));
  });
});

describe('server/mobile.js:getMobileRacesStatusForUser', () => {
  beforeEach(() => {
    writeMobileDeviceFile('alice', 'race-26-08-23', 'PhoneB', [{ lineNumber: 1 }]);
    writeMobileDeviceFile('alice', 'race-26-08-20', 'PhoneA', [{ lineNumber: 1 }, { lineNumber: 2 }]);
    writeMobileDeviceFile('bob',   'race-26-08-25', 'PhoneC', []);
  });

  it('lists only the requesting user\'s own races by default, admin access includes every user\'s', () => {
    const own = getMobileRacesStatusForUser('alice');
    assert.deepEqual(own.map(r => r.raceLabel).sort(), ['race-26-08-20', 'race-26-08-23']);
    const all = getMobileRacesStatusForUser('alice', true);
    assert.ok(all.some(r => r.owner === 'bob'));
  });

  it('reports mtime+size per device, sorted alphabetically, with no `lines` field', () => {
    const race = getMobileRacesStatusForUser('alice').find(r => r.raceLabel === 'race-26-08-20');
    assert.equal(race.devices[0].name, 'PhoneA');
    assert.equal(typeof race.devices[0].mtime, 'string');
    assert.equal(typeof race.devices[0].size, 'number');
    assert.equal('lines' in race.devices[0], false);
    assert.equal('records' in race.devices[0], false);
  });

  it('excludes adoptions.json from device enumeration', () => {
    const dir = mobileRaceDir('alice', 'race-26-08-23');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'adoptions.json'), JSON.stringify({}), 'utf8');
    const race = getMobileRacesStatusForUser('alice').find(r => r.raceLabel === 'race-26-08-23');
    assert.equal(race.devices.some(d => d.name === 'adoptions'), false);
  });

  it('excludes progress.json from device enumeration', () => {
    seedProgress('alice', 'race-26-08-23');
    const race = getMobileRacesStatusForUser('alice').find(r => r.raceLabel === 'race-26-08-23');
    assert.equal(race.devices.some(d => d.name === 'progress'), false);
  });

  it('reports the exact same mtime as getMobileRacesForUser\'s own lastSeen, and a changed file changes it', async () => {
    const full = getMobileRacesForUser('alice').find(r => r.raceLabel === 'race-26-08-20');
    const status = getMobileRacesStatusForUser('alice').find(r => r.raceLabel === 'race-26-08-20');
    assert.equal(status.devices[0].mtime, full.devices[0].lastSeen);

    const before = status.devices[0];
    await new Promise(r => setTimeout(r, 5));
    writeMobileDeviceFile('alice', 'race-26-08-20', 'PhoneA', [{ lineNumber: 1 }, { lineNumber: 2 }, { lineNumber: 3 }]);
    const after = getMobileRacesStatusForUser('alice').find(r => r.raceLabel === 'race-26-08-20').devices[0];
    assert.notEqual(after.mtime, before.mtime);
    assert.notEqual(after.size, before.size);
  });
});
