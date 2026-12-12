'use strict';

import { pageSince, parseVector, encodeVector, vectorOf } from './progress-log.js';

// Delivering a race's progress log to a phone (docs/progress-log.md), used by the WiFi legs in
// js/phone-wifi-progress.js — to the connected phone and through a Mule to the phones it relays.
// Pure: the transport is injected, so it is tested without a radio.
//
// The receiver reports a cursor vector; we send it the next page of whatever it lacks, ask it again
// where it now is, and repeat while records remain. Nothing is assumed applied just because a write
// succeeded (the phone validates a page and rejects one that would leave a hole), and nothing is
// remembered between visits: a link that drops costs at most the page in flight, and the next visit
// starts from what the phone reports.

// Records per delivery. A record is ~150 B, so ~6 KB per page over WiFi - one page is the most a
// dropped link can cost.
export const WIFI_PAGE_RECORDS = 40;
// Pages in one visit: 50 x 40 = 2000 records, enough to bring a phone fully up to date in a single
// poll; anything beyond continues on the next one.
export const MAX_PAGES_PER_VISIT = 50;

// [vector]: what the receiver reports it holds (a vector object, or its "author.line,…" text).
// [state]: the progress-log state to send from (null/empty = nothing to send).
// [send]: async (envelope) => void; envelope = { pages, more, ...extra }. Throws on failure.
// [readVector]: async () => the receiver's vector after a delivery, or null to assume the page was
//   applied (a relay hop: the Mule queues it for a phone we cannot ask).
// [extra]: fields added to every envelope (adoption fields, targetDeviceId).
// [sendAdoptionOnly]: when there is nothing to send but [extra] names an adoption target, send one
//   page-less envelope so the phone still learns it was adopted.
// Returns { sentRecords, sentPages, complete, vector } - `vector` is where the receiver is believed
// to be now (the caller may remember it for a relay hop), `complete` is false if it stopped early.
export async function deliverProgressPages({
  state, vector, maxRecords, send, readVector = null, extra = {},
  sendAdoptionOnly = false, maxPages = MAX_PAGES_PER_VISIT,
}) {
  let known = typeof vector === 'string' ? parseVector(vector) : { ...(vector || {}) };
  let sentRecords = 0;
  let sentPages = 0;
  const empty = { logs: new Map() };
  for (let round = 0; round < maxPages; round++) {
    const { pages, more } = pageSince(state || empty, known, maxRecords);
    if (!pages.length) {
      const nothingHeld = !state || !state.logs.size;
      if (round === 0 && sendAdoptionOnly && nothingHeld && extra.targetRaceLabel) {
        await send({ pages: [], more: false, ...extra });
        sentPages++;
      }
      return { sentRecords, sentPages, complete: true, vector: known };
    }
    await send({ pages, more, ...extra });
    sentPages++;
    sentRecords += pages.reduce((n, p) => n + p.records.length, 0);
    if (!more) {
      // Nothing left beyond this reply; no need to ask the receiver again.
      known = advance(known, pages);
      return { sentRecords, sentPages, complete: true, vector: known };
    }
    const before = encodeVector(known);
    if (readVector) {
      const reported = await readVector();
      if (reported === null || reported === undefined) return { sentRecords, sentPages, complete: false, vector: known };
      known = typeof reported === 'string' ? parseVector(reported) : { ...reported };
      // The receiver did not move (it rejected or has not applied the page): stop, do not loop.
      if (encodeVector(known) === before) return { sentRecords, sentPages, complete: false, vector: known };
    } else {
      known = advance(known, pages);
    }
  }
  return { sentRecords, sentPages, complete: false, vector: known };
}

function advance(vector, pages) {
  const next = { ...vector };
  for (const p of pages) next[p.author] = Math.max(next[p.author] || 0, p.upTo);
  return next;
}

// Whether the receiver (by its reported vector) already holds everything in [state].
export function receiverIsCurrent(state, vector) {
  if (!state || !state.logs.size) return true;
  const have = typeof vector === 'string' ? parseVector(vector) : (vector || {});
  const ours = vectorOf(state);
  return Object.keys(ours).every(a => (have[a] || 0) >= ours[a]);
}
