'use strict';

import fs from 'fs';
import { jsonReply } from '../http-utils.js';
import { getAuthUser } from '../auth.js';
import { MIME } from '../config.js';
import { VARIANTS, publishedBuild, readWhatsNew, notesBetween, isValidVersion } from '../app-releases.js';

// /api/app/* — lets the Android app (when logged in) find out whether a newer build of itself is
// published here, read what changed, and download it. All three need the bearer token, so "logged
// in to a server" is the gate. What is published, and how, is in server/app-releases.js.
//
// Returns true if this request was matched and handled (a response was sent), false otherwise.
export async function handleAppUpdateRoutes(req, res, pathname, query) {
  if (req.method !== 'GET' || !pathname.startsWith('/api/app/')) return false;
  const username = getAuthUser(req);
  if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }

  // GET /api/app/latest — the newest published build of each variant, or null for a variant that
  // has not been published (or whose APK is missing here). Never falls back to the other variant:
  // a debug build is signed differently from a release one and cannot be updated to it.
  if (pathname === '/api/app/latest') {
    const builds = {};
    for (const v of VARIANTS) {
      const b = publishedBuild(v);
      builds[v] = b && { versionName: b.versionName, versionCode: b.versionCode, size: b.size, sha256: b.sha256 };
    }
    jsonReply(res, 200, { builds });
    return true;
  }

  // GET /api/app/whats-new?from=X.Y.Z[&to=X.Y.Z] — the notes for every version after `from` up to
  // `to` (default newest). `fromKnown:false` says `from` is not itself in the notes document.
  if (pathname === '/api/app/whats-new') {
    const from = query.get('from'), to = query.get('to');
    if (!isValidVersion(from) || (to !== null && !isValidVersion(to))) {
      jsonReply(res, 400, { error: 'from (and to, if given) must be X.Y.Z' });
      return true;
    }
    const notes = readWhatsNew();
    if (!notes) { jsonReply(res, 404, { error: 'No what\'s-new notes have been published' }); return true; }
    jsonReply(res, 200, notesBetween(notes, from, to));
    return true;
  }

  // GET /api/app/download/:variant — the APK itself. The only response in this server that is
  // streamed from disk instead of read whole: an APK is ~20 MB and a phone may be on a slow link, so
  // it must not sit in memory per request. Content-Length lets the phone show real progress and
  // X-Sha256 lets it prove the bytes arrived intact.
  const dl = /^\/api\/app\/download\/([a-z]+)$/.exec(pathname);
  if (dl) {
    const b = publishedBuild(dl[1]);
    if (!b) { jsonReply(res, 404, { error: `No ${dl[1]} build has been published` }); return true; }
    res.writeHead(200, {
      'Content-Type': MIME['.apk'],
      'Content-Length': b.size,
      'Content-Disposition': `attachment; filename="${b.name}"`,
      'X-Sha256': b.sha256,
    });
    const stream = fs.createReadStream(b.file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return true;
  }

  jsonReply(res, 404, { error: 'Not found' });
  return true;
}
