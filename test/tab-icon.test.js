'use strict';

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { phoneLinkHealth, failedPollsLostLink, startTabIcon, refreshTabIcon, stopTabIcon } from '../js/tab-icon.js';

const T = new Date(2026, 11, 13, 11, 42, 0).getTime();
const link = (over = {}) => ({ connecting: false, issue: false, lastOkAt: T, intervalSeconds: 5, ...over });

afterEach(() => stopTabIcon());

describe('tab-icon.js:phoneLinkHealth', () => {
  it('is none with no phone connected', () => {
    assert.equal(phoneLinkHealth([], T), 'none');
  });

  it('is ok while every phone is answering', () => {
    assert.equal(phoneLinkHealth([link(), link({ lastOkAt: T - 5_000 })], T), 'ok');
  });

  it('is stalled when a phone reports trouble', () => {
    assert.equal(phoneLinkHealth([link(), link({ issue: true })], T), 'stalled');
  });

  it('is stalled when a phone has gone silent without reporting anything', () => {
    // 4 poll intervals of 5 s is 20 s, below the 30 s floor.
    assert.equal(phoneLinkHealth([link()], T + 29_000), 'ok');
    assert.equal(phoneLinkHealth([link()], T + 31_000), 'stalled');
    // A long poll interval widens the allowance: 4 x 30 s = 2 min.
    assert.equal(phoneLinkHealth([link({ intervalSeconds: 30 })], T + 100_000), 'ok');
    assert.equal(phoneLinkHealth([link({ intervalSeconds: 30 })], T + 130_000), 'stalled');
  });

  it('does not call a phone that is still connecting stalled', () => {
    assert.equal(phoneLinkHealth([link({ connecting: true, issue: true, lastOkAt: null })], T), 'ok');
  });
});

describe('tab-icon.js:failedPollsLostLink', () => {
  it('does not alert on a single failed poll, however long the silence', () => {
    assert.equal(failedPollsLostLink(1, T, T + 120_000), false);
  });

  it('does not alert on several quick failures on a short poll interval', () => {
    assert.equal(failedPollsLostLink(2, T, T + 2_000), false);
    assert.equal(failedPollsLostLink(5, T, T + 29_999), false);
  });

  it('alerts once two polls have failed and the phone has been silent for 30 s', () => {
    assert.equal(failedPollsLostLink(2, T, T + 30_000), true);
  });

  it('keeps alerting on later failures (the alert list ignores repeats)', () => {
    assert.equal(failedPollsLostLink(7, T, T + 300_000), true);
  });

  it('treats a link that never answered as silent long enough', () => {
    assert.equal(failedPollsLostLink(2, null, T), true);
  });
});

describe('tab-icon.js:startTabIcon / refreshTabIcon', () => {
  function harness(initialLinks = []) {
    const h = { links: initialLinks, painted: [], now: T, intervalMs: 1_000_000 };
    h.start = () => startTabIcon(() => h.links, {
      now: () => h.now, intervalMs: h.intervalMs, paintIcon: (health, beat) => h.painted.push(`${health}/${beat}`),
    });
    return h;
  }

  it('paints at once, even with no phone connected', () => {
    const h = harness();
    h.start();
    assert.equal(h.painted.length, 1);
    assert.match(h.painted[0], /^none\//);
  });

  it('repaints on every timer tick with a different beat, so the icon always changes', async () => {
    const h = harness();
    h.intervalMs = 5;
    h.start();
    await new Promise(r => setTimeout(r, 40));
    assert.ok(h.painted.length >= 3, `painted ${h.painted.length}`);
    for (let i = 1; i < h.painted.length; i++) assert.notEqual(h.painted[i], h.painted[i - 1]);
  });

  it('a link change repaints only when the health shown changes', () => {
    const h = harness([link()]);
    h.start();
    assert.deepEqual(h.painted, ['ok/1']);
    refreshTabIcon();
    refreshTabIcon();
    assert.deepEqual(h.painted, ['ok/1']); // nothing changed, nothing painted
    h.links = [link({ issue: true })];
    refreshTabIcon();
    assert.deepEqual(h.painted, ['ok/1', 'stalled/1']); // same beat: not a heartbeat, a status change
  });

  it('does nothing once stopped', () => {
    const h = harness();
    h.start();
    stopTabIcon();
    refreshTabIcon();
    assert.equal(h.painted.length, 1);
  });
});
