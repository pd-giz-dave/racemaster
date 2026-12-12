'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { checkForUpdate, describeUpdateCheck } from '../js/update-check.js';

// A service worker stand-in that can change state and announce it.
function worker(state = 'installing') {
  const handlers = new Set();
  return {
    state,
    addEventListener(type, h) { if (type === 'statechange') handlers.add(h); },
    removeEventListener(type, h) { handlers.delete(h); },
    listeners: () => handlers.size,
    become(next) { this.state = next; for (const h of [...handlers]) h(); },
  };
}
const registration = (props = {}, update = async () => {}) => ({ installing: null, waiting: null, update, ...props });

describe('checkForUpdate', () => {
  it('reports unsupported when there is no registration', async () => {
    assert.deepEqual(await checkForUpdate({ getRegistration: async () => undefined }), { outcome: 'unsupported' });
  });

  it('reports current when nothing newer turns up', async () => {
    let updated = 0;
    const reg = registration({}, async () => { updated++; });
    const r = await checkForUpdate({ getRegistration: async () => reg });
    assert.equal(r.outcome, 'current');
    assert.equal(updated, 1, 'asked the browser to check once');
  });

  it('reports error when the check fails (offline)', async () => {
    const reg = registration({}, async () => { throw new TypeError('Failed to fetch'); });
    assert.equal((await checkForUpdate({ getRegistration: async () => reg })).outcome, 'error');
  });

  it('reports error when looking up the registration fails', async () => {
    assert.equal((await checkForUpdate({ getRegistration: async () => { throw new Error('nope'); } })).outcome, 'error');
  });

  it('finds an update that is already waiting, and hands back the worker', async () => {
    const waiting = worker('installed');
    const r = await checkForUpdate({ getRegistration: async () => registration({ waiting }) });
    assert.equal(r.outcome, 'found');
    assert.equal(r.waiting, waiting);
  });

  it('waits for a found version to finish installing, then reports it waiting', async () => {
    const installing = worker('installing');
    const reg = registration({ installing });
    const pending = checkForUpdate({ getRegistration: async () => reg });
    await new Promise(r => setImmediate(r));
    assert.equal(installing.listeners(), 1);
    reg.installing = null; reg.waiting = installing; installing.become('installed');
    const r = await pending;
    assert.equal(r.outcome, 'found');
    assert.equal(r.waiting, installing);
    assert.equal(installing.listeners(), 0, 'listener removed afterwards');
  });

  it('gives up waiting after the timeout but still reports that a version was found', async () => {
    const installing = worker('installing');
    const timers = [];
    const pending = checkForUpdate({
      getRegistration: async () => registration({ installing }),
      installWaitMs: 5000,
      setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
      clearTimer: () => {},
    });
    await new Promise(r => setImmediate(r));
    assert.equal(timers[0].ms, 5000);
    timers[0].fn();
    const r = await pending;
    assert.deepEqual(r, { outcome: 'found', waiting: null });
  });

  it('treats an install that fails (redundant) with nothing waiting as current', async () => {
    const installing = worker('installing');
    const reg = registration({ installing });
    const pending = checkForUpdate({ getRegistration: async () => reg });
    await new Promise(r => setImmediate(r));
    reg.installing = null; installing.become('redundant');
    assert.equal((await pending).outcome, 'current');
  });
});

describe('describeUpdateCheck', () => {
  it('has a glyph and tooltip for every outcome, naming the version and time where useful', () => {
    assert.deepEqual(describeUpdateCheck('current', '(v1.2.3)', '14:32:05'), { glyph: '✓', text: 'Up to date — (v1.2.3) (checked 14:32:05)' });
    assert.match(describeUpdateCheck('found').text, /Update available button/);
    assert.match(describeUpdateCheck('error', '', '09:00:01').text, /offline.*09:00:01/);
    assert.match(describeUpdateCheck('unsupported').text, /no service worker/);
    const glyphs = ['current', 'found', 'error', 'unsupported'].map(o => describeUpdateCheck(o, '', 't').glyph);
    assert.equal(new Set(glyphs).size, 4);
  });
  it('leaves the version out of the tooltip when it is not known', () => {
    assert.equal(describeUpdateCheck('current', '', '10:00:00').text, 'Up to date (checked 10:00:00)');
  });
});
