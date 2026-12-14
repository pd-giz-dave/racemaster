'use strict';

import { state, saveProgressAdjust } from './state.js';
import { toPhoneTimestamp } from './mobile-beacons.js';

// The operator's own manual corrections to Mobile Files' Progress tab, kept in state.progressAdjust
// ({bibNumber, kind, at, cp?, visit?, ref?}, oldest first). Update Progress wipes and rebuilds the
// derived tables (mobileProgress/mobileCheckpoints/mobileBeaconOps) from the device files on every run, so
// anything the operator decided by hand has to live somewhere that run never touches - this table, which
// only Clear previous event empties. Every function here is plain state arithmetic with no DOM, so the Progress
// tab, the splits slip printer and the results pipeline all read the same answers.
//
// kinds:
//   count    - a beacon counted by hand (a late starter turned up after the Count station was re-deployed);
//              shows as the bib's Counted time, exactly as if a Count-mode phone had seen it
//   closed   - a runner closed by hand at the Progress tab's Close box (the splits slip is for a runner who
//              is "closed", whether the Close phone saw their beacon or the operator did it here)
//   unclosed - an earlier close taken back; `ref` records the beacon `closedAt` it overrode, so a LATER,
//              genuinely different beacon close counts again
//   grant    - a compulsory checkpoint visit (`cp`, `visit` 1-based) the operator accepts as passed
//   printed  - the splits slip for one particular close has been printed (`ref` = that close's key), so a
//              rebuild or reload never prints it twice

export const ADJUST_KINDS = ['count', 'closed', 'unclosed', 'grant', 'printed'];

function rowsFor(bib, kind) {
  const b = +bib;
  return state.progressAdjust.filter(r => +r.bibNumber === b && r.kind === kind);
}

async function add(row, now = new Date()) {
  state.progressAdjust.push({ ...row, bibNumber: +row.bibNumber, at: toPhoneTimestamp(now) });
  await saveProgressAdjust();
}

async function removeWhere(pred) {
  const kept = state.progressAdjust.filter(r => !pred(r));
  if (kept.length === state.progressAdjust.length) return false;
  state.progressAdjust = kept;
  await saveProgressAdjust();
  return true;
}

/** Forgets every manual adjustment - Clear previous event only (Update Progress and Clear Progress keep them). */
export async function clearProgressAdjust() {
  state.progressAdjust = [];
  await saveProgressAdjust();
}

// ---- Counted ----

/** The phone-style timestamp a bib was counted by hand, or '' if it wasn't. */
export function manualCountedAt(bib) {
  return rowsFor(bib, 'count').at(-1)?.at || '';
}

export async function addManualCount(bib, now = new Date()) {
  if (manualCountedAt(bib)) return;
  await add({ bibNumber: bib, kind: 'count' }, now);
}

// ---- Closed ----

/**
 * Whether a bib is currently closed, and what to key its printed slip on. `beaconClosedAt` is the bib's
 * own beacon's close time from the Close phone ('' if none/reopened). The newest manual close or unclose
 * decides: a manual close stands; after an unclose the bib is open again unless the Close phone has since
 * recorded a DIFFERENT close (one whose time isn't the one that was taken back). With no manual row the
 * beacon decides. `key` identifies this particular close, so taking it back and closing again re-arms the
 * printed-slip bookkeeping.
 */
export function closedState(bib, beaconClosedAt = '') {
  const last = state.progressAdjust.filter(r => +r.bibNumber === +bib && (r.kind === 'closed' || r.kind === 'unclosed')).at(-1);
  if (last?.kind === 'closed') return { closed: true, source: 'manual', at: last.at, key: `m:${last.ref || last.at}` };
  if (beaconClosedAt && !(last?.kind === 'unclosed' && last.ref === beaconClosedAt)) {
    return { closed: true, source: 'beacon', at: beaconClosedAt, key: `b:${beaconClosedAt}` };
  }
  return { closed: false, source: '', at: '', key: '' };
}

export async function closeBib(bib, now = new Date()) {
  // `ref` makes each manual close unique (the timestamp alone is only to the second), so closing the same
  // bib again straight after un-closing it is a new close with its own slip.
  await add({ bibNumber: bib, kind: 'closed', ref: `${now.getTime()}-${state.progressAdjust.length}` }, now);
}

export async function uncloseBib(bib, beaconClosedAt = '', now = new Date()) {
  await add({ bibNumber: bib, kind: 'unclosed', ref: beaconClosedAt || '' }, now);
}

// ---- Printed splits slips ----

export function isSlipPrinted(bib, key) {
  return rowsFor(bib, 'printed').some(r => r.ref === key);
}

export async function markSlipPrinted(bib, key, now = new Date()) {
  if (!key || isSlipPrinted(bib, key)) return;
  await add({ bibNumber: bib, kind: 'printed', ref: key }, now);
}

// ---- Granted checkpoint visits ----

const slot = (cp, visit) => `${+cp}#${+visit || 1}`;

/** The set of 'cp#visit' slots granted to a bib. */
export function grantedSlots(bib) {
  return new Set(rowsFor(bib, 'grant').map(r => slot(r.cp, r.visit)));
}

export function isGranted(bib, cp, visit = 1) {
  return grantedSlots(bib).has(slot(cp, visit));
}

export async function grantVisit(bib, cp, visit = 1, now = new Date()) {
  if (isGranted(bib, cp, visit)) return;
  await add({ bibNumber: bib, kind: 'grant', cp: +cp, visit: +visit || 1 }, now);
}

export async function revokeVisit(bib, cp, visit = 1) {
  await removeWhere(r => r.kind === 'grant' && +r.bibNumber === +bib && slot(r.cp, r.visit) === slot(cp, visit));
}
