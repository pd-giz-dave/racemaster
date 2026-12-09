'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { pullLegPages, MAX_PAGES_PER_LEG } from '../js/phone-wifi-pages.js';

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
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), peek: k => m.get(k) };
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
