'use strict';

// js/mobile-listing.js: the browser's half of the incremental Mobile Files listing.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildHave, buildHaveProgress, mergeListing } from '../js/mobile-listing.js';

const nr = (lineNumber, timestamp = 'T1') => ({ action: 'NewRace', lineNumber, timestamp });
const fin = lineNumber => ({ action: 'Finish', lineNumber });
const race = (devices, extra = {}) => ({ owner: 'alice', raceLabel: 'r-26-12-13', devices, ...extra });
const dev = (name, lines) => ({ name, lines, records: lines.length, lastSeen: 'x' });

describe('mobile-listing.js: buildHave', () => {
  it('describes each held device file by owner/race/device', () => {
    const have = buildHave([race([dev('PhoneA', [nr(1), fin(2)])])]);
    assert.deepEqual(have, { 'alice/r-26-12-13/PhoneA': { count: 2, tail: 2, gen: { lineNumber: 1, timestamp: 'T1' } } });
  });

  it('copes with nothing held, and with a device with no lines', () => {
    assert.deepEqual(buildHave([]), {});
    assert.equal(buildHave([race([{ name: 'P' }])])['alice/r-26-12-13/P'].count, 0);
  });
});

describe('mobile-listing.js: mergeListing', () => {
  const held = [race([dev('PhoneA', [nr(1), fin(2)])])];

  it('takes a whole-file reply as is', () => {
    const out = mergeListing([], [race([{ name: 'PhoneA', records: 2, lastSeen: 's', from: null, lines: [nr(1), fin(2)] }], { progress: { p: 1 } })]);
    assert.equal(out[0].devices[0].lines.length, 2);
    assert.deepEqual(out[0].progress, { p: 1 });
  });

  it('appends a delta to what is held, and keeps the very same array when there is nothing new', () => {
    const grown = mergeListing(held, [race([{ name: 'PhoneA', records: 3, lastSeen: 's', from: 2, lines: [fin(3)] }])]);
    assert.deepEqual(grown[0].devices[0].lines.map(l => l.lineNumber), [1, 2, 3]);
    const same = mergeListing(held, [race([{ name: 'PhoneA', records: 2, lastSeen: 's', from: 2, lines: [] }])]);
    assert.equal(same[0].devices[0].lines, held[0].devices[0].lines);
  });

  it('returns null when a delta does not follow on from what is held (the caller then asks for everything)', () => {
    assert.equal(mergeListing(held, [race([{ name: 'PhoneA', from: 5, lines: [fin(6)] }])]), null);
    assert.equal(mergeListing([], [race([{ name: 'PhoneA', from: 2, lines: [] }])]), null);
  });

  it('drops races and devices the reply does not mention, and rejects a reply that is not a list', () => {
    const two = [race([dev('PhoneA', [nr(1)]), dev('PhoneB', [nr(1)])]), race([dev('PhoneC', [nr(1)])], { raceLabel: 'other' })];
    const out = mergeListing(two, [race([{ name: 'PhoneA', from: 1, lines: [] }])]);
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].devices.map(d => d.name), ['PhoneA']);
    assert.equal(mergeListing(held, { error: 'x' }), null);
  });
});


describe('mobile-listing.js: progress summaries', () => {
  const summary = { version: 'v1', generatedAt: '2026-12-13T10:00:00.000Z', entryCount: 200 };
  const held = [race([dev('PhoneA', [nr(1)])], { progress: summary })];
  const reply = progress => [race([{ name: 'PhoneA', from: 1, lines: [] }], { progress })];

  it('buildHaveProgress reports the version held for each race, and skips races with no progress', () => {
    assert.deepEqual(buildHaveProgress(held), { 'alice/r-26-12-13': 'v1' });
    assert.deepEqual(buildHaveProgress([race([])]), {});
  });

  it('keeps the held summary when the server says it has not changed', () => {
    const out = mergeListing(held, reply({ version: 'v1', same: true }));
    assert.equal(out[0].progress, summary);
  });

  it('takes a new summary as sent, and null (no progress) as null', () => {
    const next = { version: 'v2', generatedAt: 'later', entryCount: 201 };
    assert.equal(mergeListing(held, reply(next))[0].progress, next);
    assert.equal(mergeListing(held, reply(null))[0].progress, null);
  });

  it('asks for everything again when "same" names a version it does not hold', () => {
    assert.equal(mergeListing(held, reply({ version: 'v9', same: true })), null);
    assert.equal(mergeListing([race([dev('PhoneA', [nr(1)])])], reply({ version: 'v1', same: true })), null);
  });
});
