'use strict';

import fs from 'fs';
import path from 'path';
import { MOBILE_DIR } from './config.js';
import { publishMobileChange } from './events.js';
import { newProgressState, foldView, applyPages, pageSince, vectorOf } from '../js/progress-log.js';

// Mobile (Mule Mode) file storage: data/mobile/<owner>/<raceLabel>/<deviceName>.json holds one
// device's full chronological record array — Bibs/Time/CP lines are told apart by the most
// recent ModeStart marker's own `note` (see racemaster-mobile's SyncRecord doc), not by field
// nullness — and are append-merged by lineNumber on every sync. Race-wide progress (the progress/
// folder of per-author logs, see below) and beacons.json (full-snapshot) live alongside it but are
// excluded from per-device enumeration.

export function mobileRaceDir(username, raceLabel) {
  return path.join(MOBILE_DIR, username, raceLabel);
}

export function mobileDeviceFilePath(username, raceLabel, deviceName) {
  return path.join(mobileRaceDir(username, raceLabel), `${deviceName}.json`);
}

export function readMobileDeviceFile(username, raceLabel, deviceName) {
  const fp = mobileDeviceFilePath(username, raceLabel, deviceName);
  if (!fs.existsSync(fp)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    // Anything other than an array means this file predates the flat-array format (the old
    // {time: [...], bibs: [...]} shape) — no migration, just treated as empty; a push for
    // this device starts the file over in the new format rather than erroring or merging
    // with the old shape.
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeMobileDeviceFile(username, raceLabel, deviceName, lines) {
  const dir = mobileRaceDir(username, raceLabel);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(mobileDeviceFilePath(username, raceLabel, deviceName), JSON.stringify(lines, null, 2), 'utf8');
  publishMobileChange(username, raceLabel, 'device', deviceName);
}

// Race-wide progress (who is registered, which bib is on which course, their times) is stored as
// per-AUTHOR append-only logs - see docs/progress-log.md. Each web-app instance numbers and stamps
// its own records, so nothing here assigns anything and the server can be off-line for the whole
// race: it only stores what authors push and serves it back by cursor, exactly like the per-device
// history files. mobile/<owner>/<raceLabel>/progress/<author>.json = {author, records}. A folder
// (not a file in the race dir) so it can never be mistaken for a device's history file.
export const PROGRESS_PAGE_RECORDS = 150;      // records per GET reply (~22 KB)
export const PROGRESS_PUSH_MAX_RECORDS = 500;  // most records accepted in one POST

export function progressDir(username, raceLabel) {
  return path.join(mobileRaceDir(username, raceLabel), 'progress');
}

function progressAuthorFile(username, raceLabel, author) {
  return path.join(progressDir(username, raceLabel), `${author}.json`);
}

// Everything stored for a race, as the shared module's state (empty when nothing is).
export function readProgressState(username, raceLabel) {
  const state = newProgressState();
  let files;
  try { files = fs.readdirSync(progressDir(username, raceLabel)); }
  catch { return state; }
  for (const file of files) {
    const m = /^([0-9a-f]{8})\.json$/.exec(file);
    if (!m) continue;
    try {
      const body = JSON.parse(fs.readFileSync(progressAuthorFile(username, raceLabel, m[1]), 'utf8'));
      if (body.author === m[1] && Array.isArray(body.records) && body.records.length) state.logs.set(m[1], body.records);
    } catch { /* a corrupt author file is skipped; that author re-pushes from the cursor we report */ }
  }
  return state;
}

// The folded view (raceName, raceDate, timingMethod, generatedAt, entries) or null when nothing
// has ever been pushed for this race - what the races listing and the "available races" scan read.
export function readProgress(username, raceLabel) {
  const state = readProgressState(username, raceLabel);
  return state.logs.size ? foldView(state) : null;
}

// Applies pages an author (or a relay) pushed. Pages that fail validation, or would leave a hole
// after what we hold, are rejected - the reply's vector tells the sender where to resume. Nothing
// is created for an empty push, so an idle dataset never spawns progress files.
export function applyProgressPages(username, raceLabel, pages) {
  const state = readProgressState(username, raceLabel);
  const before = vectorOf(state);
  const result = applyPages(state, pages);
  const after = vectorOf(state);
  let changed = false;
  for (const author of Object.keys(after)) {
    if (after[author] === before[author]) continue;
    const dir = progressDir(username, raceLabel);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(progressAuthorFile(username, raceLabel, author),
      JSON.stringify({ author, records: state.logs.get(author) }), 'utf8');
    changed = true;
  }
  if (changed) publishMobileChange(username, raceLabel, 'progress');
  return { ...result, vector: after };
}

// One reply's worth for a receiver reporting [vector] (null when nothing is stored at all).
export function progressPagesSince(username, raceLabel, vector) {
  const state = readProgressState(username, raceLabel);
  if (!state.logs.size) return null;
  return pageSince(state, vector, PROGRESS_PAGE_RECORDS);
}

// A NewRace record whose note is this marks the device's race as deleted on the phone (a
// tombstone — see racemaster-mobile's RaceRepository.requestDeleteRace): the file is kept, so a
// lagging mule's older copy can be recognised and refused, but hidden from every listing.
export const DELETED_NOTE = 'Deleted';

// The NewRace record opening the generation [lines] currently holds (the highest-numbered one).
export function latestNewRace(lines) {
  let latest = null;
  for (const r of lines) {
    if (r?.action === 'NewRace' && Number.isFinite(r.lineNumber) && (!latest || r.lineNumber > latest.lineNumber)) latest = r;
  }
  return latest;
}

export function isTombstoned(lines) {
  return latestNewRace(lines)?.note === DELETED_NOTE;
}

// How a device's pushed [records] relate to what's already [stored] for it — generations are
// ordered by their NewRace timestamp (the phone's own "yyyy/MM/dd HH:mm:ss", so one device's
// markers compare correctly as strings):
//   'fresh'      — a NewRace not already stored, and not older than the stored one: wipe + replace
//   'superseded' — an older generation than the stored one, or plain deltas against a tombstone:
//                  refused, so a lagging mule can't resurrect a deleted or replaced race
//   'merge'      — the same generation (or no NewRace involved): append-merge as usual
//
// [authoritative] means the push comes straight from the device itself (its own self-push, or
// the web app's direct Bluetooth pull of it) — the device's current history is the truth, so a
// NewRace from it always replaces what's stored even when older (e.g. an older race adopted into
// a label where this device earlier deleted a newer one); the timestamp ordering exists to stop
// a *relay* resending a stale copy.
export function classifyPush(stored, records, authoritative = false) {
  const incoming = records.find(r => r?.action === 'NewRace' && Number.isFinite(r?.lineNumber));
  const held = latestNewRace(stored);
  if (!incoming) return held?.note === DELETED_NOTE ? 'superseded' : 'merge';
  if (held && held.lineNumber === incoming.lineNumber && held.timestamp === incoming.timestamp) return 'merge';
  if (authoritative) return 'fresh';
  const bothTimed = typeof held?.timestamp === 'string' && typeof incoming.timestamp === 'string';
  if (bothTimed && incoming.timestamp < held.timestamp) return 'superseded';
  return 'fresh';
}

// Every *.json in a race dir is a device's own history file EXCEPT these.
export const ADOPTIONS_FILE = 'adoptions.json';
export const BEACONS_FILE = 'beacons.json';
const RESERVED_MOBILE_FILES = new Set(['progress.json', ADOPTIONS_FILE, BEACONS_FILE]);
export function isReservedMobileFile(file) {
  return RESERVED_MOBILE_FILES.has(file);
}

// beacons.json — a race-wide post-race housekeeping report the mobile app puts in the same
// mobile/<owner>/<raceLabel>/ folder as the per-device history files (see ToDo.MD "Add a new
// timing method"): {raceLabel, generatedAt, powerOffBatch: [{beaconNumber, batteryLevel,
// poweredOffAt, closeCount}]} — the FULL current snapshot of beacons processed so far this race
// (grows as late returns are housekept), not a delta, so this is a plain replace-on-write;
// idempotency and incremental pickup of late returns is handled by the web app's own apply step
// (js/mobile-beacons.js), not here. closeCount (how many times racemaster-mobile's own
// CloseBeaconsEntity recorded that beacon being closed this race) is purely informational —
// surfaced on the web app's Beacons tab, never applied to the catalogue.
export function beaconsFilePath(username, raceLabel) {
  return path.join(mobileRaceDir(username, raceLabel), BEACONS_FILE);
}

export function readBeacons(username, raceLabel) {
  const fp = beaconsFilePath(username, raceLabel);
  if (!fs.existsSync(fp)) return null;
  try { return JSON.parse(fs.readFileSync(fp, 'utf8')); } catch { return null; }
}

export function writeBeacons(username, raceLabel, payload) {
  const dir = mobileRaceDir(username, raceLabel);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(beaconsFilePath(username, raceLabel), JSON.stringify(payload, null, 2), 'utf8');
  publishMobileChange(username, raceLabel, 'beacons');
}

// Adoption markers for devices pushing under [raceLabel] (typically a phone's arbitrary initial
// race name) — { "<deviceName>": { raceLabel: "<true race label>", adoptedAt } }. Keyed by
// device name, not the folder as a whole: many phones share the same default arbitrary name, and
// the server knows a device only by its name (no deviceId is ever pushed). Written by the web app
// (or a mule on its behalf) when the operator ticks that device's row; read by the phone itself
// (or a mule for a Bluetooth-only phone) to adopt the true race identity. See ToDo "Concept gap".
export function adoptionsFilePath(username, raceLabel) {
  return path.join(mobileRaceDir(username, raceLabel), ADOPTIONS_FILE);
}

export function readAdoptions(username, raceLabel) {
  const fp = adoptionsFilePath(username, raceLabel);
  if (!fs.existsSync(fp)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// null [targetRaceLabel] clears that device's entry; the file itself is removed once empty so an
// all-cleared folder doesn't linger just for it.
export function setAdoption(username, raceLabel, deviceName, targetRaceLabel) {
  const adoptions = readAdoptions(username, raceLabel);
  if (targetRaceLabel) {
    adoptions[deviceName] = { raceLabel: targetRaceLabel, adoptedAt: new Date().toISOString() };
  } else {
    delete adoptions[deviceName];
  }
  const fp = adoptionsFilePath(username, raceLabel);
  if (Object.keys(adoptions).length === 0) {
    try { fs.unlinkSync(fp); } catch { /* already absent */ }
  } else {
    const dir = mobileRaceDir(username, raceLabel);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(adoptions, null, 2), 'utf8');
  }
  publishMobileChange(username, raceLabel, 'adoptions', deviceName);
  return adoptions;
}

// raceLabel ends "…-YY-MM-DD" (2-digit year first, e.g. "-26-08-04" = 4 August 2026 — the
// phone's own date suffix) — pull that out for sorting. Returns { yy, mm, dd } (strings) or
// null if the label doesn't end that way.
export function parseRaceLabelDate(raceLabel) {
  const m = /-(\d{2})-(\d{2})-(\d{2})$/.exec(raceLabel || '');
  return m ? { yy: m[1], mm: m[2], dd: m[3] } : null;
}

// Shared directory walk for both getMobileRacesForUser() and getMobileRacesStatusForUser()
// below — same owner/adminAccess scoping, same "skip anything that isn't actually a directory
// or can't be read" tolerance, yielding one {owner, raceLabel, raceDirPath, files} per race
// folder found. Kept as a generator (not an array-builder) so neither caller pays for building
// an intermediate list it doesn't need.
function* walkMobileRaceDirs(username, adminAccess) {
  let owners;
  try { owners = fs.readdirSync(MOBILE_DIR); }
  catch { return; }

  for (const owner of owners) {
    if (!adminAccess && owner !== username) continue;
    const ownerPath = path.join(MOBILE_DIR, owner);
    try { if (!fs.statSync(ownerPath).isDirectory()) continue; }
    catch { continue; }

    let raceLabels;
    try { raceLabels = fs.readdirSync(ownerPath); }
    catch { continue; }

    for (const raceLabel of raceLabels) {
      const raceDirPath = path.join(ownerPath, raceLabel);
      try { if (!fs.statSync(raceDirPath).isDirectory()) continue; }
      catch { continue; }

      let files;
      try { files = fs.readdirSync(raceDirPath); }
      catch { continue; }

      yield { owner, raceLabel, raceDirPath, files };
    }
  }
}

function sortByRaceDateDesc(results) {
  return results.sort((a, b) => {
    if (a.raceDate && b.raceDate) {
      return b.raceDate.yy !== a.raceDate.yy ? b.raceDate.yy.localeCompare(a.raceDate.yy)
        : b.raceDate.mm !== a.raceDate.mm ? b.raceDate.mm.localeCompare(a.raceDate.mm)
        : b.raceDate.dd.localeCompare(a.raceDate.dd);
    }
    if (a.raceDate) return -1;
    if (b.raceDate) return 1;
    return a.raceLabel.localeCompare(b.raceLabel);
  });
}

// Returns array of { owner, raceLabel, raceDate, devices: [{name, records, lines}], recordCount,
// progress }, newest race date first (by yy, then mm, then dd — races whose label has no
// trailing date sort last). adminAccess=true returns every user's races; otherwise only
// `username`'s own.
// `lines` is each device's full raw record array (see readMobileDeviceFile) — sent up front,
// same as the counts, so the Mobile Files page can render a device's segment view (View button)
// without a second round trip; these files are small per-device logs, never bulk data.
export function getMobileRacesForUser(username, adminAccess = false) {
  const results = [];
  for (const { owner, raceLabel, raceDirPath, files } of walkMobileRaceDirs(username, adminAccess)) {
    const devices = [];
    let recordCount = 0;
    for (const file of files) {
      if (!file.endsWith('.json') || isReservedMobileFile(file)) continue;
      const deviceName = file.slice(0, -'.json'.length);
      const records = readMobileDeviceFile(owner, raceLabel, deviceName);
      // Deleted on the phone — kept on disk only to refuse a stale resend (see classifyPush).
      if (isTombstoned(records)) continue;
      recordCount += records.length;
      // File mtime — i.e. when the server last actually received a sync from this device —
      // distinct from the records' own `timestamp` fields (when each split/entry happened on
      // the phone): a device can go quiet mid-race with its last-recorded data timestamp
      // frozen in the past, so the Mobile Files page shows both to tell "we haven't heard from
      // this phone in a while" apart from "this phone hasn't recorded anything new".
      let lastSeen = null;
      try { lastSeen = fs.statSync(path.join(raceDirPath, file)).mtime.toISOString(); } catch { /* races with readdirSync above are vanishingly rare and harmless to just omit */ }
      devices.push({ name: deviceName, records: records.length, lines: records, lastSeen });
    }
    devices.sort((a, b) => a.name.localeCompare(b.name));

    results.push({
      owner, raceLabel, devices, recordCount, raceDate: parseRaceLabelDate(raceLabel),
      progress: readProgress(owner, raceLabel),
      adoptions: readAdoptions(owner, raceLabel),
    });
  }

  return sortByRaceDateDesc(results);
}

// Lightweight counterpart to getMobileRacesForUser() above, for a client that already holds a
// previous copy of the full listing and just wants to know whether anything's actually changed
// before paying for it again (see GET /api/mobile/status in server/routes/mobile.js, and
// js/views/mobile-files.js's own background poll). Same walk, same scoping, but a single
// fs.statSync per device file instead of reading and JSON.parse-ing its full content — no
// readMobileDeviceFile call, no `lines` in the response. `mtime` is the exact same value
// getMobileRacesForUser() reports as a device's `lastSeen`, so a client can compare this
// response directly against data it already fetched from that endpoint with no translation.
export function getMobileRacesStatusForUser(username, adminAccess = false) {
  const results = [];
  for (const { owner, raceLabel, raceDirPath, files } of walkMobileRaceDirs(username, adminAccess)) {
    const devices = [];
    for (const file of files) {
      if (!file.endsWith('.json') || isReservedMobileFile(file)) continue;
      const deviceName = file.slice(0, -'.json'.length);
      if (isTombstoned(readMobileDeviceFile(owner, raceLabel, deviceName))) continue;
      try {
        const st = fs.statSync(path.join(raceDirPath, file));
        devices.push({ name: deviceName, mtime: st.mtime.toISOString(), size: st.size });
      } catch { /* races with readdirSync above are vanishingly rare and harmless to just omit */ }
    }
    devices.sort((a, b) => a.name.localeCompare(b.name));
    results.push({ owner, raceLabel, devices });
  }
  return results;
}

// GET /api/mobile/races?maxAgeDays=N's own backing function — the mobile app's setup-time
// server-race-scan (racemaster-mobile's own SetupRaceScreen), which needs to find recent races
// to offer as a pick-list without downloading getMobileRacesForUser()'s full per-device record
// arrays just to do it (see TODO.md's phase-2 correction: this needed a genuinely new, lean,
// server-side-filtered endpoint, not client-side filtering of the heavy listing). Only races with
// an actual progress.json are eligible at all — one with none has never been registered/pushed
// from the web app, so there's nothing yet for a phone to usefully "become". `maxAgeDays` is
// required (not optional like getMobileRacesForUser's adminAccess) — the mobile client always
// has its own SettingsRepository.raceStaleAfterDays to pass, and filtering server-side is the
// entire point of this route existing.
export function getAvailableRacesForUser(username, maxAgeDays, adminAccess = false) {
  const cutoffMillis = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  const results = [];
  for (const { owner, raceLabel } of walkMobileRaceDirs(username, adminAccess)) {
    const progress = readProgress(owner, raceLabel);
    if (!progress || !progress.generatedAt) continue;
    const generatedAtMillis = Date.parse(progress.generatedAt);
    if (!Number.isFinite(generatedAtMillis) || generatedAtMillis < cutoffMillis) continue;
    results.push({
      raceLabel, raceName: progress.raceName || '', raceDate: progress.raceDate || '',
      generatedAt: progress.generatedAt,
    });
  }
  results.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
  return results;
}