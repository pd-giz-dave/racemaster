'use strict';

// The paging loop behind a WiFi pull of one device's history. Kept apart from phone-wifi-connect.js
// (which needs the browser's DOM) so it can be tested on its own: everything it touches — the phone
// call, the push to the server, the stored cursor, the log — is passed in.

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
//   syncPage(records) -> { count, pending }     push it to the server (pending: saved locally instead)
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
    store.setItem(sinceKey, String(maxLine));
    if (leg.pending) pending += leg.count; else pushed += leg.count;
    if (records.some(r => r.action !== 'Ping')) real = true;
    if (!more) break;
    if (maxLine <= since) {
      warn(`[wifi] ${label}: phone says more but sent nothing new past line ${since} — stopping this poll`);
      break;
    }
  }
  return { pushed, pending, real };
}
