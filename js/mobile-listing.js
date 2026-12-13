'use strict';

import { lineMarkers, applyDelta } from './device-delta.js';

// The browser's half of the incremental Mobile Files listing (POST /api/mobile/listing, see
// getMobileListingForUser in server/mobile.js): tells the server what it already holds, and rebuilds
// the full list from the reply. Everything downstream of it (the Devices, Progress and All Files tabs,
// auto-update progress) keeps working on whole races with whole `lines` arrays, exactly as when the
// full listing was fetched every time. Pure.

// The progress versions already held, in the request's shape: "owner/raceLabel" -> version. The listing
// carries a race's progress only as a small summary (server/mobile.js progressSummary), and sends
// `{version, same: true}` instead of it when the version asked about is still the current one.
export function buildHaveProgress(races) {
  const out = {};
  for (const race of races) {
    if (race.progress?.version) out[`${race.owner}/${race.raceLabel}`] = race.progress.version;
  }
  return out;
}

// What is already held, in the request's shape: "owner/raceLabel/device" -> { count, tail, gen }.
export function buildHave(races) {
  const have = {};
  for (const race of races) {
    for (const d of race.devices) have[`${race.owner}/${race.raceLabel}/${d.name}`] = lineMarkers(d.lines || []);
  }
  return have;
}

// The races a reply describes, with each device's `lines` rebuilt from what [prevRaces] held plus the
// reply's news. Returns null when any device's reply doesn't follow on from what was held (the
// caller then asks again with nothing held, and gets everything). Races or devices the reply does not
// mention are gone — deleted, tombstoned, or older than the window.
export function mergeListing(prevRaces, reply) {
  if (!Array.isArray(reply)) return null;
  const held = new Map();
  const heldProgress = new Map();
  for (const race of prevRaces) {
    for (const d of race.devices) held.set(`${race.owner}/${race.raceLabel}/${d.name}`, d.lines);
    if (race.progress) heldProgress.set(`${race.owner}/${race.raceLabel}`, race.progress);
  }
  const races = [];
  for (const race of reply) {
    let progress = race.progress ?? null;
    if (progress?.same) {
      // "no change" is only meaningful against the very summary that was held
      progress = heldProgress.get(`${race.owner}/${race.raceLabel}`);
      if (!progress || progress.version !== race.progress.version) return null;
    }
    const devices = [];
    for (const d of race.devices || []) {
      const lines = applyDelta(held.get(`${race.owner}/${race.raceLabel}/${d.name}`), d);
      if (lines === null) return null;
      devices.push({ name: d.name, records: d.records, lastSeen: d.lastSeen, lines });
    }
    races.push({ ...race, progress, devices });
  }
  return races;
}
