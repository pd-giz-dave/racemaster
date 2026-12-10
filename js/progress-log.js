'use strict';

// Per-author append-only progress logs: merge, delta paging and the folded view. Pure (no DOM, no
// I/O) so the browser and the server import the very same code. The model, the wire shapes and the
// reasons are in docs/progress-log.md; this file is the executable form of it.
//
// state = { logs: Map<authorId, record[]> }, each record list ascending by lineNumber and already
// folded (see foldRecords). A record is { lineNumber, stamp, bib, set?, clear?, remove? }.

export const HEADER_BIB = 0;

// The header describes the log itself: a log is per race label, and a label is per course, so the
// course (and its timing method) live here once rather than on every runner.
export const HEADER_FIELDS = ['raceName', 'raceDate', 'course', 'timingMethod'];
// Single-valued per-runner fields; checkpoint times are the open-ended `cp<N>` family on top.
export const ENTRY_FIELDS = [
  'name', 'category', 'startTime', 'finishTime',
  'beaconNumber', 'beaconClosedAt', 'beaconBatteryPercent', 'beaconCountedAt',
];
const CP_PREFIX = 'cp';

export function newProgressState() {
  return { logs: new Map() };
}

// ---- ordering ---------------------------------------------------------------------------------

// Total order on facts: stamp, then author id as the tie-break, so every replica picks the same
// winner whatever order it received things in.
function compareFacts(a, b) {
  if (a.stamp !== b.stamp) return a.stamp - b.stamp;
  if (a.author === b.author) return 0;
  return a.author < b.author ? -1 : 1;
}

// ---- ids and vectors --------------------------------------------------------------------------

export function newAuthorId() {
  const bytes = new Uint8Array(4);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function cursorOf(state, author) {
  const log = state.logs.get(author);
  return log && log.length ? log[log.length - 1].lineNumber : 0;
}

// { author: highestLine } for every author this state holds anything for.
export function vectorOf(state) {
  const v = {};
  for (const author of state.logs.keys()) {
    const c = cursorOf(state, author);
    if (c > 0) v[author] = c;
  }
  return v;
}

// "a1b2c3d4.17,e5f6a7b8.3" <-> { a1b2c3d4: 17, e5f6a7b8: 3 }. Parsing is forgiving (a malformed
// part is skipped): a bad cursor only means "send me more than I needed", never a lost record.
export function encodeVector(vector) {
  return Object.keys(vector).sort().map(a => `${a}.${vector[a]}`).join(',');
}

export function parseVector(text) {
  const v = {};
  for (const part of String(text || '').split(',')) {
    const m = /^([0-9a-f]+)\.(\d+)$/.exec(part.trim());
    if (m) v[m[1]] = Number(m[2]);
  }
  return v;
}

// ---- folding ----------------------------------------------------------------------------------

function factKeys(record) {
  return [...Object.keys(record.set || {}), ...(record.clear || [])];
}

// Drops every record whose facts are ALL superseded by a later record of the same author (the
// same field set again, or the bib removed afterwards). Safe because stamps only rise within one
// author, so a later record of the same author beats an earlier one in every merge. The highest
// line is never dropped (nothing is later), so the cursor survives folding. Input and output are
// ascending by lineNumber; kept records are kept whole (a superseded fact inside a kept record
// is harmless - it loses the merge anyway).
export function foldRecords(records) {
  const seen = new Set();
  const removedBibs = new Set();
  const kept = [];
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i];
    let useful = false;
    if (r.remove) {
      const key = `${r.bib}:*`;
      if (!seen.has(key)) { useful = true; seen.add(key); }
      removedBibs.add(r.bib);
    } else if (!removedBibs.has(r.bib)) {
      for (const f of factKeys(r)) {
        const key = `${r.bib}:${f}`;
        if (!seen.has(key)) { useful = true; seen.add(key); }
      }
    }
    if (useful) kept.push(r);
  }
  return kept.reverse();
}

// ---- merged facts and the folded view ---------------------------------------------------------

// Every winning fact across all authors, as Map<bib, Map<field, value>>; cleared and hidden
// (removed) facts are absent. `ownerOnly` restricts it to one author's own log - what that author
// itself last emitted.
export function effectiveFacts(state, ownerOnly = null) {
  const removal = new Map();   // bib -> {stamp, author}
  const authors = ownerOnly ? [ownerOnly] : [...state.logs.keys()];
  for (const author of authors) {
    for (const r of state.logs.get(author) || []) {
      if (!r.remove) continue;
      const cand = { stamp: r.stamp, author };
      const held = removal.get(r.bib);
      if (!held || compareFacts(cand, held) > 0) removal.set(r.bib, cand);
    }
  }
  const best = new Map();      // bib -> Map(field -> {value, cleared, stamp, author})
  for (const author of authors) {
    for (const r of state.logs.get(author) || []) {
      if (r.remove) continue;
      const gate = removal.get(r.bib);
      const offer = (field, value, cleared) => {
        const cand = { value, cleared, stamp: r.stamp, author };
        if (gate && compareFacts(cand, gate) <= 0) return;
        let fields = best.get(r.bib);
        if (!fields) best.set(r.bib, fields = new Map());
        const held = fields.get(field);
        if (!held || compareFacts(cand, held) > 0) fields.set(field, cand);
      };
      for (const [f, v] of Object.entries(r.set || {})) offer(f, v, false);
      for (const f of r.clear || []) offer(f, undefined, true);
    }
  }
  const out = new Map();
  for (const [bib, fields] of best) {
    const visible = new Map();
    for (const [f, fact] of fields) if (!fact.cleared) visible.set(f, fact.value);
    if (visible.size) out.set(bib, visible);
  }
  return out;
}

function highestStamp(state) {
  let max = 0;
  for (const log of state.logs.values()) for (const r of log) if (r.stamp > max) max = r.stamp;
  return max;
}

// The old progress.json shape, derived: what every UI consumer and the phones' bib validation
// read. `generatedAt` is the ISO time of the newest fact (blank when there is none).
export function foldView(state) {
  const facts = effectiveFacts(state);
  const header = facts.get(HEADER_BIB) || new Map();
  const entries = [];
  for (const [bib, fields] of facts) {
    if (bib === HEADER_BIB) continue;
    const cpTimes = {};
    for (const [f, v] of fields) {
      if (f.startsWith(CP_PREFIX) && /^\d+$/.test(f.slice(CP_PREFIX.length))) cpTimes[f.slice(CP_PREFIX.length)] = v;
    }
    entries.push({
      bibNumber: bib,
      name: fields.get('name') ?? '',
      category: fields.get('category') ?? '',
      startTime: fields.get('startTime') ?? '',
      finishTime: fields.get('finishTime') ?? '',
      cpTimes,
      beaconNumber: fields.get('beaconNumber') ?? 0,
      beaconClosedAt: fields.get('beaconClosedAt') ?? '',
      beaconBatteryPercent: fields.get('beaconBatteryPercent') ?? null,
      beaconCountedAt: fields.get('beaconCountedAt') ?? '',
    });
  }
  entries.sort((a, b) => a.bibNumber - b.bibNumber);
  const stamp = highestStamp(state);
  return {
    raceName: header.get('raceName') ?? '',
    raceDate: header.get('raceDate') ?? '',
    course: header.get('course') ?? '',
    timingMethod: header.get('timingMethod') ?? '',
    generatedAt: stamp ? new Date(stamp).toISOString() : '',
    entries,
  };
}

// ---- rows <-> facts ---------------------------------------------------------------------------

// A row as the web app builds it (the old entry shape) as Map<field, value>. Empty means "no
// value" (blank string, 0 beacon, null battery) and is simply absent.
export function rowToFacts(row) {
  const f = new Map();
  const str = (k) => { if (typeof row[k] === 'string' && row[k] !== '') f.set(k, row[k]); };
  ['name', 'category', 'startTime', 'finishTime', 'beaconClosedAt', 'beaconCountedAt'].forEach(str);
  if (Number(row.beaconNumber) > 0) f.set('beaconNumber', Number(row.beaconNumber));
  if (Number.isFinite(row.beaconBatteryPercent)) f.set('beaconBatteryPercent', row.beaconBatteryPercent);
  for (const [cp, time] of Object.entries(row.cpTimes || {})) {
    const n = Number(cp);
    if (Number.isFinite(n) && n > 0 && typeof time === 'string' && time !== '') f.set(`${CP_PREFIX}${n}`, time);
  }
  return f;
}

export function headerToFacts({ raceName, raceDate, course, timingMethod }) {
  const f = new Map();
  if (raceName) f.set('raceName', raceName);
  if (raceDate) f.set('raceDate', raceDate);
  if (course) f.set('course', course);
  if (timingMethod) f.set('timingMethod', timingMethod);
  return f;
}

// ---- authoring --------------------------------------------------------------------------------

// Appends to [author]'s log whatever changed between what that author last emitted and the rows
// it derives now (the rules are in docs/progress-log.md). `rows` are the full current set for
// this race label. Returns the records appended (also already stored in [state]).
export function emitProgress(state, author, { header, rows, now }) {
  const own = effectiveFacts(state, author);
  const merged = effectiveFacts(state);
  const targets = new Map();
  targets.set(HEADER_BIB, headerToFacts(header || {}));
  for (const row of rows) {
    const bib = Number(row.bibNumber);
    if (Number.isFinite(bib) && bib > 0) targets.set(bib, rowToFacts(row));
  }
  let log = state.logs.get(author);
  if (!log) state.logs.set(author, log = []);
  let line = cursorOf(state, author);
  let stamp = log.length ? log[log.length - 1].stamp : 0;
  const appended = [];
  const push = (rec) => {
    stamp = Math.max(now, stamp + 1);
    line += 1;
    const r = { lineNumber: line, stamp, ...rec };
    log.push(r);
    appended.push(r);
  };
  for (const [bib, target] of targets) {
    const ownFields = own.get(bib) || new Map();
    const mergedFields = merged.get(bib) || new Map();
    const set = {};
    const clear = [];
    for (const [f, v] of target) {
      if (ownFields.get(f) !== v && mergedFields.get(f) !== v) set[f] = v;
    }
    for (const f of ownFields.keys()) {
      if (!target.has(f) && mergedFields.has(f)) clear.push(f);
    }
    if (Object.keys(set).length || clear.length) {
      push({ bib, ...(Object.keys(set).length ? { set } : {}), ...(clear.length ? { clear } : {}) });
    }
  }
  // Any bib the merged view holds that these rows no longer have - not only ones this author wrote:
  // after a browser wipe the new author id owns nothing, yet the dataset (the truth for who is
  // registered) must still be able to delete a runner an earlier author registered.
  for (const bib of merged.keys()) {
    if (bib !== HEADER_BIB && !targets.has(bib)) push({ bib, remove: true });
  }
  state.logs.set(author, foldRecords(log));
  return appended;
}

// ---- pages ------------------------------------------------------------------------------------

// What to send a receiver that reports [vector]: pages in author order, whole records only, at
// most [maxRecords] in total. `more` says records remain beyond this reply.
export function pageSince(state, vector, maxRecords) {
  const pages = [];
  let room = maxRecords;
  let more = false;
  for (const author of [...state.logs.keys()].sort()) {
    const from = vector?.[author] || 0;
    const pending = state.logs.get(author).filter(r => r.lineNumber > from);
    if (!pending.length) continue;
    if (room <= 0) { more = true; continue; }
    const taken = pending.slice(0, room);
    room -= taken.length;
    if (taken.length < pending.length) more = true;
    pages.push({ author, from, upTo: taken[taken.length - 1].lineNumber, records: taken });
  }
  return { pages, more };
}

// ---- validation -------------------------------------------------------------------------------

const MAX_TEXT = 200;
const NUMERIC_FIELDS = new Set(['beaconNumber', 'beaconBatteryPercent']);

function validField(bib, field) {
  if (bib === HEADER_BIB) return HEADER_FIELDS.includes(field);
  return ENTRY_FIELDS.includes(field) || /^cp[1-9]\d{0,2}$/.test(field);
}

function validValue(field, value) {
  if (NUMERIC_FIELDS.has(field)) return typeof value === 'number' && Number.isFinite(value);
  return typeof value === 'string' && value !== '' && value.length <= MAX_TEXT;
}

function validRecord(r, from) {
  if (!r || typeof r !== 'object') return false;
  if (!Number.isInteger(r.lineNumber) || r.lineNumber <= from) return false;
  if (typeof r.stamp !== 'number' || !Number.isFinite(r.stamp) || r.stamp <= 0) return false;
  if (!Number.isInteger(r.bib) || r.bib < 0) return false;
  if (r.remove === true) return r.bib !== HEADER_BIB && r.set === undefined && r.clear === undefined;
  const sets = r.set === undefined ? {} : r.set;
  if (typeof sets !== 'object' || sets === null || Array.isArray(sets)) return false;
  const clears = r.clear === undefined ? [] : r.clear;
  if (!Array.isArray(clears)) return false;
  if (!Object.keys(sets).length && !clears.length) return false;
  for (const [f, v] of Object.entries(sets)) if (!validField(r.bib, f) || !validValue(f, v)) return false;
  return clears.every(f => typeof f === 'string' && validField(r.bib, f));
}

// The clean copy of a page from outside (the network, a phone, a file), or null if any part of it
// is wrong. All-or-nothing on purpose: dropping one bad record from the middle would let the cursor
// move past it and the hole would never be filled.
export function sanitisePage(page) {
  if (!page || typeof page !== 'object') return null;
  if (typeof page.author !== 'string' || !/^[0-9a-f]{8}$/.test(page.author)) return null;
  if (!Number.isInteger(page.from) || page.from < 0 || !Array.isArray(page.records) || !page.records.length) return null;
  let previous = page.from;
  const records = [];
  for (const r of page.records) {
    if (!validRecord(r, page.from) || r.lineNumber <= previous) return null;
    previous = r.lineNumber;
    const clean = { lineNumber: r.lineNumber, stamp: r.stamp, bib: r.bib };
    if (r.remove === true) clean.remove = true;
    if (r.set && Object.keys(r.set).length) clean.set = { ...r.set };
    if (r.clear && r.clear.length) clean.clear = [...r.clear];
    records.push(clean);
  }
  if (page.upTo !== previous) return null;
  return { author: page.author, from: page.from, upTo: page.upTo, records };
}

// Applies pages from a sender. A page that fails validation, or whose `from` is beyond what we hold
// for that author (it would leave a hole), is rejected, and our unchanged cursor makes the sender
// start again from there. Idempotent: records at or below the cursor are skipped. Returns counts.
export function applyPages(state, pages) {
  let applied = 0;
  let rejected = 0;
  for (const raw of pages || []) {
    const page = sanitisePage(raw);
    if (!page) { rejected++; continue; }
    const cursor = cursorOf(state, page.author);
    if (page.from > cursor) { rejected++; continue; }
    const fresh = page.records.filter(r => r.lineNumber > cursor);
    if (!fresh.length) continue;
    const log = state.logs.get(page.author) || [];
    state.logs.set(page.author, foldRecords([...log, ...fresh]));
    applied += fresh.length;
  }
  return { applied, rejected };
}
