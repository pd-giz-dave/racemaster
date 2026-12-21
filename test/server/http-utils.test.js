'use strict';

import './helpers/setup-root.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import zlib from 'zlib';

import { readBody, jsonReply, sendBody, parseDataPath, PayloadTooLargeError, UnsupportedEncodingError, BadBodyError, MAX_BODY_BYTES, SMALL_BODY_BYTES } from '../../server/http-utils.js';
import { acceptsGzip, isCompressibleExt, gzipCached, GZIP_MIN_BYTES } from '../../server/compress.js';

function fakeReq(chunks) {
  const req = new EventEmitter();
  queueMicrotask(() => {
    for (const c of chunks) req.emit('data', Buffer.from(c));
    req.emit('end');
  });
  return req;
}

function fakeRes() {
  return {
    statusCode: null, headers: null, body: null,
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(body) { this.body = body; },
  };
}

describe('server/http-utils.js:readBody', () => {
  it('concatenates data chunks into the full utf8 body', async () => {
    const body = await readBody(fakeReq(['{"a":', '1}']));
    assert.equal(body, '{"a":1}');
  });

  it('resolves to empty string for a body with no chunks', async () => {
    const body = await readBody(fakeReq([]));
    assert.equal(body, '');
  });

  it('rejects if the request stream errors', async () => {
    const req = new EventEmitter();
    queueMicrotask(() => req.emit('error', new Error('boom')));
    await assert.rejects(() => readBody(req), /boom/);
  });
});

describe('server/http-utils.js:jsonReply', () => {
  it('writes the status, a JSON content-type header, and the JSON-serialised body', () => {
    const res = fakeRes();
    jsonReply(res, 201, { ok: true, n: 1 });
    assert.equal(res.statusCode, 201);
    assert.equal(res.headers['Content-Type'], 'application/json');
    assert.equal(res.body, '{"ok":true,"n":1}');
  });
});

describe('server/http-utils.js:parseDataPath', () => {
  it('parses a valid /api/data/:owner/:fullName path', () => {
    assert.deepEqual(parseDataPath('/api/data/alice/race-private'),
      { owner: 'alice', fullName: 'race-private', visibility: 'private' });
    assert.deepEqual(parseDataPath('/api/data/alice/race-public'),
      { owner: 'alice', fullName: 'race-public', visibility: 'public' });
  });

  it('sanitises owner/fullName the same way dataset names are sanitised', () => {
    const parsed = parseDataPath('/api/data/Alice!/Race 2026-private');
    assert.equal(parsed.owner, 'alice');
    assert.equal(parsed.fullName, 'race2026-private');
  });

  it('returns null when there is no owner/fullName split, or no -private/-public suffix', () => {
    assert.equal(parseDataPath('/api/data/onlyowner'), null);
    assert.equal(parseDataPath('/api/data/alice/race-nosuffix'), null);
  });
});

describe('http-utils.js:readBody size limit', () => {
  it('rejects with PayloadTooLargeError (status 413) once the streamed body passes the limit', async () => {
    await assert.rejects(readBody(fakeReq(['aaaa', 'bbbb', 'cccc']), 10), e => e instanceof PayloadTooLargeError && e.status === 413);
  });

  it('accepts a body exactly at the limit', async () => {
    assert.equal(await readBody(fakeReq(['aaaaa', 'bbbbb']), 10), 'aaaaabbbbb');
  });

  it('rejects up front when Content-Length already exceeds the limit, without reading anything', async () => {
    const req = new EventEmitter();
    req.headers = { 'content-length': '11' };
    await assert.rejects(readBody(req, 10), PayloadTooLargeError);
  });

  it('defaults to a generous cap and has a much smaller one for sign-in style requests', () => {
    assert.ok(MAX_BODY_BYTES >= 8 * 1024 * 1024);
    assert.ok(SMALL_BODY_BYTES <= 64 * 1024);
  });
});

function gzReq(raw, headers = { 'content-encoding': 'gzip' }) {
  const req = new EventEmitter();
  req.headers = headers;
  queueMicrotask(() => { req.emit('data', raw); req.emit('end'); });
  return req;
}

// Resolves with the fake response once end() has been called (compression is asynchronous).
function finished(res) {
  return new Promise(resolve => { const end = res.end.bind(res); res.end = body => { end(body); resolve(res); }; });
}

describe('http-utils.js:readBody with Content-Encoding', () => {
  it('inflates a gzip body', async () => {
    assert.equal(await readBody(gzReq(zlib.gzipSync('{"a":[1,2,3]}'))), '{"a":[1,2,3]}');
  });

  it('applies the size limit to the inflated body, not just the bytes received', async () => {
    const bomb = zlib.gzipSync(Buffer.alloc(100000, 0x20));
    assert.ok(bomb.length < 1000);
    await assert.rejects(readBody(gzReq(bomb), 5000), e => e instanceof PayloadTooLargeError);
  });

  it('applies the size limit to the compressed bytes too', async () => {
    await assert.rejects(readBody(gzReq(Buffer.alloc(50, 1)), 10), PayloadTooLargeError);
  });

  it('rejects a body that says gzip but is not (BadBodyError, 400)', async () => {
    await assert.rejects(readBody(gzReq(Buffer.from('plain text'))), e => e instanceof BadBodyError && e.status === 400);
  });

  it('rejects an encoding it cannot read (UnsupportedEncodingError, 415) and accepts identity', async () => {
    await assert.rejects(readBody(gzReq(Buffer.from('x'), { 'content-encoding': 'br' })), e => e instanceof UnsupportedEncodingError && e.status === 415);
    assert.equal(await readBody(gzReq(Buffer.from('ok'), { 'content-encoding': 'identity' })), 'ok');
  });
});

describe('http-utils.js:sendBody / jsonReply compression', () => {
  const big = { rows: Array.from({ length: 200 }, (_, i) => ({ i, name: `runner ${i}` })) };

  it('gzips a reply of a useful size for a client that accepts it', async () => {
    const res = Object.assign(fakeRes(), { gzipOk: true });
    const done = finished(res);
    jsonReply(res, 200, big);
    await done;
    assert.equal(res.headers['Content-Encoding'], 'gzip');
    assert.equal(res.headers['Vary'], 'Accept-Encoding');
    assert.equal(Number(res.headers['Content-Length']), res.body.length);
    assert.deepEqual(JSON.parse(zlib.gunzipSync(res.body)), big);
  });

  it('sends a small reply, or one to a client that does not accept gzip, exactly as before', () => {
    const small = Object.assign(fakeRes(), { gzipOk: true });
    jsonReply(small, 200, { ok: true });
    assert.deepEqual(small.headers, { 'Content-Type': 'application/json' });
    assert.equal(small.body, '{"ok":true}');
    const plain = fakeRes();
    jsonReply(plain, 200, big);
    assert.deepEqual(plain.headers, { 'Content-Type': 'application/json' });
    assert.deepEqual(JSON.parse(plain.body), big);
  });

  it('compress:false sends the data untouched even when the client takes gzip', () => {
    const res = Object.assign(fakeRes(), { gzipOk: true });
    sendBody(res, 200, { 'Content-Type': 'application/octet-stream' }, Buffer.alloc(GZIP_MIN_BYTES * 4, 1), { compress: false });
    assert.equal(res.headers['Content-Encoding'], undefined);
    assert.equal(res.body.length, GZIP_MIN_BYTES * 4);
  });

  it('uses a supplied pre-compressed copy as is', () => {
    const res = Object.assign(fakeRes(), { gzipOk: true });
    const gz = zlib.gzipSync('x'.repeat(5000));
    sendBody(res, 200, { 'Content-Type': 'text/plain' }, 'x'.repeat(5000), { gzipped: gz });
    assert.equal(res.body, gz);
    assert.equal(res.headers['Content-Encoding'], 'gzip');
  });
});

describe('compress.js', () => {
  it('acceptsGzip reads the Accept-Encoding header', () => {
    assert.equal(acceptsGzip({ headers: { 'accept-encoding': 'gzip, deflate, br' } }), true);
    assert.equal(acceptsGzip({ headers: { 'accept-encoding': 'br' } }), false);
    assert.equal(acceptsGzip({ headers: {} }), false);
    assert.equal(acceptsGzip({}), false);
  });

  it('compresses text file types and leaves images and the APK alone', () => {
    for (const ext of ['.js', '.css', '.html', '.json', '.svg']) assert.equal(isCompressibleExt(ext), true, ext);
    for (const ext of ['.png', '.apk', '.ico2', '']) assert.equal(isCompressibleExt(ext), false, ext);
  });

  it('gzipCached reuses the compressed copy while the file is unchanged and recompresses when it changes', async () => {
    const a = Buffer.from('a'.repeat(3000));
    const first = await gzipCached('/probe.js', a);
    assert.equal(await gzipCached('/probe.js', Buffer.from('a'.repeat(3000))), first); // same bytes -> same cached buffer
    const second = await gzipCached('/probe.js', Buffer.from('b'.repeat(3000)));
    assert.notEqual(second, first);
    assert.equal(zlib.gunzipSync(second).toString(), 'b'.repeat(3000));
  });
});
