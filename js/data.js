'use strict';

import { state } from './state.js';
import { savePeople } from './state.js';
import { createPerson, createDibber, createBeacon } from './schema.js';
import { CSV } from './csv-schema.js';
import { GENDER } from './constants.js';
import { normaliseDate, cleanName, sortBy, today, normaliseGender, toISODate } from './utils.js';
import { usingDibbers, usingBeacons } from './time-utils.js';
import { isBeaconUnavailable } from './mobile-beacons.js';

// ====================================
// People roster plus the next-number allocators (bib/dibber/beacon) that entries.js and
// helpers.js both call into. addPerson()'s name+gender+dob key (see makePersonKey()) is the one
// identity match shared by every Entries/Helpers add or CSV import, so the same runner isn't
// duplicated across both. normalise*Rows() turn a raw CSV import into schema.js-shaped rows using
// csv-schema.js's column aliases, before any addPerson/createDibber/createBeacon call happens.
// ====================================

/** Find a person by name, gender and DoB. Returns index or -1. */
function findPerson(name, gender, dob) {
  const key = makePersonKey(name, gender, dob);
  return state.people.findIndex(p => makePersonKey(p.name, p.gender, p.dob) === key);
}

function makePersonKey(name, gender, dob) {
  return [cleanName(name), (gender||'').charAt(0).toUpperCase(), normaliseDate(dob)]
    .join('|').toUpperCase().replace(/\s/g,'');
}

/**
 * Add or update a person in the people list.
 * Returns the index if a new person was added, -1 if updated, or null for a pair.
 */
export function addPerson(name, nameId, gender, dob, clubIn, fraNumber, _category, asHelper) {
  if (!asHelper && !normaliseDate(dob)) return null;

  const club = (clubIn || '').split(' | ')[0].trim();
  const cleanedName = cleanName(name);
  const cleanedClub = cleanName(club);

  let idx = nameId ? nameId - 1 : findPerson(cleanedName, gender, dob);
  let isNew = false;

  if (idx < 0 || idx >= state.people.length) {
    idx = state.people.length;
    state.people.push(createPerson());
    isNew = true;
  }

  const p = state.people[idx];
  p.name   = cleanedName;
  p.gender = gender === GENDER.FEMALE ? GENDER.FEMALE : GENDER.MALE;
  p.dob    = normaliseDate(dob) || p.dob || '';
  if (cleanedClub) p.club = cleanedClub;
  if (+fraNumber > 0) p.fraNumber = fraNumber;

  const eventDate = state.event.date || today();
  if (asHelper) {
    p.lastHelped   = eventDate;
    p.helpedTotal  = (+p.helpedTotal || 0) + 1;
  } else {
    p.lastSeen    = eventDate;
    p.seenTotal   = (+p.seenTotal || 0) + 1;
  }

  return isNew ? idx : null;
}

/** Sort people by name then dob */
export function sortPeople() {
  state.people = sortBy(state.people, 'name', 'dob');
}

/** Get last dibber short code number used in entries. Scoped to usingDibbers(e.course) — the
 *  beacon pool shares this same entry.dibberNumber field (see createEntry()'s own doc), so a
 *  mixed-timing-method event (e.g. Seniors on Dibbers, Juniors on Beacons) must not let a
 *  beacon-timed entry's own number be mistaken for "the last dibber used". */
export function getLastDibberNumber() {
  for (let i = state.entries.length - 1; i >= 0; i--) {
    if (!usingDibbers(state.entries[i].course)) continue;
    const n = +state.entries[i].dibberNumber;
    if (n > 0) return n;
  }
  return 0;
}

/** Get last bib number used in entries */
export function getLastBibNumber() {
  let max = 0;
  for (const e of state.entries) {
    const n = +e.bibNumber;
    if (n > max) max = n;
  }
  return max;
}

/** Get next bib number to use */
export function getNextBibNumber() {
  const last = getLastBibNumber();
  return last > 0 ? last + 1 : +state.event.firstBibNumber || 1;
}

/** Get next dibber number to use, skipping lost ones.
 *  Returns { number, skipped } or null if list exhausted. */
export function getNextDibberNumber() {
  if (state.dibbers.length === 0) return null;
  const last = getLastDibberNumber();
  let idx;
  if (last > 0) {
    const i = state.dibbers.findIndex(d => +d.shortCode === last);
    idx = i >= 0 ? i + 1 : state.dibbers.length;
  } else {
    const first = +state.event.firstDibberNumber || 1;
    idx = state.dibbers.findIndex(d => +d.shortCode >= first);
    if (idx < 0) return null;
  }
  const skipped = [];
  while (idx < state.dibbers.length && state.dibbers[idx].lost) {
    skipped.push(state.dibbers[idx].shortCode);
    idx++;
  }
  if (idx >= state.dibbers.length) return null;
  return { number: +state.dibbers[idx].shortCode, skipped };
}

/** Get last beacon number used in entries. Scoped to usingBeacons(e.course) — see
 *  getLastDibberNumber()'s own doc on why, now that both pools share entry.dibberNumber. */
export function getLastBeaconNumber() {
  for (let i = state.entries.length - 1; i >= 0; i--) {
    if (!usingBeacons(state.entries[i].course)) continue;
    const n = +state.entries[i].dibberNumber;
    if (n > 0) return n;
  }
  return 0;
}

/** Get next beacon number to use, skipping lost ones and any isBeaconUnavailable() one (still
 *  'issued'/'on-course' from a race that never got it back — not physically known to be on the
 *  shelf, so auto-issue must not hand it straight to a new runner; see that function's own doc
 *  in mobile-beacons.js). Mirrors getNextDibberNumber() — anchored on the same
 *  state.event.firstDibberNumber ("First Fob Number") setting the dibber allocator uses, since
 *  it's one shared starting-number anchor for both pools.
 *  Returns { number, skipped } or null if list exhausted — skipped is [{number, reason}],
 *  reason being 'lost' or 'unavailable' (see entries.js's own describeSkippedBeacons()). */
export function getNextBeaconNumber() {
  if (state.beacons.length === 0) return null;
  const last = getLastBeaconNumber();
  let idx;
  if (last > 0) {
    const i = state.beacons.findIndex(b => +b.number === last);
    idx = i >= 0 ? i + 1 : state.beacons.length;
  } else {
    const first = +state.event.firstDibberNumber || 1;
    idx = state.beacons.findIndex(b => +b.number >= first);
    if (idx < 0) return null;
  }
  const skipped = [];
  while (idx < state.beacons.length && (state.beacons[idx].lost || isBeaconUnavailable(state.beacons[idx]))) {
    skipped.push({ number: +state.beacons[idx].number, reason: state.beacons[idx].lost ? 'lost' : 'unavailable' });
    idx++;
  }
  if (idx >= state.beacons.length) return null;
  return { number: +state.beacons[idx].number, skipped };
}

/** Merge pre-entries into people list */
export async function mergeSIEntries() {
  const preEntries = state.preEntries;
  if (!preEntries.length) return { peopleAdded: 0 };

  let peopleAdded = 0;

  const existingKeys = new Set(state.people.map(p => makePersonKey(p.name, p.gender, p.dob)));

  for (const pe of preEntries) {
    const name   = cleanName(`${pe.firstName} ${pe.lastName}`.trim());
    const gender = normaliseGender(pe.gender);
    const dob    = normaliseDate(pe.dob);
    const club   = cleanName(pe.club);
    const fra    = pe.fraNumber || '';

    const key = makePersonKey(name, gender, dob);
    if (!existingKeys.has(key)) {
      state.people.push(createPerson({ name, gender, dob, club, fraNumber: fra }));
      existingKeys.add(key);
      peopleAdded++;
    } else {
      const idx = state.people.findIndex(p => makePersonKey(p.name, p.gender, p.dob) === key);
      if (idx >= 0) {
        if (club) state.people[idx].club = club;
        if (fra) state.people[idx].fraNumber = fra;
      }
    }
  }

  sortPeople();
  await savePeople();
  return { peopleAdded };
}

export function laterDate(a, b) {
  if (!a) return b || '';
  if (!b) return a;
  return toISODate(a) >= toISODate(b) ? a : b;
}

export function normalisePeopleRows(rows) {
  if (!rows.length) return rows;
  const keys = Object.keys(rows[0]);
  const map = {};
  for (const field of CSV.people.fields) {
    const aliases = CSV.people.aliases[field] ?? [field];
    const found = aliases.find(a => keys.includes(a));
    if (found) map[field] = found;
  }
  if (!map.name || !map.gender || !map.dob) return null;
  return rows.map(r => Object.fromEntries(
    Object.entries(map).map(([field, src]) => [field, r[src] ?? ''])
  ));
}

function findDibberAlias(keys, field) {
  return (CSV.dibbers.aliases[field] ?? [field]).find(a => keys.includes(a));
}

export function normaliseDibberRows(rows) {
  if (!rows.length) return rows;
  const keys     = Object.keys(rows[0]);
  const shortKey = findDibberAlias(keys, 'shortCode');
  const longKey  = findDibberAlias(keys, 'longCode');
  if (!shortKey || !longKey) return null;
  const ownerKey = findDibberAlias(keys, 'owner');
  const lostKey  = findDibberAlias(keys, 'lost');
  const notesKey = findDibberAlias(keys, 'notes');
  return rows.map(r => createDibber({
    shortCode: r[shortKey],
    longCode:  r[longKey],
    owner:     ownerKey ? r[ownerKey] : '',
    lost:      lostKey  ? normaliseDate(r[lostKey]) : '',
    notes:     notesKey ? r[notesKey] : '',
  }));
}

function findBeaconAlias(keys, field) {
  return (CSV.beacons.aliases[field] ?? [field]).find(a => keys.includes(a));
}

export function normaliseBeaconRows(rows) {
  if (!rows.length) return rows;
  const keys       = Object.keys(rows[0]);
  const numberKey  = findBeaconAlias(keys, 'number');
  if (!numberKey) return null;
  const ownerKey    = findBeaconAlias(keys, 'owner');
  const acquiredKey = findBeaconAlias(keys, 'dateAcquired');
  const usageKey     = findBeaconAlias(keys, 'usageCount');
  const hoursKey     = findBeaconAlias(keys, 'totalHours');
  const batteryKey   = findBeaconAlias(keys, 'batteryLevel');
  const lastUsedKey  = findBeaconAlias(keys, 'lastUsed');
  const lostKey      = findBeaconAlias(keys, 'lost');
  const notesKey     = findBeaconAlias(keys, 'notes');
  return rows.map(r => createBeacon({
    number:       r[numberKey],
    owner:        ownerKey    ? r[ownerKey]    : '',
    dateAcquired: acquiredKey ? normaliseDate(r[acquiredKey]) : '',
    usageCount:   usageKey    ? r[usageKey]    : 0,
    totalHours:   hoursKey    ? r[hoursKey]    : 0,
    batteryLevel: batteryKey  ? r[batteryKey]  : 100,
    lastUsed:     lastUsedKey ? normaliseDate(r[lastUsedKey]) : '',
    lost:         lostKey     ? normaliseDate(r[lostKey])     : '',
    notes:        notesKey    ? r[notesKey]    : '',
  }));
}

