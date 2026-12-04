'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installLocalStorageMock } from './helpers/mock-browser.js';
import {
  isConnectionLoggingEnabled, setConnectionLoggingEnabled,
  connLog, connWarn, connError, installServerLogInterceptor,
} from '../js/connection-log.js';

beforeEach(() => {
  installLocalStorageMock();
});

describe('connection-log.js:isConnectionLoggingEnabled / setConnectionLoggingEnabled', () => {
  it('defaults to disabled and round-trips through localStorage', () => {
    assert.equal(isConnectionLoggingEnabled(), false);
    setConnectionLoggingEnabled(true);
    assert.equal(isConnectionLoggingEnabled(), true);
    setConnectionLoggingEnabled(false);
    assert.equal(isConnectionLoggingEnabled(), false);
  });

  it('carries over a legacy "Bluetooth logging" setting until the new one is first written', () => {
    localStorage.setItem('racemaster-ble-logging', '1');
    assert.equal(isConnectionLoggingEnabled(), true);
    // Once explicitly switched off under the new key, the old value no longer wins.
    setConnectionLoggingEnabled(false);
    assert.equal(isConnectionLoggingEnabled(), false);
  });
});

describe('connection-log.js:connLog / connWarn / connError', () => {
  it('gates routine logging and warnings behind the setting but never errors', t => {
    const log = t.mock.method(console, 'log', () => {});
    const warn = t.mock.method(console, 'warn', () => {});
    const error = t.mock.method(console, 'error', () => {});

    connLog('a'); connWarn('b'); connError('c');
    assert.equal(log.mock.callCount(), 0);
    assert.equal(warn.mock.callCount(), 0);
    assert.equal(error.mock.callCount(), 1);

    setConnectionLoggingEnabled(true);
    connLog('a'); connWarn('b'); connError('c');
    assert.equal(log.mock.callCount(), 1);
    assert.equal(warn.mock.callCount(), 1);
    assert.equal(error.mock.callCount(), 2);
    assert.match(log.mock.calls[0].arguments[0], /^\[\d\d:\d\d:\d\d\.\d{3}\]$/);
  });
});

describe('connection-log.js:installServerLogInterceptor', () => {
  it('traces server requests (method + path only) when enabled, passes everything through, and logs failures as warnings', async t => {
    let handler = async () => ({ status: 200 });
    globalThis.window = { fetch: (...args) => handler(...args) };
    installServerLogInterceptor();
    const log = t.mock.method(console, 'log', () => {});
    const warn = t.mock.method(console, 'warn', () => {});

    // Off: no output, request still goes through untouched.
    const off = await window.fetch('/api/mobile/status?secret=1');
    assert.equal(off.status, 200);
    assert.equal(log.mock.callCount(), 0);

    setConnectionLoggingEnabled(true);
    await window.fetch('https://example.org/api/mobile/status?secret=1', { method: 'POST' });
    assert.equal(log.mock.callCount(), 1);
    const line = log.mock.calls[0].arguments.join(' ');
    assert.match(line, /\[server\] POST \/api\/mobile\/status → 200/);
    assert.doesNotMatch(line, /secret/);

    handler = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(window.fetch('/api/ping'), /Failed to fetch/);
    assert.equal(warn.mock.callCount(), 1);
    assert.match(warn.mock.calls[0].arguments.join(' '), /\[server\] GET \/api\/ping failed after \d+ms: Failed to fetch/);
  });
});
