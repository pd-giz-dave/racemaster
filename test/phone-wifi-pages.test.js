'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  pullLegPages, MAX_PAGES_PER_LEG, cursorAfterPossibleReset, isRelayedRaceStale, forgetCursors, SINCE_PREFIX,
} from '../js/phone-wifi-pages.js';

// A phone serving history the way LocalHttpServer does: at most `pageSize` records past `since`,
// lowest line first, `more` set when any were left out.
function fakePhone(lastLine, { pageSize = 150, failOnCall = null, alwaysMore = false, pingFrom = null } = {}) {
  const calls = [];
  const lines = Array.from({ length: lastLine }, (_, i) => ({
    lineNumber: i + 1,
    action: pingFrom !== null && i + 1 >= pingFrom ? 'Ping' : 'Finish',
  }));
  return {
    calls,
    async fetchPage(since) {
      calls.push(since);
      if (failOnCall !== null && calls.length === failOnCall) throw new Error('link dropped');
      const past = lines.filter(l => l.lineNumber > since);
      return { records: past.slice(0, pageSize), more: alwaysMore || past.length > pageSize };
    },
  };
}

function memoryStore(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k),
    key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, peek: k => m.get(k),
  };
}

function recorder({ pendingOnCall = null } = {}) {
  const got = [];
  return {
    got,
    async syncPage(records) {
      got.push(records.map(r => r.lineNumber));
      return { count: records.length, pending: pendingOnCall !== null && got.length === pendingOnCall };
    },
  };
}

const KEY = 'racemaster-phone-wifi-since-test';
const warnings = [];
const warn = m => warnings.push(m);
const run = (phone, rec, store, extra = {}) => pullLegPages({
  sinceKey: KEY, fetchPage: phone.fetchPage, syncPage: rec.syncPage, store, warn, label: 'test', ...extra,
});

describe('pullLegPages', () => {
  it('pulls a backlog page after page in one go, nothing skipped or repeated', async () => {
    const phone = fakePhone(1000), rec = recorder(), store = memoryStore();

    const r = await run(phone, rec, store);

    assert.deepEqual(rec.got.flat(), Array.from({ length: 1000 }, (_, i) => i + 1));
    assert.equal(rec.got.length, 7);                       // 1000 records at 150 a page
    assert.deepEqual(phone.calls, [0, 150, 300, 450, 600, 750, 900]);   // each from the highest line received
    assert.equal(store.peek(KEY), '1000');
    assert.deepEqual(r, { pushed: 1000, pending: 0, real: true });
  });

  it('makes a single call when the phone has nothing more', async () => {
    const phone = fakePhone(40), rec = recorder(), store = memoryStore();

    const r = await run(phone, rec, store);

    assert.equal(phone.calls.length, 1);
    assert.equal(r.pushed, 40);
  });

  it('resumes from the stored cursor', async () => {
    const phone = fakePhone(400), rec = recorder(), store = memoryStore({ [KEY]: '250' });

    await run(phone, rec, store);

    assert.equal(phone.calls[0], 250);
    assert.deepEqual(rec.got.flat(), Array.from({ length: 150 }, (_, i) => i + 251));
  });

  it('does nothing and keeps the cursor when the phone has no records', async () => {
    const phone = fakePhone(0), rec = recorder(), store = memoryStore({ [KEY]: '7' });

    const r = await run(phone, rec, store);

    assert.equal(rec.got.length, 0);
    assert.equal(store.peek(KEY), '7');
    assert.deepEqual(r, { pushed: 0, pending: 0, real: false });
  });

  it('throws a failure on the first page, for the caller to handle', async () => {
    const phone = fakePhone(1000, { failOnCall: 1 }), rec = recorder(), store = memoryStore();

    await assert.rejects(() => run(phone, rec, store), /link dropped/);
    assert.equal(store.peek(KEY), undefined);
  });

  it('keeps the pages already done when a later page fails, and carries on from there next time', async () => {
    const phone = fakePhone(1000, { failOnCall: 3 }), rec = recorder(), store = memoryStore();
    warnings.length = 0;

    const r = await run(phone, rec, store);

    assert.equal(rec.got.length, 2);
    assert.equal(store.peek(KEY), '300');                  // the highest line actually received
    assert.equal(r.pushed, 300);
    assert.match(warnings[0], /page 3 failed.*carry on next poll/);

    const next = fakePhone(1000), rec2 = recorder();
    await run(next, rec2, store);                          // the next poll
    assert.equal(next.calls[0], 300);
    assert.deepEqual([...rec.got.flat(), ...rec2.got.flat()], Array.from({ length: 1000 }, (_, i) => i + 1));
  });

  it('counts records saved locally (server unreachable) apart from those pushed', async () => {
    const phone = fakePhone(450), rec = recorder({ pendingOnCall: 2 }), store = memoryStore();

    const r = await run(phone, rec, store);

    assert.deepEqual(r, { pushed: 300, pending: 150, real: true });
    assert.equal(store.peek(KEY), '450');                  // pulled and kept locally, so still advanced
  });

  it('stops when the phone says more but sends nothing past the cursor', async () => {
    const phone = fakePhone(10, { pageSize: 150, alwaysMore: true }), rec = recorder(), store = memoryStore();
    warnings.length = 0;

    await run(phone, rec, store);

    assert.equal(phone.calls.length, 2);                   // page 1 (progress), page 2 (empty) -> stop
    assert.equal(rec.got.length, 1);
  });

  it('stops after the page limit so one poll cannot run for ever', async () => {
    const phone = fakePhone(1000), rec = recorder(), store = memoryStore();

    await run(phone, rec, store, { maxPages: 3 });

    assert.equal(rec.got.length, 3);
    assert.equal(store.peek(KEY), '450');
  });

  it('has a page limit large enough for a very large backlog', () => {
    assert.ok(MAX_PAGES_PER_LEG * 150 >= 8650);            // the largest test race so far
  });

  it('is not real data when everything pulled is a Ping heartbeat', async () => {
    const phone = fakePhone(5, { pingFrom: 1 }), rec = recorder(), store = memoryStore();

    const r = await run(phone, rec, store);

    assert.equal(r.real, false);
    assert.equal(r.pushed, 5);                             // still pushed, so Last Seen stays current
  });

  it('treats a phone that sends no more marker as having nothing more', async () => {
    const calls = [];
    const oldPhone = { async fetchPage(since) { calls.push(since); return { records: [{ lineNumber: 1, action: 'Finish' }], more: false }; } };
    const rec = recorder(), store = memoryStore();

    await run(oldPhone, rec, store);

    assert.equal(calls.length, 1);
  });
});

describe('phone-wifi-pages.js:pullLegPages when the server supersedes the device', () => {
  it('forgets the cursor and stops, so the next poll starts the device again from line 0', async () => {
    const phone = fakePhone(10);
    const store = memoryStore({ cur: '4' });
    const r = await pullLegPages({
      sinceKey: 'cur', fetchPage: phone.fetchPage, store, warn: () => {}, label: 'x',
      syncPage: async recs => ({ count: recs.length, pending: false, reset: true }),
    });
    assert.equal(store.peek('cur'), undefined);
    assert.equal(phone.calls.length, 1);
    assert.equal(r.pushed, 6);
  });
});

describe('phone-wifi-pages.js:cursorAfterPossibleReset', () => {
  it('rewinds to 0 when the phone\'s last line is below the cursor (its race was reset)', () => {
    assert.equal(cursorAfterPossibleReset(50, 10), 0);
  });
  it('keeps the cursor when the phone is at or past it, or reports no line number', () => {
    assert.equal(cursorAfterPossibleReset(50, 50), 50);
    assert.equal(cursorAfterPossibleReset(50, 80), 50);
    assert.equal(cursorAfterPossibleReset(50, undefined), 50);
    assert.equal(cursorAfterPossibleReset(50, null), 50);
  });
});

describe('phone-wifi-pages.js:isRelayedRaceStale', () => {
  const base = { staleAfterDays: 2, cursor: 100 };
  it('is stale only when the label is old AND the origin has nothing past our cursor', () => {
    assert.equal(isRelayedRaceStale({ ...base, ageDays: 5, reportedLastLine: 100 }), true);
  });
  it('is not stale when the origin reports a line BELOW the cursor: its race was reset, so it must be pulled again', () => {
    assert.equal(isRelayedRaceStale({ ...base, ageDays: 5, reportedLastLine: 90 }), false);
    assert.equal(isRelayedRaceStale({ ...base, ageDays: 5, reportedLastLine: 0 }), false);
  });
  it('is not stale while the origin keeps adding lines past the cursor (a multi-day event with an old label)', () => {
    assert.equal(isRelayedRaceStale({ ...base, ageDays: 5, reportedLastLine: 101 }), false);
  });
  it('is never stale when the label is younger than the threshold, or carries no date', () => {
    assert.equal(isRelayedRaceStale({ ...base, ageDays: 1, reportedLastLine: 0 }), false);
    assert.equal(isRelayedRaceStale({ ...base, ageDays: null, reportedLastLine: 0 }), false);
  });
  it('treats a missing reported line as nothing new', () => {
    assert.equal(isRelayedRaceStale({ ...base, ageDays: 5, reportedLastLine: undefined }), true);
  });
});

describe('phone-wifi-pages.js:forgetCursors', () => {
  const seed = () => memoryStore({
    [`${SINCE_PREFIX}Pixel 7-seniors-26-09-23`]: '5',
    [`${SINCE_PREFIX}relay-leaf-1-seniors-26-09-23`]: '9',
    [`${SINCE_PREFIX}Pixel 7-juniors-26-09-23`]: '3',
    other: 'keep',
  });
  const norm = s => s.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();

  it('forgets every phone\'s cursor for one race, own and relayed, and nothing else', () => {
    const store = seed();
    assert.equal(forgetCursors(store, 'seniors-26-09-23', norm), 2);
    assert.equal(store.peek(`${SINCE_PREFIX}Pixel 7-juniors-26-09-23`), '3');
    assert.equal(store.peek('other'), 'keep');
    assert.equal(store.length, 2);
  });

  it('forgets them all when no race is given — but never a key outside the prefix', () => {
    const store = seed();
    assert.equal(forgetCursors(store), 3);
    assert.equal(store.peek('other'), 'keep');
  });

  it('forgets nothing for a race no cursor belongs to', () => {
    const store = seed();
    assert.equal(forgetCursors(store, 'nothing-26-01-01', norm), 0);
    assert.equal(store.length, 4);
  });
});

describe('pullLegPages cursor with the Close phone wake-up', () => {
  it('never winds the cursor back when a faster path moved it on while a page was being pushed', async () => {
    const store = memoryStore();
    const phone = fakePhone(10);
    const syncPage = async records => {
      // while this (slow) push is in flight, the wake-up path has already ingested up to line 12
      store.setItem(KEY, '12');
      return { count: records.length, pending: false };
    };

    await pullLegPages({ sinceKey: KEY, fetchPage: phone.fetchPage, syncPage, store, warn, label: 'test' });

    assert.equal(store.peek(KEY), '12');
  });
});
