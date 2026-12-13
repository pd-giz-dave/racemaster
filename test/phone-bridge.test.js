'use strict';

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { installWindowMock, installLocalStorageMock } from './helpers/mock-browser.js';
import { createPhoneBridge, resetPhoneBridgesForTests } from '../js/phone-bridge.js';

// A stand-in for the popup window a phone's bridge.html lives in.
function fakePopup(url) {
  return {
    url, closed: false, sent: [], location: { href: url },
    postMessage(msg, origin) { this.sent.push({ msg, origin }); },
    close() { this.closed = true; },
  };
}

// Delivers a message to the page as if [popup] (at [origin]) had posted it.
function fromPopup(popup, origin, data) {
  const event = new Event('message');
  event.data = data; event.origin = origin; event.source = popup;
  window.dispatchEvent(event);
}

let popups;
afterEach(() => resetPhoneBridgesForTests());
beforeEach(() => {
  resetPhoneBridgesForTests();
  installLocalStorageMock(); // connLog() reads its on/off switch from localStorage
  installWindowMock();
  globalThis.location = { origin: 'https://app.example' };
  popups = [];
  window.open = (url, name) => { const p = fakePopup(url); p.name = name; popups.push(p); return p; };
});

describe('phone-bridge.js: several bridges at once', () => {
  it('routes each message to the bridge whose popup sent it', async () => {
    const a = createPhoneBridge(), b = createPhoneBridge();
    const openA = a.open('192.168.77.101', 8787), openB = b.open('192.168.77.102', 8787);
    assert.equal(popups.length, 2);
    assert.notEqual(popups[0].name, popups[1].name, 'each phone gets its own named window');
    assert.match(popups[0].url, /^http:\/\/192\.168\.77\.101:8787\/bridge\.html\?origin=/);

    fromPopup(popups[1], 'http://192.168.77.102:8787', { type: 'bridge-ready' });
    await openB;
    assert.equal(b.isOpen(), true);
    assert.equal(a.isOpen(), false, 'A has not been told its popup is ready');
    fromPopup(popups[0], 'http://192.168.77.101:8787', { type: 'bridge-ready' });
    await openA;
    assert.equal(a.isOpen(), true);
  });

  it('matches a response to its own request, and ignores a message from the wrong origin or window', async () => {
    const a = createPhoneBridge(), b = createPhoneBridge();
    const openA = a.open('1.1.1.1', 8787), openB = b.open('2.2.2.2', 8787);
    fromPopup(popups[0], 'http://1.1.1.1:8787', { type: 'bridge-ready' });
    fromPopup(popups[1], 'http://2.2.2.2:8787', { type: 'bridge-ready' });
    await Promise.all([openA, openB]);

    const reply = a.call('GET', '/api/local/status?x=1', 'tok-a');
    assert.deepEqual(popups[0].sent[0].msg, { type: 'bridge-request', id: 1, method: 'GET', path: '/api/local/status?x=1', token: 'tok-a', body: undefined });
    assert.equal(popups[0].sent[0].origin, 'http://1.1.1.1:8787');
    assert.equal(popups[1].sent.length, 0, 'B saw nothing of A\'s request');

    // B's popup answering with A's request id must not resolve A's call
    fromPopup(popups[1], 'http://2.2.2.2:8787', { type: 'bridge-response', id: 1, status: 200, body: { from: 'b' } });
    // a spoofed origin for A's own popup is ignored too
    fromPopup(popups[0], 'http://evil:8787', { type: 'bridge-response', id: 1, status: 200, body: { from: 'evil' } });
    fromPopup(popups[0], 'http://1.1.1.1:8787', { type: 'bridge-response', id: 1, status: 200, body: { from: 'a' } });
    assert.deepEqual(await reply, { status: 200, body: { from: 'a' } });
  });

  it('closing one bridge leaves the other working and fails only its own in-flight requests', async () => {
    const a = createPhoneBridge(), b = createPhoneBridge();
    const openA = a.open('1.1.1.1', 8787), openB = b.open('2.2.2.2', 8787);
    fromPopup(popups[0], 'http://1.1.1.1:8787', { type: 'bridge-ready' });
    fromPopup(popups[1], 'http://2.2.2.2:8787', { type: 'bridge-ready' });
    await Promise.all([openA, openB]);
    const inflightA = a.call('GET', '/api/local/ping', '');
    const inflightB = b.call('GET', '/api/local/ping', '');
    a.close();
    await assert.rejects(inflightA, /Phone connection closed/);
    assert.equal(popups[0].closed, true);
    assert.equal(a.isOpen(), false);
    assert.equal(b.isOpen(), true);
    fromPopup(popups[1], 'http://2.2.2.2:8787', { type: 'bridge-response', id: 1, status: 200, body: { ok: true } });
    assert.deepEqual(await inflightB, { status: 200, body: { ok: true } });
    b.close();
  });

  it('rejects calls on a bridge that is not open, and reports a blocked popup', async () => {
    const a = createPhoneBridge();
    await assert.rejects(a.call('GET', '/x', ''), /Not connected to a phone/);
    window.open = () => null;
    await assert.rejects(a.open('1.1.1.1', 8787), e => /Pop-ups are blocked/.test(e.message) && e.popupBlocked === true);
    assert.equal(a.hasWindow(), false);
  });

  it('times out when the phone never announces itself, keeping the window for another try', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const a = createPhoneBridge();
    const opening = a.open('1.1.1.1', 8787, { timeoutMs: 500 });
    t.mock.timers.tick(500);
    await assert.rejects(opening, /Timed out waiting for the phone/);
    assert.equal(a.hasWindow(), true);
    a.dispose();
  });
});

describe('phone-bridge.js: navigate (the scan re-pointing one popup)', () => {
  it('re-points the open popup at a new address and waits for that address\'s own ready', async () => {
    const a = createPhoneBridge();
    const opening = a.open('1.1.1.1', 8787, { name: 'racemaster-phone-scan' });
    fromPopup(popups[0], 'http://1.1.1.1:8787', { type: 'bridge-ready' });
    await opening;

    const moving = a.navigate('1.1.1.2', 8787);
    assert.match(popups[0].location.href, /^http:\/\/1\.1\.1\.2:8787\/bridge\.html/);
    assert.equal(a.isOpen(), false, 'not ready again until the new page says so');
    // a late ready from the PREVIOUS address is ignored
    fromPopup(popups[0], 'http://1.1.1.1:8787', { type: 'bridge-ready' });
    assert.equal(a.isOpen(), false);
    fromPopup(popups[0], 'http://1.1.1.2:8787', { type: 'bridge-ready' });
    await moving;
    assert.equal(a.isOpen(), true);
    assert.equal(popups.length, 1, 'no second popup was opened');
  });

  it('fails once the window is gone', async () => {
    const a = createPhoneBridge();
    await assert.rejects(a.navigate('1.1.1.2', 8787), /scan window was closed/);
  });
});

// A popup that behaves like a real one for the holding page: it opens showing whatever URL it was
// given, a navigation to the holding page commits at once, and a navigation to a phone stays pending
// (the old page keeps showing) until the test calls commitForeign() — after which reading its
// document throws, as it does for another origin.
function holdingPopup(url) {
  const els = {};
  for (const id of ['holding-heading', 'holding-status', 'holding-found']) els[id] = { textContent: '' };
  const popup = {
    url, closed: false, sent: [], els, showing: url.startsWith('/phone-scan-window.html') ? 'holding' : 'foreign', navs: [],
    postMessage(msg, origin) { this.sent.push({ msg, origin }); },
    close() { this.closed = true; },
    commitForeign() { this.showing = 'foreign'; },
    get document() {
      if (this.showing !== 'holding') throw new Error('SecurityError: blocked a frame from accessing a cross-origin frame');
      return { body: { dataset: { holding: '1' } }, getElementById: id => els[id] };
    },
  };
  popup.location = {
    get href() { return popup.navs.at(-1) ?? url; },
    set href(v) { popup.navs.push(v); if (v.startsWith('/phone-scan-window.html')) popup.showing = 'holding'; },
  };
  return popup;
}

describe('phone-bridge.js: holding page', () => {
  beforeEach(() => {
    window.open = (url, name, features) => { const p = holdingPopup(url); p.name = name; p.features = features; popups.push(p); return p; };
  });

  it('opens our own page first, shows the first status on it, and only then points the window at the phone', async () => {
    const b = createPhoneBridge();
    const opening = b.open('192.168.77.101', 8787, { holding: true, name: 'racemaster-phone-scan', holdingText: { heading: 'Scanning', status: 'Trying 192.168.77.101 (1 of 3)…', found: '' } });
    assert.equal(popups.length, 1);
    assert.equal(popups[0].url, '/phone-scan-window.html', 'the window itself is opened synchronously, on the holding page');
    assert.deepEqual(popups[0].navs, [], 'not yet pointed at the phone');
    await new Promise(r => setTimeout(r, 60));
    assert.match(popups[0].navs[0], /^http:\/\/192\.168\.77\.101:8787\/bridge\.html\?origin=/);
    assert.equal(popups[0].els['holding-heading'].textContent, 'Scanning');
    assert.equal(popups[0].els['holding-status'].textContent, 'Trying 192.168.77.101 (1 of 3)…');
    popups[0].commitForeign();
    fromPopup(popups[0], 'http://192.168.77.101:8787', { type: 'bridge-ready' });
    await opening;
    assert.equal(b.isOpen(), true);
  });

  it('leaves the holding page alone when the previous address never committed anything', async () => {
    const b = createPhoneBridge();
    const opening = b.open('x.1', 8787, { holding: true, timeoutMs: 30 });
    await assert.rejects(opening, /Timed out/);
    assert.equal(popups[0].showing, 'holding', 'an unanswered address leaves our page on screen');
    const next = b.navigate('x.2', 8787, { timeoutMs: 30 });
    await assert.rejects(next, /No phone answered/);
    assert.deepEqual(popups[0].navs.map(u => u.split('/bridge.html')[0]), ['http://x.1:8787', 'http://x.2:8787'], 'no detour back to the holding page was needed');
  });

  it('puts the holding page back after a phone page or an error page has replaced it, before the next probe', async () => {
    const b = createPhoneBridge();
    const opening = b.open('x.1', 8787, { holding: true });
    await new Promise(r => setTimeout(r, 60));
    popups[0].commitForeign();
    fromPopup(popups[0], 'http://x.1:8787', { type: 'bridge-ready' });
    await opening;
    const next = b.navigate('x.2', 8787, { timeoutMs: 30 });
    await assert.rejects(next, /No phone answered/);
    const urls = popups[0].navs.map(u => (u.startsWith('http') ? u.split('/bridge.html')[0] : u));
    assert.deepEqual(urls, ['http://x.1:8787', '/phone-scan-window.html', 'http://x.2:8787']);
  });

  it('shows the latest text, not the page defaults, when it comes back after a phone page', async () => {
    const b = createPhoneBridge();
    const opening = b.open('x.1', 8787, { holding: true, holdingText: { heading: 'Scanning', status: 'Trying x.1 (1 of 3)…' } });
    await new Promise(r => setTimeout(r, 60));
    popups[0].commitForeign();
    fromPopup(popups[0], 'http://x.1:8787', { type: 'bridge-ready' });
    await opening;
    b.setHolding({ status: 'Trying x.2 (2 of 3)…', found: 'Found: Alpha' }); // while a phone's page is showing: remembered
    const next = b.navigate('x.2', 8787, { timeoutMs: 30 });
    await assert.rejects(next, /No phone answered/);
    assert.equal(popups[0].els['holding-heading'].textContent, 'Scanning');
    assert.equal(popups[0].els['holding-status'].textContent, 'Trying x.2 (2 of 3)…');
    assert.equal(popups[0].els['holding-found'].textContent, 'Found: Alpha');  });

  it('setHolding updates the page while it is showing, and never throws while another page is', async () => {
    const b = createPhoneBridge();
    const opening = b.open('x.1', 8787, { holding: true, timeoutMs: 250 });
    opening.catch(() => {}); // asserted at the end
    await new Promise(r => setTimeout(r, 60));
    b.setHolding({ status: 'Trying x.2 (2 of 3)…', found: 'Found: Alpha' });
    assert.equal(popups[0].els['holding-status'].textContent, 'Trying x.2 (2 of 3)…');
    assert.equal(popups[0].els['holding-found'].textContent, 'Found: Alpha');
    popups[0].commitForeign();
    assert.doesNotThrow(() => b.setHolding({ status: 'ignored' }));
    assert.equal(popups[0].els['holding-status'].textContent, 'Trying x.2 (2 of 3)…');
    await assert.rejects(opening, /Timed out/);
  });

  it('without the holding option the window opens straight on the phone, as before', async () => {
    const b = createPhoneBridge();
    const opening = b.open('x.1', 8787, { timeoutMs: 20 });
    assert.match(popups[0].url, /^http:\/\/x\.1:8787\/bridge\.html/);
    assert.doesNotThrow(() => b.setHolding({ status: 'nothing to update' }));
    await assert.rejects(opening, /Timed out/);
  });

  it('reports a window closed by hand while it waits for the holding page', async () => {
    const b = createPhoneBridge();
    const opening = b.open('x.1', 8787, { holding: true });
    popups[0].closed = true;
    await assert.rejects(opening, /closed/);
  });
});
