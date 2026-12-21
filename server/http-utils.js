'use strict';

import { sanitiseName } from './datasets.js';
import { gzipBuffer, gunzipBuffer, GZIP_MIN_BYTES } from './compress.js';

// Small HTTP helpers shared by every module under server/routes/: buffering a request body
// (gunzipping it when the client compressed it), sending a uniform JSON reply (gzipped when the
// client accepts that and the reply is big enough), and parsing /api/data/:owner/:fullName's path
// shape. Kept here rather than duplicated per-route so each handler stays focused on its own
// request logic. server/router.js sets res.gzipOk from the request's Accept-Encoding.

// Request-body size limits. A body is buffered whole in memory, so without a cap one oversized
// (or endless) POST could exhaust the server. DEFAULT covers the largest legitimate payloads —
// a whole dataset PUT (about 1.3 MB today) or a device history push (about 2 MB) — with generous
// headroom; the sign-in/user-admin routes take small JSON and pass SMALL_BODY_BYTES, which matters
// most there because they read the body BEFORE any authentication.
export const MAX_BODY_BYTES   = 32 * 1024 * 1024;
export const SMALL_BODY_BYTES = 16 * 1024;

export class PayloadTooLargeError extends Error {
  constructor(limit) { super(`Request body exceeds ${limit} bytes`); this.status = 413; }
}

export class UnsupportedEncodingError extends Error {
  constructor(enc) { super(`Unsupported Content-Encoding: ${enc}`); this.status = 415; }
}

// A body that says it is gzip but is not (or is truncated).
export class BadBodyError extends Error {
  constructor() { super('Request body is not valid gzip'); this.status = 400; }
}

// Buffers the request body as utf8 text. A body sent with Content-Encoding: gzip is inflated, and
// the size limit applies to BOTH the bytes received and what they inflate to.
export function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((res, rej) => {
    const encoding = String(req.headers?.['content-encoding'] || '').trim().toLowerCase();
    if (encoding && encoding !== 'identity' && encoding !== 'gzip') { rej(new UnsupportedEncodingError(encoding)); return; }
    const declared = Number(req.headers?.['content-length']);
    if (Number.isFinite(declared) && declared > limit) { rej(new PayloadTooLargeError(limit)); return; }
    const chunks = [];
    let total = 0;
    let tooBig = false;
    req.on('data', c => {
      if (tooBig) return; // keep draining without buffering, so the 413 reply can still be sent
      total += c.length;
      if (total > limit) { tooBig = true; chunks.length = 0; rej(new PayloadTooLargeError(limit)); return; }
      chunks.push(c);
    });
    req.on('end',  () => {
      if (tooBig) return;
      const raw = Buffer.concat(chunks);
      if (encoding !== 'gzip') { res(raw.toString('utf8')); return; }
      gunzipBuffer(raw, limit).then(
        out => res(out.toString('utf8')),
        err => rej(err?.code === 'ERR_BUFFER_TOO_LARGE' ? new PayloadTooLargeError(limit) : new BadBodyError()),
      );
    });
    req.on('error', rej);
  });
}

// Sends [data] (a string or Buffer). When the client takes gzip (res.gzipOk) and [compress] is on, a
// body of at least GZIP_MIN_BYTES goes out compressed, with [gzipped] — an already-compressed copy
// from the static cache — used as is when given. Otherwise it is sent exactly as before.
export function sendBody(res, status, headers, data, { compress = true, gzipped = null } = {}) {
  const size = typeof data === 'string' ? Buffer.byteLength(data) : data.length;
  if (!compress || !res.gzipOk || size < GZIP_MIN_BYTES) {
    res.writeHead(status, headers);
    res.end(data);
    return;
  }
  const finish = gz => {
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': gz.length, 'Vary': 'Accept-Encoding' });
    res.end(gz);
  };
  if (gzipped) { finish(gzipped); return; }
  gzipBuffer(typeof data === 'string' ? Buffer.from(data) : data).then(finish, () => {
    res.writeHead(status, headers);
    res.end(data);
  });
}

export function jsonReply(res, status, body) {
  sendBody(res, status, { 'Content-Type': 'application/json' }, JSON.stringify(body));
}

// Parse /api/data/:owner/:fullName → { owner, fullName, visibility } or null
export function parseDataPath(pathname) {
  const rest = pathname.slice('/api/data/'.length);
  const slash = rest.indexOf('/');
  if (slash < 0) return null;
  const owner    = sanitiseName(rest.slice(0, slash));
  const fullName = sanitiseName(rest.slice(slash + 1));
  if (!owner || !fullName) return null;
  if (!fullName.endsWith('-private') && !fullName.endsWith('-public')) return null;
  return { owner, fullName, visibility: fullName.endsWith('-public') ? 'public' : 'private' };
}