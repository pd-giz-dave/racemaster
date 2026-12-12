'use strict';

// The progress-delivery legs of a WiFi poll (docs/progress-log.md), kept apart from phone-wifi-connect.js
// (which needs the browser's DOM and the phone bridge) so they can be tested on their own: everything they
// touch — the calls to the phone, the log — is passed in.
//
// Two legs, and each may deliver more than one thing:
//  - to the CONNECTED phone: its own race's progress when that matches a race held here, and an adoption
//    when the phone is one of the operator's adopted devices;
//  - through a Mule, to the phones it RELAYS: an adoption for an adopted one, plain current-race progress for
//    the rest.
// Best-effort and never throws: a failed delivery is no worse than one this poll simply didn't make, the
// next poll resumes from what the phone (or its Mule's manifest) reports.

import { deliverProgressPages, WIFI_PAGE_RECORDS } from './progress-delivery.js';
import { adoptionTargetFor, adoptionFields } from './mobile-files-adoption.js';
import { sanitiseName } from './mobile-stores.js';

// [context] is { currentRaceCandidates: [{ raceLabel, state }], adoptedTargets }, as built by
// phone-wifi-connect.js's currentRaceProgressContext(). [status] is the phone's own /status reply
// ({ deviceId, deviceName, raceLabel, progressVector }); [pushProgress](raceLabel, envelope) -> boolean posts
// one page to the phone's race route; [readStatus]() -> the same shape again, to see what the phone applied.
//
// An adoption is delivered tagged with targetDeviceId/targetRaceLabel, bypassing the race match, and the phone
// adopts the identity on receipt (LocalHttpServer's progress route). The vector it reports belongs to its old
// race (different authors), so it simply means "send everything" for the target race; once the first page is
// applied the phone has renamed itself and reports the new race's vector, which carries the rest on — hence the
// label is re-read after every page. An adoption-only envelope goes when nothing is held yet for the target race.
export async function deliverProgressToPhone({ who, status, context, pushProgress, readStatus, log, warn }) {
  try {
    const { currentRaceCandidates, adoptedTargets } = context;
    if (!currentRaceCandidates.length && !adoptedTargets.length) {
      log('progress: nothing to deliver - no progress held here (signed out, no event name/date, or nothing entered yet)');
      return;
    }
    const deliver = (progressState, extra = {}, sendAdoptionOnly = false) => {
      let label = status.raceLabel;
      return deliverProgressPages({
        state: progressState, vector: status.progressVector, maxRecords: WIFI_PAGE_RECORDS, extra, sendAdoptionOnly,
        send: async (envelope) => {
          if (!(await pushProgress(label, envelope))) throw new Error('phone rejected the progress delivery');
        },
        readVector: async () => {
          try {
            const s = await readStatus();
            label = s.raceLabel; // an adopted phone has just been renamed
            return s.progressVector ?? '';
          } catch { return null; }
        },
      });
    };

    const phoneRaceLabel = sanitiseName(status.raceLabel || '');
    const match = phoneRaceLabel ? currentRaceCandidates.find(c => c.raceLabel === phoneRaceLabel) : null;
    if (match) {
      const r = await deliver(match.state);
      if (!r.sentPages) log(`progress: "${who}" already has the latest - skipping delivery`);
      else log(`progress: delivered ${r.sentRecords} record(s) in ${r.sentPages} page(s) to "${who}"${r.complete ? '' : ' - more to follow on the next tick'}`);
    } else if (currentRaceCandidates.length) {
      log(`progress: "${who}"'s own race ("${status.raceLabel || ''}") doesn't match any currently loaded race - not delivering`);
    }

    const directTarget = status.raceLabel
      ? adoptionTargetFor(adoptedTargets, status.deviceName || status.deviceId || who, status.raceLabel) : null;
    if (directTarget) {
      const r = await deliver(directTarget.state, adoptionFields(directTarget, status.deviceId), true);
      if (r.sentPages) log(`progress: delivered ${r.sentRecords} targeted record(s) in ${r.sentPages} page(s) to adopted device "${who}" (raceLabel="${directTarget.raceLabel}")`);
    }
  } catch (e) {
    warn('progress delivery failed:', e && e.message ? e.message : e);
  }
}

// A pure Mule has no race of its own to match, so progress for the phones it serves has to be handed through
// it, addressed by targetDeviceId (the Mule caches it and delivers it on its next connection to that phone).
// There is no way to ask a relayed phone what it holds from here: the vector to send from is the one the Mule's
// relay manifest reports for it (the phone's own word) or, failing that, what this browser last forwarded for it,
// remembered in [memory] (a Map, per (Mule, relayed phone)). In this order:
//  - an adoption, for a relayed phone that is one of the operator's adopted devices: tagged with the adoption
//    fields, so the receiving phone adopts the identity if it turns out to BE the target, or caches-and-forwards
//    it again through however many further hops separate it from the target (and a logged-in Mule also writes
//    the server's adoption marker on our behalf);
//  - plain delivery of the current race, for every other relayed phone already on a race loaded here — no adoption
//    fields, the receiver is already on the right race.
// [pushRelay](envelope) -> boolean posts one page to the Mule's relay route.
export async function forwardProgressToRelayedPhones({ muleName, manifest, context, pushRelay, memory, log, warn }) {
  if (!manifest.length) return;
  try {
    const { currentRaceCandidates, adoptedTargets } = context;
    if (!currentRaceCandidates.length && !adoptedTargets.length) {
      log(`progress: "${muleName}" relays ${manifest.length} device(s) but no progress is held here - nothing to forward`);
      return;
    }
    const forward = async (entry, progressState, extra, key, sendAdoptionOnly) => {
      const r = await deliverProgressPages({
        state: progressState, vector: entry.progressVector ?? memory.get(key) ?? {},
        maxRecords: WIFI_PAGE_RECORDS, extra, sendAdoptionOnly,
        send: async (envelope) => {
          if (!(await pushRelay(envelope))) throw new Error(`phone rejected the relay forward for "${entry.originDeviceName || entry.originDeviceId}"`);
        },
      });
      memory.set(key, r.vector);
      return r;
    };
    for (const entry of manifest) {
      const who = entry.originDeviceName || entry.originDeviceId;
      const target = adoptionTargetFor(adoptedTargets, who, entry.originRaceLabel);
      if (target) {
        const r = await forward(entry, target.state, adoptionFields(target, entry.originDeviceId), `${muleName}|${entry.originDeviceId}|adopt`, true);
        if (r.sentPages) log(`progress: forwarded ${r.sentRecords} record(s) in ${r.sentPages} page(s) for adopted device "${who}" (raceLabel="${target.raceLabel}") via "${muleName}"`);
        continue; // an adopted device is not also sent the plain current-race delivery
      }
      const label = sanitiseName(entry.originRaceLabel || '');
      const match = label ? currentRaceCandidates.find(c => c.raceLabel === label) : null;
      if (!match) continue;
      const r = await forward(entry, match.state, { targetDeviceId: entry.originDeviceId }, `${muleName}|${entry.originDeviceId}`, false);
      if (!r.sentPages) log(`progress: relayed "${who}" already forwarded the latest - skipping`);
      else log(`progress: forwarded ${r.sentRecords} record(s) in ${r.sentPages} page(s) for relayed "${who}" via "${muleName}"${r.complete ? '' : ' - more to follow on the next tick'}`);
    }
  } catch (e) {
    warn('relay progress forward failed:', e && e.message ? e.message : e);
  }
}
