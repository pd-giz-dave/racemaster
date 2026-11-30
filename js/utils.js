'use strict';

import { GENDER } from './constants.js';

// Pure, DOM-free utility functions (string/date/time normalisation, case-insensitive compare,
// etc.) shared across the app — kept free of any `document` access so DOM-free contexts (e.g.
// js/mobile-files-devices.js) can import them without dragging in ui.js. escHtml() and ts() were
// both pulled out of ui.js's and mobile-files-ble.js's own former duplicates for that reason.

// Moved here from ui.js — pure string manipulation, no DOM, so callers that need it but must
// stay DOM-free themselves (e.g. js/mobile-files-devices.js) can import it without dragging in
// ui.js's own module-level `document` access.
export function escHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// HH:MM:SS.mmm — pulled out of js/views/mobile-files-ble.js's own former duplicate (see that
// file's own doc, which pointed at js/mule-ble.js's still-separate copy). mule-ble.js's own copy
// is deliberately left as its own private duplicate rather than switched to this one — that file
// has zero imports of its own by design, and this one function is stable and small enough that
// preserving that isolation is worth more than removing the last bit of duplication.
export function ts() {
  const d = new Date();
  return d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}

/** Normalise a time string to HH:MM:SS. Returns '' on failure.
 *  Accepts any separator and no leading zeros, e.g. 1.5.3, 5-30, 1 05 30.
 *  mode 'duration' (default, for elapsed times like record times):
 *    two parts → M:S (h=0); one part → S (h=m=0).
 *  mode 'clock' (for a time-of-day like a race start time):
 *    two parts → H:M (s=0); one part → H (m=s=0).
 *  mode 'minutes' (for predicted times, where a quick bare number is more useful read as
 *  minutes than seconds, and is commonly ≥ 60):
 *    two/three parts → same as 'duration'; one part → M (h=s=0), with M ≥ 60 carried into H.
 */
export function normaliseTime(t, mode = 'duration') {
  if (!t || typeof t !== 'string') return '';
  t = t.trim();
  if (!t) return '';
  const parts = t.split(/[^\d]+/).filter(Boolean).map(Number);
  if (parts.some(isNaN)) return '';
  let h = 0, m = 0, s = 0;
  if      (parts.length === 3) { [h, m, s] = parts; }
  else if (parts.length === 2) { if (mode === 'clock') [h, m] = parts; else [m, s] = parts; }
  else if (parts.length === 1) { if (mode === 'clock') [h] = parts; else if (mode === 'minutes') [m] = parts; else [s] = parts; }
  else return '';
  if (mode === 'minutes') { h += Math.floor(m / 60); m = m % 60; }
  if (h < 0 || h > 24 || m < 0 || m > 59 || s < 0 || s > 59) return '';
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}

/** Normalise a date string to DD/MM/YYYY. Returns '' on failure.
 *  Accepts any separator and leading-zero suppression, e.g. 1/1/90, 01-01-1990, 1.1.2000.
 */
// JS's Date constructor silently rolls overflowing days/months forward (e.g. 31 Feb
// becomes 3 Mar) instead of rejecting them, so isNaN() alone can't detect an invalid
// calendar date — this also confirms the constructed date didn't drift, and uses
// setFullYear() rather than new Date(yyyy, ...) so a small numeric year (e.g. from a
// mistyped "0026") never triggers the legacy 1900+year two-digit-year special case.
function isValidYMD(yyyy, mm, dd) {
  const dt = new Date(0);
  dt.setFullYear(+yyyy, +mm - 1, +dd);
  return dt.getMonth() === +mm - 1 && dt.getDate() === +dd;
}

export function normaliseDate(d) {
  if (!d) return '';
  const s = String(d).trim();
  // Try YYYY?MM?DD (ISO-like, year first — check before day-first to avoid ambiguity)
  let m = s.match(/^(\d{4})[^\d](\d{1,2})[^\d](\d{1,2})$/);
  if (m) {
    const [,yyyy,mm,dd] = m;
    if (!isValidYMD(yyyy, mm, dd)) return '';
    return `${String(+dd).padStart(2,'0')}/${String(+mm).padStart(2,'0')}/${yyyy}`;
  }
  // Try DD?MM?YYYY (any separator, with or without leading zeros)
  m = s.match(/^(\d{1,2})[^\d](\d{1,2})[^\d](\d{4})$/);
  if (m) {
    const [,dd,mm,yyyy] = m;
    if (!isValidYMD(yyyy, mm, dd)) return '';
    return `${String(+dd).padStart(2,'0')}/${String(+mm).padStart(2,'0')}/${yyyy}`;
  }
  // Try DD?MM?YY (any separator) — expand 2-digit year: if 2000+yy is in the future use 1900+yy
  m = s.match(/^(\d{1,2})[^\d](\d{1,2})[^\d](\d{2})$/);
  if (m) {
    const [,dd,mm,yy] = m;
    const century = (2000 + +yy) > new Date().getFullYear() ? 1900 : 2000;
    const yyyy = String(century + +yy);
    if (!isValidYMD(yyyy, mm, dd)) return '';
    return `${String(+dd).padStart(2,'0')}/${String(+mm).padStart(2,'0')}/${yyyy}`;
  }
  // Try DD?MM?Y (single-digit year) — always 200Y, e.g. 8/7/6 -> 08/07/2006
  m = s.match(/^(\d{1,2})[^\d](\d{1,2})[^\d](\d)$/);
  if (m) {
    const [,dd,mm,y] = m;
    const yyyy = String(2000 + +y);
    if (!isValidYMD(yyyy, mm, dd)) return '';
    return `${String(+dd).padStart(2,'0')}/${String(+mm).padStart(2,'0')}/${yyyy}`;
  }
  // Fallback to Date constructor (handles "1 Jan 2000" etc.)
  const dt = new Date(s);
  if (isNaN(dt)) return '';
  const dd  = String(dt.getDate()).padStart(2,'0');
  const mm  = String(dt.getMonth()+1).padStart(2,'0');
  const yyyy= String(dt.getFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

/** Convert time string HH:MM:SS to total seconds since midnight */
export function timeToSeconds(t) {
  if (!t) return 0;
  const norm = normaliseTime(t);
  if (!norm) return 0;
  const [h, m, s] = norm.split(':').map(Number);
  return (h % 24)*3600 + m*60 + s;
}

/** Convert seconds since midnight to HH:MM:SS string */
export function secondsToTime(secs) {
  secs = Math.max(0, Math.min(86399, Math.round(secs)));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}

/** Convert a whole number of *elapsed* seconds (since a race/split start, not since midnight)
 *  to an "HH:MM:SS" string — unlike secondsToTime() above, hours are never capped/wrapped at 24,
 *  since a real elapsed duration (a multi-day ultra, say) can genuinely exceed that. Mirrors
 *  racemaster-mobile's own SplitTimeFormat.kt:formatElapsedSplitTime. */
export function formatElapsedSeconds(secs) {
  secs = Math.max(0, Math.round(secs || 0));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}

/** Return true iff the time is a valid HH:MM:SS race time (not DNF/DSQ) */
export function isValidRaceTime(t) {
  if (!t) return false;
  return !!normaliseTime(String(t));
}

// Every stopwatch/mobile time in this app (a finish, a split, a Start record's own time) is
// elapsed-since-race-start, not a literal clock reading — this converts one back to an actual
// time-of-day for display, given the race's own scheduled start (state.event.startTime).
// Returns '' if either input isn't a real time (missing, "-", "Retire", garbled) — the caller's
// own job to fall back to showing the raw elapsed value in that case, same as any other
// best-effort display conversion in this app. Wraps past midnight (% 86400) for a race that
// starts late evening and finishes the next day.
export function elapsedToTimeOfDay(elapsed, raceStartTime) {
  if (!isValidRaceTime(elapsed) || !isValidRaceTime(raceStartTime)) return '';
  return secondsToTime((timeToSeconds(raceStartTime) + timeToSeconds(elapsed)) % 86400);
}

// The inverse of elapsedToTimeOfDay() above — a device's own raw time-of-day reading (e.g. a
// mobile checkpoint crossing's own timestamp) minus the race's scheduled start, for computing a
// fallback elapsed duration when there's no device-recorded Start moment to measure against
// directly (see results.js's getSplitsRows() checkpoint fallback, mobile-files-progress.js's own
// computeCpTimes only ever produces a real device-anchored elapsed value when a Finish file's own
// ModeStart timestamp exists). Wraps past midnight the same way — a crossing recorded after
// midnight for a race that started the previous evening still comes out positive.
export function timeOfDayToElapsed(timeOfDay, raceStartTime) {
  if (!isValidRaceTime(timeOfDay) || !isValidRaceTime(raceStartTime)) return '';
  const secs = ((timeToSeconds(timeOfDay) - timeToSeconds(raceStartTime)) % 86400 + 86400) % 86400;
  return secondsToTime(secs);
}

/** Parse a date string (DD/MM/YYYY) to a Date object */
export function parseDate(d) {
  const s = normaliseDate(d);
  if (!s) return null;
  const [dd, mm, yyyy] = s.split('/').map(Number);
  // new Date(yyyy, ...) treats a numeric year 0-99 as 1900+year (a JS Date
  // constructor quirk) — setFullYear() has no such special case, so this stays
  // correct even for a stored year like "0026" (2026 mistyped/truncated).
  const dt = new Date(0);
  dt.setFullYear(yyyy, mm - 1, dd);
  dt.setHours(0, 0, 0, 0);
  return dt;
}

/** Format today's date as DD/MM/YYYY */
export function today() {
  const dt = new Date();
  return `${String(dt.getDate()).padStart(2,'0')}/${String(dt.getMonth()+1).padStart(2,'0')}/${dt.getFullYear()}`;
}

/** Capitalise each word */
export function capitalise(s) {
  return String(s || '').replace(/\b\w/g, c => c.toUpperCase());
}

/** Remove double spaces and trim */
export function cleanName(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

export function normaliseClub(s) {
  const v = String(s || '').trim();
  return v.toLowerCase() === '(no club)' ? '' : v;
}

function normStr(s) {
  return (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Case- and punctuation-insensitive, but otherwise literal — unlike normStr(), this treats
// hyphens/underscores as word breaks and strips everything else that isn't a letter, digit or
// space, so "O'Brien-Smith" and "OBrien Smith" compare equal.
function normPunct(s) {
  return (s || '').toLowerCase()
    .replace(/[-_]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 3) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 0; i < a.length; i++) {
    const curr = [i + 1];
    for (let j = 0; j < b.length; j++)
      curr[j + 1] = a[i] === b[j] ? prev[j] : 1 + Math.min(prev[j + 1], curr[j], prev[j]);
    prev = curr;
  }
  return prev[b.length];
}

/** Find pairs of items with similar keys (case-insensitive, Levenshtein ≤ 2).
 *  With `exactOnly: true`, instead requires a literal match once case and punctuation are
 *  stripped — no Levenshtein fuzziness.
 *  Returns { a: indexA, b: indexB, exact: bool }[]. */
export function findSimilarPairs(items, getKey, { exactOnly = false } = {}) {
  const keys = items.map(item => (exactOnly ? normPunct : normStr)(getKey(item)));
  const pairs = [];
  for (let i = 0; i < items.length; i++) {
    if (!keys[i]) continue;
    for (let j = i + 1; j < items.length; j++) {
      if (!keys[j] || keys[i][0] !== keys[j][0]) continue;
      if (exactOnly) {
        if (keys[i] === keys[j]) pairs.push({ a: i, b: j, exact: true });
        continue;
      }
      const dist = keys[i] === keys[j] ? 0 :
        (keys[i].length >= 6 && keys[j].length >= 6 ? editDistance(keys[i], keys[j]) : 99);
      if (dist <= 2) pairs.push({ a: i, b: j, exact: dist === 0 });
    }
  }
  return pairs;
}

/** Case-insensitive string comparison */
export function ciEq(a, b) {
  return String(a || '').toUpperCase() === String(b || '').toUpperCase();
}

/** Sort an array of objects by one or more string fields */
export function sortBy(arr, ...fields) {
  return [...arr].sort((a, b) => {
    for (const f of fields) {
      const av = String(a[f] || '').toUpperCase();
      const bv = String(b[f] || '').toUpperCase();
      if (av < bv) return -1;
      if (av > bv) return 1;
    }
    return 0;
  });
}

/** Convert DD/MM/YYYY to YYYY-MM-DD for <input type="date"> */
export function toISODate(ddmmyyyy) {
  if (!ddmmyyyy) return '';
  const [d, m, y] = ddmmyyyy.split('/');
  return y && m && d ? `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}` : '';
}

/** Convert YYYY-MM-DD from <input type="date"> back to DD/MM/YYYY */
export function fromISODate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
}

/** Show the busy/progress indicator */
export function showBusy(msg = '') {
  const el = document.getElementById('busy-message');
  if (el) el.textContent = msg;
  const overlay = document.getElementById('busy-overlay');
  if (overlay) overlay.style.display = msg ? 'flex' : 'none';
}

export function normaliseGender(g) {
  const u = (g || '').toUpperCase().trim();
  return u === 'M' || u === 'MALE' ? GENDER.MALE : u === 'F' || u === 'FEMALE' ? GENDER.FEMALE : '';
}
