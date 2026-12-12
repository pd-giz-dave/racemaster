'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installLocalStorageMock } from './helpers/mock-browser.js';
import {
  adoptionKey, loadPendingAdoptions, setPendingAdoption, clearPendingAdoption, eventCourseLabels,
  effectiveAdoptions, adoptionFor, buildAdoptedTargets, completedAdoptions,
  loadAutoDeselectNotices, addAutoDeselectNotice, dismissAutoDeselectNotice, adoptionTargetFor, adoptionFields,
} from '../js/mobile-files-adoption.js';

beforeEach(() => installLocalStorageMock());

const progress = { raceName: 'LMV', raceDate: '', generatedAt: '2026-09-23T10:00:00.000Z', entries: [] };

function races() {
  return [
    {
      owner: 'alice', raceLabel: 'unknown-26-09-23',
      devices: [{ name: 'brave-reef', lines: [] }, { name: 'quiet-fox', lines: [] }],
      adoptions: { 'brave-reef': { raceLabel: 'lmv-seniors', adoptedAt: 'x' } },
    },
    { owner: 'alice', raceLabel: 'lmv-seniors', devices: [], progress },
  ];
}

describe('mobile-files-adoption.js:eventCourseLabels', () => {
  it('derives one date-suffixed label per course in use, skipping an event with no name or date', () => {
    assert.deepEqual(
      eventCourseLabels({ name: 'LMV', date: '23/09/2026' }, ['Seniors', 'Juniors']),
      ['lmv-seniors-26-09-23', 'lmv-juniors-26-09-23'],
    );
    assert.deepEqual(eventCourseLabels({ name: '', date: '23/09/2026' }, ['Seniors']), []);
    assert.deepEqual(eventCourseLabels({ name: 'LMV', date: '' }, ['Seniors']), []);
  });
});

describe('mobile-files-adoption.js:effectiveAdoptions / adoptionFor', () => {
  it('reads server markers keyed per device, not per folder', () => {
    assert.equal(adoptionFor(races(), 'alice', 'unknown-26-09-23', 'brave-reef', {}), 'lmv-seniors');
    assert.equal(adoptionFor(races(), 'alice', 'unknown-26-09-23', 'quiet-fox', {}), null);
  });

  it('a pending local change overrides the server: set adds, null clears', () => {
    setPendingAdoption('alice', 'unknown-26-09-23', 'quiet-fox', 'lmv-juniors');
    setPendingAdoption('alice', 'unknown-26-09-23', 'brave-reef', null);
    const all = effectiveAdoptions(races());
    assert.deepEqual(all.map(a => [a.deviceName, a.raceLabel]), [['quiet-fox', 'lmv-juniors']]);
  });

  it('clearPendingAdoption drops only that entry', () => {
    setPendingAdoption('alice', 'r', 'a', 'x');
    setPendingAdoption('alice', 'r', 'b', 'y');
    clearPendingAdoption('alice', 'r', 'a');
    assert.deepEqual(Object.keys(loadPendingAdoptions()), [adoptionKey('alice', 'r', 'b')]);
  });
});

describe('mobile-files-adoption.js:buildAdoptedTargets', () => {
  it('attaches the progress log held for the target race, or null for an adoption-only delivery', () => {
    const held = { logs: new Map() };
    const stateFor = (label) => (label === 'lmv-seniors' ? held : null);
    assert.deepEqual(buildAdoptedTargets(races(), stateFor, {}), [
      { deviceName: 'brave-reef', fromRaceLabel: 'unknown-26-09-23', raceLabel: 'lmv-seniors', state: held },
    ]);
    assert.equal(buildAdoptedTargets(races(), () => null, {})[0].state, null);
  });
});

describe('mobile-files-adoption.js:completedAdoptions', () => {
  it('is empty until the device has a server file in the target race', () => {
    assert.deepEqual(completedAdoptions(races(), {}), []);
  });

  it('reports the adoption once the same device name lands in the target race (not a pending copy)', () => {
    const rs = races();
    rs[1].devices.push({ name: 'brave-reef', lines: [], pending: true });
    assert.deepEqual(completedAdoptions(rs, {}), []);
    rs[1].devices = [{ name: 'brave-reef', lines: [] }];
    assert.deepEqual(completedAdoptions(rs, {}).map(a => a.deviceName), ['brave-reef']);
  });
});

// Field report: repeatedly starting a fresh test race on the same physical phone kept
// re-adopting it (the previous round's marker was still sitting there), and
// js/views/mobile-files.js's own finishCompletedAdoptions() used to carry the Update-Progress
// tick straight across to the new row every time — silently re-selecting a file the operator
// never looked at. These notices are what that file now records instead, for a persistent
// banner (js/views/mobile-files.js's renderAutoDeselectNotices()) rather than carrying the tick.
describe('mobile-files-adoption.js:auto-deselect notices', () => {
  it('starts empty', () => {
    assert.deepEqual(loadAutoDeselectNotices(), []);
  });

  it('records a notice, readable back by loadAutoDeselectNotices', () => {
    addAutoDeselectNotice({ owner: 'alice', raceLabel: 'lmv-seniors', deviceName: 'brave-reef', fromRaceLabel: 'unknown-26-09-23', at: '2026-09-23T10:00:00.000Z' });
    assert.deepEqual(loadAutoDeselectNotices(), [
      { owner: 'alice', raceLabel: 'lmv-seniors', deviceName: 'brave-reef', fromRaceLabel: 'unknown-26-09-23', at: '2026-09-23T10:00:00.000Z' },
    ]);
  });

  it('re-adding the same owner/raceLabel/deviceName replaces the earlier entry rather than duplicating it', () => {
    addAutoDeselectNotice({ owner: 'alice', raceLabel: 'lmv-seniors', deviceName: 'brave-reef', fromRaceLabel: 'unknown-26-09-23', at: '2026-09-23T10:00:00.000Z' });
    addAutoDeselectNotice({ owner: 'alice', raceLabel: 'lmv-seniors', deviceName: 'brave-reef', fromRaceLabel: 'unknown-26-09-24', at: '2026-09-24T10:00:00.000Z' });
    const notices = loadAutoDeselectNotices();
    assert.equal(notices.length, 1);
    assert.equal(notices[0].fromRaceLabel, 'unknown-26-09-24');
  });

  it('dismissAutoDeselectNotice drops only the matching entry', () => {
    addAutoDeselectNotice({ owner: 'alice', raceLabel: 'lmv-seniors', deviceName: 'brave-reef', fromRaceLabel: 'unknown-26-09-23', at: 'x' });
    addAutoDeselectNotice({ owner: 'alice', raceLabel: 'lmv-juniors', deviceName: 'quiet-fox', fromRaceLabel: 'unknown-26-09-23', at: 'y' });
    dismissAutoDeselectNotice('alice', 'lmv-seniors', 'brave-reef');
    assert.deepEqual(loadAutoDeselectNotices().map(n => n.deviceName), ['quiet-fox']);
  });
});

describe('mobile-files-adoption.js:adoptionTargetFor / adoptionFields', () => {
  const targets = [{ deviceName: 'brave-reef', fromRaceLabel: 'unknown-26-09-23', raceLabel: 'lmv-seniors', state: null }];

  it('matches on the sanitised (deviceName, raceLabel) the device itself reports', () => {
    assert.equal(adoptionTargetFor(targets, 'Brave-Reef', 'unknown-26-09-23'), targets[0]);
  });

  it('does not match a same-named device under a different race label, or once renamed', () => {
    assert.equal(adoptionTargetFor(targets, 'brave-reef', 'other-race'), null);
    assert.equal(adoptionTargetFor(targets, 'brave-reef', 'lmv-seniors'), null);
  });

  it('never matches without both a name and a label', () => {
    assert.equal(adoptionTargetFor(targets, '', 'unknown-26-09-23'), null);
    assert.equal(adoptionTargetFor(targets, 'brave-reef', ''), null);
  });

  it('names the target device and race, and where it was adopted from', () => {
    assert.deepEqual(adoptionFields(targets[0], 'dev-1'), {
      targetDeviceId: 'dev-1', targetRaceLabel: 'lmv-seniors',
      fromRaceLabel: 'unknown-26-09-23', targetDeviceName: 'brave-reef',
    });
  });
});
