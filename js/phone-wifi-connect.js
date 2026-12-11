'use strict';

// The WiFi connect/poll/sync engine — TODO.md's "Mule mode tweak": a browser-and-platform-
// agnostic alternative to mule-ble.js's Web Bluetooth path, for when a phone is reachable over
// a WiFi dongle instead (or a browser with no Web Bluetooth support at all). Connects to a
// phone's own local server (racemaster-mobile's LocalHttpServer.kt) via the bridge-popup
// protocol in phone-bridge.js, pulls its history on a timer, and pushes each pull on to the
// remote server exactly the way mule-ble.js's own pullAndSyncConnectedPhone() already does —
// same apiPushMobileSync()/savePendingMobileFile() fallback, just a different way of reaching
// the phone in the first place. Deliberately simpler than mule-ble.js's own retry/backoff logic
// (no BLE-specific connection contention to recover from here).
//
// Any number of phones can be connected at once (ToDo.MD "Mobile app discovery"): every connection
// is a "link" — its own bridge popup, poll timer, ping counter and health flag — held in `links`
// by the phone's deviceName. Phones are found by the subnet scan (phone-scan.js) and each link's
// pairing token is derived from the phone's name (phone-token.js), so connecting needs no typing:
// ticking a phone's row on the Devices tab calls connectPhone(), unticking calls disconnectPhone().
// The link object doubles as the `phone` handle the apiLocal* functions take ({ token, bridge }).
//
// This module has no DOM of its own beyond showStatus(); the views read getLinkStates() and are told
// of any change through the onLinksChanged callback given to initPhoneWifi().

import { getSession, getUsername, apiPushMobileSync, savePendingMobileFile } from './storage.js';
import { apiLocalPing, apiLocalStatus, apiLocalGetHistory, apiLocalAck } from './storage.js';
import { apiLocalRelayManifest, apiLocalRelayHistory, apiLocalRelayAck, apiLocalAnnounceRace } from './storage.js';
import { apiLocalPushProgress, apiLocalPushRelayProgress } from './storage.js';
import { sanitiseName, toStoredLine } from './mule-ble.js';
import { deliverProgressPages, WIFI_PAGE_RECORDS } from './progress-delivery.js';
import { currentRaceProgressContext } from './views/mobile-files-ble.js';
import { connLog, connWarn, connError } from './connection-log.js';
import { pullLegPages } from './phone-wifi-pages.js';
import { createPhoneBridge } from './phone-bridge.js';
import { showStatus } from './ui.js';
import { state } from './state.js';
import { coursesInUse } from './categories.js';
import { eventCourseLabels } from './mobile-files-adoption.js';
import { recordDeviceContact, maxLineNumber, announcementIsCurrent, getServerPollIntervalSeconds, muleVia } from './mobile-files-shared.js';

// The ping period is Mobile Files' own "Poll servers every N seconds" setting (shared with the
// server poll — getServerPollIntervalSeconds(), min 1s), read afresh at each reschedule so an
// edit takes effect on the next tick. Unlike a Bluetooth poll this is plain HTTP on the local
// network with no radio shared with anything else, so a short period is cheap. The poll is also
// the loop's slowest-to-react step once the phone has pulled something: the ack it sends is what
// starts the confirmation back to the leaf phone, which only keeps its link open for a few
// seconds after the pull — so a long period here delays that hand-back.
const pollIntervalMs = () => getServerPollIntervalSeconds() * 1000;

let renderAll = null;
let onLinksChanged = null;
let onLinkClosed = null;

// deviceName -> { deviceName, address, port, token, bridge, raceLabel, pollTimer, pullInProgress,
//   pollCount, connectionIssue, connecting, lastPollStatusText }
const links = new Map();

// HH:MM:SS only, same as mobile-files-ble.js's own nowClock — the poll-status line is a glance at
// "when did this last check in", not millisecond precision.
function nowClock() {
  return new Date().toTimeString().slice(0, 8);
}

function changed() {
  onLinksChanged?.();
}

// [renderAll] repaints Mobile Files after a pull brought in data; [onLinksChanged] is called whenever
// a link is added, removed or changes health/status; [onLinkClosed](deviceName) when a link ended
// without the operator asking (its popup was closed, or it was dropped).
export function initPhoneWifi({ renderAll: r, onLinksChanged: c, onLinkClosed: k }) {
  renderAll = r;
  onLinksChanged = c || null;
  onLinkClosed = k || null;
}

// What the views show: one entry per link, whatever its state.
export function getLinkStates() {
  return [...links.values()].map(l => ({
    deviceName: l.deviceName,
    address: l.address,
    connecting: l.connecting,
    issue: l.connectionIssue,
    pollCount: l.pollCount,
    pulling: l.pullInProgress,
    statusText: l.lastPollStatusText,
    intervalSeconds: getServerPollIntervalSeconds(),
    // Acting as a Mule: it has no race of its own (pure Mule Mode), or its relay manifest lists
    // other phones it is carrying data for. relayCount is as of the last poll.
    relayCount: l.relayCount || 0,
    isMule: !l.raceLabel || (l.relayCount || 0) > 0,
  }));
}

export function isPhoneConnected(deviceName) {
  return links.has(deviceName);
}

// [known] is one entry of phone-scan.js's known-phones list: { deviceName, address, port, token }.
// MUST be called synchronously from a click/change handler (the bridge popup opens before the first
// await — see phone-bridge.js). Resolves true once connected, false if it could not be.
export function connectPhone(known) {
  if (links.has(known.deviceName)) return Promise.resolve(true);
  const link = {
    deviceName: known.deviceName, address: known.address, port: known.port, token: known.token,
    bridge: createPhoneBridge(), raceLabel: known.raceLabel || null,
    pollTimer: null, pullInProgress: false, pollCount: 0, connectionIssue: false, connecting: true,
    lastPollStatusText: '',
  };
  links.set(link.deviceName, link);
  link.bridge.onClosed(() => {
    // The operator closed the popup by hand (or it died): the link is over, but nobody asked.
    connError(`[wifi] bridge window closed — disconnected from "${link.deviceName}"`);
    dropLink(link);
    onLinkClosed?.(link.deviceName);
  });
  const opening = link.bridge.open(link.address, link.port);
  changed();
  return finishConnect(link, opening);
}

async function finishConnect(link, opening) {
  showStatus(`Connecting to ${link.deviceName}…`);
  try {
    await opening;
    let reachable = false;
    try { reachable = await apiLocalPing(link); } catch { reachable = false; }
    if (!reachable) throw new Error('Could not reach the phone at this address — check it’s on the same WiFi network.');
    const status = await apiLocalStatus(link); // the first call that exercises the token
    link.raceLabel = status.raceLabel || null;
    link.connecting = false;
    link.pollCount = 0;
    link.connectionIssue = false;
    startAutoPoll(link);
    connLog(`[wifi] connected to "${link.deviceName}" at ${link.address}:${link.port} (race "${link.raceLabel || ''}")`);
    showStatus(`Connected to ${link.deviceName}.`);
    changed();
    return true;
  } catch (e) {
    connError(`[wifi] connect to "${link.deviceName}" at ${link.address}:${link.port} failed:`, e);
    dropLink(link);
    showStatus(`${e.message || 'Could not connect to the phone.'} If the phone's address may have changed, scan again.`, true);
    return false;
  }
}

// Ends a link's resources without any user-facing message (the callers each say their own).
function dropLink(link) {
  stopAutoPoll(link);
  link.bridge.dispose();
  if (links.get(link.deviceName) === link) links.delete(link.deviceName);
  changed();
}

export function disconnectPhone(deviceName) {
  const link = links.get(deviceName);
  if (!link) return;
  const pings = link.pollCount;
  dropLink(link);
  connLog(`[wifi] disconnected from "${deviceName}" after ${pings} ping${pings === 1 ? '' : 's'}`);
  showStatus(`Disconnected from ${deviceName} after ${pings} ping${pings === 1 ? '' : 's'}.`);
}

export function disconnectAllPhones() {
  for (const name of [...links.keys()]) disconnectPhone(name);
}

function stopAutoPoll(link) {
  if (link.pollTimer) { clearTimeout(link.pollTimer); link.pollTimer = null; }
}

function startAutoPoll(link) {
  stopAutoPoll(link);
  link.pollTimer = setTimeout(() => pollTick(link), pollIntervalMs());
}

async function pollTick(link) {
  try {
    await pullAndSyncLink(link, { silent: true });
  } finally {
    if (links.get(link.deviceName) === link && link.bridge.isOpen()) link.pollTimer = setTimeout(() => pollTick(link), pollIntervalMs());
  }
}

// One-way, best-effort: tells the phone which race(s) this browser currently has
// loaded — the offline-safe substitute a Mule phone's own Setup Race picker falls back to when
// it can't reach the real server (see MuleRepository.getAvailableRaces), which that phone also
// relays on over Bluetooth to its own nearby peers. Reuses eventCourseLabels (already exported
// from mobile-files-adoption.js for the device-adoption tick) rather than re-deriving per-course
// labels by hand — exactly the same label set progress-sync.js already pushes progress for, per
// course in use. Silently does nothing with no event name/date yet, or no course in use (an
// empty label list) — not an error, just nothing to announce this tick. Never throws — a failed
// announce is no worse than one this tick simply didn't happen; the next tick retries it. Also run
// by the subnet scan on every phone it finds ("prepping" it for the current race), where [phone] is
// the scan's own { token, bridge } rather than a link — hence the handle parameter.
export async function announceCurrentRace(phone, phoneStatus = null) {
  const labels = eventCourseLabels(state.event, coursesInUse());
  if (!labels.length) return;
  const races = labels.map(raceLabel => ({ raceLabel, raceName: state.event.name, raceDate: state.event.date }));
  // Only what differs from what the phone says it holds: the same list sent every poll moves nothing
  // the phone does not already have. A phone that does not report it (older build) gets it as before.
  if (phoneStatus && announcementIsCurrent(phoneStatus.announcedRaces, races)) return;
  try {
    await apiLocalAnnounceRace(phone, races);
  } catch (e) {
    // best effort, same as every other leg in this file
    connWarn('[wifi] announce-race failed:', e && e.message ? e.message : e);
  }
}

// The WiFi twin of mule-ble.js's own progress-delivery leg: sends this browser's progress log for
// whichever course the connected phone's own race is (same candidate set and same label match as
// the Bluetooth leg - see currentRaceProgressContext) as pages, from the cursor vector the phone
// reports in /status (docs/progress-log.md). Asks the phone rather than remembering what was last
// pushed so a phone that was reinstalled/cleared, or that got newer progress by another route (its
// own server fetch, Bluetooth), is never wrongly skipped or re-sent more than needed; after each
// page it asks again, so a page the phone did not apply is never followed by ones that depend on
// it, and a dropped request costs one page. Fresh apiLocalStatus read for the phone's raceLabel
// (link.raceLabel is only what it was at the last poll, and a phone can change race while
// connected). Best-effort and never throws, same as announceCurrentRace - a failed push is no
// worse than one this tick simply didn't make; the next tick resumes from what the phone reports.
// Skipped silently when nothing matches (not signed in, no event name/date, no progress held for
// the phone's race, phone has no race yet).
async function deliverProgressToPhone(link, phoneStatus = null) {
  try {
    const { currentRaceCandidates } = currentRaceProgressContext();
    if (!currentRaceCandidates.length) {
      connLog('[wifi] progress: nothing to deliver - no progress held here (signed out, no event name/date, or nothing entered yet)');
      return;
    }
    const status = phoneStatus ?? await apiLocalStatus(link);
    const phoneRaceLabel = sanitiseName(status.raceLabel || '');
    const match = phoneRaceLabel ? currentRaceCandidates.find(c => c.raceLabel === phoneRaceLabel) : null;
    const who = link.deviceName;
    if (!match) {
      connLog(`[wifi] progress: "${who}"'s own race ("${status.raceLabel || ''}") doesn't match any currently loaded race - not delivering`);
      return;
    }
    const r = await deliverProgressPages({
      state: match.state, vector: status.progressVector, maxRecords: WIFI_PAGE_RECORDS,
      send: async (envelope) => {
        if (!(await apiLocalPushProgress(link, status.raceLabel, envelope))) throw new Error('phone rejected the progress delivery');
      },
      readVector: async () => {
        try { return (await apiLocalStatus(link)).progressVector ?? ''; } catch { return null; }
      },
    });
    if (!r.sentPages) connLog(`[wifi] progress: "${who}" already has the latest - skipping delivery`);
    else connLog(`[wifi] progress: delivered ${r.sentRecords} record(s) in ${r.sentPages} page(s) to "${who}"${r.complete ? '' : ' - more to follow on the next tick'}`);
  } catch (e) {
    // best effort, same as every other leg in this file
    connWarn('[wifi] progress delivery failed:', e && e.message ? e.message : e);
  }
}

// The relayed-phone half of the WiFi progress leg - see mule-ble.js's own relay-forward block for
// the full reasoning (a pure Mule has no race of its own to match, so progress for the phones it
// serves has to be handed through it, addressed by targetDeviceId, with no adoption fields). Same
// paging as above, but there is no way to ask the relayed phone what it holds from here: the
// vector to send from is the one the Mule's relay manifest reports for it (the phone's own word)
// or, failing that, what this browser last forwarded for it, remembered per (Mule, relayed phone).
// Best-effort, never throws.
const forwardedRelayProgress = new Map();

async function forwardProgressToRelayedPhones(link, manifest) {
  if (!manifest.length) return;
  try {
    const { currentRaceCandidates } = currentRaceProgressContext();
    if (!currentRaceCandidates.length) {
      connLog(`[wifi] progress: "${link.deviceName}" relays ${manifest.length} device(s) but no progress is held here - nothing to forward`);
      return;
    }
    for (const entry of manifest) {
      const label = sanitiseName(entry.originRaceLabel || '');
      const match = label ? currentRaceCandidates.find(c => c.raceLabel === label) : null;
      if (!match) continue;
      const who = entry.originDeviceName || entry.originDeviceId;
      const key = `${link.deviceName}|${entry.originDeviceId}`;
      const r = await deliverProgressPages({
        state: match.state, vector: entry.progressVector ?? forwardedRelayProgress.get(key) ?? {},
        maxRecords: WIFI_PAGE_RECORDS, extra: { targetDeviceId: entry.originDeviceId },
        send: async (envelope) => {
          if (!(await apiLocalPushRelayProgress(link, envelope))) throw new Error(`phone rejected the relay forward for "${who}"`);
        },
      });
      forwardedRelayProgress.set(key, r.vector);
      if (!r.sentPages) connLog(`[wifi] progress: relayed "${who}" already forwarded the latest - skipping`);
      else connLog(`[wifi] progress: forwarded ${r.sentRecords} record(s) in ${r.sentPages} page(s) for relayed "${who}" via "${link.deviceName}"`);
    }
  } catch (e) {
    connWarn('[wifi] relay progress forward failed:', e && e.message ? e.message : e);
  }
}

// Pushes one leg's records on through the existing remote-sync machinery (same
// apiPushMobileSync()/savePendingMobileFile() fallback mule-ble.js's own pullAndSyncConnectedPhone
// already uses) and acks what got through via [ackFn] — shared by the direct-race leg and every
// relay-manifest leg below, which differ only in where their records/ack come from. [channel] is what
// the Devices list's Via column then shows: 'WiFi' for the connected phone's own race, "Mule <name>"
// for a device the connected phone is only relaying.
async function syncLeg(session, username, raceLabel, deviceName, records, authoritative, ackFn, channel = 'WiFi') {
  const lines = records.map(toStoredLine);
  // Under the name the SERVER files the device by (sanitised, like mule-ble.js records it), or the
  // Devices list — which looks the contact up by its file's name — would never find it.
  recordDeviceContact(username, raceLabel, sanitiseName(deviceName) || deviceName, channel, maxLineNumber(lines));
  let pushed;
  try {
    const result = await apiPushMobileSync(session.token, raceLabel, deviceName, lines, { authoritative });
    pushed = !result.error;
  } catch {
    pushed = false;
  }
  if (pushed) {
    await ackFn(records.map(r => r.lineNumber));
    connLog(`[wifi] "${deviceName}" / ${raceLabel}: ${lines.length} record(s) pushed to the server and acked`);
  } else {
    savePendingMobileFile(username, raceLabel, deviceName, deviceName, lines);
    connWarn(`[wifi] "${deviceName}" / ${raceLabel}: server unreachable — ${lines.length} record(s) saved locally to push later`);
  }
  return { count: lines.length, pending: !pushed };
}

// The delta-sync cursor for a link's own-race leg. Per PHONE as well as per race now: line numbers
// are per device, so two phones in the same race must not share one cursor (the old key was the race
// alone, which was fine while only one phone could be connected). A cursor saved under the old key is
// carried over once, so an upgrade does not re-pull a phone's whole history.
function directSinceKey(store, deviceName, raceLabel) {
  const key = `racemaster-phone-wifi-since-${deviceName}-${raceLabel}`;
  const oldKey = `racemaster-phone-wifi-since-${raceLabel}`;
  if (store.getItem(key) == null && store.getItem(oldKey) != null) store.setItem(key, store.getItem(oldKey));
  return key;
}

// Pull one phone now (also the poll tick's body). Exported for a future manual "Pull now".
export async function pullAndSyncPhone(deviceName, opts) {
  const link = links.get(deviceName);
  if (link) await pullAndSyncLink(link, opts);
}

async function pullAndSyncLink(link, { silent = false } = {}) {
  if (link.pullInProgress || link.connecting || !link.bridge.isOpen()) return;
  const session = getSession();
  const username = getUsername();
  if (!session || !username) {
    if (!silent) showStatus('Sign in on the Datasets page first.', true);
    return;
  }
  link.pullInProgress = true;
  link.pollCount++; // counts this attempt, whatever its outcome — see its own doc
  changed();
  try {
    // A deliberate ping, ahead of any data call — what makes this tick a genuine "is the link
    // still alive" check even when neither leg below finds anything new, rather than the WiFi
    // connection having no equivalent at all of mobile-files-ble.js's own "proof the background
    // loop is actually still ticking" status line.
    let reachable = false;
    try { reachable = await apiLocalPing(link); } catch { reachable = false; }
    if (!reachable) {
      // Once, on the transition — this repeats every poll while the phone stays unreachable.
      if (!link.connectionIssue) connError(`[wifi] phone "${link.deviceName}" unreachable (retrying every ${getServerPollIntervalSeconds()}s)`);
      link.connectionIssue = true;
      link.lastPollStatusText = `Poll failed at ${nowClock()} — phone unreachable (retrying)`;
      if (!silent) showStatus(`Could not reach ${link.deviceName} — check it’s still on the same WiFi network.`, true);
      return;
    }
    if (link.connectionIssue) connLog(`[wifi] phone "${link.deviceName}" reachable again`);
    link.connectionIssue = false;

    // Best-effort, not counted in totalLegs below — this isn't a device-file sync, just this
    // browser telling the phone what it currently has loaded (see announceCurrentRace's own doc).
    // One status read serves both: what the phone last heard from us (to skip an unchanged
    // announcement) and what it holds of the progress (to page from).
    let phoneStatus = null;
    try { phoneStatus = await apiLocalStatus(link); } catch { phoneStatus = null; }
    if (phoneStatus) link.raceLabel = phoneStatus.raceLabel || null; // a phone can change race while connected
    await announceCurrentRace(link, phoneStatus);
    await deliverProgressToPhone(link, phoneStatus);

    let totalPushed = 0, totalPending = 0, totalLegs = 0;

    // Leg 1: the mule's own directly-run race. link.raceLabel is null for a phone running
    // pure Mule Mode with no race of its own — this leg is simply skipped in that case, rather than
    // aborting the whole pull (confirmed in the field 2026-12-02: aborting meant a connected
    // pure-Mule phone's own BLE-relayed data — see leg 2+ below — never got a chance to sync at all).
    if (link.raceLabel) {
      const sinceKey = directSinceKey(localStorage, link.deviceName, link.raceLabel);
      const deviceName = link.deviceName;
      const raceLabel = link.raceLabel;
      const leg = await pullLegPages({
        sinceKey,
        fetchPage: since => apiLocalGetHistory(link, raceLabel, since),
        syncPage: records => syncLeg(
          session, username, raceLabel, deviceName, records, true,
          lineNumbers => apiLocalAck(link, raceLabel, lineNumbers),
        ),
        store: localStorage, warn: connWarn, label: `"${deviceName}" / ${raceLabel}`,
      });
      // A pure Ping heartbeat (no real split/bib data) is still pushed, so "Last Seen"
      // (mobile-files-devices.js) stays current and the phone can still trim its own history —
      // but it isn't new race data, so it doesn't count toward totalLegs or the "N record(s)"
      // status below, same distinction mobile-files-shared.js's own latestLineTimestamp already
      // draws for "Last Update".
      if (leg.real) {
        totalLegs++;
        totalPushed += leg.pushed;
        totalPending += leg.pending;
      }
    }

    // Leg 2+: anything this Mule is separately holding on another, genuinely different nearby
    // phone's behalf after pulling it over BLE (LocalHttpServer.kt's relay routes) — the WiFi
    // twin of mule-ble.js's own relay-manifest legs. Without this, a Mule's BLE-relayed data
    // never reached the web app over this transport at all.
    let manifest = [];
    try { manifest = await apiLocalRelayManifest(link); } catch { manifest = []; }
    link.relayCount = manifest.length;
    await forwardProgressToRelayedPhones(link, manifest);
    for (const entry of manifest) {
      const sinceKey = `racemaster-phone-wifi-since-relay-${entry.originDeviceId}-${entry.originRaceLabel}`;
      const deviceName = entry.originDeviceName || entry.originDeviceId;
      let leg;
      try {
        leg = await pullLegPages({
          sinceKey,
          fetchPage: since => apiLocalRelayHistory(link, entry.originDeviceId, entry.originRaceLabel, since),
          syncPage: records => syncLeg(
            session, username, entry.originRaceLabel, deviceName, records, false,
            lineNumbers => apiLocalRelayAck(link, entry.originDeviceId, entry.originRaceLabel, lineNumbers),
            muleVia(link.deviceName),
          ),
          store: localStorage, warn: connWarn, label: `"${deviceName}" / ${entry.originRaceLabel}`,
        });
      } catch {
        continue; // this one source's own first call failed — the rest of the manifest is still worth trying
      }
      // Same Ping-doesn't-count-as-new distinction as the direct leg above.
      if (leg.real) {
        totalLegs++;
        totalPushed += leg.pushed;
        totalPending += leg.pending;
      }
    }

    link.lastPollStatusText = totalLegs === 0
      ? `Last seen ${nowClock()} — nothing new`
      : `Last seen ${nowClock()} — ${totalPushed + totalPending} record(s) across ${totalLegs} device file${totalLegs === 1 ? '' : 's'}`
        + (totalPending > 0 ? `, ${totalPending} saved locally (server unreachable)` : ' — synced to the server');
    connLog(`[wifi] poll "${link.deviceName}": ${link.lastPollStatusText}`);
    if (totalLegs > 0) {
      await renderAll?.();
      if (!silent) showStatus(`${link.deviceName}: ${link.lastPollStatusText}`, totalPending > 0);
    } else if (!silent) {
      showStatus(`Nothing new from ${link.deviceName}.`);
    }
  } catch (e) {
    if (!link.connectionIssue) connError(`[wifi] poll of "${link.deviceName}" failed:`, e);
    else connWarn(`[wifi] poll of "${link.deviceName}" failed again:`, e && e.message ? e.message : e);
    link.connectionIssue = true;
    link.lastPollStatusText = `Poll failed at ${nowClock()} — ${e.message || 'unknown error'} (retrying)`;
    if (!silent) showStatus(e.message || `Failed to pull from ${link.deviceName}.`, true);
  } finally {
    link.pullInProgress = false;
    changed();
  }
}
