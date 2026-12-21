'use strict';

// How the dataset goes up to the server without sending the whole of it every time (the sync engine
// itself is js/storage.js; this file is the pure part of it, with no fetch of its own).
//
//  - Delta: after each successful save (or pull) the engine records a "baseline": the dataset it was
//    saved to, the version the server gave it, and a fingerprint of every table as the server holds it.
//    The next save compares the cache with that baseline and, when the baseline is still current,
//    sends only the tables that changed (PATCH) — a registration is one small table, not the 600 KB
//    people table beside it. Anything that makes the baseline untrustworthy falls back to the whole
//    dataset (PUT): a different dataset or version, a table that has been removed, a forced overwrite,
//    a small dataset (nothing worth saving), or most of it having changed anyway.
//  - Compression: a body of any size is gzipped on its way up when the browser can (CompressionStream),
//    and sent as it is when it can't.
//
// The baseline lives in localStorage beside the cache, keyed to a dataset AND a version, so anything
// that changes the cached version without recording a baseline (a pull, a conflict resolved the other
// way) simply stops it matching and the next save is a full one, which records a fresh baseline.

export const DELTA_MIN_BYTES    = 32 * 1024; // below this the whole dataset is sent: not worth the machinery
export const DELTA_FULL_RATIO   = 0.6;       // when the changed tables are this much of the whole, send it all
export const COMPRESS_MIN_BYTES = 4096;      // smaller bodies are sent as they are

const BASELINE_KEY = 'racemaster-sync-baseline';

// A fast 53-bit string hash (cyrb53) — plenty to tell "this table is unchanged" from "it changed",
// together with the text's length, which is part of the fingerprint.
function hashText(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// { table: "<length>:<hash>" } for every table in [data] (every key not starting with "_").
export function fingerprints(data) {
  const out = {};
  for (const key of Object.keys(data || {})) {
    if (key.startsWith('_') || data[key] === undefined) continue;
    const text = JSON.stringify(data[key]);
    out[key] = `${text.length}:${hashText(text)}`;
  }
  return out;
}

const lengthOf = fp => Number(String(fp).split(':')[0]) || 0;

export function loadBaseline() {
  try {
    const b = JSON.parse(localStorage.getItem(BASELINE_KEY) || 'null');
    return b && typeof b.dataset === 'string' && Number.isFinite(b.version) && b.tables && typeof b.tables === 'object' ? b : null;
  } catch { return null; }
}

// Records [data] as what the server holds for [dataset] at [version]. Ignored for version 0 (a
// dataset the server has no saved version of can't be patched).
export function saveBaseline(dataset, version, data) {
  if (!dataset || !(version > 0) || !data) return;
  try { localStorage.setItem(BASELINE_KEY, JSON.stringify({ dataset, version, tables: fingerprints(data) })); }
  catch { /* storage full or unavailable — the next save is a full one */ }
}

export function clearBaseline() {
  try { localStorage.removeItem(BASELINE_KEY); } catch { /* nothing to clear */ }
}

// What to send for [data] (the parsed cache about to be saved to [dataset] at [version]):
//   { mode: 'full' }                   — the whole dataset (PUT)
//   { mode: 'none' }                   — nothing differs from what the server holds; nothing to send
//   { mode: 'delta', tables, changed } — just [tables] ({name: rows}) (PATCH)
// [bodyBytes] is the size of the whole body, [force] a deliberate overwrite, [baseline] defaults to the
// stored one.
export function planPush(data, { dataset, version, bodyBytes, force = false, baseline = loadBaseline() }) {
  if (force || !baseline || baseline.dataset !== dataset || baseline.version !== version || bodyBytes < DELTA_MIN_BYTES) return { mode: 'full' };
  const now = fingerprints(data);
  for (const name of Object.keys(baseline.tables)) if (!(name in now)) return { mode: 'full' }; // a table was removed
  const changed = Object.keys(now).filter(name => baseline.tables[name] !== now[name]);
  if (!changed.length) return { mode: 'none' };
  const total = Object.values(now).reduce((n, fp) => n + lengthOf(fp), 0);
  const sent  = changed.reduce((n, name) => n + lengthOf(now[name]), 0);
  if (sent >= total * DELTA_FULL_RATIO) return { mode: 'full' };
  const tables = {};
  for (const name of changed) tables[name] = data[name];
  return { mode: 'delta', tables, changed };
}

// [text] ready for fetch(): gzipped (as an ArrayBuffer, with Content-Encoding) when it is big enough
// and the browser can; otherwise the text itself. Never throws.
export async function encodeBody(text) {
  if (text.length < COMPRESS_MIN_BYTES || typeof CompressionStream === 'undefined' || typeof Blob === 'undefined' || typeof Response === 'undefined') {
    return { body: text, headers: {} };
  }
  try {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    return { body: await new Response(stream).arrayBuffer(), headers: { 'Content-Encoding': 'gzip' } };
  } catch {
    return { body: text, headers: {} };
  }
}
