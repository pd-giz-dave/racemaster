'use strict';

import { getEntry, getSortedEntries } from './entries.js';
import { entryInfo, getConflictedBibs } from './safety.js';
import { getMobileCheckpointTimes, getMobileCheckpointTimesOfDay, CP_RETIRE } from './mobile-checkpoints.js';
import { secondsToTime, formatElapsedSeconds, parseDate, timeToSeconds, isValidRaceTime, ciEq } from './utils.js';
import { COURSE } from './constants.js';
import { state, saveMobileCheckpoints, saveMobileProgress, saveMobileBeaconOps } from './state.js';
import { byLineNumber, setLastSyncedLineNumber, deriveRaceLabel } from './mobile-files-shared.js';
import { eventCourseLabels } from './mobile-files-adoption.js';
import { coursesInUse } from './categories.js';
import { usingBeacons, getEventStartTime, genderActionFor } from './time-utils.js';
import { manualCountedAt, closedState } from './progress-adjust.js';
import { cpLabel } from './course-bib.js';
import { cpHeardFrom, setCpHeard, clearCpHeard } from './cp-heard.js';
import { buildSegmentView, rawLocationOf, resolveLocationKey, distinctLocationsOf, computeCountByBeacon, mergeCountEntries } from './mobile-files-devices.js';
import { computeBeaconCatalogueUpdates, applyBeaconCatalogueUpdates, computeBeaconStatusUpdates, applyBeaconStatusUpdates, issuedBeaconNumbers } from './mobile-beacons.js';

// Compute Results (formerly "Add to Finishers") + the Progress tab — pure logic and the
// non-DOM state mutations it drives (state.mobileProgress/state.mobileCheckpoints/
// state.mobileBeaconOps, the last for racemaster-mobile's newer Close/Count recording modes). No
// DOM at all — js/views/mobile-files-progress.js is the thin layer on top that wires buttons,
// shows confirm dialogs/status toasts, and renders the actual table.
//
// A beacon race normally has no Time-mode phone: with none selected, every elapsed time is measured from
// the bib's own course's scheduled start (Event Settings — courseStartMs below), and a beacon the Close
// phone has closed whose runner has no Finish is recorded as a DNF (end of validateAndCompute()).

// Maps a mobile Bibs-mode action onto the equivalent finishers.js action — "Pass" (Checkpoint
// mode) is treated as a Finish, since it only makes sense here at all when the CP happened to
// be the finish line. "Reset"/"Ping" are session-boundary/heartbeat markers with no finisher
// meaning — left out of this map entirely so they're dropped rather than transferred (moot in
// practice for these two specifically, since mobile-files-devices.js's own current-segment view
// already excludes both before this map ever sees a row).
//
// `ModeStart` (the Bibs-family device marker on the wire — see mobile-files-devices.js's own
// hasRealBib/latestStartedAt doc; ToDo.MD: "use the ModeStart records and not start or clock
// records") maps to the OUTPUT action `'Clock'`, not `'ModeStart'` — that rename is purely a wire
// -format/input concern. state.mobileProgress's own action vocabulary is the same one
// state.finishers (the manually-entered stopwatch list) has used for years — time-utils.js's
// adjustedFinishTime(), safety.js and finishers.js itself all still look for a literal `'Clock'`
// record there, well beyond Mobile Files' own concerns, so the OUTPUT value must stay `'Clock'`
// regardless of what the device's own wire action is now called.
const BIBS_ACTION_TO_FINISHER = {
  Start: 'Start', Finish: 'Finish', DNF: 'DNF', Pass: 'Finish',
  ModeStart: 'Clock', Ignore: 'Ignore', Seniors: 'Seniors', Juniors: 'Juniors', Male: 'Male', Female: 'Female',
};
const TRANSFERABLE_BIBS_ACTIONS = new Set(Object.keys(BIBS_ACTION_TO_FINISHER));
const BIB_REQUIRED_FINISHER_ACTIONS = new Set(['Start', 'Finish', 'DNF', 'Pass']);
// Time mode's own "Reset"/"Undo"/"Ping" markers carry no split of their own — only its own
// ModeStart marker (the fixed t=0 mark, formerly action:'Start' — see BIBS_ACTION_TO_FINISHER's
// own doc above for why the wire rename doesn't touch the OUTPUT vocabulary) and ordinary Split
// rows pair with a bib.
const TRANSFERABLE_TIME_ACTIONS = new Set(['ModeStart', 'Split']);

// "yyyy/MM/dd HH:mm:ss" (the phone's own local time) → epoch millis, for the timestamp
// arithmetic checkpoint times need (see computeCpTimes below). Returns null on anything
// unparseable rather than NaN, so callers can cleanly skip a bad/missing timestamp.
function parseTimestamp(ts) {
  const t = new Date(ts || '');
  return Number.isFinite(t.getTime()) ? t.getTime() : null;
}

// "yyyy/MM/dd HH:mm:ss[.cc]" → "HH:mm:ss" — the phone's own wall-clock reading for a row,
// straight out of its timestamp, no arithmetic at all. Preferred over race-start-plus-elapsed
// wherever it's available (Safety Check — see safety.js/views/safety.js) since it doesn't
// depend on the phone's own Start row lining up exactly with the race's official start time;
// plain string extraction rather than round-tripping through Date, so there's no local-timezone
// parsing/formatting mismatch to worry about either. Returns '' on anything not in this shape.
function deviceTimeOfDay(ts) {
  const m = /^\d{4}\/\d{2}\/\d{2} (\d{2}:\d{2}:\d{2})/.exec(ts || '');
  return m ? m[1] : '';
}

// Elapsed 'HH:MM:SS' from `startMs` to a device row's own timestamp, or '' when either is unusable
// (no start known, an unparseable timestamp, or a row stamped before the start — clock skew/bad data).
function elapsedSince(startMs, timestamp) {
  if (startMs == null) return '';
  const ts = parseTimestamp(timestamp);
  if (ts == null) return '';
  const elapsed = Math.round((ts - startMs) / 1000);
  return elapsed >= 0 ? secondsToTime(elapsed) : '';
}

// A mass-start marker a start-mode phone records (a runner-less row): the moment a whole course, or a gender of
// the seniors, started. Its own timestamp is the explicit mass start; see startMsFor() and resolveStart().
const MASS_START_ACTIONS = new Set(['Seniors', 'Juniors', 'Male', 'Female']);

// The scheduled start of `course` as epoch millis in the phone's own local-time frame (parseTimestamp's):
// Event Settings' race date plus that course's start time (Seniors' or Juniors'). The reference every
// elapsed time is measured from when the race has NO Time-mode phone (a beacon race usually has none —
// ToDo.MD "when no time mode device is selected on the Mobile Files page, appropriate times must be
// extracted from the bibs mode devices instead"). null when the date or start time isn't set/valid, so
// callers fall back to leaving the elapsed time blank exactly as they always have.
function courseStartMs(course) {
  const day = parseDate(state.event?.date);
  const startTime = getEventStartTime(course);
  if (!day || !isValidRaceTime(startTime)) return null;
  const secs = timeToSeconds(startTime);
  day.setHours(Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60, 0);
  return day.getTime();
}

// When the course this entry runs started, as epoch millis: an explicit mass start a phone recorded (the
// runner's gender marker for the seniors, else their course's marker; `massStarts` maps marker action ->
// timestamp ms) wins, and the Event Settings scheduled start (courseStartMs) is the fallback.
function startMsFor(entry, massStarts) {
  const course = entry?.course;
  if (entry && massStarts.size) {
    const isJunior = ciEq(course, COURSE.JUNIORS);
    const ms = (isJunior ? null : massStarts.get(genderActionFor(entry))) ?? massStarts.get(isJunior ? 'Juniors' : 'Seniors');
    if (ms != null) return ms;
  }
  return courseStartMs(course);
}

// "The time mode start line" — the one ModeStart row in a Time-mode device's file, whose own
// timestamp is wall-clock zero for every elapsed time computed against it (both FinishTime's
// existing splitNumber pairing and the new CP timestamp arithmetic use this same instant).
function findStartTimestamp(finishTimeRows) {
  const start = finishTimeRows.find(r => r.action === 'ModeStart');
  return start ? parseTimestamp(start.timestamp) : null;
}

// The same start line as a time of day ('HH:MM:SS'), '' when there is none. A Stopwatch race's Start and
// mass-start (Seniors/Juniors/Male/Female) rows get their time of day from this plus the elapsed time the
// Time-mode phone allocated to their split (see expectedFinisherEntries()).
function startTimeOfDayOf(finishTimeRows) {
  const start = finishTimeRows.find(r => r.action === 'ModeStart');
  return start ? deviceTimeOfDay(start.timestamp) : '';
}

// Checkpoint times are approximate by nature (a CP-mode phone has no stopwatch of its own,
// only an absolute timestamp per bib) — unlike FinishTime's authoritative splitNumber pairing,
// this is genuinely just (crossing timestamp − start timestamp). A bib appearing twice in one
// CP file (e.g. an operator's accidental double-tap) keeps its earliest crossing, sorted by
// lineNumber — the file's own unambiguous record order.
//
// A DNF row (a retire recorded at this checkpoint, not just at Finish) gets the CP_RETIRE
// sentinel instead of a computed elapsed time in the returned `cpTimes` map — there's no
// crossing to time in the *course* sense, and treating it as an ordinary bib would produce a
// nonsense split for someone who didn't continue past here. Recorded regardless of whether a
// valid Start timestamp exists (unlike an ordinary crossing): a retire needs no arithmetic
// against it for this map, and is worth keeping even when the Start row itself is missing/
// corrupt. validateAndCompute() below scans `cpTimes` for this sentinel to also mark the bib
// DNF in state.mobileProgress — see its own doc — and every other consumer of
// state.mobileCheckpoints (buildProgressRows() here, the Splits tab's adjustedFinishTime() in
// results.js, Safety Check's "Last CP" hint) already treats a CP time as an opaque display
// string, so no further special-casing is needed there.
//
// An ORDINARY crossing's own bib always gets a `cpTimes` entry too, even when no elapsed time is
// computable (no Finish file selected yet — validateAndCompute() no longer requires one — or its
// own timestamp is unparseable): the value is '' rather than the row being skipped entirely. This
// matters beyond display — applyComputedResults() derives *which bibs appear in
// state.mobileCheckpoints at all* purely from `cpTimes` map keys (bibsSeen), and
// getLatestCheckpoint() (mobile-checkpoints.js, Safety Check's "Last CP" hint) reads the same
// map — skipping the entry would make a checkpoint-only sighting (the exact scenario a phone
// adopted before any Finish phone exists produces) invisible everywhere downstream, not just
// untimed. Safety Check's own toTimeOfDay() already prefers cpTimeOfDay over cpTimes when both
// exist, so an empty elapsed string here costs nothing there — the device's own wall-clock time
// still shows.
//
// `retireElapsed` is the separate, genuine elapsed-since-start moment a retire row's own
// timestamp represents — when it's computable (a valid Start timestamp and a parseable row
// timestamp), the same arithmetic an ordinary crossing gets. Kept apart from `cpTimes` rather
// than overwriting the CP_RETIRE sentinel there: the Progress tab's CP column must keep showing
// literal "Retire" text, not a time, but Safety Check's Retirees tab (validateAndCompute()'s own
// caller) wants exactly this moment for its "when" column — the two displays have opposite
// needs for the same underlying fact.
//
// CP_RETIRE itself is re-exported here (defined in mobile-checkpoints.js) purely so existing
// importers of this module don't need to change where they get it from.
export { CP_RETIRE };
function computeCpTimes(bibsRows, startMs, startOf = null) {
  const cpTimes = new Map();
  const cpTimeOfDay = new Map(); // bib -> 'HH:MM:SS', the crossing row's own device timestamp
  const retireElapsed = new Map();
  const visits = new Map(); // bib -> [{ tod, elapsed }], EVERY crossing in time order (cpTimes keeps only the first)
  const addVisit = (bib, r, tod) => {
    if (!tod) return;
    if (!visits.has(bib)) visits.set(bib, []);
    visits.get(bib).push({ tod, elapsed: elapsedSince(startMs ?? startOf?.(bib) ?? null, r.timestamp) });
  };
  for (const r of [...bibsRows].sort(byLineNumber)) {
    const bib = +r.bibNumber;
    if (!Number.isFinite(bib) || bib <= 0) continue;
    const tod = deviceTimeOfDay(r.timestamp);
    if (cpTimes.has(bib)) {
      // A further crossing of this checkpoint by the same bib - the second pass of an out-and-back course.
      // Only the first feeds cpTimes (the wire format a phone reads); every one is kept in `visits`, unless
      // the first was a retire.
      if (r.action !== 'DNF' && cpTimes.get(bib) !== CP_RETIRE) addVisit(bib, r, tod);
      continue;
    }
    if (r.action === 'DNF') {
      cpTimes.set(bib, CP_RETIRE);
      if (tod) cpTimeOfDay.set(bib, tod);
      const retired = elapsedSince(startMs ?? startOf?.(bib) ?? null, r.timestamp);
      if (retired) retireElapsed.set(bib, retired);
      continue;
    }
    if (tod) cpTimeOfDay.set(bib, tod);
    // negative = bad data/clock skew, left blank (elapsedSince's own rule)
    cpTimes.set(bib, elapsedSince(startMs ?? startOf?.(bib) ?? null, r.timestamp));
    addVisit(bib, r, tod);
  }
  // cpTimes: bib -> 'HH:MM:SS' elapsed | '' (seen, but no Finish file to anchor elapsed time
  // against yet) | CP_RETIRE; cpTimeOfDay: bib -> 'HH:MM:SS' time-of-day (independent of
  // startMs/elapsed validity — Safety Check's own preferred source, see deviceTimeOfDay's own
  // doc); retireElapsed: bib -> 'HH:MM:SS' elapsed, retirees only.
  return { cpTimes, cpTimeOfDay, retireElapsed, visits };
}

// Folds one device's per-bib crossings of a checkpoint (computeCpTimes' `visits`) into the checkpoint's
// running per-bib lists. A second phone at the same checkpoint may have recorded the very same pass a few
// seconds apart, so a crossing within SAME_PASS_SECS of one already held from ANOTHER device is that same
// pass and is dropped; a device's own crossings are never merged with each other (the phone itself decides
// how far apart two sightings of a bib must be to count as separate visits).
const SAME_PASS_SECS = 30;
function mergeVisits(target, incoming) {
  for (const [bib, list] of incoming) {
    const held = target.get(bib) || [];
    const fromOthers = held.slice();
    for (const v of list) {
      const s = timeToSeconds(v.tod);
      if (fromOthers.some(h => Math.abs(timeToSeconds(h.tod) - s) <= SAME_PASS_SECS)) continue;
      held.push(v);
    }
    held.sort((a, b) => timeToSeconds(a.tod) - timeToSeconds(b.tod));
    target.set(bib, held);
  }
}

// Derives what state.mobileProgress *should* contain for one file's current segment — bib-driven
// (a split with no matching bib is just excess, never looked up; a bib with no matching split is
// still included, just untimed), pairing each bib with the Time entry at the same split number if
// one exists. Retirees never carry a split time (finishers.js's own NO_SPLIT_ACTIONS convention);
// Clock's own "time" is its offset/time-of-day value from its note field, not a paired split.
// This relies on racemaster-mobile not allocating a splitNumber to DNF rows at all (so they
// never consume a slot the Time-mode side didn't also produce) — without that, a retiree
// partway through a race would permanently offset every later bib's splitNumber against its
// true corresponding Time split.
//
// A bib-required action (BIB_REQUIRED_FINISHER_ACTIONS) whose bib number doesn't match any
// current Entry is still emitted here, not dropped — validateAndCompute() no longer rejects the
// whole run over this (see that function's own doc for why), and there's nothing left upstream
// that filters it out. buildProgressRows()/safety.js's entryInfo() are what actually flag it as
// `invalid` for display, purely by checking getEntry(bib) again at read time — nothing here needs
// to know or record that itself. Only a genuinely malformed bib number (not a positive integer at
// all — data corruption, not a mistyped/unregistered one) is dropped outright: there's no sensible
// row to show for it, unlike an ordinary wrong-but-well-formed bib.
//
// The result is sorted by lineNumber, not splitNumber — applyComputedResults() assigns it to
// state.mobileProgress in this same order, and adjustedFinishTime()'s own mobile fallback (see
// time-utils.js) relies on that order to find the *last* matching Clock/Start/etc record, so
// getting this order right matters beyond just display. splitNumber is null for Clock/DNF rows,
// which would otherwise all collapse to the front ahead of every real split. lineNumber order
// matters in its own right too: several Clock lines in one file is legitimate (a later one marks
// a clock reset — not yet implemented mobile-side, but must already land in the right relative
// order for when it is), and only lineNumber order preserves which came first.
//
// This is the single source of truth both the red/green status check and the actual rebuild
// below are computed from, so they can never disagree with each other.
//
// startMs (the Finish bucket's own Time-mode Start timestamp, when one exists — see
// findStartTimestamp) gives a retire recorded directly at Finish a real elapsed-since-start
// "when", the same timestamp arithmetic a checkpoint retire gets in computeCpTimes' own
// retireElapsed — a DNF row has no paired split (NO_SPLIT_ACTIONS in finishers.js), so this is
// the only source such a time can come from.
//
// `timeOfDay` — a Start, Finish or DNF row's own device timestamp, straight out of
// deviceTimeOfDay, no arithmetic (except a Start or mass-start row paired with a Time-mode phone's split,
// whose time of day is that phone's start line plus the time it allocated, see startTod) — is both Safety Check's preferred source for the Early
// Starters/Retirees tabs (see that file's own doc) and the Progress tab's own Start/Finish
// columns (buildProgressRows() below, mirroring how its CP columns already prefer
// cpTimesOfDay over cpTimes — see that function's own doc); unlike `time` above it needs no
// startMs at all, so it's set whenever the row itself has one, independent of whether the
// elapsed figure could be computed.
function expectedFinisherEntries(bibs, times, startMs, startOf = null, startTod = '') {
  const timeBySplit = new Map(times.map(t => [t.splitNumber, t]));
  const out = [];
  for (const b of [...bibs].sort(byLineNumber)) {
    const action = BIBS_ACTION_TO_FINISHER[b.action];
    const bibRequired = BIB_REQUIRED_FINISHER_ACTIONS.has(b.action);
    const number = bibRequired ? +b.bibNumber : 0;
    // Genuinely corrupt data (not a positive integer at all) rather than an unregistered/
    // mistyped-but-well-formed bib — see this function's own top-of-file doc for why those two
    // are treated differently: this one is dropped outright rather than flagged.
    if (bibRequired && (!Number.isFinite(number) || number <= 0)) continue;
    const paired = timeBySplit.get(b.splitNumber);
    const isStart = action === 'Start' || MASS_START_ACTIONS.has(action);
    let timeOfDay = (action === 'DNF' || action === 'Finish' || isStart) ? deviceTimeOfDay(b.timestamp) : '';
    // A Stopwatch race: the bibs phone only says WHICH split is the start (a bib's own, or a mass start), the
    // Time-mode phone says when, so the start is its own start line plus the time it allocated to that split.
    // With no Time phone or no pairing the bibs phone's own timestamp stands.
    if (isStart && startTod && paired?.splitTime != null) {
      timeOfDay = secondsToTime((timeToSeconds(startTod) + Math.round(paired.splitTime)) % 86400);
    }
    let time = '';
    if (action === 'DNF') {
      time = elapsedSince(startMs ?? startOf?.(number) ?? null, b.timestamp);
    } else if (action === 'Clock' && b.action === 'Clock') {
      // A genuine wire "Clock" action (Bibs mode's own operator-typed manual clock reading) —
      // its own note is a real free-text time value. A ModeStart row also maps to this same
      // output action (see BIBS_ACTION_TO_FINISHER's own doc) but its `note` is now the
      // explicit mode name (see SyncRecord's own doc), never a time reading — must not be read
      // here, so it falls through to the plain '' default below instead.
      time = b.note || '';
    } else {
      time = paired?.splitTime != null ? formatElapsedSeconds(paired.splitTime) : '';
      // No paired Time-mode split (a beacon race has no Time phone at all — `startOf` is only given
      // then, see validateAndCompute): the row's own timestamp against its course's scheduled start is
      // the elapsed time, in the same frame a stopwatch reading would be (adjustedFinishTime then needs
      // no Clock marker). A bib's own Start row gets the same treatment, which is what an early/late
      // starter's Start reference is subtracted in.
      if (!time && startOf && number > 0 && (action === 'Finish' || action === 'Start')) {
        time = elapsedSince(startOf(number), b.timestamp);
      }
    }
    // Only actually carried when non-empty (Start/DNF with a usable device timestamp) — keeps
    // every other entry's shape exactly as before rather than padding it with a field it has no
    // use for.
    out.push(timeOfDay ? { action, number, time, timeOfDay } : { action, number, time });
  }
  return out;
}

// Called per Finish-location SEGMENT (one device's own rows), never pooled across devices —
// multiple Finish-location phones are allowed (see validateAndCompute()'s own doc on
// finishSegBibsTimes), each restarting its own splitNumber count from 1 independently, which
// would falsely "collide" if ever pooled first. A genuine duplicate WITHIN one device's own
// file is still worth rejecting outright — it means real data corruption (e.g. a stuck/duplicated
// sync re-sent the same split twice) that can't be safely paired or transferred, not a second
// recording stream to merge. Rows with no real splitNumber (DNF/Clock — see NO_SPLIT_ACTIONS in
// finishers.js) all carry the same null sentinel and must be skipped here, or two-or-more of them
// (e.g. multiple retirees in one pull) would falsely collide and abort the whole rebuild.
function findDuplicateSplitNumbers(rows) {
  const seen = new Set(), dupes = new Set();
  for (const r of rows) {
    if (r.splitNumber == null) continue;
    if (seen.has(r.splitNumber)) dupes.add(r.splitNumber);
    seen.add(r.splitNumber);
  }
  return [...dupes].sort((a, b) => a - b);
}

// Merges one expectedFinisherEntries() entry into the selection-wide `expected` list being built
// across every Finish/Start/Pen-location segment — "more than one device reporting the same
// thing, latest wins", the same principle mergeLatestByBeacon() already applies to Close/Count
// data (see that function's own doc), now generalised to every location instead of just beacons.
// An entry with `number <= 0` (Clock/Ignore/Seniors/Juniors/Male/Female — see
// BIBS_ACTION_TO_FINISHER's own doc, none of which is ever a per-bib fact two devices could
// genuinely disagree about) is never de-duplicated at all, just appended — only a bib-specific
// action (Start/Finish/DNF) can actually conflict, keyed on (action, number) together so a bib's
// own Start and Finish records never collide with each other. Compared by `timeOfDay` (every
// bib-required entry gets one whenever its own timestamp parses — see expectedFinisherEntries' own
// doc) since every row here is this same race day's own wall-clock reading, which sorts correctly
// as a plain 'HH:MM:SS' string — an incoming entry with no timeOfDay to compare by (its own
// timestamp didn't parse) never displaces whichever is already there, same conservative fallback
// mergeLatestByBeacon uses for an unparseable timestamp.
function mergeExpectedEntry(target, entry) {
  if (entry.number <= 0) { target.push(entry); return; }
  const idx = target.findIndex(e => e.number === entry.number && e.action === entry.action);
  if (idx < 0) { target.push(entry); return; }
  if (entry.timeOfDay && (!target[idx].timeOfDay || entry.timeOfDay >= target[idx].timeOfDay)) {
    target[idx] = entry;
  }
}

// Wipes every data source an Update Progress run produces — state.mobileProgress (Start/Finish/
// DNF/etc, genuinely separate from the manually-entered Finishers list, see js/mobile-progress.js),
// state.mobileCheckpoints, and state.mobileBeaconOps (the Close/Count-mode equivalent, see
// computeCloseByBeacon/computeCountByBeacon below) — as one explicit step. Used both by the
// standalone Clear Progress button and by applyComputedResults() below, which always clears before
// rebuilding rather than leaving the old arrays in place until the very end and relying on the
// final assignment to replace them; this way there's no ambiguity about the old set being gone
// before anything new is written. Everything downstream — the Progress tab itself, Safety Check's
// finished/outstanding counts and "Last CP" hint, the Results & Prize List page — reads live from
// these arrays, so clearing them is itself what "undoes the effects" of a previous run everywhere
// else in the app; no other state needs touching, and the manually-entered Finishers list is never
// affected either way.
export async function clearProgressData() {
  state.mobileProgress = [];
  state.mobileCheckpoints = [];
  state.mobileBeaconOps = [];
  clearCpHeard(); // how far each checkpoint's phones have been heard (js/cp-heard.js) belongs to the same run
  await saveMobileProgress();
  await saveMobileCheckpoints();
  await saveMobileBeaconOps();
}

// Combines the selected files' current-segment Bibs/Time entries (each device's own segment
// resolved independently first, exactly like js/views/mobile-files-devices.js's showDeviceModal,
// since Reset boundaries and line numbers are per-device) and validates them — no dialogs, no
// state mutation, so this same logic can be shared between the button handler
// (js/views/mobile-files-progress.js's updateProgress) and the silent auto-update path
// (autoUpdateProgress, below). Returns either { error } or the computed
// { finishRows, startRows, cpBuckets, expected, cpTimesByCp }.
//
// Selected files are bucketed by their own resolved location (see resolveLocationKey) rather
// than requiring every selected file to be "Finish" — Finish drives the (unchanged, accurate)
// FinishTime computation below; any additional checkpoint-location files each contribute an
// approximate CP time, computed independently via timestamp arithmetic against the Finish
// bucket's own Time-mode Start row (see computeCpTimes). FinishTime is authoritative (the same
// splitNumber pairing this used to do as "Add to Finishers"); CP times are not — a CP-mode
// phone has no stopwatch of its own, only an absolute per-bib timestamp, so they're
// necessarily an approximation, primarily useful for safety awareness (roughly where on the
// course an outstanding runner was last seen) rather than as a results input.
//
// A Finish file is not required at all: a race may genuinely have no phone at Finish yet (one
// hasn't relocated there — see racemaster-mobile's own mid-race LOCATION-marker relocation), and
// this still computes whatever it can from checkpoint files alone — cpTimesByCp/cpTimeOfDayByCp
// populate from time-of-day data (see computeCpTimes' own doc for why elapsed times need a
// Finish Start row but sightings don't), and a checkpoint retire still promotes to a DNF entry
// in `expected` below. FinishTime itself, and elapsed (as opposed to time-of-day) checkpoint
// times, simply stay empty until a Finish file exists to select.
// ---- Close/Count (beacon housekeeping) ----
//
// racemaster-mobile's two newer recording modes, Close and Count — a dedicated phone presents
// each beacon in turn, logging a 'Close' row (battery read, then powered off) or a 'CountSeen'
// row (sighted, nothing else) rather than any Bib/Time entry. Both carry the beacon number in
// their own free-text `note` ("beacon=<n> battery=<pct>" / "beacon=<n>"), never in bibNumber
// (which may be null — a beacon can be closed/counted before its bib pairing is even known), so
// matching downstream (buildProgressRows() below) is by beacon number, via entries[].beaconNumber,
// not bib. A beacon can be re-presented to the same Close/Count-mode device more than once — each
// close/sighting is its own separate row, never deduplicated/upserted client-side — so the LAST
// one by lineNumber (the segment's own rows are already lineNumber-sorted, see buildSegmentView)
// is its current status.
//
// A closed beacon heard advertising again (powered back on) gets its own 'CloseReopened' row
// (racemaster-mobile's own HistoryAction.CLOSE_REOPENED), note "beacon=<n>" only — no battery,
// since nothing was actually read this time. Whichever of 'Close'/'CloseReopened' is latest by
// lineNumber for a beacon is its current status — never "has it ever had a Close row" — so a
// reopened beacon's own Map entry below deliberately carries no closedAt/batteryPercent at all,
// which is what lets applyComputedResults()/buildProgressRows() below naturally show it as
// outstanding again (an absent closedAt, not a present-but-empty one).
const CLOSE_NOTE_RE = /beacon=(\d+)\s+battery=(\d+)/;
const CLOSE_REOPENED_NOTE_RE = /^beacon=(\d+)$/;

function computeCloseByBeacon(closeSegmentRows) {
  const result = new Map();
  for (const r of closeSegmentRows) {
    if (r.action === 'Close') {
      const m = CLOSE_NOTE_RE.exec(r.note || '');
      if (!m) continue;
      const beacon = +m[1];
      if (!Number.isFinite(beacon) || beacon <= 0) continue;
      // A later row for the same beacon (a re-presentation) simply overwrites the earlier Map
      // entry's closedAt/batteryPercent — rows arrive here already lineNumber-ascending, so "last
      // write wins" is exactly "latest by lineNumber", with no extra bookkeeping needed. closeCount
      // (how many times this beacon was closed this segment, never deduplicated client-side — see
      // this file's own Close/Count section doc) is a running count instead, surfaced on the
      // Beacons tab (js/views/mobile-files-beacons.js) via js/mobile-beacons.js's own closeCounts.
      const closeCount = (result.get(beacon)?.closeCount || 0) + 1;
      const at = r.timestamp ?? r.timestampMillis ?? '';
      result.set(beacon, { at, closedAt: at, batteryPercent: +m[2], closeCount });
    } else if (r.action === 'CloseReopened') {
      const m = CLOSE_REOPENED_NOTE_RE.exec(r.note || '');
      if (!m) continue;
      const beacon = +m[1];
      if (!Number.isFinite(beacon) || beacon <= 0) continue;
      // closeCount survives a reopen (how many times it's EVER been closed this segment stays
      // meaningful while it's outstanding again) — closedAt/batteryPercent deliberately don't,
      // per this function's own doc above. `at` still updates so mergeLatestByBeacon (below) can
      // correctly pick this as the winner across multiple selected devices when it's genuinely
      // the most recent event, even though it carries no closedAt of its own to compare by.
      result.set(beacon, { at: r.timestamp ?? r.timestampMillis ?? '', closeCount: result.get(beacon)?.closeCount || 0 });
    }
  }
  return result;
}

// computeCountByBeacon() moved to mobile-files-devices.js (see its own doc there) — the Devices
// tab's own Bibs column (flattenDevices()) now needs the same "currently seen, not ejected" count
// too, and that module sits lower in the dependency layering than this one (this file already
// imports FROM it, never the other way), so it's the one place both can share it from without a
// circular import.

// Merges one device's own per-beacon map into the running selection-wide total — needed because
// more than one Close/Count-mode device could in principle be selected at once, each recording an
// overlapping set of beacons; unlike within a single device's own file (where lineNumber order
// settles it), there's no shared ordering across two different phones' own files to rely on, so
// this compares actual timestamps instead, falling back to "keep the existing entry" when either
// side's timestamp doesn't parse (the conservative choice — an unparseable timestamp is no reason
// to prefer the newly-seen entry over whatever's already there).
function mergeLatestByBeacon(target, source, tsOf) {
  for (const [beacon, entry] of source) {
    const existing = target.get(beacon);
    if (!existing) { target.set(beacon, entry); continue; }
    const a = parseTimestamp(tsOf(existing));
    const b = parseTimestamp(tsOf(entry));
    const winner = (b != null && (a == null || b >= a)) ? entry : existing;
    // closeCount is a running total across every selected device, not just whichever one's
    // closedAt/batteryPercent wins — a beacon could in principle be closed on more than one of the
    // selected phones. Only Close's own entries carry it at all (computeCountByBeacon's entries
    // never do) — guarded on the key actually being present on either side, not on typeof, since
    // both Close's and Count's own entries are plain `{at, ...}` objects now.
    target.set(beacon, ('closeCount' in existing || 'closeCount' in entry)
      ? { ...winner, closeCount: (existing.closeCount || 0) + (entry.closeCount || 0) }
      : winner);
  }
}

// Splits one selected row's own lines into one segment per location it's recorded at — a
// relocated device's file can span more than one (see mobile-files-devices.js's own
// flattenDevices() doc) — so each location buckets independently below, exactly as if it were
// its own separate file. Reads `r.device.resolvedLines` — each row's own `.location`, already
// resolved per-row by flattenDevices()'s own withResolvedLocations() call — never
// `r.device.lines` (the genuinely raw array that function keeps apart from it specifically so
// this kind of "current, interpreted picture" work doesn't get the raw one by mistake): filtering
// straight on `.location` keeps buildSegmentView()'s own RESET-boundary logic correctly scoped to
// just that location, with no separate segment-boundary reconstruction needed here. A device with
// no location recorded at all (locations.length === 0) still gets exactly one segment, its whole
// (unfiltered) lines — the existing "no location recorded" error below is what catches that, same
// as before this split existed.
function locationSegmentsOf(r) {
  const { timeSegment, bibsSegment } = buildSegmentView(r.device.resolvedLines);
  const locations = distinctLocationsOf([...timeSegment, ...bibsSegment]);
  if (!locations.length) return [{ r, location: null, lines: r.device.resolvedLines }];
  return locations.map(location => ({ r, location, lines: r.device.resolvedLines.filter(l => l.location === location) }));
}

export async function validateAndCompute(selected) {
  // An adopted phone counts as part of the race it's been adopted into — it keeps reporting its
  // arbitrary name (e.g. "unknown-26-09-25") until it picks the adoption up and renames, and
  // ticking it is exactly what adopts it, so it's always selected alongside that race's phones.
  const raceLabels = [...new Set(selected.map(r => r.adoptedInto ?? r.raceLabel))];
  if (raceLabels.length > 1) {
    return { error: `Cannot compute results — selected files are from different races: ${raceLabels.join(', ')}.` };
  }
  // The checks above only confirm the selection agrees with ITSELF — not that it's actually
  // this race. A stale tick survives a re-render (selectedKeys persists across navigating away
  // and back — see mobile-files-shared.js's own restoreSelectedKeysOnce()) and across an Event
  // Settings rename/redate of the SAME dataset (selection is keyed on dataset identity, not
  // event name/date — deliberately, see currentDatasetContext()'s own doc), so a file ticked for
  // an earlier or differently-named race can otherwise sail straight through into this one's
  // progress data with no adoption prompt ever firing (syncRowAdoption() only runs on a live
  // checkbox click, never on that kind of carried-over selection). Reject anything that isn't
  // one of the current event's own course labels — an explicitly adopted device already carries
  // one of these as its adoptedInto, so a genuine adoption is unaffected.
  const courseLabels = eventCourseLabels(state.event, coursesInUse());
  if (courseLabels.length && !courseLabels.includes(raceLabels[0])) {
    return { error: `Cannot compute results — "${raceLabels[0]}" is not this race (${courseLabels.join(' / ')}). Re-tick the file(s) on the Devices tab to adopt them into this race first.` };
  }

  const finishRows = []; // segments ({ r, location, lines }), not raw selected rows — see locationSegmentsOf
  const startRows = []; // same shape, for the 'start' (and 'pen' — see below) location kind, see this function's own doc below
  const cpBuckets = new Map(); // cp number -> segment[] — more than one device at the same CP is
  // allowed (see the bucketing branch below), same as every other location
  const closeByBeacon = new Map(); // beacon -> { closedAt, batteryPercent } — see Close/Count section above
  const countByBeacon = new Map(); // beacon -> { at, countedAt } — see computeCountByBeacon's own doc
  for (const r of selected) {
    // A Close/Count-mode device's own beacon data is extracted here, before any location-based
    // bucketing runs at all — neither mode is actually location-aware (see
    // mobile-files-devices.js's own withResolvedLocations doc), Close's own forced location
    // ("Close") has no bucket of its own to join anyway, and Count's forced "Start" must NOT be
    // swept into the 'start' bucket just below (an early/late-starters Bibs-mode phone also uses
    // "Start", a completely different HistoryMode) — checking the device's own current-segment
    // family first, rather than its resolved location string, is what actually tells the two
    // apart. closeSegment/countSegment are checked independently, NOT else/else-if — a device
    // repurposed mid-race (Count mode for the pre-start headcount, then relocated into Close mode
    // afterwards, same physical phone/file) genuinely has both segments non-empty at once;
    // checking only the first and skipping the second entirely silently dropped the other's
    // beacon data (confirmed in the field: Count data never reaching the Progress tab's own
    // Counted column whenever a device had also been used for Close).
    //
    // Whether to fall through into the location-based bucketing below is a SEPARATE question from
    // whether there's beacon data to extract — gated on timeSegment/bibsSegment being genuinely
    // non-empty, not on closeSegment/countSegment being empty. A once-Close/Count-only device
    // that's since been fully repurposed to Bibs/CP (same physical phone/file, a new NewRace/
    // Location/ModeStart cycle) keeps its EARLIER, never-explicitly-Reset Close/Count visit
    // "current" forever in its own family bucket (buildSegmentView()'s own per-family, not
    // per-device, Reset scoping) — `continue`ing just because that old segment is still non-empty
    // used to silently drop its genuinely current CP/Bibs passes too (ToDo.MD: "progress tab is
    // not being updated by checkpoint passes"). A device with no Bibs/Time segment at ALL (the
    // ordinary, dedicated Close/Count phone) still skips the loop below exactly as before — it
    // has no location data to bucket, and running it through unconditionally would wrongly report
    // it as an empty, unselectable location.
    const { timeSegment, bibsSegment, closeSegment, countSegment } = buildSegmentView(r.device.resolvedLines);
    if (closeSegment.length) {
      // `at`, not `closedAt` — a reopened entry carries no closedAt of its own to compare by
      // (see computeCloseByBeacon's own doc), but still needs a timestamp so it can correctly
      // win this cross-device comparison when it's genuinely the most recent event.
      mergeLatestByBeacon(closeByBeacon, computeCloseByBeacon(closeSegment), e => e.at);
    }
    if (countSegment.length) {
      // Not mergeLatestByBeacon: a later sighting on another phone must not revive a beacon an eject left out
      // (see isCountedByEvents), so the latest event of each kind is kept and countedAt re-derived.
      mergeCountEntries(countByBeacon, computeCountByBeacon(countSegment));
    }
    // A device with no Bibs/Time segment at all AND some Close/Count data is a dedicated,
    // genuinely location-less Close/Count phone — skip the loop below, which has nothing to
    // bucket for it and would otherwise wrongly report it as an empty, unselectable location. A
    // device with NEITHER (no Bibs/Time, no Close/Count — an actually empty selection) still
    // falls through, so the loop's own "empty" error below still fires for that genuine mistake.
    if (!timeSegment.length && !bibsSegment.length && (closeSegment.length || countSegment.length)) continue;
    for (const seg of locationSegmentsOf(r)) {
      const { timeSegment, bibsSegment } = buildSegmentView(seg.lines);
      const visibleRows = [...timeSegment, ...bibsSegment];
      const label = seg.location ? `${r.device.name} (${seg.location})` : r.device.name;
      if (!visibleRows.length) {
        return { error: `Cannot compute results — "${label}" is empty (no entries in its current segment).` };
      }
      // A location genuinely changing mid-file (the marshal moved) is expected, not an error —
      // locationSegmentsOf() above already splits it into one segment per location, so
      // rawLocationOf() here only ever sees rows already narrowed to a single location, and this
      // only fires when a segment somehow carries no location at all.
      const raw = rawLocationOf(visibleRows);
      if (raw == null) {
        return { error: `Cannot compute results — "${label}" has no location recorded.` };
      }
      const key = resolveLocationKey(raw);
      if (!key) {
        return { error: `Cannot compute results — location "${raw}" isn't recognised as Start, Finish or a checkpoint.` };
      }
      if (key.kind === 'finish') {
        finishRows.push(seg);
      } else if (key.kind === 'start' || key.kind === 'pen') {
        // 'pen' joins the SAME bucket as 'start', not a cp-number bucket of its own (key.number
        // is undefined for it, same as 'start' — the branch below would otherwise key every
        // selected Pen-location file into cpBuckets under that one undefined key, rejecting the
        // batch the moment a second one was selected: "more than one file selected for
        // CPundefined", confirmed live with 3 genuine Bibs-mode headcount phones all stationed at
        // the Pen). Pen is racemaster-mobile's own pre-race holding-pen headcount location —
        // exactly the same "confirm these bibs are present before the race" role Start-bucket
        // early/late-starter phones already play (see startRows' own doc below), just recorded
        // in Bibs mode at a different physical spot — so it gets the identical treatment:
        // multiple simultaneously-selected files allowed, no dup-checking, feeding `expected` as
        // a presence confirmation rather than a timed result.
        startRows.push(seg);
      } else {
        // Same "more than one device reporting the same thing" allowance as Start/Pen above,
        // just per-CP-number instead of one shared bucket — computeCpTimes() below merges every
        // selected device's own crossings for this CP, latest timeOfDay winning per bib.
        if (!cpBuckets.has(key.number)) cpBuckets.set(key.number, []);
        cpBuckets.get(key.number).push(seg);
      }
    }
  }

  // Each Finish-location segment's own bibs/times are kept apart, per segment, rather than
  // pooled into one shared array — more than one Finish-location phone is allowed (same as every
  // other location now), and each restarts its own splitNumber count from 1 independently (see
  // mobile-files-devices.js's Location/ModeStart doc), so pooling them first and pairing by
  // splitNumber would risk pairing one device's own bib row with a completely unrelated other
  // device's split purely by splitNumber coincidence. `times` (flattened, every segment's own
  // Time-mode rows together) is still kept too, purely for findStartTimestamp() below — the
  // official race-start instant is one shared fact, not a per-device one.
  const times = [];
  const finishSegs = [];
  for (const seg of finishRows) {
    const { timeSegment, bibsSegment } = buildSegmentView(seg.lines);
    const segBibs = bibsSegment.filter(b => TRANSFERABLE_BIBS_ACTIONS.has(b.action));
    const segTimes = timeSegment.filter(t => TRANSFERABLE_TIME_ACTIONS.has(t.action));
    times.push(...segTimes);
    finishSegs.push({ bibs: segBibs, times: segTimes });
  }

  // Only an error when a Finish file WAS selected and turned out empty — no Finish file at all
  // is now a legitimate, common state (see this function's own top-of-file doc), and every
  // segment's own bibs/times are always empty in that case by construction (finishSegs is only
  // ever built from finishRows), so this must not fire just because finishRows itself is empty.
  if (finishRows.length && finishSegs.every(s => !s.bibs.length && !s.times.length)) {
    return { error: 'Selected Finish file(s) have no transferable entries.' };
  }

  // A genuine duplicate splitNumber WITHIN one device's own file (real data corruption — see
  // findDuplicateSplitNumbers' own doc) is still rejected, checked per segment so it can never be
  // confused with two independent Finish-location devices each legitimately starting their own
  // count at 1.
  for (const { bibs: segBibs, times: segTimes } of finishSegs) {
    const dupBibSplits = findDuplicateSplitNumbers(segBibs);
    if (dupBibSplits.length) {
      return { error: `Cannot compute results — a Finish-location device has duplicate bib split number(s) ${dupBibSplits.join(', ')} in its own file.` };
    }
    const dupTimeSplits = findDuplicateSplitNumbers(segTimes);
    if (dupTimeSplits.length) {
      return { error: `Cannot compute results — a Finish-location device has duplicate time split number(s) ${dupTimeSplits.join(', ')} in its own file.` };
    }
  }

  // Start/Pen-bucket bibs (a Bibs-mode phone used at the start line, e.g. to catch early/late
  // starters before relocating to Finish for the main event, or stationed at the holding pen for
  // a pre-race headcount — see resolveLocationKey's own doc) feed their own, deliberately
  // isolated, expectedFinisherEntries() call below per segment, same reason as the Finish bucket
  // just above: each location's own splitNumber sequence restarts independently, so pairing
  // across devices/buckets by splitNumber coincidence must never happen. No Start/Pen-bucket time
  // rows are collected at all for the same reason (and because nothing here needs them — a Start
  // record's own elapsed-since-official-start is never shown; only its timeOfDay is, consumed
  // downstream by the Start/Finish timeOfDay diff described in strings.js's 'view-mobile-bibs'
  // help), so `expectedFinisherEntries` is always called with an empty `times` for this bucket —
  // no splitNumber of its own is ever actually paired against anything, so unlike the Finish
  // bucket's own duplicate-split check, a duplicate splitNumber here carries no ambiguity worth
  // rejecting over.
  //
  // Deliberately NOT subject to the same "selected but empty" rejection the Finish bucket gets
  // above: most race days have zero early/late starters, so a Start/Pen file selected and
  // contributing nothing is the ordinary case, not a sign of a wrong file.
  const startSegBibs = startRows.map(seg => buildSegmentView(seg.lines).bibsSegment.filter(b => TRANSFERABLE_BIBS_ACTIONS.has(b.action)));

  // The Finish bucket's own Time-mode Start row is the universal t=0 reference for every
  // timestamp-based elapsed calc below — checkpoint crossings, a checkpoint retire's own "when"
  // (computeCpTimes' retireElapsed), and a Finish-location retire's "when" too
  // (expectedFinisherEntries below). Found unconditionally (not just when cpBuckets.size), since
  // a Finish-only selection still wants it for that last case. null when there's no Finish file
  // selected at all (or it has no ModeStart row) — computeCpTimes() below tolerates that, falling
  // back to time-of-day-only sightings rather than refusing to compute anything.
  const startMs = findStartTimestamp(times);
  const startTod = startTimeOfDayOf(times);
  // An explicit mass start marker (Seniors/Juniors/Male/Female) from any Bibs-mode phone, latest of each kind.
  const massStarts = new Map();
  for (const b of [...finishSegs.flatMap(s => s.bibs), ...startSegBibs.flat()]) {
    if (!MASS_START_ACTIONS.has(b.action)) continue;
    const ms = parseTimestamp(b.timestamp);
    if (ms != null && ms >= (massStarts.get(b.action) ?? -Infinity)) massStarts.set(b.action, ms);
  }
  // With no Time-mode phone selected at all (the usual beacon race) every elapsed time is measured from
  // the bib's own course's start instead — an explicit mass start a phone recorded, else the scheduled
  // one (startMsFor). Left null when a Time phone IS selected (even one with no ModeStart row), so every
  // existing race behaves exactly as before.
  const startOf = times.length ? null : (bib => startMsFor(getEntry(bib), massStarts));

  // Checkpoint buckets degrade gracefully with no startMs — see computeCpTimes' own doc — rather
  // than refusing to compute anything: a bib's own device time-of-day is still worth showing
  // (Safety Check's "Last CP" hint) even before any phone has reached Finish.
  const cpTimesByCp = new Map(); // cp number -> Map<bib, 'HH:MM:SS' | ''>
  const cpTimeOfDayByCp = new Map(); // cp number -> Map<bib, 'HH:MM:SS'> — see computeCpTimes' own doc
  const cpVisitsByCp = new Map(); // cp number -> Map<bib, [{tod, elapsed}]> — every crossing, see mergeVisits
  const retireElapsedByBib = new Map(); // bib -> 'HH:MM:SS', checkpoint retirees only
  const retireTimeOfDayByBib = new Map(); // bib -> 'HH:MM:SS', checkpoint retirees only
  if (cpBuckets.size) {
    for (const [cpNumber, segs] of cpBuckets) {
      const cpTimes = new Map(), cpTimeOfDay = new Map(), retireElapsed = new Map();
      const visitsHere = new Map();
      for (const seg of segs) {
        const { bibsSegment } = buildSegmentView(seg.lines);
        const cpRows = bibsSegment.filter(b => BIB_REQUIRED_FINISHER_ACTIONS.has(b.action));
        // computeCpTimes() itself already drops a malformed (non-positive-integer) bib — see its
        // own doc — so a crossing recorded for a bib that just doesn't match any current Entry
        // passes straight through here unfiltered, same as expectedFinisherEntries() above; see
        // this file's top-of-function doc for why that's no longer rejected.
        const seen = computeCpTimes(cpRows, startMs, startOf);
        mergeVisits(visitsHere, seen.visits);
        // More than one device at this CP — "more than one device reporting the same thing,
        // latest wins" (see mergeExpectedEntry's own doc, same principle), compared by
        // cpTimeOfDay rather than a raw timestamp (computeCpTimes never returns one) since every
        // row here is this same race day's own wall-clock reading, which sorts correctly as a
        // plain 'HH:MM:SS' string. A bib with no cpTimeOfDay to compare by (its own timestamp
        // didn't parse) never displaces whichever is already there.
        for (const [bib, time] of seen.cpTimes) {
          const incomingTod = seen.cpTimeOfDay.get(bib);
          if (cpTimes.has(bib)) {
            // Two phones at this CP disagree about a bib (one logged a retire, the other a pass of it): a retire
            // wins, however close or far apart in time the two rows are — a runner who has retired is a retiree.
            // Between two retires, or two passes, the later still wins as before.
            const existingRetired = cpTimes.get(bib) === CP_RETIRE, incomingRetired = time === CP_RETIRE;
            if (existingRetired && !incomingRetired) continue;
            if (existingRetired === incomingRetired
              && !(incomingTod != null && (cpTimeOfDay.get(bib) == null || incomingTod >= cpTimeOfDay.get(bib)))) continue;
          }
          cpTimes.set(bib, time);
          if (incomingTod != null) cpTimeOfDay.set(bib, incomingTod); else cpTimeOfDay.delete(bib);
          if (seen.retireElapsed.has(bib)) retireElapsed.set(bib, seen.retireElapsed.get(bib)); else retireElapsed.delete(bib);
        }
      }
      cpVisitsByCp.set(cpNumber, visitsHere);
      cpTimesByCp.set(cpNumber, cpTimes);
      cpTimeOfDayByCp.set(cpNumber, cpTimeOfDay);
      for (const [bib, t] of retireElapsed) retireElapsedByBib.set(bib, t);
      for (const [bib, t] of cpTimeOfDay) if (cpTimes.get(bib) === CP_RETIRE) retireTimeOfDayByBib.set(bib, t);
    }
  }

  // Every Finish segment's own bibs pair only against its own times (see finishSegs' own doc
  // above), then every segment's own resulting entries — along with every Start/Pen segment's own
  // (see startSegBibs' own doc) — merge into one `expected` list via mergeExpectedEntry(): "more
  // than one device reporting the same thing, latest wins", exactly like Close/Count's own
  // mergeLatestByBeacon(), just generalised to every location instead of just beacons.
  const expected = [];
  for (const { bibs: segBibs, times: segTimes } of finishSegs) {
    // Each Finish phone's own Time phone start line, else the race's (see startTod)
    for (const entry of expectedFinisherEntries(segBibs, segTimes, startMs, startOf, startTimeOfDayOf(segTimes) || startTod)) mergeExpectedEntry(expected, entry);
  }
  for (const segBibs of startSegBibs) {
    for (const entry of expectedFinisherEntries(segBibs, [], startMs, startOf)) mergeExpectedEntry(expected, entry);
  }

  // A bib retired at a checkpoint (CP_RETIRE, see computeCpTimes' own doc) may never reach the
  // Finish location at all — exactly the safety-relevant case buildProgressRows() already
  // exists for ("a bib seen only at a CP, with no finish"). Surface it as a DNF the same way a
  // Finish-location retire already does (FinishTime shows "DNF"), rather than leaving it
  // silently absent from Progress/Safety Check's finished/outstanding counts/the Results Splits
  // tab's status — all three read state.mobileProgress for a 'DNF' action (see isRecordedDnf()
  // in results.js, getFinishedBibs() in safety.js). Finish stays authoritative when there IS a
  // genuine Finish-location record for this bib (Start/Finish/DNF) — this only fills the gap
  // for a bib with no Finish entry at all. Its own retire moment (elapsed and, preferably, its
  // real device time-of-day) comes along with it, for Safety Check's Retirees tab "when" column.
  const finishKnownBibs = new Set(expected.map(e => e.number).filter(n => n > 0));
  const cpRetiredBibs = new Set();
  for (const cpMap of cpTimesByCp.values()) {
    for (const [bib, time] of cpMap) if (time === CP_RETIRE) cpRetiredBibs.add(bib);
  }
  for (const bib of cpRetiredBibs) {
    if (finishKnownBibs.has(bib)) continue;
    const entry = { action: 'DNF', number: bib, time: retireElapsedByBib.get(bib) || '' };
    const tod = retireTimeOfDayByBib.get(bib);
    if (tod) entry.timeOfDay = tod;
    expected.push(entry);
  }

  // A beacon the Close phone has closed (closedAt present — a reopened one carries none) whose runner has no
  // Finish or DNF anywhere above never crossed the line: a DNF (ToDo.MD "if a beacon is recorded as closed
  // but has no finish scan, interpret that as a DNF"). Derived afresh on every run, so the Finish phone
  // catching up later, or the beacon being reopened, simply drops it on the next rebuild. A runner already
  // finished by hand on the Finishers list is left alone (it would only raise a needless source clash).
  const accountedFor = new Set(expected.filter(e => e.number > 0 && (e.action === 'Finish' || e.action === 'DNF')).map(e => e.number));
  for (const e of getSortedEntries()) {
    const bib = +e.bibNumber;
    const beacon = usingBeacons(e.course) ? (+e.dibberNumber || 0) : 0;
    const closedAt = beacon ? closeByBeacon.get(beacon)?.closedAt : '';
    if (!closedAt || accountedFor.has(bib)) continue;
    if (state.finishers.some(f => f.action === 'Finish' && +f.number === bib)) continue;
    const entry = { action: 'DNF', number: bib, time: elapsedSince(startMs ?? (startOf ? startOf(bib) : null), closedAt) };
    const tod = deviceTimeOfDay(closedAt);
    if (tod) entry.timeOfDay = tod;
    expected.push(entry);
  }

  return { finishRows, startRows, cpBuckets, expected, cpTimesByCp, cpTimeOfDayByCp, cpVisitsByCp, closeByBeacon, countByBeacon, cpHeard: cpHeardFrom(cpBuckets) };
}

// The actual mutation, shared by both the button handler and the silent auto-update path —
// wipes state.mobileProgress and rebuilds it wholesale from `expected` (line-by-line diffing
// against whatever Progress already held turned out to be a losing battle with every new edge
// case the phone's own history could produce — see validateAndCompute()'s own doc for why a
// full rebuild sidesteps that; a bib in `expected` with no matching Entry is stored exactly the
// same as any other — see expectedFinisherEntries()'s own doc for why that's deliberate, and
// buildProgressRows()/safety.js's entryInfo() for where it actually gets flagged), then rebuilds
// state.mobileCheckpoints wholesale too, stored raw (crossing timestamp minus start timestamp,
// no offset correction) — early/late-start and clock-offset adjustment is the domain of
// adjustedFinishTime() in results.js/formatResults(), not this page; this page's job is only to
// provide the raw information that needs. Never touches the manually-entered Finishers list.
// Returns { added } for the caller's own status message.
export async function applyComputedResults(
  expected, cpTimesByCp, selected, cpTimeOfDayByCp = new Map(), closeByBeacon = new Map(), countByBeacon = new Map(),
  cpVisitsByCp = new Map(), cpHeard = null,
) {
  // How far each checkpoint's phones have been heard (js/cp-heard.js), kept on EVERY run: a Ping changes it
  // while changing no result, and it is exactly the case the "nothing changed" exit below skips past.
  // clearProgressData() empties it, so it is set after that has run, not before.
  const keepHeard = () => { if (cpHeard) setCpHeard(cpHeard); };
  const progress = expected.map(({ action, number, time, timeOfDay }) =>
    timeOfDay ? { action, number, time, timeOfDay } : { action, number, time });

  const bibsSeen = new Set();
  for (const cpMap of cpTimesByCp.values()) for (const bib of cpMap.keys()) bibsSeen.add(bib);
  const checkpoints = [...bibsSeen].map(bib => {
    const cpTimes = {};
    const cpTimesOfDay = {};
    for (const [cpNumber, cpMap] of cpTimesByCp) if (cpMap.has(bib)) cpTimes[cpNumber] = cpMap.get(bib);
    for (const [cpNumber, todMap] of cpTimeOfDayByCp) if (todMap.has(bib)) cpTimesOfDay[cpNumber] = todMap.get(bib);
    // Only a checkpoint passed MORE THAN ONCE carries its full list (an out-and-back course); a single pass
    // is already cpTimes/cpTimesOfDay. Local to this app - never sent on to a phone (see progress-sync.js).
    const cpVisits = {};
    for (const [cpNumber, visitMap] of cpVisitsByCp) if ((visitMap.get(bib)?.length || 0) > 1) cpVisits[cpNumber] = visitMap.get(bib);
    const row = { bibNumber: bib, cpTimes };
    if (Object.keys(cpTimesOfDay).length) row.cpTimesOfDay = cpTimesOfDay;
    if (Object.keys(cpVisits).length) row.cpVisits = cpVisits;
    return row;
  });

  // state.mobileBeaconOps — the Close/Count-mode equivalent of mobileCheckpoints above, one row
  // per distinct beacon seen by either map, each field only present when that map actually has an
  // entry for it (a beacon can be closed without ever being counted, or vice versa, by a different
  // selection of devices on a different run).
  const beaconOps = [...new Set([...closeByBeacon.keys(), ...countByBeacon.keys()])].sort((a, b) => a - b).map(beaconNumber => {
    const close = closeByBeacon.get(beaconNumber);
    const count = countByBeacon.get(beaconNumber);
    return {
      beaconNumber,
      // Gated on close.closedAt/count.countedAt themselves, not just `close`/`count` being present
      // — a beacon reopened since its last close, or ejected since its last count (both maps' own
      // entries then carry no closedAt/countedAt — see computeCloseByBeacon's/
      // computeCountByBeacon's own docs), must come out with neither field here, which is what
      // lets buildProgressRows()' own overlay below naturally show it as outstanding/not-counted
      // again rather than still-closed/still-counted.
      ...(close?.closedAt ? { closedAt: close.closedAt, batteryPercent: close.batteryPercent } : {}),
      ...(close?.closeCount != null ? { closeCount: close.closeCount } : {}),
      ...(count?.countedAt ? { countedAt: count.countedAt } : {}),
    };
  });

  // Mark every selected file as "seen as of now" — this run covered whatever these files held at
  // this moment. See mobile-files-shared.js's own tracking block for why a lineNumber is enough.
  for (const r of selected) setLastSyncedLineNumber(r);

  // Nothing to write when the rebuild comes out identical — the usual case for an auto-update
  // triggered by a line that changes no result (every phone's Ping heartbeat is one). Writing
  // anyway (a clear, then the same arrays back) marked the dataset changed and re-uploaded it,
  // bumping its version every few seconds with no real change (confirmed in the field).
  if (JSON.stringify(progress) === JSON.stringify(state.mobileProgress) &&
      JSON.stringify(checkpoints) === JSON.stringify(state.mobileCheckpoints) &&
      JSON.stringify(beaconOps) === JSON.stringify(state.mobileBeaconOps)) {
    keepHeard();
    return { added: expected.length };
  }

  await clearProgressData();
  keepHeard();
  state.mobileProgress = progress;
  await saveMobileProgress();
  state.mobileCheckpoints = checkpoints;
  await saveMobileCheckpoints();
  state.mobileBeaconOps = beaconOps;
  await saveMobileBeaconOps();

  // Beacons catalogue housekeeping (ToDo.MD: "Beacons tab still has read beacons report, now
  // redundant as update progress should do it from entries in the selected device files") — this
  // run's own closeByBeacon is the same, more current source a separate beacons.json report used
  // to be read for, so there's no longer a separate action needed to apply it: battery level,
  // last-used date and accumulated hours on state.beacons, plus this race's own
  // state.beaconReports summary (the Beacons tab's own data source), are both kept current
  // directly off this selection. raceLabel is the same single value validateAndCompute() already
  // enforced across every selected file (an adopted phone's own target race, when it's one) —
  // `selected` is never empty here (every caller already checked before validateAndCompute ran).
  if (closeByBeacon.size) {
    const raceLabel = selected[0].adoptedInto ?? selected[0].raceLabel;
    const plan = computeBeaconCatalogueUpdates(closeByBeacon, raceLabel);
    await applyBeaconCatalogueUpdates(plan, raceLabel);
  }

  // ToDo.MD: "beacons page should have status and as at columns ... those states can cross race
  // boundaries" — kept current from the same closeByBeacon/countByBeacon this run already
  // extracted, independent of the closeByBeacon.size gate above (a beacon can be freshly issued
  // or counted with no Close data at all yet).
  if (closeByBeacon.size || countByBeacon.size || issuedBeaconNumbers().size) {
    await applyBeaconStatusUpdates(computeBeaconStatusUpdates(closeByBeacon, countByBeacon));
  }

  // Home/Safety Check/Results & Prize List all read state.mobileProgress/state.mobileCheckpoints
  // live (see this function's own doc above) — correct the moment this function returns, but
  // only actually reflected on screen the next time each page happens to render. That's fine
  // when *this* run was itself triggered by opening one of those pages (they re-render right
  // after anyway), but this can just as easily run in the background — the new server poll, a
  // Bluetooth auto-pull, autoUpdateProgress() from a Results-page visit that's since been left
  // open — while the operator is looking at any of those pages already, in which case nothing
  // would otherwise tell the page it's now stale. app.js listens for this and re-renders them
  // (and whatever view is actually showing right now) — a plain DOM CustomEvent rather than a
  // direct call so this pure, DOM-free module doesn't need to import any of the view layer to
  // reach them; same decoupling storage.js's own 'racemaster-dirty-change'/'racemaster-conflict'
  // events already use for the equivalent problem.
  window.dispatchEvent(new CustomEvent('racemaster-progress-updated'));

  return { added: expected.length };
}

// ---- Progress tab (raw BibNumber/Name/Category/Course/Start/FinishTime/CP*n* view) ----
//
// Deliberately pre-adjustment and position-agnostic — this tab's job is to provide the raw
// information Results & Prize List's own adjustedFinishTime()-based pipeline needs (see
// js/results.js's formatResults()/getSplitsRows()), plus safety feedback on where runners are
// on the course, not to mirror final results. That's why this reads state.mobileProgress/
// state.mobileCheckpoints directly rather than safety.js's getFinishedRows()/getDnfRows() (both
// of which call formatResults() and return already-adjusted times + computed race positions) —
// sorted by bib number, since this tab has no position to sort by at all.

// Exported for js/views/mobile-files-progress.js's own renderMobileProgressTable() to build its
// table-columns config from — cpNumbers comes from js/mobile-checkpoints.js's
// getMobileCheckpointNumbers(), read there rather than here since it's a DOM-render-time concern
// (which CP columns are currently worth showing), not part of computing the rows themselves.
export function buildProgressColumns(baseColumns, cpNumbers, cpLabels = {}) {
  const idx = baseColumns.findIndex(c => c.id === 'cp');
  const proforma = baseColumns[idx];
  // cpNumbers are plain CP numbers, or - with a course defined - course position keys ('2#1') labelled by
  // cpLabels ('CP2(1)'), see course-bib.js's cpColumns().
  const cpCols = cpNumbers.map(n => ({ id: `cp_${n}`, label: cpLabel(n, cpLabels), title: `${proforma.title} ${cpLabel(n, cpLabels).replace(/^CP/, '')}` }));
  return [...baseColumns.slice(0, idx), ...cpCols, ...baseColumns.slice(idx + 1)];
}

// Rows = every entry (bib, name, course, category — the former Bib Allocations tab's own role,
// now folded in here so that standalone tab/file is no longer needed: a bib with no mobile
// activity at all still gets a row, blank Start/Finish/CP, kept live simply by virtue of this
// being read fresh on every render/push — no separate generation or sync step of its own) UNION
// every bib with a Start/Finish/DNF record in state.mobileProgress (mobile-recorded only — the
// manually-entered Finishers list is never read here, see js/mobile-progress.js) UNION every bib
// with at least one checkpoint sighting, even if never finished — that extra union is deliberate:
// a bib seen only at a CP, with no finish, is exactly the safety-relevant case (still out on the
// course, last seen at CP*n*). FinishTime here is the raw, unadjusted stopwatch/paired-split
// value — the adjusted race time lives on the Results & Prize List page, not here. `cpTimes`
// carries straight through from state.mobileCheckpoints (elapsed | CP_RETIRE, or '' when a Finish
// file hasn't anchored an elapsed value yet — see computeCpTimes' own doc) purely so a caller can
// still tell CP_RETIRE apart from an ordinary sighting; `cpTimesOfDay` is what the Progress tab's
// own CP columns actually display (js/views/mobile-files-progress.js's own renderer) — the raw
// device time-of-day, unadjusted, unlike the Splits tab's own elapsed-since-start figures.
//
// `massStartTimeOfDay` / `scheduledStartTimeOfDay` are display metadata like `closedState` (kept off the
// progress.json sent to phones, progress-sync.js): see resolveStart(). The SI results are deliberately not
// read here at all: they only arrive after the event, so this live view is phone data only.
//
// `invalid` (from entryInfo()'s own doc in safety.js) marks a bib with mobile activity but no
// matching Entry — validateAndCompute() deliberately no longer rejects such a bib, so it needs
// somewhere to actually surface: this tab shows it, flagged, rather than silently dropping it (the
// old behavior) or letting it look like an ordinary row, so the race director can catch a
// mistyped/unregistered bib. It's excluded from Results & Prize List and its Splits tab on its
// own, without needing to be filtered out here too — see js/mobile-progress.js's
// getSortedMobileProgress() (course-filtered via the same getEntry() lookup) and js/results.js's
// getSplitsRows() (an explicit `if (!entry) continue`).
//
// `conflict` (js/safety.js's own getConflictedBibs()) marks a bib SI Results, the stopwatch/
// manual Finishers list, and Mobile Files disagree about — either a different Finish time, or one
// source saying Finish while another says DNF/retired — the same clash Results & Prize List and
// Safety Check both already resolve and warn about (resolveFinishSources() in results.js: SI
// wins, then stopwatch, then mobile). This tab shows whichever value actually won (same as those
// two pages), flagged, so the race director doesn't mistake it for settled, undisputed data.
// `fobNumber`/`fobReturned` are Progress-tab display metadata, same footing as `invalid`/
// `conflict` just above — buildPayloadForCourse() (progress-sync.js) strips both before sending.
// fobNumber is simply this entry's own entry.dibberNumber — the one field both an SI dibber and a
// beacon number are allocated into (which pool it's actually drawn from is dictated by the
// course's own timing method, see createEntry()'s own doc in schema.js) — "Fob" being the
// universal on-screen label for either (see js/views/entries.js's own entry-form field).
// fobReturned is only ever meaningful for a beacon (a dibber has no equivalent housekeeping
// report to check against): '' until Update Progress has actually extracted Close-mode data for
// this entry's own course at least once (state.beaconReports, keyed by raceLabel — see
// js/mobile-beacons.js), then 'returned' or 'missing' once computeBeaconCatalogueUpdates() has
// sorted every issued beacon into exactly one of those two lists.
//
// `beaconCountedManual`/`closedState` are display/printing metadata from the operator's own manual
// corrections (js/progress-adjust.js), stripped by buildPayloadForCourse() like `invalid`/`conflict`;
// a manual count does ride on `beaconCountedAt` itself, which is a genuine wire field.
//
// `beaconClosedAt`/`beaconBatteryPercent`/`beaconCountedAt` are a second, independent beacon-
// housekeeping source — racemaster-mobile's own Close/Count recording modes (see the Close/Count
// section above validateAndCompute()) rather than the older beacons.json report fobReturned reads.
// Stamped from state.mobileBeaconOps (this function's own trailing loop below) by beacon number,
// not bib — matching `row.beaconNumber`, the same Beacons-timed-only field fobReturnedStatus()
// above keys its own report lookup against, so a dibber-timed entry (beaconNumber always 0) never
// picks up a stray match. Unlike fobReturned/fobNumber, these three are NOT stripped by
// buildPayloadForCourse() (progress-sync.js) — they're meant to actually reach the phone's own
// progress.json, not just this tab's own display.
function fobReturnedStatus(e) {
  if (!usingBeacons(e.course)) return '';
  const beaconNumber = +e.dibberNumber || 0;
  if (!beaconNumber) return '';
  const raceLabel = deriveRaceLabel(state.event, e.course);
  const report = raceLabel ? state.beaconReports.find(r => r.raceLabel === raceLabel) : null;
  if (!report) return '';
  if (report.missing.includes(beaconNumber)) return 'missing';
  if (report.returned.includes(beaconNumber)) return 'returned';
  return '';
}

// What the Progress tab's Closed column shows for a row: { time, battery, manual } for a closed bib, or null
// when it is not closed. `closedState` (set by buildProgressRows) is the answer that counts the operator's
// own Close and Unclose as well as the Close phone's, so a bib closed by hand shows here, and one whose
// close was taken back shows nothing even though the Close phone still has it. A row without it (a stored
// progress snapshot) falls back to the Close phone's own close time. The battery is the Close phone's
// reading and only goes with a close that phone made.
export function closedCellInfo(r) {
  const cs = r.closedState;
  const at = cs ? (cs.closed ? cs.at : '') : (r.beaconClosedAt || '');
  if (!at) return null;
  const manual = cs?.source === 'manual';
  return { time: at.split(' ')[1] || '', battery: manual ? null : (r.beaconBatteryPercent ?? null), manual };
}

export function buildProgressRows() {
  const rowsByBib = new Map();
  // Computed once per call, not per row — getConflictedBibs() itself re-resolves both courses'
  // worth of sources, so it's worth sharing across every ensure() call here rather than redoing
  // that per bib.
  const conflictedBibs = getConflictedBibs();
  const ensure = bib => {
    if (!rowsByBib.has(bib)) {
      const info = entryInfo(bib);
      rowsByBib.set(bib, {
        bibNumber: bib, name: info.name, category: info.category, course: info.course,
        startTime: '', finishTime: '', startTimeOfDay: '', massStartTimeOfDay: '', scheduledStartTimeOfDay: '', finishTimeOfDay: '',
        cpTimes: {}, cpTimesOfDay: {}, beaconNumber: 0, fobNumber: 0, fobReturned: '',
        beaconClosedAt: '', beaconBatteryPercent: null, beaconCountedAt: '', beaconCountNotSeen: false,
        beaconCountedManual: false, closedState: null,
        invalid: info.invalid, conflict: conflictedBibs.has(bib),
      });
    }
    return rowsByBib.get(bib);
  };
  for (const e of getSortedEntries()) {
    const bib = +e.bibNumber;
    if (bib <= 0) continue;
    const row = ensure(bib);
    // beaconNumber (the progress.json wire field, unlike fobNumber below) is 0 unless this
    // entry's own course is actually Beacons-timed — racemaster-mobile's own ProgressEntry data
    // class expects a real beacon number here, not an SI dibber's.
    row.beaconNumber = usingBeacons(e.course) ? (+e.dibberNumber || 0) : 0;
    row.fobNumber = +e.dibberNumber || 0;
    row.fobReturned = fobReturnedStatus(e);
  }
  // startTime/finishTime (elapsed) are kept for other consumers (finishers.js/results.js/
  // safety.js all read a mobileProgress 'Finish' entry's own `.time` as a genuine elapsed finish
  // time for results computation) — startTimeOfDay/finishTimeOfDay (mirroring cpTimesOfDay below)
  // are what this tab's own renderer actually displays; see that function's own doc.
  for (const f of state.mobileProgress) {
    const bib = +f.number;
    if (bib <= 0) continue;
    if (f.action === 'Start') {
      ensure(bib).startTime = f.time || '';
      ensure(bib).startTimeOfDay = f.timeOfDay || '';
    } else if (f.action === 'Finish') {
      ensure(bib).finishTime = f.time || '';
      ensure(bib).finishTimeOfDay = f.timeOfDay || '';
    } else if (f.action === 'DNF') {
      ensure(bib).finishTime = 'DNF';
      // Stored even though the renderer shows the literal 'DNF' text, not a time, for this row
      // (same as cpTimesOfDay staying populated under a CP_RETIRE sentinel — see that field's own
      // doc) — keeps the two fields' own presence consistent regardless of what a given render
      // actually chooses to show.
      ensure(bib).finishTimeOfDay = f.timeOfDay || '';
    }
  }
  for (const r of state.mobileCheckpoints) {
    const row = ensure(+r.bibNumber);
    row.cpTimes = getMobileCheckpointTimes(r);
    row.cpTimesOfDay = getMobileCheckpointTimesOfDay(r);
  }
  // Close/Count beacon-housekeeping overlay — matched by beacon number (row.beaconNumber, set
  // above from entry.dibberNumber, only for a Beacons-timed course), not bib, since the device's
  // own Close/CountSeen row may carry no bib pairing at all yet (see this function's own doc).
  if (state.mobileBeaconOps.length) {
    const opsByBeacon = new Map(state.mobileBeaconOps.map(o => [+o.beaconNumber, o]));
    // Whether Count mode was actually used at all this run — gates beaconCountNotSeen below so a
    // race that never ran a Count-mode device doesn't flag every single beacon-timed entry as
    // "not seen" for a check that was simply never attempted.
    const anyCounted = state.mobileBeaconOps.some(o => o.countedAt);
    for (const row of rowsByBib.values()) {
      if (!row.beaconNumber) continue;
      const op = opsByBeacon.get(row.beaconNumber);
      if (op?.closedAt) { row.beaconClosedAt = op.closedAt; row.beaconBatteryPercent = op.batteryPercent ?? null; }
      if (op?.countedAt) row.beaconCountedAt = op.countedAt;
      // ToDo.MD: "when there is no count record for a [row] the counted column should highlight
      // 'not seen'" — this beacon's own op (if any at all) carries no countedAt, yet Count mode
      // genuinely ran this race (anyCounted), so it really was missed, not just "never checked".
      else if (anyCounted) row.beaconCountNotSeen = true;
    }
  }
  // The operator's own corrections (state.progressAdjust — see js/progress-adjust.js), applied last and
  // never lost to an Update Progress rebuild. A beacon counted by hand stands in for a Count-mode sighting
  // when there isn't one (so it also stops reading "not seen"); closedState says whether the bib counts as
  // closed (the Close phone saw its beacon, or the operator closed it) — what the splits slip prints on.
  for (const row of rowsByBib.values()) {
    if (row.beaconNumber && !row.beaconCountedAt) {
      const at = manualCountedAt(row.bibNumber);
      if (at) { row.beaconCountedAt = at; row.beaconCountedManual = true; row.beaconCountNotSeen = false; }
    }
    row.closedState = closedState(row.bibNumber, row.beaconClosedAt);
    // Where this runner's course started when they have no start of their own: a mass start a phone recorded,
    // else the Event Settings start. See resolveStart().
    const entry = getEntry(row.bibNumber);
    if (entry) {
      row.massStartTimeOfDay = massStartTimeOfDayFor(entry);
      const scheduled = getEventStartTime(entry.course);
      row.scheduledStartTimeOfDay = isValidRaceTime(scheduled) ? scheduled : '';
    }
  }
  return [...rowsByBib.values()].sort((a, b) => a.bibNumber - b.bibNumber);
}

// The time of day of the explicit mass start that applies to `entry`: the latest recorded gender marker for a
// senior (Male/Female), else the latest marker for their course (Seniors/Juniors). '' when none was recorded.
function massStartTimeOfDayFor(entry) {
  const latest = action => {
    for (let i = state.mobileProgress.length - 1; i >= 0; i--) {
      const f = state.mobileProgress[i];
      if (f.action === action && +f.number <= 0 && f.timeOfDay) return f.timeOfDay;
    }
    return '';
  };
  const isJunior = ciEq(entry.course, COURSE.JUNIORS);
  return (isJunior ? '' : latest(genderActionFor(entry))) || latest(isJunior ? 'Juniors' : 'Seniors');
}

// A runner's start for display, and where it came from: their own recorded start ('bib'), an explicit mass
// start a phone recorded for their course ('mass'), or the Event Settings start ('scheduled'), in that order.
// { tod: '', kind: '' } when none is known. [row] is a buildProgressRows() row.
export function resolveStart(row) {
  if (row?.startTimeOfDay) return { tod: row.startTimeOfDay, kind: 'bib' };
  if (row?.massStartTimeOfDay) return { tod: row.massStartTimeOfDay, kind: 'mass' };
  if (row?.scheduledStartTimeOfDay) return { tod: row.scheduledStartTimeOfDay, kind: 'scheduled' };
  return { tod: '', kind: '' };
}
