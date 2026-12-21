'use strict';

import zlib from 'zlib';

// gzip helpers for the server's HTTP traffic. Nothing here knows about routes: it only decides
// whether a client takes gzip (acceptsGzip), compresses/decompresses a buffer, and keeps one
// compressed copy of each static file so a busy page load doesn't gzip the same 1.5 MB of
// JavaScript for every visitor. server/http-utils.js builds sendBody() and readBody() on top.

// A reply smaller than this isn't worth the header overhead and the CPU.
export const GZIP_MIN_BYTES = 1024;

// File types that gzip well. Images, the APK and anything else already compressed are left alone.
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt', '.ico']);
export function isCompressibleExt(ext) { return COMPRESSIBLE.has(ext); }

export function acceptsGzip(req) {
  return /\bgzip\b/i.test(String(req.headers?.['accept-encoding'] || ''));
}

export function gzipBuffer(buf, level = 5) {
  return new Promise((resolve, reject) => {
    zlib.gzip(buf, { level }, (err, out) => (err ? reject(err) : resolve(out)));
  });
}

// Inflates [buf], refusing output beyond [limit] bytes — a tiny gzip body can expand a thousandfold,
// so the request-size cap has to apply to what it becomes, not just to what was sent. Rejects with
// the RangeError zlib raises when the cap is hit (code ERR_BUFFER_TOO_LARGE); the caller maps that
// to a 413.
export function gunzipBuffer(buf, limit) {
  return new Promise((resolve, reject) => {
    zlib.gunzip(buf, { maxOutputLength: limit }, (err, out) => (err ? reject(err) : resolve(out)));
  });
}

// One compressed copy per static file path, reused while the file's bytes are unchanged. The set of
// paths is the public-file whitelist, so this is bounded by the size of the app itself.
const staticCache = new Map(); // key -> { raw: Buffer, gz: Buffer }

export async function gzipCached(key, raw) {
  const hit = staticCache.get(key);
  if (hit && hit.raw.equals(raw)) return hit.gz;
  const gz = await gzipBuffer(raw);
  staticCache.set(key, { raw, gz });
  return gz;
}
