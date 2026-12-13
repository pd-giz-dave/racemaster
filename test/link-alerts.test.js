'use strict';

// js/link-alerts.js: the sticky list of phone WiFi links lost without being asked.

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installWindowMock, installLocalStorageMock } from './helpers/mock-browser.js';
import { loadLinkAlerts, raiseLinkAlert, markLinkRecovered, dismissLinkAlert, linkAlertText, LINK_ALERTS_CHANGED } from '../js/link-alerts.js';
import { linkStalled, linkSilent, phoneLinkHealth } from '../js/tab-icon.js';

let changes;
beforeEach(() => {
  installWindowMock();
  installLocalStorageMock();
  changes = 0;
  window.addEventListener(LINK_ALERTS_CHANGED, () => { changes++; });
});

describe('link-alerts.js: the list', () => {
  it('starts empty and keeps an alert once raised, across a reload (it is in localStorage)', () => {
    assert.deepEqual(loadLinkAlerts(), []);
    assert.equal(raiseLinkAlert('Pixel', 'closed', '2026-12-13T10:00:00.000Z'), true);
    assert.deepEqual(loadLinkAlerts(), [{ deviceName: 'Pixel', kind: 'closed', at: '2026-12-13T10:00:00.000Z' }]);
    assert.equal(changes, 1);
  });

  it('raising for a phone that already has an alert showing is not news', () => {
    raiseLinkAlert('Pixel', 'stalled');
    assert.equal(raiseLinkAlert('Pixel', 'stalled'), false);
    assert.equal(loadLinkAlerts().length, 1);
    assert.equal(changes, 1);
  });

  it('a stalled phone whose window then closes is upgraded to closed, and that is news', () => {
    raiseLinkAlert('Pixel', 'stalled', '2026-12-13T10:00:00.000Z');
    assert.equal(raiseLinkAlert('Pixel', 'closed', '2026-12-13T10:05:00.000Z'), true);
    assert.deepEqual(loadLinkAlerts().map(a => a.kind), ['closed']);
  });

  it('a recovered alert stays until dismissed, and losing the phone again is news again', () => {
    raiseLinkAlert('Pixel', 'stalled', '2026-12-13T10:00:00.000Z');
    assert.equal(markLinkRecovered('Pixel', '2026-12-13T10:01:00.000Z'), true);
    assert.equal(loadLinkAlerts()[0].recoveredAt, '2026-12-13T10:01:00.000Z');
    assert.equal(markLinkRecovered('Pixel'), false); // already marked
    assert.equal(raiseLinkAlert('Pixel', 'stalled', '2026-12-13T11:00:00.000Z'), true);
    assert.equal(loadLinkAlerts()[0].recoveredAt, undefined);
  });

  it('a closed window is not "recovered" by itself — only dismissed', () => {
    raiseLinkAlert('Pixel', 'closed');
    assert.equal(markLinkRecovered('Pixel'), false);
  });

  it('dismissing removes just that phone; dismissing an unknown phone does nothing', () => {
    raiseLinkAlert('A', 'closed');
    raiseLinkAlert('B', 'stalled');
    assert.equal(dismissLinkAlert('A'), true);
    assert.deepEqual(loadLinkAlerts().map(a => a.deviceName), ['B']);
    assert.equal(dismissLinkAlert('nobody'), false);
  });

  it('survives a corrupt stored value', () => {
    localStorage.setItem('racemaster-link-alerts', '{not json');
    assert.deepEqual(loadLinkAlerts(), []);
    localStorage.setItem('racemaster-link-alerts', '{"a":1}');
    assert.deepEqual(loadLinkAlerts(), []);
  });
});

describe('link-alerts.js: wording', () => {
  it('says what happened and what to do', () => {
    assert.match(linkAlertText({ deviceName: 'Pixel', kind: 'closed', at: '2026-12-13T10:00:00.000Z' }), /Lost the WiFi link to "Pixel".*Connect/);
    assert.match(linkAlertText({ deviceName: 'Pixel', kind: 'stalled', at: '2026-12-13T10:00:00.000Z' }), /"Pixel" stopped answering.*dongle WiFi/);
    assert.match(linkAlertText({ deviceName: 'Pixel', kind: 'stalled', at: '2026-12-13T10:00:00.000Z', recoveredAt: '2026-12-13T10:02:00.000Z' }), /answering again/);
  });
});

describe('tab-icon.js: per-link stall checks', () => {
  const NOW = 1_000_000;
  it('linkStalled is trouble reported or silence past the limit; a connecting link never is', () => {
    assert.equal(linkStalled({ connecting: true, issue: true }, NOW), false);
    assert.equal(linkStalled({ issue: true }, NOW), true);
    assert.equal(linkStalled({ lastOkAt: NOW - 5_000, intervalSeconds: 2 }, NOW), false);
    assert.equal(linkStalled({ lastOkAt: NOW - 60_000, intervalSeconds: 2 }, NOW), true);
  });

  it('linkSilent ignores reported trouble (that is raised by the failed polls themselves)', () => {
    assert.equal(linkSilent({ issue: true, lastOkAt: NOW }, NOW), false);
    assert.equal(linkSilent({ lastOkAt: NOW - 60_000, intervalSeconds: 2 }, NOW), true);
    assert.equal(linkSilent({ intervalSeconds: 2 }, NOW), false); // never answered yet: not "silent"
  });

  it('phoneLinkHealth is unchanged', () => {
    assert.equal(phoneLinkHealth([], NOW), 'none');
    assert.equal(phoneLinkHealth([{ lastOkAt: NOW, intervalSeconds: 2 }], NOW), 'ok');
    assert.equal(phoneLinkHealth([{ lastOkAt: NOW }, { issue: true }], NOW), 'stalled');
  });
});
