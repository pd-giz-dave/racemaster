'use strict';

// Incremental transfer of a phone's device file, shared by the server (which decides what to send) and
// the browser (which rebuilds the file from what it already holds plus the news). A device file is a
// list of records, appended to as the phone syncs: within one "generation" (opened by a NewRace
// record) it only ever grows at the end, and a new generation replaces the whole file. So the browser
// can say "I hold N records of generation G and the last is line T" and be sent only what follows —
// or the whole file when that no longer holds (a new generation, a file replaced or shortened).

// The NewRace record opening the generation [lines] currently holds (the highest-numbered one).
export function latestNewRace(lines) {
  let latest = null;
  for (const r of lines) {
    if (r?.action === 'NewRace' && Number.isFinite(r.lineNumber) && (!latest || r.lineNumber > latest.lineNumber)) latest = r;
  }
  return latest;
}

// What a holder of [lines] reports about them: how many, the last line's number, and the generation.
export function lineMarkers(lines) {
  const nr = latestNewRace(lines);
  return {
    count: lines.length,
    tail: lines.length ? (lines[lines.length - 1]?.lineNumber ?? null) : null,
    gen: nr ? { lineNumber: nr.lineNumber, timestamp: nr.timestamp ?? null } : null,
  };
}

function sameGen(a, b) {
  if (!a || !b) return !a && !b;
  return a.lineNumber === b.lineNumber && (a.timestamp ?? null) === (b.timestamp ?? null);
}

// Can a holder reporting [have] ({count, tail, gen}) be brought up to date by appending to what it holds,
// given the file's current [markers]? (`have` of null or malformed: no.)
export function canAppend(have, markers) {
  if (!have || !Number.isInteger(have.count) || have.count < 0) return false;
  if (!sameGen(have.gen ?? null, markers.gen)) return false;
  return have.count <= markers.count;
}

// For the server, with the file's [stored] lines: { from: null, lines: stored } to send the whole file, or
// { from: have.count, lines: <only what follows> }. The holder's last line is checked against the stored
// one at that position, so a file that was rewritten under the same generation is sent in full.
export function deltaFor(stored, have) {
  const markers = lineMarkers(stored);
  if (!canAppend(have, markers)) return { from: null, lines: stored };
  if (have.count > 0 && (stored[have.count - 1]?.lineNumber ?? null) !== (have.tail ?? null)) return { from: null, lines: stored };
  return { from: have.count, lines: stored.slice(have.count) };
}

// For the browser: the device's lines after a reply entry { from, lines } arrives, given what is [held].
// Returns null when the reply is a delta that does not follow on from what is held (so the caller asks
// again for everything).
export function applyDelta(held, entry) {
  if (entry.from === null || entry.from === undefined) return entry.lines;
  if (!Array.isArray(held) || held.length !== entry.from) return null;
  return entry.lines.length ? held.concat(entry.lines) : held; // nothing new: keep the very same array
}
