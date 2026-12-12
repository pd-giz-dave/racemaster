'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  serverPollPeriodMs, BACKSTOP_POLL_SECONDS, createRefreshScheduler, REFRESH_DEBOUNCE_MS, REFRESH_MIN_GAP_MS,
} from '../js/mobile-files-shared.js';
import { streamStateAction } from '../js/server-events.js';

describe('serverPollPeriodMs', () => {
  it('is exactly the user setting while the stream is not live', () => {
    assert.equal(serverPollPeriodMs(false, 30), 30_000);
    assert.equal(serverPollPeriodMs(false, 1), 1_000);
  });
  it('slows to the two-minute backstop while the stream is live, however low the setting', () => {
    assert.equal(serverPollPeriodMs(true, 5), BACKSTOP_POLL_SECONDS * 1000);
    assert.equal(serverPollPeriodMs(true, 30), 120_000);
  });
  it('never goes faster than a user setting that is already slower than the backstop', () => {
    assert.equal(serverPollPeriodMs(true, 600), 600_000);
  });
});

describe('streamStateAction', () => {
  it('shows online when live, asks the server when down or unauthorised, and ignores connecting', () => {
    assert.equal(streamStateAction('live'), 'online');
    assert.equal(streamStateAction('down'), 'ping');
    assert.equal(streamStateAction('unauthorised'), 'ping');
    assert.equal(streamStateAction('connecting'), 'none');
  });
});

// A fake clock, so the scheduler's timing rules can be checked without waiting.
function schedulerHarness({ runMs = 0 } = {}) {
  let t = 0;
  const timers = [];
  const runs = [];
  const h = {
    runs,
    scheduler: null,
    async advance(ms) {
      const target = t + ms;
      for (;;) {
        const due = timers.filter(x => x.at <= target).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1);
        t = due.at;
        due.fn();
        await new Promise(r => setImmediate(r)); // let the scheduler's own continuations run
      }
      t = target;
      await new Promise(r => setImmediate(r));
    },
    pending: () => timers.length,
  };
  h.scheduler = createRefreshScheduler({
    now: () => t,
    setTimer: (fn, ms) => { const timer = { fn, at: t + ms }; timers.push(timer); return timer; },
    clearTimer: (timer) => { const i = timers.indexOf(timer); if (i >= 0) timers.splice(i, 1); },
    run: () => {
      runs.push(t);
      return new Promise(r => { timers.push({ at: t + runMs, fn: r }); }); // the "network" taking runMs
    },
  });
  return h;
}

describe('createRefreshScheduler', () => {
  it('waits the debounce, then runs once, however many requests arrive in the meantime', async () => {
    const h = schedulerHarness();
    h.scheduler.request(); h.scheduler.request(); h.scheduler.request();
    await h.advance(REFRESH_DEBOUNCE_MS - 1);
    assert.equal(h.runs.length, 0);
    await h.advance(2);
    assert.deepEqual(h.runs, [REFRESH_DEBOUNCE_MS]);
  });

  it('never starts a refresh sooner than the minimum gap after the previous one began', async () => {
    const h = schedulerHarness();
    h.scheduler.request();
    await h.advance(REFRESH_DEBOUNCE_MS + 1);
    assert.equal(h.runs.length, 1);
    h.scheduler.request();                       // right after: must wait out the rest of the gap
    await h.advance(REFRESH_MIN_GAP_MS - 2);      // the first run began at 250, so the gap ends at 2250; now 2249
    assert.equal(h.runs.length, 1);
    await h.advance(2);
    assert.equal(h.runs.length, 2);
    assert.equal(h.runs[1] - h.runs[0], REFRESH_MIN_GAP_MS);
  });

  it('a request that arrives while a refresh is running schedules exactly one more', async () => {
    const h = schedulerHarness({ runMs: 500 });
    h.scheduler.request();
    await h.advance(REFRESH_DEBOUNCE_MS + 1);    // running now
    h.scheduler.request(); h.scheduler.request();
    await h.advance(10_000);
    assert.equal(h.runs.length, 2);
  });

  it('a request after a quiet spell runs after just the debounce', async () => {
    const h = schedulerHarness();
    h.scheduler.request();
    await h.advance(10_000);
    h.scheduler.request();
    const before = h.runs.length;
    await h.advance(REFRESH_DEBOUNCE_MS + 1);
    assert.equal(h.runs.length, before + 1);
  });

  it('cancel() drops a pending refresh', async () => {
    const h = schedulerHarness();
    h.scheduler.request();
    h.scheduler.cancel();
    await h.advance(10_000);
    assert.equal(h.runs.length, 0);
  });

  it('keeps working after a run throws', async () => {
    let t = 0; const timers = []; let calls = 0;
    const scheduler = createRefreshScheduler({
      now: () => t, setTimer: (fn, ms) => { const x = { fn, at: t + ms }; timers.push(x); return x; }, clearTimer() {},
      run: async () => { calls++; throw new Error('server offline'); },
    });
    scheduler.request();
    t = 300; timers.shift().fn(); await new Promise(r => setImmediate(r));
    scheduler.request();
    t = 5000; timers.shift().fn(); await new Promise(r => setImmediate(r));
    assert.equal(calls, 2);
  });
});
