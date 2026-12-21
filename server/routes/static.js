'use strict';

import fs from 'fs';
import path from 'path';
import { buildSwContent } from '../service-worker.js';
import { ROOT, MIME } from '../config.js';
import { sendBody } from '../http-utils.js';
import { isCompressibleExt, gzipCached } from '../compress.js';

// Catch-all route group, tried last by server/router.js: serves /sw.js dynamically (via
// server/service-worker.js's buildSwContent(), never the on-disk file as-is) and otherwise
// serves only the app's own public assets as plain static files, with no auth check — so it
// must stay last in server/router.js's dispatch order.
//
// What is public is a WHITELIST (PUBLIC_FILES / PUBLIC_DIRS), not "anything under the repo
// root": the root also holds users.txt (password hashes), sessions.txt (live bearer tokens),
// admins.txt, server.log, data/ (including private datasets), mobile/ (device and progress
// files) and the server's own source — none of which may ever be fetchable without logging in
// (they used to be). Everything not listed answers 404, the same as a missing file, so a probe
// can't tell a protected file from an absent one. The public set matches what the service worker
// precaches (server/service-worker.js) plus results/ (published results pages — public by
// design) and downloads/ (the mobile app APK linked from the About page).
const PUBLIC_FILES = new Set(['index.html', 'phone-scan-window.html', 'favicon.ico', 'icon-192.png', 'icon-512.png', 'manifest.json']);
const PUBLIC_DIRS  = ['css/', 'js/', 'results/', 'downloads/'];

// [rel] is the request path relative to the root, in the form path.relative() gives it.
export function isPublicStaticPath(rel) {
  const posix = rel.split(path.sep).join('/');
  return PUBLIC_FILES.has(posix) || PUBLIC_DIRS.some(d => posix.startsWith(d) && posix.length > d.length);
}

// Returns true if this request was matched and handled (a response was sent), false otherwise.
export async function handleStaticRoutes(req, res, pathname) {
  // GET /sw.js — generated dynamically so PRECACHE and cache name stay current
  if (pathname === '/sw.js' && req.method === 'GET') {
    const content = buildSwContent();
    sendBody(res, 200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' }, content);
    return true;
  }

  // ---- Static file serving ----
  const rel      = pathname === '/' ? 'index.html' : pathname.slice(1);
  const filePath = path.join(ROOT, rel);

  if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) {
    res.writeHead(403); res.end('Forbidden');
    return true;
  }

  // Checked on the resolved path (so /js/../users.txt is judged as users.txt), before touching
  // the filesystem at all.
  if (!isPublicStaticPath(path.relative(ROOT, filePath))) {
    res.writeHead(404); res.end('Not found');
    return true;
  }

  await new Promise(resolve => {
    fs.readFile(filePath, async (err, data) => {
      if (err) {
        // A directory is never listed or redirected to — same answer as a missing file.
        const missing = err.code === 'ENOENT' || err.code === 'EISDIR';
        res.writeHead(missing ? 404 : 500);
        res.end(missing ? 'Not found' : 'Server error');
        return resolve();
      }
      const mime = MIME[path.extname(filePath)] || 'application/octet-stream';
      const headers = { 'Content-Type': mime };
      if (rel === 'index.html') headers['Cache-Control'] = 'no-cache';
      // Text files go out gzipped to a client that accepts it (one cached compressed copy per file).
      const ext = path.extname(filePath);
      let gzipped = null;
      if (res.gzipOk && isCompressibleExt(ext)) { try { gzipped = await gzipCached(filePath, data); } catch { /* sent plain */ } }
      sendBody(res, 200, headers, data, { compress: isCompressibleExt(ext), gzipped });
      resolve();
    });
  });
  return true;
}