'use strict';

// The paging loop behind a WiFi pull of one device's history, plus the pure decisions around its
// delta-sync cursor (when a phone's race has been reset, when a relayed race is stale, forgetting
// cursors). Kept apart from phone-wifi-connect.js (which needs the browser's DOM) so it can be
// tested on its own: everything it touches — the phone call, the push to the server, the stored
// cursor, the log — is passed in.

// Pages pulled for one leg in one poll before leaving the rest to the next poll, so a phone that
// kept saying "more" could never hold the poll (and its pullInProgress flag) for ever.
export const MAX_PAGES_PER_LEG = 100;

// Pulls one leg until the phone says nothing more is waiting, a page makes no forward progress, or
// the page limit is reached. The phone sends a bounded page, lowest line first, with `more` set when
// records past it exist (LocalHttpServer in the Android app) — so a backlog arrives as several small
// transfers, each pushed to the server and acked before the next is asked for, instead of one big one
// that a weak link could drop every time. The cursor in [store] under [sinceKey] is saved after every
// page, to the highest line actually received (never the phone's last line), so a failure part-way
// keeps the pages already done and the next poll carries on after them.
//
//   fetchPage(since)  -> { records, more }      one page from the phone
//   syncPage(records) -> { count, pending, reset }  push it to the server (pending: saved locally instead;
//                                                  reset: the server says its copy of this device was superseded
//                                                  by a different race, so forget the cursor and start over)
//
// A failure on the FIRST page is thrown, for the caller to handle as it always did; a failure on a
// later page stops this leg quietly, since what came before is already stored. Returns the records
// pushed, the records saved locally, and whether any was real data rather than a Ping heartbeat (a
// Ping is still pushed, so "Last Seen" stays current, but isn't new race data).
export async function pullLegPages({ sinceKey, fetchPage, syncPage, store, warn, label, maxPages = MAX_PAGES_PER_LEG }) {
  let pushed = 0, pending = 0, real = false;
  for (let page = 0; page < maxPages; page++) {
    const since = Number(store.getItem(sinceKey) || '0');
    let result;
    try {
      result = await fetchPage(since);
    } catch (e) {
      if (page === 0) throw e;
      warn(`[wifi] ${label}: page ${page + 1} failed (${e && e.message ? e.message : e}) — will carry on next poll`);
      break;
    }
    const { records, more } = result;
    if (!records.length) break;
    const maxLine = Math.max(...records.map(r => r.lineNumber));
    const leg = await syncPage(records);
    // Forward only: the Close phone's wake-up path (phone-wifi-watch.js) moves this same cursor on, and a
    // slower poll finishing after it must not wind it back.
    if (leg.reset) store.removeItem(sinceKey); else store.setItem(sinceKey, String(Math.max(Number(store.getItem(sinceKey) || '0'), maxLine)));
    if (leg.pending) pending += leg.count; else pushed += leg.count;
    if (records.some(r => r.action !== 'Ping')) real = true;
    if (!more || leg.reset) break;
    if (maxLine <= since) {
      warn(`[wifi] ${label}: phone says more but sent nothing new past line ${since} — stopping this poll`);
      break;
    }
  }
  return { pushed, pending, real };
}

// A phone whose highest line is BELOW our cursor has had its race reset out from under us (wiped,
// reinstalled, or the same label reused by a new race): the cursor would skip everything it now holds,
// so the leg starts again from 0. Phones that report no line number (older builds) are never judged reset.
export function cursorAfterPossibleReset(cursor, reportedLastLine) {
  return typeof reportedLastLine === 'number' && reportedLastLine < cursor ? 0 : cursor;
}

// A relayed race is not worth pulling when its label's date is older than the "Skip races older than"
// threshold AND the origin phone reports nothing past what we already hold. The second half is what
// keeps a still-running multi-day event, whose label was set once on day 1 and never changes, from being
// skipped mid-event: its reported last line keeps climbing past our cursor. [ageDays] is null for a label
// with no date suffix, which is never stale. Never applied to a phone's own current race.
//
// A reported last line BELOW the cursor is not "nothing new" but a reset (cursorAfterPossibleReset): the
// phone's race was deleted and recreated under the same device id and label, so the cursor describes lines
// that no longer exist. That is never stale: skipping it would leave the cursor unrewound, and the device
// unpulled (offline on the Devices tab, its rows never acked) until its new race outgrew the old cursor.
export function isRelayedRaceStale({ ageDays, staleAfterDays, reportedLastLine, cursor }) {
  if (ageDays === null || ageDays === undefined || ageDays < staleAfterDays) return false;
  if (cursorAfterPossibleReset(cursor, reportedLastLine) !== cursor) return false;
  return (reportedLastLine ?? 0) <= cursor;
}

// Every delta-sync cursor this module's callers keep lives under this prefix in localStorage:
//   <prefix><deviceName>-<raceLabel>           a phone's own race
//   <prefix>relay-<originDeviceId>-<raceLabel>  a device a Mule relays
export const SINCE_PREFIX = 'racemaster-phone-wifi-since-';

// Forgets the cursors of [raceLabel] (every phone's, own or relayed), or ALL cursors when no label is
// given, so the next pull starts from line 0 again. Needed when data the cursor has advanced past is
// thrown away (a pending copy discarded, a server copy deleted) — otherwise the next pull would only
// fetch what is newer and the discarded lines would never come back. The label is compared in its
// [normalise]d form, since a phone reports it as free text and the row being discarded carries the
// server's sanitised version. Over-matching (a different race that merely ends the same way) only
// costs a re-pull. Returns how many cursors were forgotten.
export function forgetCursors(store, raceLabel = null, normalise = s => s) {
  const wanted = raceLabel === null ? null : normalise(raceLabel);
  const keys = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key || !key.startsWith(SINCE_PREFIX)) continue;
    if (wanted === null || normalise(key.slice(SINCE_PREFIX.length)).endsWith(wanted)) keys.push(key);
  }
  for (const key of keys) store.removeItem(key);
  return keys.length;
}
