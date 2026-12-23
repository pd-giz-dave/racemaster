'use strict';

import { state } from './state.js';
import { getSession, apiPushProgressPages, apiGetProgressPages } from './storage.js';
import { emitProgress, pageSince, applyPages, vectorOf, encodeVector } from './progress-log.js';
import { getProgressHolder, saveProgressHolder } from './progress-store.js';
import { buildProgressRows } from './mobile-files-progress.js';
import { deriveRaceLabel } from './mobile-files-shared.js';
import { coursesInUse } from './categories.js';
import { getTimingMethod } from './time-utils.js';

// Keeps this browser's progress LOG for each race label up to date and pushes it to the server.
// The rows come from buildProgressRows() (every entry, per course - see buildPayloadForCourse below).
// What is pushed is not the rows but this browser's own append-only log of changes to them: after
// each debounced 'racemaster-dirty-change' (see startProgressSync) the rows are compared with what
// this author last said (js/progress-log.js emitProgress) and only the differences are appended -
// a new checkpoint time is one small record. The log lives in the browser (js/progress-store.js),
// so everything here works with the server off-line; the server only stores what arrives and the
// phones are fed from the same log over Bluetooth/WiFi (docs/progress-log.md).
//
// Pushing is chunked and resumable: ask the server where its copy of our log ends (an empty push
// is a status check), send the next PUSH_CHUNK_RECORDS records after that, and repeat, so a link
// that drops part-way costs one chunk, and the next change picks up from what actually landed.

// Records per push request: ~150 B each on the wire (measured), so ~15 KB - small enough to
// survive a weak link, and well under the server's per-request cap (PROGRESS_PUSH_MAX_RECORDS).
const PUSH_CHUNK_RECORDS = 100;
// Upper bound on chunks in one sync run, so a misbehaving server can never loop this forever.
const MAX_SYNC_ROUNDS = 200;

// Race-wide push of the Mobile Files page's own Progress tab contents (now including every
// entry, not just mobile-recorded ones — see buildProgressRows()'s own doc) to
// POST /api/mobile/:owner/:raceLabel/progress. This is what a phone in Bibs or Checkpoint mode
// reads to know which bib is on which course — formerly a separate bib-allocations.json push
// (js/bib-allocations.js, since removed), folded in here once buildProgressRows() started
// carrying every entry regardless of mobile activity, making a separate file/push redundant.
// deriveRaceLabel is imported (not hand-copied) from mobile-files-shared.js — js/phone-wifi-connect.js's
// own progress-delivery leg needs the exact same derivation to know whether a connected phone's race
// matches this dataset's, so it lives in the one shared leaf module both files can import from with no
// risk of drifting apart.
//
// Progress itself has no course of its own — one web-app event/dataset covers Seniors AND
// Juniors at once — but a phone's own race folder does, from the moment a course is chosen at
// Start time (racemaster-mobile's own RaceLabels.kt). Pushing one combined progress.json to a
// single course-less label therefore never actually lands where a phone with a course already
// chosen looks for it — it's a genuinely different race folder as far as the server's concerned.
// Pushed here instead as one course-filtered payload per course, each to that course's own
// raceLabel (deriveRaceLabel(event, course)) — a real fix, not a guess at which single folder to
// use, and it also means a phone only ever receives entries for its own course.
//
// `inUse` (coursesInUse() in categories.js — Event Settings alone, never state.entries) is passed
// in rather than recomputed per course: when it's just [Seniors] (no junior age limit configured
// at all), EVERY row is swept into that one payload regardless of its own `course` field —
// "all entrants will be running the same course" — rather than filtering by `r.course === course`
// as usual. That filter alone isn't enough here: an entry's own `course` is only ever recomputed
// when its category changes (see entries.js), so a bib assigned 'Juniors' while a junior limit
// used to be configured stays tagged that way even after the race director removes it — without
// this sweep such a bib would silently vanish from every progress.json rather than landing in the
// one course that's actually left.
function buildPayloadForCourse(course, inUse) {
  return {
    raceName: state.event.name,
    raceDate: state.event.date,
    // ToDo.MD: "add a line to the progress.json that indicates the timing method of the race" —
    // this course's own Event Settings timing method ('Stopwatch'/'Dibbers'/'Beacons' — see
    // getTimingMethod()'s own doc), not a hardcoded guess, so a phone reading this can tell
    // whether to expect Bibs/CP mode (Stopwatch/Beacons) or treat a dibber read as already-elapsed
    // time (Dibbers), the same distinction adjustedFinishTime() already makes client-side.
    timingMethod: getTimingMethod(course),
    // `invalid`/`conflict`/`fobNumber`/`fobReturned`/`beaconCountNotSeen` (buildProgressRows()'s
    // own doc in mobile-files-progress.js) are Progress-tab display metadata, dropped here rather
    // than sent on: a phone's own bib-allocation logic has no use for any of them, and none is
    // part of the wire format racemaster-mobile already expects (which still gets `beaconNumber`
    // itself, unaffected by this). `beaconClosedAt`/`beaconBatteryPercent`/`beaconCountedAt` are
    // NOT dropped here, unlike those five — they're genuine wire fields racemaster-mobile's own
    // Close/Count recording modes expect back (see buildProgressRows()'s own doc), not display-
    // only metadata.
    entries: buildProgressRows()
      .filter(r => inUse.length === 1 || r.course === course)
      .map(({ invalid, conflict, fobNumber, fobReturned, beaconCountNotSeen, beaconCountedManual, closedState, massStartTimeOfDay, scheduledStartTimeOfDay, ...entry }) => entry),
  };
}

// A brand-new local log (nothing stored in this browser) first pulls what the server holds, if
// reachable: after a browser wipe or on a second machine that gives it the earlier author's
// records, so it neither re-states everything nor leaves a deleted runner behind. Best effort.
async function hydrateFromServer(token, raceLabel, holder) {
  try {
    for (let round = 0; round < MAX_SYNC_ROUNDS; round++) {
      const reply = await apiGetProgressPages(token, raceLabel, encodeVector(vectorOf(holder.state)));
      if (!reply || !reply.pages.length) return;
      const before = JSON.stringify(vectorOf(holder.state));
      applyPages(holder.state, reply.pages);
      if (!reply.more || JSON.stringify(vectorOf(holder.state)) === before) return;
    }
  } catch { /* server unreachable - start from what this browser has */ }
}

// Sends whatever the server lacks of the logs held here, in chunks, resuming from the server's own
// report of where each log ends. Stops quietly when the server is unreachable: nothing is lost
// (the log is kept here) and the next change retries from wherever it got to.
async function syncToServer(token, owner, raceLabel, holder) {
  try {
    let vector = (await apiPushProgressPages(token, owner, raceLabel, [])).vector || {};
    for (let round = 0; round < MAX_SYNC_ROUNDS; round++) {
      const { pages, more } = pageSince(holder.state, vector, PUSH_CHUNK_RECORDS);
      if (!pages.length) { holder.syncedVector = JSON.stringify(vectorOf(holder.state)); return; }
      const reply = await apiPushProgressPages(token, owner, raceLabel, pages);
      const next = reply.vector || {};
      // A rejected chunk (the server lacked what came before it) is re-sent from the vector it
      // reports; if that vector did not move there is nothing more to gain this run.
      if (reply.rejected && JSON.stringify(next) === JSON.stringify(vector)) return;
      vector = next;
      if (!more && !reply.rejected) { holder.syncedVector = JSON.stringify(vectorOf(holder.state)); return; }
    }
  } catch { /* server unreachable - the next dirty-change retries, same as storage.js's syncToServer() */ }
}

// [force] creates the log even when there are no rows yet (Event Settings' Clear Previous Event:
// the race should read as "active, 0 bibs issued" straight away); otherwise an idle dataset with
// nothing to say never creates one. [only], when given, limits the run to those race labels.
async function pushProgress({ force = false, only = null } = {}) {
  const session = getSession();
  if (!session) return; // standalone/logged-out — nothing to push to
  // The current dataset's own owner, not getUsername() — an admin (or anyone else with write
  // access to someone else's dataset) must land this under *that dataset's* mobile/ folder, or
  // phones syncing this race (which look for progress under the race's actual owner) would
  // never find it.
  const [owner] = session.dataset.split('/');
  const inUse = coursesInUse();
  for (const course of inUse) {
    const raceLabel = deriveRaceLabel(state.event, course);
    if (!raceLabel) continue; // no event name/date yet
    if (only && !only.includes(raceLabel)) continue;
    const fresh = buildPayloadForCourse(course, inUse);
    let holder = getProgressHolder(owner, raceLabel);
    // Nothing held and nothing to say: not even an empty log is created from a background push.
    // A course that HAD entries and now has none still has its log, so its removals do go out.
    if (!holder && !fresh.entries.length && !force) continue;
    if (!holder) {
      holder = getProgressHolder(owner, raceLabel, { create: true });
      await hydrateFromServer(session.token, raceLabel, holder);
    }
    const appended = emitProgress(holder.state, holder.author, {
      header: { raceName: fresh.raceName, raceDate: fresh.raceDate, course, timingMethod: fresh.timingMethod },
      rows: fresh.entries,
      now: Date.now(),
    });
    saveProgressHolder(owner, raceLabel);
    // Even with nothing new appended this run, anything an earlier failed run left unsent goes now.
    if (appended.length || force || pendingFor(holder)) await syncToServer(session.token, owner, raceLabel, holder);
  }
}

// Whether this browser holds anything beyond what the last COMPLETED sync run left on the server.
// Unknown after a reload, so the first run of a page load always asks the server (a cheap status
// check); a failed run leaves the marker stale, so the next change retries.
function pendingFor(holder) {
  return holder.syncedVector !== JSON.stringify(vectorOf(holder.state));
}

let _timer = null;
function schedulePush() {
  clearTimeout(_timer);
  _timer = setTimeout(pushProgress, 2000);
}

// Pushes right now instead of waiting out the usual 2s debounce, cancelling any already-pending
// one — for an explicit, one-off action (Clear Progress) where leaving the persisted
// progress.json stale until the debounce happens to fire (or relying on it surviving a tab
// close/navigation in the meantime) isn't good enough: the operator just told the app "this data
// is gone," and the server-side copy other phones/admins read should reflect that immediately,
// not eventually. Same best-effort contract as the debounced path otherwise — a server outage
// here is silently swallowed by pushProgress() itself and simply retried on the next dirty-change
// (or the next explicit call), never surfaced as an error to the caller.
export async function pushProgressNow(options) {
  clearTimeout(_timer);
  await pushProgress(options);
}

// connectAndLoad() (app.js) can run more than once per page load — switching datasets re-runs
// it — so the previous listener must be torn down first, or repeated switches pile up duplicate
// listeners each firing their own push per edit.
let _unlisten = null;

// Call once at startup (see app.js). Reuses storage.js's existing 'racemaster-dirty-change'
// CustomEvent (dispatched on every local table write) — including saveEntries() (so a bib/name/
// course/category edit re-pushes, the former Bib Allocations tab's own "kept up to date" promise)
// and saveMobileProgress()/saveMobileCheckpoints() (Update Progress, Clear Progress) — so this
// fires on any edit that touches the Progress tab's own data, with no new event-wiring needed.
export function startProgressSync() {
  if (_unlisten) _unlisten();
  clearTimeout(_timer);
  window.addEventListener('racemaster-dirty-change', schedulePush);
  _unlisten = () => window.removeEventListener('racemaster-dirty-change', schedulePush);
  schedulePush(); // cover the just-loaded dataset too, not only future edits
}
