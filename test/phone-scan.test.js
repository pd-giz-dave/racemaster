'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installLocalStorageMock } from './helpers/mock-browser.js';
import {
  normaliseSubnetPrefix, parseScanRange, scanRange, preparePhones, upsertPhone, removePhone,
  loadKnownPhones, saveKnownPhones, loadScanRange, saveScanRange, clearScanRange, MAX_SCAN_ADDRESSES, PHONE_PORT, SCAN_DEFAULTS, PROBE_TIMEOUT_MS, SINGLE_PROBE_TIMEOUT_MS,
} from '../js/phone-scan.js';

beforeEach(() => installLocalStorageMock());

describe('phone-scan.js:normaliseSubnetPrefix', () => {
  it('uses the first three numbers of a full address and ignores the last element, whatever it is', () => {
    for (const text of ['192.168.77.1', ' 192.168.77.1 ', '192.168.77.0', '192.168.77.254', '192.168.77.x', '192.168.77.', '192.168.77.1/24', '192.168.77.999', '192.168.77.abc']) {
      assert.equal(normaliseSubnetPrefix(text), '192.168.77', text);
    }
  });
  it('still accepts just the first three numbers', () => {
    assert.equal(normaliseSubnetPrefix('192.168.77'), '192.168.77');
    assert.equal(normaliseSubnetPrefix('192.168.77/24'), '192.168.77');
  });
  it('keeps a third number of 0 that is part of the prefix itself', () => {
    assert.equal(normaliseSubnetPrefix('10.0.0'), '10.0.0');
    assert.equal(normaliseSubnetPrefix('10.0.0.1'), '10.0.0');
    assert.equal(normaliseSubnetPrefix('192.168.0.0/24'), '192.168.0');
  });
  it('rejects anything with too few or too many parts, or a bad first three', () => {
    for (const text of ['', '192.168', '192.168.77.1.1', '192.168.256.1', 'a.b.c.d', '192.168.x.1', null]) {
      assert.equal(normaliseSubnetPrefix(text), null, String(text));
    }
  });
});

describe('phone-scan.js:parseScanRange', () => {
  it('expands an inclusive range into full addresses', () => {
    const r = parseScanRange('192.168.77', '100', '103');
    assert.deepEqual(r, { ok: true, addresses: ['192.168.77.100', '192.168.77.101', '192.168.77.102', '192.168.77.103'] });
  });
  it('allows a single address', () => {
    assert.deepEqual(parseScanRange('10.0.0', 5, 5).addresses, ['10.0.0.5']);
  });
  it('takes the dialog\'s default Address (the dongle\'s own) and builds the range from its first three numbers', () => {
    const r = parseScanRange(SCAN_DEFAULTS.address, SCAN_DEFAULTS.from, SCAN_DEFAULTS.to);
    assert.equal(r.addresses[0], '192.168.77.100');
    assert.equal(r.addresses.at(-1), '192.168.77.120');
    assert.equal(r.addresses.length, 21);
  });
  it('rejects a bad prefix, out-of-range or non-integer ends, a reversed range and an over-large one', () => {
    assert.equal(parseScanRange('nope', 1, 2).ok, false);
    assert.equal(parseScanRange('10.0.0', 0, 5).ok, false);
    assert.equal(parseScanRange('10.0.0', 1, 255).ok, false);
    assert.equal(parseScanRange('10.0.0', 'x', 5).ok, false);
    assert.equal(parseScanRange('10.0.0', 1.5, 5).ok, false);
    assert.equal(parseScanRange('10.0.0', 9, 3).ok, false);
    const big = parseScanRange('10.0.0', 1, MAX_SCAN_ADDRESSES + 1);
    assert.equal(big.ok, false);
    assert.match(big.error, new RegExp(String(MAX_SCAN_ADDRESSES)));
    assert.equal(parseScanRange('10.0.0', 1, MAX_SCAN_ADDRESSES).ok, true);
  });
});

describe('phone-scan.js: known phones', () => {
  const phone = (deviceName, address, extra = {}) => ({ deviceName, address, port: PHONE_PORT, token: `tok-${deviceName}`, ...extra });

  it('upsertPhone adds a new phone and replaces one of the same name in place (idempotent)', () => {
    let list = [];
    list = upsertPhone(list, phone('A', '192.168.77.100'));
    list = upsertPhone(list, phone('B', '192.168.77.101'));
    const once = upsertPhone(list, phone('A', '192.168.77.100'));
    assert.deepEqual(once, list, 'finding the same phone again changes nothing');
    const moved = upsertPhone(list, phone('A', '192.168.77.110'));
    assert.deepEqual(moved.map(p => [p.deviceName, p.address]), [['A', '192.168.77.110'], ['B', '192.168.77.101']]);
  });

  it('upsertPhone does not mutate its input and fills defaults', () => {
    const list = [];
    const next = upsertPhone(list, { deviceName: 'A', address: '1.2.3.4', token: 't' });
    assert.equal(list.length, 0);
    assert.equal(next[0].port, PHONE_PORT);
    assert.equal(next[0].raceLabel, null);
  });

  it('removePhone drops by device name', () => {
    const list = [phone('A', '1'), phone('B', '2')];
    assert.deepEqual(removePhone(list, 'A').map(p => p.deviceName), ['B']);
  });

  it('round-trips through localStorage and ignores corrupt data', () => {
    saveKnownPhones([phone('A', '1.1.1.1')]);
    assert.deepEqual(loadKnownPhones().map(p => p.deviceName), ['A']);
    localStorage.setItem('racemaster-phone-wifi-phones', '{not json');
    assert.deepEqual(loadKnownPhones(), []);
    localStorage.setItem('racemaster-phone-wifi-phones', JSON.stringify([{ nope: 1 }, phone('B', '2.2.2.2')]));
    assert.deepEqual(loadKnownPhones().map(p => p.deviceName), ['B']);
  });
});

// A stand-in for createPhoneBridge(): `world` maps an address to how a phone there behaves.
//   undefined                      — nothing answers (navigate times out)
//   { ping, status }               — answers its bridge page; ping/status are the { status, body } replies
function fakeBridge(world, { blockFirst = false } = {}) {
  let window = false, at = null;
  const bridge = {
    visited: [], closeCalls: 0, calls: [],
    hasWindow: () => window,
    async open(address, port, opts) {
      bridge.openOpts = opts;
      if (blockFirst) throw new Error('Popup blocked — allow popups for this site and try again.');
      window = true;
      return bridge.navigate(address);
    },
    async navigate(address) {
      if (!window) throw new Error('The scan window was closed.');
      bridge.visited.push(address);
      at = world[address];
      if (typeof at === 'function') at = at();
      if (!at) throw new Error('No phone answered at this address.');
    },
    async call(method, path, token) {
      bridge.calls.push({ method, path, token });
      if (path === '/api/local/ping') return at.ping;
      if (path === '/api/local/status') return at.status;
      throw new Error(`unexpected ${path}`);
    },
    holdingCalls: [], openOpts: null,
    setHolding(text) { bridge.holdingCalls.push(text); },
    close() { bridge.closeCalls++; window = false; },
    closeWindow() { window = false; },
  };
  return bridge;
}
const ok = body => ({ status: 200, body });
const phoneAt = (name, status = ok({ deviceId: `id-${name}`, deviceName: name, raceLabel: 'fell-26-12-11' })) =>
  ({ ping: ok({ ok: true, deviceName: name, deviceId: `id-${name}` }), status });
const deriveToken = async name => `T(${name})`;

describe('phone-scan.js:scanRange', () => {
  it('reports each phone found, with its derived token, and silently passes addresses nobody answers at', async () => {
    const bridge = fakeBridge({ 'x.1': phoneAt('Alpha'), 'x.3': phoneAt('Gamma') });
    const probed = [], found = [];
    const r = await scanRange({
      addresses: ['x.1', 'x.2', 'x.3'], bridge, deriveToken,
      onProbe: a => probed.push(a), onFound: p => found.push(p),
    });
    assert.deepEqual(probed, ['x.1', 'x.2', 'x.3']);
    assert.deepEqual(r, { scanned: 3, found: 2, stopped: null });
    assert.deepEqual(found.map(p => [p.deviceName, p.address, p.token, p.port, p.raceLabel, p.deviceId]), [
      ['Alpha', 'x.1', 'T(Alpha)', PHONE_PORT, 'fell-26-12-11', 'id-Alpha'],
      ['Gamma', 'x.3', 'T(Gamma)', PHONE_PORT, 'fell-26-12-11', 'id-Gamma'],
    ]);
    // the status call that verifies the token is made with the derived token, the ping without one
    assert.deepEqual(bridge.calls.filter(c => c.path === '/api/local/status').map(c => c.token), ['T(Alpha)', 'T(Gamma)']);
    assert.equal(bridge.closeCalls, 1, 'the scan window is closed at the end');
  });

  it('skips, with a reason, something that answers but is not a usable phone', async () => {
    const bridge = fakeBridge({
      'x.1': { ping: ok({ nope: true }), status: ok({}) },                                  // not a RaceMaster phone
      'x.2': { ping: ok({ ok: true }), status: ok({}) },                                    // older build: no name
      'x.3': phoneAt('Gamma', { status: 401, body: null }),                                // token refused (status() throws via the real api module)
    });
    // apiLocalStatus throws on a non-200 through throwOnLocalApiError; fake call returns the 401 reply for it
    const skips = [], found = [];
    const r = await scanRange({
      addresses: ['x.1', 'x.2', 'x.3'], bridge, deriveToken,
      onSkip: (a, reason) => skips.push([a, reason]), onFound: p => found.push(p),
    });
    assert.equal(found.length, 0);
    assert.equal(r.found, 0);
    assert.equal(skips.length, 3);
    assert.match(skips[0][1], /not like a RaceMaster phone/);
    assert.match(skips[1][1], /older build/);
    assert.match(skips[2][1], /"Gamma" refused its pairing token/);
  });

  it('stops when asked, leaving the rest unprobed', async () => {
    const bridge = fakeBridge({});
    let n = 0;
    const r = await scanRange({ addresses: ['x.1', 'x.2', 'x.3'], bridge, deriveToken, shouldStop: () => n++ >= 1 });
    assert.deepEqual(bridge.visited, ['x.1']);
    assert.deepEqual(r, { scanned: 1, found: 0, stopped: 'user' });
    assert.equal(bridge.closeCalls, 1);
  });

  it('stops when the scan window is closed by hand part-way', async () => {
    const bridge = fakeBridge({ 'x.1': () => { bridge.closeWindow(); return null; } });
    const r = await scanRange({ addresses: ['x.1', 'x.2'], bridge, deriveToken });
    assert.equal(r.stopped, 'closed');
    assert.deepEqual(bridge.visited, ['x.1']);
  });

  it('rejects when the popup cannot be opened at all', async () => {
    const bridge = fakeBridge({}, { blockFirst: true });
    await assert.rejects(scanRange({ addresses: ['x.1'], bridge, deriveToken }), /Popup blocked/);
    assert.equal(bridge.closeCalls, 1);
  });

  it('opens the popup before anything is awaited (a popup blocker only allows it from a click)', () => {
    let openedSynchronously = false;
    const bridge = fakeBridge({});
    const open = bridge.open;
    bridge.open = (...args) => { openedSynchronously = true; return open(...args); };
    const pending = scanRange({ addresses: ['x.1'], bridge, deriveToken });
    assert.equal(openedSynchronously, true, 'open() ran during the synchronous part of the call');
    return pending;
  });
});

describe('phone-scan.js:preparePhones', () => {
  const known = (deviceName, address) => ({ deviceName, address, port: PHONE_PORT, token: `T(${deviceName})` });

  it('tells each confirmed phone, in order, with its own stored token, through one window', async () => {
    const bridge = fakeBridge({ 'x.1': phoneAt('Alpha'), 'x.2': phoneAt('Beta') });
    const told = [], done = [];
    const r = await preparePhones({
      phones: [known('Alpha', 'x.1'), known('Beta', 'x.2')], bridge,
      prepare: async (phone, status) => told.push([phone.token, status.raceLabel]),
      onPrepared: p => done.push(p.deviceName),
    });
    assert.deepEqual(r, { prepared: 2, failed: 0, stopped: null });
    assert.deepEqual(told, [['T(Alpha)', 'fell-26-12-11'], ['T(Beta)', 'fell-26-12-11']]);
    assert.deepEqual(done, ['Alpha', 'Beta']);
    assert.deepEqual(bridge.visited, ['x.1', 'x.2']);
    assert.equal(bridge.closeCalls, 1);
  });

  it('reports a phone nothing answers for, or that refuses its token, and carries on with the rest', async () => {
    const bridge = fakeBridge({
      'x.1': undefined,
      'x.2': phoneAt('Beta', { status: 401, body: null }),
      'x.3': phoneAt('Gamma'),
    });
    const failed = [], told = [];
    const r = await preparePhones({
      phones: [known('Alpha', 'x.1'), known('Beta', 'x.2'), known('Gamma', 'x.3')], bridge,
      prepare: async phone => told.push(phone.token),
      onFailed: (p, reason) => failed.push([p.deviceName, reason]),
    });
    assert.deepEqual(r, { prepared: 1, failed: 2, stopped: null });
    assert.deepEqual(told, ['T(Gamma)']);
    assert.match(failed[0][1], /nothing answered at x\.1/);
    assert.equal(failed[1][0], 'Beta');
    assert.match(failed[1][1], /rejected the pairing token/);
  });

  it('a failing prepare step counts as that phone failing, not the whole run', async () => {
    const bridge = fakeBridge({ 'x.1': phoneAt('Alpha'), 'x.2': phoneAt('Beta') });
    let n = 0;
    const r = await preparePhones({
      phones: [known('Alpha', 'x.1'), known('Beta', 'x.2')], bridge,
      prepare: async () => { if (n++ === 0) throw new Error('boom'); },
    });
    assert.deepEqual(r, { prepared: 1, failed: 1, stopped: null });
  });

  it('does nothing, and opens no window, for an empty list', async () => {
    const bridge = fakeBridge({});
    const r = await preparePhones({ phones: [], bridge });
    assert.deepEqual(r, { prepared: 0, failed: 0, stopped: null });
    assert.deepEqual(bridge.visited, []);
  });

  it('opens its window before anything is awaited, and rejects if that is blocked', async () => {
    let sync = false;
    const bridge = fakeBridge({ 'x.1': phoneAt('Alpha') });
    const open = bridge.open;
    bridge.open = (...a) => { sync = true; return open(...a); };
    const pending = preparePhones({ phones: [known('Alpha', 'x.1')], bridge });
    assert.equal(sync, true);
    await pending;
    await assert.rejects(preparePhones({ phones: [known('Alpha', 'x.1')], bridge: fakeBridge({}, { blockFirst: true }) }), /Popup blocked/);
  });

  it('stops when asked', async () => {
    const bridge = fakeBridge({ 'x.1': phoneAt('Alpha'), 'x.2': phoneAt('Beta') });
    let n = 0;
    const r = await preparePhones({ phones: [known('Alpha', 'x.1'), known('Beta', 'x.2')], bridge, shouldStop: () => n++ >= 1 });
    assert.deepEqual(r, { prepared: 1, failed: 0, stopped: 'user' });
  });
});

describe('phone-scan.js: what the scan window shows, and the timeouts', () => {
  const known = (deviceName, address) => ({ deviceName, address, port: PHONE_PORT, token: `T(${deviceName})` });

  it('a sweep opens its window on the holding page and reports progress and phones found on it', async () => {
    const bridge = fakeBridge({ 'x.1': phoneAt('Alpha') });
    await scanRange({ addresses: ['x.1', 'x.2'], bridge, deriveToken });
    assert.equal(bridge.openOpts.holding, true);
    assert.equal(bridge.openOpts.holdingText.status, 'Trying x.1 (1 of 2)…');
    assert.equal(bridge.holdingCalls.at(-1).status, 'Trying x.2 (2 of 2)…');
    assert.equal(bridge.holdingCalls.at(-1).found, 'Found: Alpha');
  });

  it('confirming opens its window on the holding page too, saying what it is doing', async () => {
    const bridge = fakeBridge({ 'x.1': phoneAt('Alpha'), 'x.2': phoneAt('Beta') });
    await preparePhones({ phones: [known('Alpha', 'x.1'), known('Beta', 'x.2')], bridge });
    assert.equal(bridge.openOpts.holding, true);
    assert.match(bridge.openOpts.holdingText.heading, /current race/);
    assert.equal(bridge.holdingCalls.at(-1).status, 'Beta (2 of 2)…');
    assert.equal(bridge.holdingCalls.at(-1).found, 'Done: 1');
  });

  it('a range sweep gives each address a short time, a single named address or the confirmed list a longer one', async () => {
    assert.ok(PROBE_TIMEOUT_MS <= 1500, 'sweep timeout');
    assert.ok(SINGLE_PROBE_TIMEOUT_MS >= 2 * PROBE_TIMEOUT_MS, 'single-address timeout is clearly longer');
    const sweep = fakeBridge({});
    await scanRange({ addresses: ['x.1'], bridge: sweep, deriveToken });
    assert.equal(sweep.openOpts.timeoutMs, PROBE_TIMEOUT_MS);
    const prep = fakeBridge({ 'x.1': phoneAt('Alpha') });
    await preparePhones({ phones: [known('Alpha', 'x.1')], bridge: prep });
    assert.equal(prep.openOpts.timeoutMs, SINGLE_PROBE_TIMEOUT_MS);
  });
});

describe('phone-scan.js: the remembered address and range', () => {
  beforeEach(() => installLocalStorageMock());

  it('starts at the defaults when nothing has been remembered', () => {
    assert.deepEqual(loadScanRange(), { address: '192.168.77.1', from: '100', to: '120' });
  });

  it('remembers what was last entered, as typed', () => {
    saveScanRange({ address: '10.1.2.3', from: '5', to: '60' });
    assert.deepEqual(loadScanRange(), { address: '10.1.2.3', from: '5', to: '60' });
    saveScanRange({ address: '10.1.2', from: '', to: '999' }); // an invalid entry comes back as it was left
    assert.deepEqual(loadScanRange(), { address: '10.1.2', from: '', to: '999' });
  });

  it('clearing goes back to the defaults', () => {
    saveScanRange({ address: '10.1.2.3', from: '5', to: '60' });
    clearScanRange();
    assert.deepEqual(loadScanRange(), { address: '192.168.77.1', from: '100', to: '120' });
  });

  it('falls back per field for damaged or odd stored data, and never throws', () => {
    localStorage.setItem('racemaster-phone-scan-range', 'not json');
    assert.deepEqual(loadScanRange(), { address: '192.168.77.1', from: '100', to: '120' });
    localStorage.setItem('racemaster-phone-scan-range', JSON.stringify({ address: { x: 1 }, from: 7, to: 'x'.repeat(100) }));
    assert.deepEqual(loadScanRange(), { address: '192.168.77.1', from: '7', to: '120' });
  });
});
