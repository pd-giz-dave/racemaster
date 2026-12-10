'use strict';

import { sanitiseName } from './datasets.js';

// Small HTTP helpers shared by every module under server/routes/: buffering a request body,
// sending a uniform JSON reply, and parsing /api/data/:owner/:fullName's path shape. Kept here
// rather than duplicated per-route so each handler stays focused on its own request logic.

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

export function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((res, rej) => {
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
    req.on('end',  () => { if (!tooBig) res(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', rej);
  });
}

export function jsonReply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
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