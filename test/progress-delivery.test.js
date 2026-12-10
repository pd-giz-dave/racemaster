import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newProgressState, emitProgress, applyPages, vectorOf, encodeVector, foldView } from '../js/progress-log.js';
import { deliverProgressPages, receiverIsCurrent, BLE_PAGE_RECORDS, WIFI_PAGE_RECORDS } from '../js/progress-delivery.js';

const row = (bib) => ({ bibNumber: bib, name: `Runner ${bib}`, category: 'M', startTime: '', finishTime: '', cpTimes: {}, beaconNumber: 0 });
const HEADER = { raceName: 'R', raceDate: '2026-12-09', course: 'Seniors', timingMethod: 'Beacons' };
const sourceWith = (n) => {
  const s = newProgressState();
  emitProgress(s, 'aaaa0001', { header: HEADER, rows: Array.from({ length: n }, (_, i) => row(100 + i)), now: 1000 });
  return s;
};

// A phone: applies what it is sent under the same no-holes rule, and reports its vector.
function fakePhone({ rejectAll = false, dropOnSend = Infinity } = {}) {
  const phone = { state: newProgressState(), sends: [], rejectAll, dropOnSend };
  phone.send = async (env) => {
    if (phone.sends.length + 1 >= phone.dropOnSend) { phone.sends.push({ dropped: true }); throw new Error('link dropped'); }
    phone.sends.push(env);
    if (!phone.rejectAll) applyPages(phone.state, env.pages);
  };
  phone.readVector = async () => encodeVector(vectorOf(phone.state));
  return phone;
}

test('page sizes: Bluetooth smaller than WiFi', () => {
  assert.ok(BLE_PAGE_RECORDS < WIFI_PAGE_RECORDS);
});

test('a phone that holds nothing is brought fully up to date, page by page, re-asking where it is each time', async () => {
  const src = sourceWith(70);                       // 71 records
  const phone = fakePhone();
  const r = await deliverProgressPages({ state: src, vector: '', maxRecords: 20, send: phone.send, readVector: phone.readVector });
  assert.equal(r.complete, true);
  assert.equal(r.sentPages, 4);                     // 71 / 20
  assert.equal(r.sentRecords, 71);
  assert.equal(JSON.stringify(foldView(phone.state)), JSON.stringify(foldView(src)));
  for (const env of phone.sends.slice(0, -1)) assert.equal(env.more, true);
  assert.equal(phone.sends.at(-1).more, false);
});

test('a phone that is already current is sent nothing at all', async () => {
  const src = sourceWith(10);
  const phone = fakePhone();
  applyPages(phone.state, [...src.logs].map(([author, records]) => ({ author, from: 0, upTo: records.at(-1).lineNumber, records })));
  const vector = encodeVector(vectorOf(phone.state));
  assert.equal(receiverIsCurrent(src, vector), true);
  const r = await deliverProgressPages({ state: src, vector, maxRecords: 20, send: phone.send, readVector: phone.readVector });
  assert.deepEqual([r.sentPages, r.sentRecords, r.complete], [0, 0, true]);
  assert.equal(phone.sends.length, 0);
});

test('only what is new is sent: one new checkpoint time is one record', async () => {
  const src = sourceWith(30);
  const phone = fakePhone();
  await deliverProgressPages({ state: src, vector: '', maxRecords: 20, send: phone.send, readVector: phone.readVector });
  phone.sends.length = 0;
  emitProgress(src, 'aaaa0001', { header: HEADER, rows: Array.from({ length: 30 }, (_, i) => ({ ...row(100 + i), ...(i === 0 ? { cpTimes: { 3: '10:42:17' } } : {}) })), now: 2000 });
  assert.equal(receiverIsCurrent(src, encodeVector(vectorOf(phone.state))), false);
  const r = await deliverProgressPages({ state: src, vector: encodeVector(vectorOf(phone.state)), maxRecords: 20, send: phone.send, readVector: phone.readVector });
  assert.equal(r.sentRecords, 1);
  assert.deepEqual(foldView(phone.state).entries[0].cpTimes, { 3: '10:42:17' });
});

test('a dropped link costs the page in flight; the next visit resumes from what the phone reports, each record applied once', async () => {
  const src = sourceWith(70);
  const phone = fakePhone({ dropOnSend: 3 });       // pages 1 and 2 land, page 3 is lost
  await assert.rejects(deliverProgressPages({ state: src, vector: '', maxRecords: 20, send: phone.send, readVector: phone.readVector }), /link dropped/);
  const held = Object.values(vectorOf(phone.state))[0];
  assert.ok(held > 0 && held < 71);

  phone.dropOnSend = Infinity;
  const r = await deliverProgressPages({ state: src, vector: encodeVector(vectorOf(phone.state)), maxRecords: 20, send: phone.send, readVector: phone.readVector });
  assert.equal(r.complete, true);
  assert.equal(JSON.stringify(foldView(phone.state)), JSON.stringify(foldView(src)));
  const delivered = phone.sends.filter(e => !e.dropped).reduce((n, e) => n + e.pages.reduce((m, p) => m + p.records.length, 0), 0);
  assert.equal(delivered, 71);                      // nothing sent twice
});

test('a phone that does not move after a page stops the visit instead of looping', async () => {
  const src = sourceWith(70);
  const phone = fakePhone({ rejectAll: true });
  const r = await deliverProgressPages({ state: src, vector: '', maxRecords: 20, send: phone.send, readVector: phone.readVector });
  assert.equal(r.complete, false);
  assert.equal(phone.sends.length, 1);
});

test('a phone whose cursor cannot be read stops after one page rather than guessing', async () => {
  const src = sourceWith(70);
  const phone = fakePhone();
  const r = await deliverProgressPages({ state: src, vector: '', maxRecords: 20, send: phone.send, readVector: async () => null });
  assert.equal(r.complete, false);
  assert.equal(phone.sends.length, 1);
});

test('maxPages bounds one visit', async () => {
  const src = sourceWith(200);
  const phone = fakePhone();
  const r = await deliverProgressPages({ state: src, vector: '', maxRecords: 20, maxPages: 3, send: phone.send, readVector: phone.readVector });
  assert.equal(r.complete, false);
  assert.equal(r.sentPages, 3);
});

test('a relay hop (no way to ask the target) assumes each page applied and returns where it believes the target is', async () => {
  const src = sourceWith(45);
  const sent = [];
  const r = await deliverProgressPages({ state: src, vector: {}, maxRecords: 20, send: async (e) => { sent.push(e); }, extra: { targetDeviceId: 'dev-1' } });
  assert.equal(r.complete, true);
  assert.equal(sent.length, 3);
  assert.ok(sent.every(e => e.targetDeviceId === 'dev-1'));
  const again = await deliverProgressPages({ state: src, vector: r.vector, maxRecords: 20, send: async () => { throw new Error('should not send'); } });
  assert.equal(again.sentPages, 0);
});

test('adoption fields ride every page, and an adoption-only envelope is sent only when there is nothing held for the target race', async () => {
  const adoption = { targetDeviceId: 'd', targetRaceLabel: 'real-race', fromRaceLabel: 'temp', targetDeviceName: 'phoneone' };
  const src = sourceWith(30);
  const phone = fakePhone();
  await deliverProgressPages({ state: src, vector: '', maxRecords: 20, send: phone.send, readVector: phone.readVector, extra: adoption, sendAdoptionOnly: true });
  assert.ok(phone.sends.every(e => e.targetRaceLabel === 'real-race' && e.fromRaceLabel === 'temp'));
  assert.equal(phone.sends.length, 2);

  // fully delivered already: nothing more, and no stray adoption-only envelope either
  const again = fakePhone();
  applyPages(again.state, [...src.logs].map(([author, records]) => ({ author, from: 0, upTo: records.at(-1).lineNumber, records })));
  await deliverProgressPages({ state: src, vector: encodeVector(vectorOf(again.state)), maxRecords: 20, send: again.send, readVector: again.readVector, extra: adoption, sendAdoptionOnly: true });
  assert.equal(again.sends.length, 0);

  // nothing held for the target race: one page-less envelope still tells the phone it was adopted
  const none = fakePhone();
  const r = await deliverProgressPages({ state: null, vector: '', maxRecords: 20, send: none.send, readVector: none.readVector, extra: adoption, sendAdoptionOnly: true });
  assert.deepEqual(none.sends, [{ pages: [], more: false, ...adoption }]);
  assert.equal(r.complete, true);
});

test('a vector from another race (different authors) means send everything: the phone\'s old-race cursor is harmless', async () => {
  const src = sourceWith(10);
  const phone = fakePhone();
  const r = await deliverProgressPages({ state: src, vector: 'bbbb0002.500', maxRecords: 20, send: phone.send, readVector: phone.readVector });
  assert.equal(r.sentRecords, 11);
});
