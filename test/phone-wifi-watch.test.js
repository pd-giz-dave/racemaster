'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { runWatch, ingestWake, MIN_ROUND_MS, RETRY_MIN_MS, RETRY_MAX_MS } from '../js/phone-wifi-watch.js';

// A clock the tests drive by hand: sleep() records the pause and advances it, nothing really waits.
function fakeTime() {
  let t = 0;
  const sleeps = [];
  return { now: () => t, advance: ms => { t += ms; }, sleeps, sleep: async ms => { sleeps.push(ms); t += ms; } };
}

// The watch runs until a reply is STOP (which ends it the way an older phone does), so the last real reply is
// handled in full - ingest, pause and all - before it ends.
const STOP = Object.assign(new Error('stop'), { unsupported: true });

function watch({ replies, raceLabel = 'Race-1', since = () => 0, time = fakeTime(), ingest = async () => {} }) {
  let calls = 0;
  const waits = [];
  const done = runWatch({
    isActive: () => true,
    getRaceLabel: () => raceLabel,
    getSince: since,
    wait: async (label, s) => {
      waits.push([label, s]);
      const reply = calls < replies.length ? replies[calls++] : STOP;
      if (reply instanceof Error) throw reply;
      return typeof reply === 'function' ? reply(time) : reply;
    },
    ingest, sleep: time.sleep, now: time.now,
  });
  return { done, waits, time };
}

const rec = (lineNumber, action = 'Close') => ({ lineNumber, action });

describe('runWatch', () => {
  it('hands what the phone answers with straight to ingest, and asks again from the cursor', async () => {
    let cursor = 0;
    const got = [];
    const { done, waits } = watch({
      replies: [{ records: [rec(1), rec(2)], more: false }, { records: [rec(3)], more: false }],
      since: () => cursor,
      ingest: async (label, result) => { got.push([label, result.records.map(r => r.lineNumber)]); cursor = Math.max(...result.records.map(r => r.lineNumber)); },
    });

    assert.equal(await done, 'unsupported');
    assert.deepEqual(got, [['Race-1', [1, 2]], ['Race-1', [3]]]);
    assert.deepEqual(waits, [['Race-1', 0], ['Race-1', 2], ['Race-1', 3]]); // each from the highest line held (the last is the one that ends the test)
  });

  it('re-arms at once after an empty answer that took the full hold', async () => {
    const { done, time } = watch({
      replies: [t => { t.advance(10_000); return { records: [], more: false }; }, t => { t.advance(10_000); return { records: [], more: false }; }],
    });
    await done;
    assert.deepEqual(time.sleeps, []); // no pause: the wait itself was the pause
  });

  it('pauses after an empty answer that came straight back, so it never spins', async () => {
    const { done, time } = watch({ replies: [{ records: [], more: false }] });
    await done;
    assert.deepEqual(time.sleeps, [MIN_ROUND_MS]);
  });

  it('retries with a doubling pause after an error, up to a ceiling, and resets after an answer', async () => {
    const boom = new Error('link dropped');
    const { done, time } = watch({
      replies: [boom, boom, boom, { records: [], more: false }, boom],
    });
    await done;
    assert.deepEqual(time.sleeps.slice(0, 3), [RETRY_MIN_MS, RETRY_MIN_MS * 2, RETRY_MIN_MS * 4]);
    assert.equal(time.sleeps[4], RETRY_MIN_MS); // the answer reset it (3 retries, the quick empty answer's pause, then this one)
    assert.ok(RETRY_MAX_MS >= RETRY_MIN_MS * 4);
  });

  it('stops for good, saying so, when the phone cannot hold a request (an older build)', async () => {
    const old = Object.assign(new Error('older build'), { unsupported: true });
    const { done, waits } = watch({ replies: [old, { records: [rec(1)], more: false }] });
    assert.equal(await done, 'unsupported');
    assert.equal(waits.length, 1);
  });

  it('waits for a race to be chosen instead of asking about none', async () => {
    const time = fakeTime();
    let calls = 0;
    const waits = [];
    await runWatch({
      isActive: () => calls++ < 3,
      getRaceLabel: () => null,
      getSince: () => 0,
      wait: async () => { waits.push(1); return { records: [], more: false }; },
      ingest: async () => {}, sleep: time.sleep, now: time.now,
    });
    assert.equal(waits.length, 0);
    assert.deepEqual(time.sleeps, [MIN_ROUND_MS, MIN_ROUND_MS, MIN_ROUND_MS]);
  });

  it('carries on after an ingest that throws', async () => {
    const got = [];
    let cursor = 0;
    const { done } = watch({
      replies: [{ records: [rec(1)], more: false }, { records: [rec(2)], more: false }],
      since: () => cursor,
      ingest: async (label, result) => { got.push(result.records[0].lineNumber); cursor++; if (got.length === 1) throw new Error('render failed'); },
    });
    await done;
    assert.deepEqual(got, [1, 2]);
  });

  it('pauses when ingest left the cursor where it was (signed out), not hammering the phone', async () => {
    const { done, time } = watch({
      replies: [{ records: [rec(1)], more: false }],
      since: () => 0,
      ingest: async () => {},
    });
    await done;
    assert.deepEqual(time.sleeps, [MIN_ROUND_MS]);
  });
});

describe('ingestWake', () => {
  let order, saved, cursor;
  const deps = (extra = {}) => ({
    since: 0,
    saveLocal: lines => { order.push('save'); saved.push(...lines.map(l => l.lineNumber)); },
    setSince: n => { order.push('cursor'); cursor = n; },
    refreshLocal: async () => { order.push('refresh'); },
    pushLater: () => { order.push('push'); },
    ...extra,
  });
  beforeEach(() => { order = []; saved = []; cursor = null; });

  it('stores locally, moves the cursor and prints from local data BEFORE the server push starts', async () => {
    const n = await ingestWake({ records: [rec(5), rec(6)], ...deps() });
    assert.equal(n, 2);
    assert.deepEqual(order, ['save', 'cursor', 'refresh', 'push']);
    assert.deepEqual(saved, [5, 6]);
    assert.equal(cursor, 6);
  });

  it('does not wait on the server: the print is done while the push is still going', async () => {
    let pushStarted = false;
    let neverResolves;
    const hung = new Promise(r => { neverResolves = r; });
    const n = await ingestWake({ records: [rec(1)], ...deps({ pushLater: () => { pushStarted = true; return hung; } }) });
    assert.equal(n, 1);            // resolved although the push never will
    assert.equal(pushStarted, true);
    neverResolves();
  });

  it('keeps only lines past the cursor, so a line the poll already brought in is not stored twice', async () => {
    const n = await ingestWake({ records: [rec(3), rec(4), rec(5)], ...deps({ since: 4 }) });
    assert.equal(n, 1);
    assert.deepEqual(saved, [5]);
  });

  it('does nothing at all when every line is already held', async () => {
    const n = await ingestWake({ records: [rec(1), rec(2)], ...deps({ since: 2 }) });
    assert.equal(n, 0);
    assert.deepEqual(order, []);
  });

  it('still pushes to the server when the local repaint fails', async () => {
    await assert.rejects(ingestWake({ records: [rec(1)], ...deps({ refreshLocal: async () => { throw new Error('render failed'); } }) }), /render failed/);
    assert.deepEqual(order, ['save', 'cursor', 'push']);
  });

  it('stores and pushes a batch of only Ping heartbeats without re-running progress', async () => {
    const n = await ingestWake({ records: [rec(7, 'Ping'), rec(8, 'Ping')], ...deps() });
    assert.equal(n, 2);
    assert.deepEqual(order, ['save', 'cursor', 'push']); // no 'refresh'
  });

  it('re-runs progress when a real line comes with heartbeats', async () => {
    await ingestWake({ records: [rec(7, 'Ping'), rec(8, 'Close')], ...deps() });
    assert.deepEqual(order, ['save', 'cursor', 'refresh', 'push']);
  });
});
