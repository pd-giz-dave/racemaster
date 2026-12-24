'use strict';

import fs from 'fs';
import path from 'path';
import { APP_RELEASES_DIR } from './config.js';

// Read side of the published Android app builds, used by routes/app-updates.js. The files in
// APP_RELEASES_DIR are written by the mobile repo's scripts/publish-app-releases.sh:
//   manifest.json   { "builds": { "debug": {versionName, versionCode, file, size, sha256}, "release": {...} } }
//   whats-new.json  [ { "version": "0.0.36", "highlights": ["..."] }, ... ]   (newest first)
//   <file named by each manifest entry>   the APK itself
// Nothing here guesses: a variant that was never published, or whose APK is not on disk, is
// reported as absent (null), never as some other variant or an older file.

export const VARIANTS = ['debug', 'release'];

// "X.Y.Z" (digits only) -> [X,Y,Z], or null for anything else.
function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function isValidVersion(v) { return parseVersion(v) !== null; }

// -1 / 0 / 1 by numeric comparison of the three parts; null if either side is not X.Y.Z.
export function compareVersions(a, b) {
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
}

// The what's-new entries a phone on `from` has not seen yet: from < version <= to, newest first
// (the document's own order is kept). `to` defaults to the newest entry. `fromKnown` is false when
// `from` has no entry of its own in the document (older than the notes go back, or never listed),
// so the phone can say so instead of implying it has been shown everything since its version.
// Entries whose version is not X.Y.Z are ignored.
export function notesBetween(notes, from, to) {
  const valid = notes.filter(e => e && isValidVersion(e.version));
  const upper = to ?? (valid.length ? valid[0].version : from);
  const entries = valid.filter(e => compareVersions(e.version, from) > 0 && compareVersions(e.version, upper) <= 0);
  return { entries, fromKnown: valid.some(e => e.version === from) };
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// The published notes document, or null when none has been published (or it is not an array).
export function readWhatsNew(dir = APP_RELEASES_DIR) {
  const doc = readJson(path.join(dir, 'whats-new.json'));
  return Array.isArray(doc) ? doc : null;
}

// What the phone may be told about one variant: its manifest entry minus the on-disk file name,
// plus the absolute path for the download route. null unless the manifest has the entry, the file
// name is a plain name (no directories), and that file exists with the size the manifest records.
export function publishedBuild(variant, dir = APP_RELEASES_DIR) {
  if (!VARIANTS.includes(variant)) return null;
  const manifest = readJson(path.join(dir, 'manifest.json'));
  const e = manifest && manifest.builds && manifest.builds[variant];
  if (!e || typeof e.file !== 'string' || e.file !== path.basename(e.file) || !isValidVersion(e.versionName)) return null;
  const file = path.join(dir, e.file);
  let stat;
  try { stat = fs.statSync(file); } catch { return null; }
  if (!stat.isFile() || stat.size !== e.size) return null;
  return { versionName: e.versionName, versionCode: e.versionCode, size: e.size, sha256: e.sha256, file, name: e.file };
}
