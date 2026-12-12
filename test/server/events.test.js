'use strict';

import './helpers/setup-root.js';
process.env.RACEMASTER_EVENTS_HEARTBEAT_MS = '40'; // before events.js reads config.js

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';

const {
  publishMobileChange, openEventStream, openStreamCount, closeAllEventStreams,
  MAX_STREAMS_PER_USER, MAX_STREAMS_TOTAL, MAX_BUFFERED_BYTES,
} = await import('../../server/events.js');

// Just enough of a request/response pair for openEventStream: it needs req.socket.setTimeout /
// setNoDelay, and res.writeHead / setHeader / write / end / writableLength / on('close').
function fakePair() {
  const req = { socket: { setTimeout() {}, setNoDelay() {} } };
  const res = new EventEmitter();
  res.status = null; res.headers = {}; res.written = []; res.ended = false; res.writableLength = 0;
  res.setHeader = (k, v) => { res.headers[k] = v; };
  res.writeHead = (status, headers = {}) => { res.status = status; Object.assign(res.headers, headers); };
  res.write = (chunk) => { res.written.push(String(chunk)); return true; };
  res.end = (chunk) => { if (chunk) res.written.push(String(chunk)); res.ended = true; };
  res.text = () => res.written.join('');
  return { req, res };
}

const open = (username, admin = false, valid = () => true) => {
  const { req, res } = fakePair();
  const ok = openEventStream(req, res, username, admin, valid);
  return { req, res, ok };
};

afterEach(() => closeAllEventStreams());

describe('server/events: opening a stream', () => {
  it('replies 200 text/event-stream and says hello straight away', () => {
    const { res, ok } = open('alice');
    assert.equal(ok, true);
    assert.equal(res.status, 200);
    assert.match(res.headers['Content-Type'], /^text\/event-stream/);
    assert.equal(res.headers['X-Accel-Buffering'], 'no');
    assert.match(res.text(), /^event: hello\ndata: \{"heartbeatMs":40\}\n\n/);
  });

  it('refuses a sixth stream for one user with 429 and Retry-After', () => {
    for (let i = 0; i < MAX_STREAMS_PER_USER; i++) assert.equal(open('alice').ok, true);
    const sixth = open('alice');
    assert.equal(sixth.ok, false);
    assert.equal(sixth.res.status, 429);
    assert.equal(sixth.res.headers['Retry-After'], '30');
    assert.equal(openStreamCount('alice'), MAX_STREAMS_PER_USER);
    assert.equal(open('bob').ok, true, 'another user is unaffected');
  });

  it('refuses streams past the overall cap', () => {
    for (let i = 0; i < MAX_STREAMS_TOTAL; i++) assert.equal(open(`user${i}`).ok, true);
    assert.equal(open('one-too-many').ok, false);
  });

  it('forgets a stream when the client goes away', () => {
    const { res } = open('alice');
    assert.equal(openStreamCount('alice'), 1);
    res.emit('close');
    assert.equal(openStreamCount('alice'), 0);
    assert.equal(res.ended, true);
  });
});

describe('server/events: who hears what', () => {
  it('delivers a change only to the owner and to admins', () => {
    const owner = open('alice'), other = open('bob'), admin = open('root', true);
    const before = [owner, other, admin].map(s => s.res.written.length);
    publishMobileChange('alice', 'race-26-08-23', 'device', 'phonea');
    assert.equal(owner.res.written.length, before[0] + 1);
    assert.equal(other.res.written.length, before[1], 'a different user hears nothing');
    assert.equal(admin.res.written.length, before[2] + 1);
    assert.equal(owner.res.written.at(-1),
      'event: mobile\ndata: {"t":"mobile","owner":"alice","race":"race-26-08-23","what":"device","device":"phonea"}\n\n');
  });

  it('leaves the device field out when there is none', () => {
    const { res } = open('alice');
    publishMobileChange('alice', 'r', 'progress');
    assert.equal(res.written.at(-1), 'event: mobile\ndata: {"t":"mobile","owner":"alice","race":"r","what":"progress"}\n\n');
  });

  it('is a harmless no-op with nobody listening', () => {
    assert.doesNotThrow(() => publishMobileChange('alice', 'r', 'device', 'x'));
  });

  it('drops a stream that has stopped draining instead of buffering for it', () => {
    const { res } = open('alice');
    res.writableLength = MAX_BUFFERED_BYTES + 1;
    publishMobileChange('alice', 'r', 'device', 'x');
    assert.equal(openStreamCount('alice'), 0);
    assert.equal(res.ended, true);
  });

  it('survives a write that throws on a dead socket', () => {
    const { res } = open('alice');
    res.write = () => { throw new Error('write after end'); };
    assert.doesNotThrow(() => publishMobileChange('alice', 'r', 'device', 'x'));
    assert.equal(openStreamCount('alice'), 0);
  });
});

describe('server/events: heartbeat and session expiry', () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));

  it('sends a comment line on a timer while the session stays valid', async () => {
    const { res } = open('alice');
    await wait(150);
    const pings = res.written.filter(w => w === ': ping\n\n').length;
    assert.ok(pings >= 2, `expected at least 2 heartbeats, saw ${pings}`);
    assert.equal(res.ended, false);
  });

  it('ends the stream with auth-expired once the session lapses', async () => {
    let valid = true;
    const { res } = open('alice', false, () => valid);
    valid = false;
    await wait(120);
    assert.match(res.text(), /event: auth-expired\ndata: \{\}\n\n$/);
    assert.equal(res.ended, true);
    assert.equal(openStreamCount('alice'), 0);
  });

  it('stops beating after the stream ends', async () => {
    const { res } = open('alice');
    res.emit('close');
    const n = res.written.length;
    await wait(120);
    assert.equal(res.written.length, n);
  });
});
