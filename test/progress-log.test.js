import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newProgressState, newAuthorId, emitProgress, foldView, foldRecords, effectiveFacts,
  pageSince, applyPages, vectorOf, cursorOf, encodeVector, parseVector, rowToFacts,
} from '../js/progress-log.js';

const HEADER = { raceName: 'Test Race', raceDate: '2026-12-09', timingMethod: 'Beacons' };
const row = (bib, extra = {}) => ({
  bibNumber: bib, name: `Runner ${bib}`, category: 'M40', course: 'Seniors', startTime: '', finishTime: '',
  cpTimes: {}, beaconNumber: 0, beaconClosedAt: '', beaconBatteryPercent: null, beaconCountedAt: '', ...extra,
});
const emit = (state, author, rows, now = 1000, header = HEADER) => emitProgress(state, author, { header, rows, now });
const viewOf = (state) => JSON.stringify(foldView(state));

test('first emit writes the header and one record per runner; the view round-trips the rows', () => {
  const s = newProgressState();
  const recs = emit(s, 'aaaa0001', [row(101), row(102, { cpTimes: { 1: '10:00:01' }, beaconNumber: 7 })]);
  assert.equal(recs.length, 3);
  assert.deepEqual(recs.map(r => r.lineNumber), [1, 2, 3]);
  const v = foldView(s);
  assert.equal(v.raceName, 'Test Race');
  assert.equal(v.timingMethod, 'Beacons');
  assert.equal(v.entries.length, 2);
  assert.deepEqual(v.entries[1].cpTimes, { 1: '10:00:01' });
  assert.equal(v.entries[1].beaconNumber, 7);
  assert.equal(v.entries[0].beaconBatteryPercent, null);
});

test('emitting the same rows again appends nothing', () => {
  const s = newProgressState();
  emit(s, 'aaaa0001', [row(101), row(102)]);
  assert.deepEqual(emit(s, 'aaaa0001', [row(101), row(102)], 2000), []);
});

test('a new checkpoint time is one small record, not a resend of the runner', () => {
  const s = newProgressState();
  emit(s, 'aaaa0001', [row(101), row(102)]);
  const recs = emit(s, 'aaaa0001', [row(101, { cpTimes: { 3: '10:42:17' } }), row(102)], 2000);
  assert.equal(recs.length, 1);
  assert.deepEqual(recs[0].set, { cp3: '10:42:17' });
  assert.equal(recs[0].bib, 101);
});

test('a time that disappears here is a clear; a runner that disappears is a remove', () => {
  const s = newProgressState();
  emit(s, 'aaaa0001', [row(101, { finishTime: '11:00:00' }), row(102)]);
  const cleared = emit(s, 'aaaa0001', [row(101), row(102)], 2000);
  assert.deepEqual(cleared[0].clear, ['finishTime']);
  assert.equal(foldView(s).entries[0].finishTime, '');
  const removed = emit(s, 'aaaa0001', [row(101)], 3000);
  assert.equal(removed[0].remove, true);
  assert.deepEqual(foldView(s).entries.map(e => e.bibNumber), [101]);
});

test('stamps keep rising even if the clock goes backwards', () => {
  const s = newProgressState();
  emit(s, 'aaaa0001', [row(101)], 5000);
  const recs = emit(s, 'aaaa0001', [row(101, { name: 'Renamed' })], 1000);
  const all = s.logs.get('aaaa0001');
  assert.ok(recs[0].stamp > all[0].stamp);
});

test('two authors converge to the same view whatever order the logs arrive in', () => {
  const a = newProgressState();
  const b = newProgressState();
  emit(a, 'aaaa0001', [row(101, { cpTimes: { 1: '10:00:00' } })], 1000);
  emit(b, 'bbbb0002', [row(101, { name: 'Better Name' }), row(103)], 2000);
  const forward = newProgressState();
  const backward = newProgressState();
  for (const src of [a, b]) applyPages(forward, pageSince(src, {}, 100).pages);
  for (const src of [b, a]) applyPages(backward, pageSince(src, {}, 100).pages);
  assert.equal(viewOf(forward), viewOf(backward));
  const v = foldView(forward);
  assert.equal(v.entries.find(e => e.bibNumber === 101).name, 'Better Name');   // newer stamp wins the field
  assert.deepEqual(v.entries.find(e => e.bibNumber === 101).cpTimes, { 1: '10:00:00' }); // other field survives
});

test('an author that has not seen a time never erases it', () => {
  const merged = newProgressState();
  emit(merged, 'aaaa0001', [row(101, { cpTimes: { 3: '10:42:17' } })], 1000);
  // B derives the same runner without CP3 (it has not pulled that phone), later than A wrote it.
  const stale = newProgressState();
  emit(stale, 'bbbb0002', [row(101)], 9000);
  applyPages(merged, pageSince(stale, {}, 100).pages);
  assert.deepEqual(foldView(merged).entries[0].cpTimes, { 3: '10:42:17' });
});

test('a remove hides older facts from every author but not newer ones', () => {
  const s = newProgressState();
  emit(s, 'aaaa0001', [row(101), row(102)], 1000);
  const other = newProgressState();
  applyPages(other, pageSince(s, {}, 100).pages);
  emit(other, 'bbbb0002', [row(102)], 2000);                 // B removes 101
  applyPages(s, pageSince(other, vectorOf(s), 100).pages);
  assert.deepEqual(foldView(s).entries.map(e => e.bibNumber), [102]);
  emit(s, 'aaaa0001', [row(101, { name: 'Back' }), row(102)], 3000);  // re-added later
  assert.deepEqual(foldView(s).entries.map(e => e.bibNumber), [101, 102]);
});

test('foldRecords drops fully superseded records and keeps the highest line', () => {
  const log = [
    { lineNumber: 1, stamp: 1, bib: 5, set: { name: 'a', course: 'x' } },
    { lineNumber: 2, stamp: 2, bib: 5, set: { name: 'b' } },
    { lineNumber: 3, stamp: 3, bib: 6, set: { name: 'c' } },
    { lineNumber: 4, stamp: 4, bib: 6, remove: true },
    { lineNumber: 5, stamp: 5, bib: 5, set: { course: 'y' } },
  ];
  const folded = foldRecords(log);
  assert.deepEqual(folded.map(r => r.lineNumber), [2, 4, 5]);   // 1 and 3 fully superseded
  assert.equal(folded[folded.length - 1].lineNumber, 5);
});

test('folding never changes what the merge produces', () => {
  const s = newProgressState();
  let t = 1000;
  for (let i = 0; i < 30; i++) {
    const rows = [];
    for (let bib = 100; bib < 110; bib++) {
      rows.push(row(bib, { cpTimes: Object.fromEntries(Array.from({ length: i % 6 }, (_, k) => [k + 1, `10:0${k}:${i}`])), finishTime: i > 20 ? '12:00:00' : '' }));
    }
    emit(s, 'aaaa0001', i % 7 === 6 ? rows.slice(1) : rows, t += 1000);
  }
  const raw = s.logs.get('aaaa0001');
  const unfolded = newProgressState();
  unfolded.logs.set('aaaa0001', raw);
  assert.equal(viewOf(s), viewOf(unfolded));
  // and the folded log is much smaller than the number of appends made
  assert.ok(raw.length < 30 * 10);
});

test('paging: the cap bounds each reply, more says so, and following it drains everything', () => {
  const src = newProgressState();
  emit(src, 'aaaa0001', Array.from({ length: 50 }, (_, i) => row(100 + i)));
  const dst = newProgressState();
  let replies = 0;
  for (;;) {
    const { pages, more } = pageSince(src, vectorOf(dst), 8);
    replies++;
    assert.ok(pages.reduce((n, p) => n + p.records.length, 0) <= 8);
    applyPages(dst, pages);
    if (!more) break;
    assert.ok(replies < 20);
  }
  assert.equal(replies, 7);                      // 51 records (50 + header) / 8 per reply
  assert.equal(viewOf(dst), viewOf(src));
  assert.deepEqual(pageSince(src, vectorOf(dst), 8), { pages: [], more: false });
});

test('a drop part-way keeps the pages already applied and resumes from the reported vector', () => {
  const src = newProgressState();
  emit(src, 'aaaa0001', Array.from({ length: 20 }, (_, i) => row(100 + i)));
  const dst = newProgressState();
  applyPages(dst, pageSince(src, vectorOf(dst), 6).pages);          // first page lands
  const afterDrop = cursorOf(dst, 'aaaa0001');
  assert.ok(afterDrop > 0 && afterDrop < cursorOf(src, 'aaaa0001'));
  // second reply is lost in transit; sender asks again from the receiver's vector
  const again = pageSince(src, vectorOf(dst), 6);
  assert.equal(again.pages[0].from, afterDrop);
  applyPages(dst, again.pages);
  assert.ok(cursorOf(dst, 'aaaa0001') > afterDrop);
});

test('a page that would leave a hole is rejected, and resending the same page is harmless', () => {
  const src = newProgressState();
  emit(src, 'aaaa0001', Array.from({ length: 10 }, (_, i) => row(100 + i)));
  const first = pageSince(src, {}, 4).pages;
  const second = pageSince(src, { aaaa0001: first[0].upTo }, 4).pages;
  const dst = newProgressState();
  assert.deepEqual(applyPages(dst, second), { applied: 0, rejected: 1 });   // arrived before page one
  assert.equal(cursorOf(dst, 'aaaa0001'), 0);
  assert.equal(applyPages(dst, first).applied, 4);
  assert.deepEqual(applyPages(dst, first), { applied: 0, rejected: 0 });    // duplicate: nothing changes
  assert.equal(applyPages(dst, second).applied, 4);
});

test('a relay chain (author -> mule -> phone) ends with the author\'s own view', () => {
  const author = newProgressState();
  emit(author, 'aaaa0001', Array.from({ length: 12 }, (_, i) => row(100 + i, { cpTimes: { 1: '10:00:00' } })));
  emit(author, 'aaaa0001', [row(100, { cpTimes: { 1: '10:00:00', 2: '10:30:00' } }), ...Array.from({ length: 11 }, (_, i) => row(101 + i, { cpTimes: { 1: '10:00:00' } }))], 5000);
  const mule = newProgressState();
  const phone = newProgressState();
  for (let i = 0; i < 10; i++) {
    applyPages(mule, pageSince(author, vectorOf(mule), 5).pages);
    applyPages(phone, pageSince(mule, vectorOf(phone), 5).pages);
  }
  assert.equal(viewOf(phone), viewOf(author));
});

test('vectors round-trip and a malformed part is skipped, not fatal', () => {
  const v = { e5f6a7b8: 3, a1b2c3d4: 17 };
  assert.equal(encodeVector(v), 'a1b2c3d4.17,e5f6a7b8.3');
  assert.deepEqual(parseVector('a1b2c3d4.17,e5f6a7b8.3'), v);
  assert.deepEqual(parseVector('a1b2c3d4.17,garbage,,zz.9'), { a1b2c3d4: 17 });
  assert.deepEqual(parseVector(''), {});
  assert.deepEqual(parseVector(undefined), {});
});

test('newAuthorId is 8 hex characters and not constant', () => {
  const ids = new Set(Array.from({ length: 20 }, newAuthorId));
  assert.ok(ids.size > 15);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}$/);
});

test('empty values are absent facts, and checkpoint keys become cp<N>', () => {
  const f = rowToFacts(row(1, { cpTimes: { 2: '10:00:00', 5: 'Retire', 7: '' }, beaconBatteryPercent: 0 }));
  assert.equal(f.get('cp2'), '10:00:00');
  assert.equal(f.get('cp5'), 'Retire');
  assert.equal(f.has('cp7'), false);
  assert.equal(f.get('beaconBatteryPercent'), 0);   // 0% is a real value, not "none"
  assert.equal(f.has('beaconNumber'), false);
  assert.deepEqual([...effectiveFacts(newProgressState())], []);
});

test('size: 200 runners x 10 checkpoints, the whole race, stays small per reply', () => {
  const s = newProgressState();
  const rows = Array.from({ length: 200 }, (_, i) => row(100 + i));
  emit(s, 'aaaa0001', rows, 1000);
  let t = 2000;
  for (let cp = 1; cp <= 10; cp++) {
    for (let i = 0; i < 200; i++) {
      rows[i] = { ...rows[i], cpTimes: { ...rows[i].cpTimes, [cp]: `10:${String(cp).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}` } };
      emit(s, 'aaaa0001', rows, t += 10);
    }
  }
  const { pages } = pageSince(s, {}, 40);
  const bytes = JSON.stringify(pages).length;
  assert.ok(bytes < 40 * 150, `one 40-record reply was ${bytes} bytes`);
  assert.equal(foldView(s).entries[199].cpTimes[10], '10:10:19');
});

import { sanitisePage } from '../js/progress-log.js';

const goodPage = () => ({
  author: 'aaaa0001', from: 0, upTo: 2,
  records: [
    { lineNumber: 1, stamp: 100, bib: 0, set: { raceName: 'R' } },
    { lineNumber: 2, stamp: 101, bib: 5, set: { name: 'A', cp3: '10:00:00', beaconNumber: 4 }, clear: ['finishTime'] },
  ],
});

test('sanitisePage accepts a well-formed page and returns a clean copy', () => {
  const clean = sanitisePage({ ...goodPage(), junk: 1 });
  assert.deepEqual(clean, goodPage());
});

test('sanitisePage rejects the whole page for any bad part', () => {
  const bad = (mutate) => { const p = goodPage(); mutate(p); return sanitisePage(p); };
  assert.equal(bad(p => { p.author = '../etc/passwd'; }), null);          // path-ish author id
  assert.equal(bad(p => { p.author = 'AAAA0001'; }), null);               // not lower-case hex
  assert.equal(bad(p => { p.from = -1; }), null);
  assert.equal(bad(p => { p.upTo = 9; }), null);                          // must equal the last line
  assert.equal(bad(p => { p.records = []; }), null);
  assert.equal(bad(p => { p.records[1].lineNumber = 1; }), null);         // not ascending
  assert.equal(bad(p => { p.records[0].lineNumber = 0; }), null);         // not after `from`
  assert.equal(bad(p => { p.records[1].set.bogus = 'x'; }), null);        // unknown field
  assert.equal(bad(p => { p.records[1].set.name = 5; }), null);           // wrong type
  assert.equal(bad(p => { p.records[1].set.beaconNumber = '4'; }), null); // number expected
  assert.equal(bad(p => { p.records[1].set.name = 'x'.repeat(201); }), null);
  assert.equal(bad(p => { p.records[1].set.cp0 = '10:00:00'; }), null);   // checkpoints start at 1
  assert.equal(bad(p => { p.records[0].set = { name: 'x' }; }), null);    // header bib takes header fields only
  assert.equal(bad(p => { p.records[1].stamp = 'now'; }), null);
  assert.equal(bad(p => { p.records[1] = { lineNumber: 2, stamp: 1, bib: 5 }; }), null);   // does nothing
  assert.equal(bad(p => { p.records[1] = { lineNumber: 2, stamp: 1, bib: 0, remove: true }; }), null); // header can't be removed
  assert.equal(bad(p => { p.records[1] = { lineNumber: 2, stamp: 1, bib: 5, remove: true, set: { name: 'x' } }; }), null);
});

test('applyPages counts an invalid page as rejected and stores nothing from it', () => {
  const s = newProgressState();
  const p = goodPage();
  p.records[1].set.bogus = 'x';
  assert.deepEqual(applyPages(s, [p]), { applied: 0, rejected: 1 });
  assert.equal(s.logs.size, 0);
});
