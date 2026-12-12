'use strict';

// The progress-delivery legs of a WiFi poll (js/phone-wifi-progress.js) against a fake phone that behaves the
// way LocalHttpServer does: it applies pages to the race it holds, adopts a new race identity when an envelope
// names it and a different race, and reports its progress vector in /status. These are the scenarios the
// Bluetooth path's own tests covered (own-race paging, only-what-the-phone-lacks, candidate matching, adoption
// direct and via a relay, plain relay forwarding), now run against the WiFi path that replaced it.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { deliverProgressToPhone, forwardProgressToRelayedPhones } from '../js/phone-wifi-progress.js';
import { WIFI_PAGE_RECORDS } from '../js/progress-delivery.js';
import { newProgressState, emitProgress, applyPages, vectorOf, encodeVector, foldView } from '../js/progress-log.js';

const PROGRESS_HEADER = { raceName: 'Test Race', raceDate: '23/08/2026', course: 'Seniors', timingMethod: 'Beacons' };
const progressRow = (bib, extra = {}) => ({
  bibNumber: bib, name: `Runner ${bib}`, category: 'MSEN', startTime: '', finishTime: '', cpTimes: {}, beaconNumber: 0, ...extra,
});
// A progress-log state for [n] runners authored by [author]; 61 records for n = 60.
function progressStateFor(n, { author = 'aaaa0001', now = 1000 } = {}) {
  const st = newProgressState();
  emitProgress(st, author, { header: PROGRESS_HEADER, rows: Array.from({ length: n }, (_, i) => progressRow(i + 1)), now });
  return st;
}
// Runners for a log of 61 records = two pages; 101 = three.
const TWO_PAGES = 60;
const THREE_PAGES = 100;
const recordsIn = (delivery) => delivery.pages.reduce((n, p) => n + p.records.length, 0);

// A phone's local server: holds one race, applies what it is sent, renames itself on adoption.
function fakePhone({ deviceId = 'dev1', deviceName = 'Phone One', raceLabel = 'test-race', rejectAll = false } = {}) {
  const phone = {
    deviceId, deviceName, raceLabel, progress: newProgressState(), deliveries: [], relayDeliveries: [],
    status() { return { deviceId, deviceName, raceLabel: phone.raceLabel, progressVector: encodeVector(vectorOf(phone.progress)) }; },
    async pushProgress(label, envelope) {
      phone.deliveries.push({ label, ...envelope });
      if (label !== phone.raceLabel) return true; // a route for a race it does not hold: accepted, applied to nothing
      if (envelope.targetDeviceId === deviceId && envelope.targetRaceLabel && envelope.targetRaceLabel !== phone.raceLabel) {
        phone.raceLabel = envelope.targetRaceLabel;
      }
      if (!rejectAll && envelope.pages?.length) applyPages(phone.progress, envelope.pages);
      return true;
    },
    async pushRelay(envelope) { phone.relayDeliveries.push(envelope); return true; },
  };
  return phone;
}

const quiet = { log: () => {}, warn: () => {} };
const contextOf = (currentRaceCandidates = [], adoptedTargets = []) => ({ currentRaceCandidates, adoptedTargets });

async function deliver(phone, context) {
  await deliverProgressToPhone({
    who: phone.deviceName, status: phone.status(), context,
    pushProgress: (label, envelope) => phone.pushProgress(label, envelope), readStatus: async () => phone.status(), ...quiet,
  });
}

async function forward(mule, manifest, context, memory = new Map()) {
  await forwardProgressToRelayedPhones({ muleName: 'Mule', manifest, context, pushRelay: e => mule.pushRelay(e), memory, ...quiet });
  return memory;
}

describe('phone-wifi-progress.js:deliverProgressToPhone — the phone\'s own race', () => {
  it('delivers a page at a time, re-reading the phone\'s cursor between pages, until it matches', async () => {
    const phone = fakePhone();
    const source = progressStateFor(THREE_PAGES);              // 101 records -> 3 pages of at most WIFI_PAGE_RECORDS
    await deliver(phone, contextOf([{ raceLabel: 'test-race', state: source }]));
    assert.equal(phone.deliveries.length, 3);
    for (const d of phone.deliveries) assert.ok(recordsIn(d) <= WIFI_PAGE_RECORDS);
    assert.deepEqual(phone.deliveries.map(d => d.more), [true, true, false]);
    assert.equal(JSON.stringify(foldView(phone.progress)), JSON.stringify(foldView(source)));
  });

  it('sends only what the phone lacks: nothing when unchanged, one record after one runner changed', async () => {
    const phone = fakePhone();
    const source = progressStateFor(TWO_PAGES);
    const ctx = contextOf([{ raceLabel: 'test-race', state: source }]);
    await deliver(phone, ctx);
    const afterFirst = phone.deliveries.length;
    await deliver(phone, ctx);
    assert.equal(phone.deliveries.length, afterFirst, 'a phone that already holds everything must not be re-sent anything');
    emitProgress(source, 'aaaa0001', {
      header: PROGRESS_HEADER, now: 2000,
      rows: Array.from({ length: TWO_PAGES }, (_, i) => progressRow(i + 1, i === 4 ? { cpTimes: { 3: '10:42:17' } } : {})),
    });
    await deliver(phone, ctx);
    assert.equal(phone.deliveries.length, afterFirst + 1);
    assert.equal(recordsIn(phone.deliveries.at(-1)), 1);
    assert.deepEqual(foldView(phone.progress).entries[4].cpTimes, { 3: '10:42:17' });
  });

  it('picks the matching candidate out of several — a phone on one course never gets another course\'s progress', async () => {
    const phone = fakePhone({ raceLabel: 'test-race-juniors' });
    await deliver(phone, contextOf([
      { raceLabel: 'test-race-seniors', state: progressStateFor(5, { author: 'aaaa0001' }) },
      { raceLabel: 'test-race-juniors', state: progressStateFor(7, { author: 'bbbb0002' }) },
    ]));
    assert.equal(phone.deliveries.length, 1);
    assert.deepEqual(Object.keys(vectorOf(phone.progress)), ['bbbb0002']);
    assert.equal(foldView(phone.progress).entries.length, 7);
  });

  it('does not deliver when the phone\'s own race matches no loaded race, or none is loaded', async () => {
    const other = fakePhone({ raceLabel: 'a-different-race' });
    await deliver(other, contextOf([{ raceLabel: 'test-race', state: progressStateFor(5) }]));
    assert.equal(other.deliveries.length, 0);
    const none = fakePhone();
    await deliver(none, contextOf());
    assert.equal(none.deliveries.length, 0);
  });

  it('a phone that applies nothing is sent one page and left alone, not looped at', async () => {
    const phone = fakePhone({ rejectAll: true });
    await deliver(phone, contextOf([{ raceLabel: 'test-race', state: progressStateFor(TWO_PAGES) }]));
    assert.equal(phone.deliveries.length, 1);
  });

  it('a failing delivery is logged, never thrown', async () => {
    const warnings = [];
    await deliverProgressToPhone({
      who: 'Phone One', status: fakePhone().status(), context: contextOf([{ raceLabel: 'test-race', state: progressStateFor(5) }]),
      pushProgress: async () => false, readStatus: async () => fakePhone().status(), log: () => {}, warn: (...a) => warnings.push(a.join(' ')),
    });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /progress delivery failed/);
  });
});

describe('phone-wifi-progress.js:deliverProgressToPhone — adoption of the connected phone', () => {
  const adopted = (state, over = {}) => ({ deviceName: 'phoneone', fromRaceLabel: 'some-temporary-name', raceLabel: 'the-real-race-seniors-26-08-23', state, ...over });

  it('delivers targeted progress, tagged on every page, and the phone adopts the new race', async () => {
    const phone = fakePhone({ raceLabel: 'some-temporary-name' });
    await deliver(phone, contextOf([], [adopted(progressStateFor(TWO_PAGES))]));
    assert.equal(phone.deliveries.length, 2);                  // 61 records, 40 per page
    for (const d of phone.deliveries) {
      assert.equal(d.targetDeviceId, 'dev1');
      assert.equal(d.targetRaceLabel, 'the-real-race-seniors-26-08-23');
      assert.equal(d.fromRaceLabel, 'some-temporary-name');
      assert.equal(d.targetDeviceName, 'phoneone');
    }
    assert.equal(phone.raceLabel, 'the-real-race-seniors-26-08-23');
    assert.equal(foldView(phone.progress).entries.length, TWO_PAGES);
  });

  it('follows the phone\'s rename: the page after the adoption goes to the NEW race\'s route', async () => {
    const phone = fakePhone({ raceLabel: 'some-temporary-name' });
    await deliver(phone, contextOf([], [adopted(progressStateFor(TWO_PAGES))]));
    assert.deepEqual(phone.deliveries.map(d => d.label), ['some-temporary-name', 'the-real-race-seniors-26-08-23']);
  });

  it('sends an adoption-only envelope (no pages) when nothing is held yet for the target race', async () => {
    const phone = fakePhone({ raceLabel: 'some-temporary-name' });
    await deliver(phone, contextOf([], [adopted(null)]));
    assert.equal(phone.deliveries.length, 1);
    assert.deepEqual(phone.deliveries[0].pages, []);
    assert.equal(phone.deliveries[0].targetRaceLabel, 'the-real-race-seniors-26-08-23');
    assert.equal(phone.raceLabel, 'the-real-race-seniors-26-08-23');
  });

  it('does not deliver a second time to an adopted phone that already holds everything', async () => {
    const phone = fakePhone({ raceLabel: 'some-temporary-name' });
    const ctx = contextOf([], [adopted(progressStateFor(10))]);
    await deliver(phone, ctx);
    const delivered = phone.deliveries.length;
    assert.ok(delivered > 0);
    // the phone has been renamed, so it no longer matches the adoption's "from" label
    await deliver(phone, ctx);
    assert.equal(phone.deliveries.length, delivered);
  });

  it('never delivers targeted progress for a phone that has not been adopted', async () => {
    const phone = fakePhone({ raceLabel: 'temp' });
    await deliver(phone, contextOf([], [adopted(progressStateFor(5), { deviceName: 'someoneelse', fromRaceLabel: 'temp' })]));
    assert.equal(phone.deliveries.length, 0);
  });
});

describe('phone-wifi-progress.js:forwardProgressToRelayedPhones', () => {
  const entry = (id, label, name, over = {}) => ({ originDeviceId: id, originRaceLabel: label, originDeviceName: name, ...over });

  it('forwards current-race progress via a raceless Mule to the relayed phone whose race matches — plain, no adoption fields', async () => {
    const mule = fakePhone({ deviceId: 'mule-1', deviceName: 'Mule', raceLabel: '' });
    await forward(mule, [entry('leaf-a', 'test-race', 'Leaf A'), entry('leaf-b', 'some-other-race', 'Leaf B')],
      contextOf([{ raceLabel: 'test-race', state: progressStateFor(TWO_PAGES) }]));
    assert.equal(mule.relayDeliveries.length, 2);
    for (const d of mule.relayDeliveries) {
      assert.equal(d.targetDeviceId, 'leaf-a');
      assert.equal(d.targetRaceLabel, undefined);
      assert.equal(d.fromRaceLabel, undefined);
      assert.equal(d.targetDeviceName, undefined);
    }
  });

  it('forwards only what is new to a relayed phone, and nothing at all when nothing changed', async () => {
    const mule = fakePhone({ deviceId: 'mule-2', deviceName: 'Mule', raceLabel: '' });
    const source = progressStateFor(TWO_PAGES);
    const ctx = contextOf([{ raceLabel: 'test-race', state: source }]);
    const manifest = [entry('leaf-c', 'test-race', 'Leaf C')];
    const memory = await forward(mule, manifest, ctx);
    assert.equal(mule.relayDeliveries.length, 2);
    await forward(mule, manifest, ctx, memory);
    assert.equal(mule.relayDeliveries.length, 2, 'unchanged progress must not be re-forwarded');
    emitProgress(source, 'aaaa0001', {
      header: PROGRESS_HEADER, now: 2000,
      rows: Array.from({ length: TWO_PAGES }, (_, i) => progressRow(i + 1, i === 4 ? { cpTimes: { 3: '10:42:17' } } : {})),
    });
    await forward(mule, manifest, ctx, memory);
    assert.equal(mule.relayDeliveries.length, 3);
    assert.equal(recordsIn(mule.relayDeliveries.at(-1)), 1);
    assert.equal(mule.relayDeliveries.at(-1).targetDeviceId, 'leaf-c');
  });

  it('a manifest that reports the relayed phone\'s own vector is trusted over this browser\'s memory', async () => {
    const mule = fakePhone({ deviceId: 'mule-3', deviceName: 'Mule', raceLabel: '' });
    const source = progressStateFor(30);
    await forward(mule, [entry('leaf-d', 'test-race', 'Leaf D', { progressVector: encodeVector(vectorOf(source)) })],
      contextOf([{ raceLabel: 'test-race', state: source }]));
    assert.equal(mule.relayDeliveries.length, 0);
  });

  it('forwards an adoption to a relayed adopted device, tagged on every page, and does not also send it the plain delivery', async () => {
    const mule = fakePhone({ deviceId: 'mule-4', deviceName: 'Mule', raceLabel: '' });
    const target = { deviceName: 'leafphone', fromRaceLabel: 'leaf-temp-race', raceLabel: 'the-real-race-seniors-26-08-23', state: progressStateFor(TWO_PAGES) };
    await forward(mule, [entry('leaf-dev', 'leaf-temp-race', 'Leaf Phone')], contextOf([{ raceLabel: 'leaf-temp-race', state: progressStateFor(3) }], [target]));
    assert.equal(mule.relayDeliveries.length, 2);
    for (const d of mule.relayDeliveries) {
      assert.equal(d.targetDeviceId, 'leaf-dev');
      assert.equal(d.targetRaceLabel, 'the-real-race-seniors-26-08-23');
      assert.equal(d.fromRaceLabel, 'leaf-temp-race');
      assert.equal(d.targetDeviceName, 'leafphone');
    }
  });

  it('sends an adoption-only envelope when nothing is held yet for the target race', async () => {
    const mule = fakePhone({ deviceId: 'mule-5', deviceName: 'Mule', raceLabel: '' });
    const target = { deviceName: 'leafphone', fromRaceLabel: 'leaf-temp-race', raceLabel: 'the-real-race', state: null };
    await forward(mule, [entry('leaf-dev', 'leaf-temp-race', 'Leaf Phone')], contextOf([], [target]));
    assert.equal(mule.relayDeliveries.length, 1);
    assert.deepEqual(mule.relayDeliveries[0].pages, []);
    assert.equal(mule.relayDeliveries[0].targetRaceLabel, 'the-real-race');
  });

  it('never forwards for a device that is neither on a loaded race nor adopted, and does nothing for an empty manifest', async () => {
    const mule = fakePhone({ deviceId: 'mule-6', deviceName: 'Mule', raceLabel: '' });
    await forward(mule, [entry('leaf-x', 'unrelated-race', 'Leaf X')], contextOf([{ raceLabel: 'test-race', state: progressStateFor(5) }]));
    await forward(mule, [], contextOf([{ raceLabel: 'test-race', state: progressStateFor(5) }]));
    assert.equal(mule.relayDeliveries.length, 0);
  });
});
