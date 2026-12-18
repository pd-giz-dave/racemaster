'use strict';

// The wake-up loop behind a Close phone's instant splits slip. A phone connected over WiFi is normally heard
// by polling (phone-wifi-connect.js), so a bib closed on it waits up to a poll interval, then several
// requests, then the server round trips, before its slip prints. This keeps ONE request held open at the
// phone (apiLocalWait, the phone's /wait route) so that the moment a line is written the phone answers with
// it, and hands the records on to be stored and printed from locally (fastIngest in phone-wifi-connect.js).
// The poll stays as the backstop (a dropped request, an older phone, a reset race), so nothing relies on
// this alone.
//
// Kept apart from phone-wifi-connect.js (which needs the browser's DOM) so it can be tested on its own:
// everything it touches - the phone call, the cursor, the clock, the sleep, the ingest - is passed in.

// A phone that answers at once with nothing (no race of its own yet, an unknown race label) must not turn
// this into a busy loop: a round shorter than this with nothing in it is followed by a pause.
export const MIN_ROUND_MS = 1000;
export const RETRY_MIN_MS = 1000;
export const RETRY_MAX_MS = 15_000;

/**
 * Runs until [isActive]() is false or the phone turns out not to support waiting. Resolves 'unsupported' in
 * the second case (the caller carries on polling that phone) and 'stopped' in the first.
 *
 *   isActive()                    false once the link is gone
 *   getRaceLabel()                the phone's own race now (re-read every round: a phone can change race), or null
 *   getSince(raceLabel)           the delta-sync cursor: the highest line already held
 *   wait(raceLabel, since)        -> { records, more }, throws (error.unsupported for an older phone)
 *   ingest(raceLabel, result)     store and print what arrived; a throw is logged and the loop carries on
 *   sleep(ms), now(), log(msg)    clock and trace, replaceable for tests
 */
export async function runWatch({
  isActive, getRaceLabel, getSince, wait, ingest,
  sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now, log = () => {},
}) {
  let retryMs = RETRY_MIN_MS;
  while (isActive()) {
    const raceLabel = getRaceLabel();
    if (!raceLabel) { await sleep(MIN_ROUND_MS); continue; } // a pure Mule, or no race chosen yet
    const started = now();
    let result;
    try {
      result = await wait(raceLabel, getSince(raceLabel));
    } catch (e) {
      if (e && e.unsupported) { log(`watch: ${e.message}`); return 'unsupported'; }
      if (!isActive()) break;
      log(`watch: wait failed (${e && e.message ? e.message : e}) - retrying in ${retryMs / 1000}s`);
      await sleep(retryMs);
      retryMs = Math.min(RETRY_MAX_MS, retryMs * 2);
      continue;
    }
    retryMs = RETRY_MIN_MS;
    if (!isActive()) break;
    if (result.records.length) {
      const before = getSince(raceLabel);
      try { await ingest(raceLabel, result); } catch (e) { log(`watch: ingest failed (${e && e.message ? e.message : e})`); }
      // Nothing moved the cursor on (signed out, say): the phone would answer the same lines again at once.
      if (getSince(raceLabel) <= before) await sleep(MIN_ROUND_MS);
    } else if (now() - started < MIN_ROUND_MS) {
      await sleep(MIN_ROUND_MS - (now() - started));
    }
  }
  return 'stopped';
}

/**
 * What a wake-up does with the lines the phone answered with, **local first** so a bib closed on a Close
 * phone prints without waiting on the server (which may be slow, hung or simply not there out on the course):
 *
 *   1. keep only lines past the cursor (the poll may already have brought some in)
 *   2. save them locally (the pending store the Mobile Files tables already merge in) and move the cursor on
 *   3. refresh the page's tables and progress from local data, which is what prints the slip
 *   4. only then push them to the server, in the background, nothing waiting on the answer
 *
 * A batch of nothing but Ping heartbeats is stored and pushed (so "Last seen" stays right) but does not
 * re-run the progress, since nothing a runner could see has changed. Resolves how many lines were new.
 *
 *   saveLocal(lines)   store them for the Mobile Files tables       setSince(line)  move the cursor on
 *   refreshLocal()     repaint and update progress from local data   pushLater(lines) start the server push
 */
export async function ingestWake({ records, since, saveLocal, setSince, refreshLocal, pushLater }) {
  const fresh = records.filter(r => r.lineNumber > since);
  if (!fresh.length) return 0;
  saveLocal(fresh);
  setSince(Math.max(...fresh.map(r => r.lineNumber)));
  try {
    if (fresh.some(r => r.action !== 'Ping')) await refreshLocal();
  } finally {
    pushLater(fresh); // runs whether or not the repaint worked: the data still has to reach the server
  }
  return fresh.length;
}
