'use strict';

// The connect/poll/sync engine for phones reached over WiFi (the race dongle) — works in any browser,
// with no Web Bluetooth. Connects to a phone's own local server (racemaster-mobile's
// LocalHttpServer.kt) via the bridge-popup protocol in phone-bridge.js, pulls its history (its own
// race, plus anything it is relaying for other phones) on a timer, pushes each pull on to the remote
// server (apiPushMobileSync, falling back to savePendingMobileFile when the server is unreachable),
// and delivers progress, adoptions and the current race back to it.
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

import { getSession, getUsername, apiPushMobileSync, savePendingMobileFile, removePendingLines } from './storage.js';
import { apiLocalPing, apiLocalStatus, apiLocalGetHistory, apiLocalAck, apiLocalWait } from './storage.js';
import { apiLocalRelayManifest, apiLocalRelayHistory, apiLocalRelayAck, apiLocalAnnounceRace } from './storage.js';
import { apiLocalPushProgress, apiLocalPushRelayProgress } from './storage.js';
import { sanitiseName, getRaceStaleAfterDays, raceLabelAgeDays } from './mobile-stores.js';
import { toStoredLine } from './phone-lines.js';
import { deliverProgressToPhone as deliverProgress, forwardProgressToRelayedPhones as forwardProgress } from './phone-wifi-progress.js';
import { getProgressHolder } from './progress-store.js';
import { COURSE } from './constants.js';
import { connLog, connWarn, connError } from './connection-log.js';
import { pullLegPages, cursorAfterPossibleReset, isRelayedRaceStale, forgetCursors, SINCE_PREFIX } from './phone-wifi-pages.js';
import { runWatch, ingestWake } from './phone-wifi-watch.js';
import { createPhoneBridge } from './phone-bridge.js';
import { showStatus } from './ui.js';
import { refreshTabIcon, failedPollsLostLink } from './tab-icon.js';
import { raiseLinkAlert, markLinkRecovered } from './link-alerts.js';
import { state } from './state.js';
import { coursesInUse } from './categories.js';
import { eventCourseLabels, buildAdoptedTargets } from './mobile-files-adoption.js';
import { recordDeviceContact, maxLineNumber, announcementIsCurrent, getServerPollIntervalSeconds, muleVia, deriveRaceLabel } from './mobile-files-shared.js';

// The ping period is Mobile Files' own "Poll phones every N seconds" setting (shared with the
// server poll — getServerPollIntervalSeconds(), min 1s), read afresh at each reschedule so an
// edit takes effect on the next tick. This is plain HTTP on the local network, so a short period is
// cheap. The poll is also
// the loop's slowest-to-react step once the phone has pulled something: the ack it sends is what
// starts the confirmation back to the leaf phone, which only keeps its link open for a few
// seconds after the pull — so a long period here delays that hand-back.
const pollIntervalMs = () => getServerPollIntervalSeconds() * 1000;

let renderAll = null;
let refreshLocal = null; // repaint + update progress from local data only, no server fetch (see fastIngest)
let onLinksChanged = null;
let onLinkClosed = null;

// deviceName -> { deviceName, address, port, token, bridge, raceLabel, pollTimer, pullInProgress,
//   pollCount, connectionIssue, connecting, lastPollStatusText }
const links = new Map();

// HH:MM:SS only — the poll-status line is a glance at
// "when did this last check in", not millisecond precision.
function nowClock() {
  return new Date().toTimeString().slice(0, 8);
}

function changed() {
  refreshTabIcon();
  onLinksChanged?.();
}

// [renderAll] repaints Mobile Files after a pull brought in data; [onLinksChanged] is called whenever
// a link is added, removed or changes health/status; [onLinkClosed](deviceName) when a link ended
// without the operator asking (its popup was closed, or it was dropped).
// [getLastKnownRaces]() returns the races last fetched from the server, for matching adopted devices.
export function initPhoneWifi({ renderAll: r, refreshLocal: l, onLinksChanged: c, onLinkClosed: k, getLastKnownRaces: g }) {
  renderAll = r;
  refreshLocal = l || r;
  if (g) getLastKnownRaces = g;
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
    lastOkAt: l.lastOkAt || null, // when the phone last answered a ping (ms), for the tab icon (js/tab-icon.js)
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
    pollTimer: null, pullInProgress: false, pollCount: 0, connectionIssue: false, failStreak: 0, connecting: true,
    lastPollStatusText: '',
  };
  links.set(link.deviceName, link);
  link.bridge.onClosed(() => {
    // The operator closed the popup by hand (or it died): the link is over, but nobody asked.
    connError(`[wifi] bridge window closed — disconnected from "${link.deviceName}"`);
    dropLink(link);
    if (!link.connecting) raiseLinkAlert(link.deviceName, 'closed'); // a link that never got going is the connect's own error, not a loss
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
    link.lastOkAt = Date.now();
    startAutoPoll(link);
    startWatch(link);
    connLog(`[wifi] connected to "${link.deviceName}" at ${link.address}:${link.port} (race "${link.raceLabel || ''}")`);
    showStatus(`Connected to ${link.deviceName}.`);
    changed();
    return true;
  } catch (e) {
    connError(`[wifi] connect to "${link.deviceName}" at ${link.address}:${link.port} failed:`, e);
    dropLink(link);
    showStatus(e.popupBlocked ? e.message : `${e.message || 'Could not connect to the phone.'} If the phone's address may have changed, scan again.`, true);
    return false;
  }
}

// A link is only reported lost (js/link-alerts.js) once enough polls have failed in a row AND it has
// been silent long enough (failedPollsLostLink), so a dropped packet or a brief WiFi blip does not sound
// an alarm, while a phone that really has gone cannot go unnoticed. A single failed poll still turns the
// tab icon's dot red until the next good answer. raiseLinkAlert ignores a repeat for the same phone, so
// calling it on every failure past the threshold makes no extra noise.
function noteFailedPoll(link) {
  link.failStreak = (link.failStreak || 0) + 1;
  if (failedPollsLostLink(link.failStreak, link.lastOkAt, Date.now())) raiseLinkAlert(link.deviceName, 'stalled');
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

// ---- The Close phone's wake-up (phone-wifi-watch.js) ----
//
// One request is kept held open at the phone; when it writes a line (a bib closed, say) the phone answers
// with it at once and fastIngest stores it and runs the splits print from local data, with no server round
// trip in the way. The poll above carries on regardless as the backstop: a dropped request, an older phone
// build (link.noWait), a race reset. Both move the same delta cursor, only ever forward, and the pending
// store and the server both dedupe by line number, so the two can never double-count a line (nor print a
// slip twice - that is keyed on the close itself).
function startWatch(link) {
  if (link.watching || link.noWait) return;
  link.watching = true;
  runWatch({
    isActive: () => links.get(link.deviceName) === link && link.bridge.isOpen() && !link.connecting,
    getRaceLabel: () => link.raceLabel,
    getSince: raceLabel => Number(localStorage.getItem(directSinceKey(localStorage, link.deviceName, raceLabel)) || '0'),
    wait: (raceLabel, since) => apiLocalWait(link, raceLabel, since),
    ingest: (raceLabel, result) => fastIngest(link, raceLabel, result),
    log: connLog,
  }).then(outcome => {
    link.watching = false;
    if (outcome === 'unsupported') link.noWait = true;
  });
}

async function fastIngest(link, raceLabel, { records }) {
  const session = getSession();
  const username = getUsername();
  if (!session || !username) return;
  const sinceKey = directSinceKey(localStorage, link.deviceName, raceLabel);
  const deviceName = link.deviceName;
  // One at a time per link: two wakes close together must not interleave their cursor moves.
  const run = async () => {
    const stored = await ingestWake({
      records,
      since: Number(localStorage.getItem(sinceKey) || '0'),
      saveLocal: fresh => {
        const lines = fresh.map(toStoredLine);
        recordDeviceContact(username, raceLabel, sanitiseName(deviceName) || deviceName, 'WiFi', maxLineNumber(lines));
        savePendingMobileFile(username, raceLabel, deviceName, deviceName, lines);
      },
      setSince: line => localStorage.setItem(sinceKey, String(Math.max(Number(localStorage.getItem(sinceKey) || '0'), line))),
      refreshLocal: () => refreshLocal?.(),
      pushLater: fresh => {
        // The normal push: to the server (a timeout, so a hung one gives up), acking the phone on success. On
        // success the lines are no longer pending; on failure syncLeg leaves them queued for the flush retry.
        syncLeg(session, username, raceLabel, deviceName, fresh, true, lineNumbers => apiLocalAck(link, raceLabel, lineNumbers))
          .then(leg => {
            if (leg.reset) localStorage.removeItem(sinceKey);
            if (!leg.pending) removePendingLines(username, raceLabel, deviceName, fresh.map(r => r.lineNumber));
          })
          .catch(e => connWarn(`[wifi] "${deviceName}" / ${raceLabel}: background push failed:`, e && e.message ? e.message : e));
      },
    });
    if (stored) {
      link.lastPollStatusText = `Last seen ${nowClock()} — ${stored} record(s) heard at once`;
      connLog(`[wifi] "${deviceName}" / ${raceLabel}: ${stored} record(s) heard at once`);
      changed();
    }
  };
  link.ingestChain = (link.ingestChain || Promise.resolve()).then(run, run);
  await link.ingestChain;
  // A backlog bigger than one page needs nothing more here: the watch asks again from the new cursor, and the
  // phone answers at once while lines past it remain, so the rest arrives page after page with no server wait.
}

// One-way, best-effort: tells the phone which race(s) this browser currently has
// loaded — the offline-safe substitute a Mule phone's own Setup Race picker falls back to when
// it can't reach the real server (see MuleRepository.getAvailableRaces), which that phone also
// relays on to its own nearby peers (phone to phone). Reuses eventCourseLabels (already exported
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

// What to deliver to a phone — one { raceLabel, state } candidate per course (js/constants.js's COURSE),
// each using the progress this browser itself holds for it (js/progress-store.js, so it works with the
// server off-line), plus every device adopted via the Devices tab's own row tick (see
// js/mobile-files-adoption.js). Progress itself has no course of its own — one event covers Seniors AND
// Juniors at once — but a phone's own race folder does once a course is chosen at Start time
// (racemaster-mobile's RaceLabels.kt), so there's no single "the" raceLabel to hand over: the delivery
// legs below pick whichever candidate (if any) matches the phone's own reported raceLabel. Both lists
// are empty when signed out or no event name/date is set yet.
let getLastKnownRaces = () => [];

function currentRaceProgressContext() {
  const session = getSession();
  if (!session) return { currentRaceCandidates: [], adoptedTargets: [] };
  // Same owner-derivation js/progress-sync.js's own pushProgress() uses — session.dataset's own owner,
  // not getUsername() — an admin viewing someone else's dataset must match against THAT owner's logs.
  const [owner] = session.dataset.split('/');
  const stateFor = (raceLabel) => {
    const holder = getProgressHolder(owner, raceLabel);
    return holder && holder.state.logs.size ? holder.state : null;
  };
  const currentRaceCandidates = [COURSE.SENIORS, COURSE.JUNIORS]
    .map(course => {
      const raceLabel = deriveRaceLabel(state.event, course);
      const progressState = raceLabel ? stateFor(raceLabel) : null;
      return progressState ? { raceLabel, state: progressState } : null;
    })
    .filter(Boolean);
  const adoptedTargets = buildAdoptedTargets(getLastKnownRaces() || [], stateFor);
  return { currentRaceCandidates, adoptedTargets };
}

// Progress delivery to the connected phone, and through a Mule to the phones it relays, lives in
// phone-wifi-progress.js (testable on its own); these just bind it to this link's calls. Both are
// best-effort and never throw. The phone's own /status is what it pages from: asking the phone rather
// than remembering what was last pushed means a phone that was reinstalled/cleared, or that got newer
// progress by another route (its own server fetch), is never wrongly skipped or re-sent more than needed.
// A fresh apiLocalStatus read gives the phone's raceLabel (link.raceLabel is only what it was at the last
// poll, and a phone can change race while connected).
async function deliverProgressToPhone(link, phoneStatus = null) {
  let status = phoneStatus;
  if (!status) { try { status = await apiLocalStatus(link); } catch (e) { connWarn('[wifi] progress delivery failed:', e && e.message ? e.message : e); return; } }
  await deliverProgress({
    who: link.deviceName, status, context: currentRaceProgressContext(),
    pushProgress: (raceLabel, envelope) => apiLocalPushProgress(link, raceLabel, envelope),
    readStatus: () => apiLocalStatus(link),
    log: m => connLog(`[wifi] ${m}`), warn: (m, e) => connWarn(`[wifi] ${m}`, e),
  });
}

const forwardedRelayProgress = new Map();

async function forwardProgressToRelayedPhones(link, manifest) {
  await forwardProgress({
    muleName: link.deviceName, manifest, context: currentRaceProgressContext(),
    pushRelay: envelope => apiLocalPushRelayProgress(link, envelope), memory: forwardedRelayProgress,
    log: m => connLog(`[wifi] ${m}`), warn: (m, e) => connWarn(`[wifi] ${m}`, e),
  });
}

// Pushes one leg's records on through the remote-sync machinery (apiPushMobileSync(), falling back to
// savePendingMobileFile() when the server can't be reached) and acks what got through via [ackFn] —
// shared by the direct-race leg and every
// relay-manifest leg below, which differ only in where their records/ack come from. [channel] is what
// the Devices list's Via column then shows: 'WiFi' for the connected phone's own race, "Mule <name>"
// for a device the connected phone is only relaying.
async function syncLeg(session, username, raceLabel, deviceName, records, authoritative, ackFn, channel = 'WiFi') {
  const lines = records.map(toStoredLine);
  // Under the name the SERVER files the device by (sanitised), or the
  // Devices list — which looks the contact up by its file's name — would never find it.
  recordDeviceContact(username, raceLabel, sanitiseName(deviceName) || deviceName, channel, maxLineNumber(lines));
  let pushed, reset = false;
  try {
    const result = await apiPushMobileSync(session.token, raceLabel, deviceName, lines, { authoritative });
    pushed = !result.error;
    // The server replaced its copy of this device with this one: a different race that reused the
    // same label, so what the cursor says we already hold is no longer true — start the leg over.
    reset = pushed && !!result.superseded?.includes(sanitiseName(deviceName));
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
  return { count: lines.length, pending: !pushed, reset };
}

// The delta-sync cursor for a link's own-race leg. Per PHONE as well as per race now: line numbers
// are per device, so two phones in the same race must not share one cursor (the old key was the race
// alone, which was fine while only one phone could be connected). A cursor saved under the old key is
// carried over once, so an upgrade does not re-pull a phone's whole history.
function directSinceKey(store, deviceName, raceLabel) {
  const key = `${SINCE_PREFIX}${deviceName}-${raceLabel}`;
  const oldKey = `${SINCE_PREFIX}${raceLabel}`;
  if (store.getItem(key) == null && store.getItem(oldKey) != null) store.setItem(key, store.getItem(oldKey));
  return key;
}

const relaySinceKey = (originDeviceId, raceLabel) => `${SINCE_PREFIX}relay-${originDeviceId}-${raceLabel}`;

// Forget the delta-sync cursors of one race (every phone's, own or relayed), or all of them when no
// label is given — see forgetCursors(). Called when a pending copy is discarded or a server copy is
// deleted, so a later pull brings the data back instead of only what is newer.
export function resetPhoneCursors(raceLabel = null) {
  return forgetCursors(localStorage, raceLabel, sanitiseName);
}

// A phone whose highest line is below our cursor has had its race reset: pull it from the start.
function rewindIfReset(sinceKey, reportedLastLine, label) {
  const cursor = Number(localStorage.getItem(sinceKey) || '0');
  if (cursorAfterPossibleReset(cursor, reportedLastLine) === cursor) return;
  connLog(`[wifi] ${label}: the phone's last line (${reportedLastLine}) is below our cursor (${cursor}) - its race was reset; pulling from the start`);
  localStorage.removeItem(sinceKey);
}

// Pull every connected phone now — what the Refresh button does when any are connected. Resolves to how
// many phones it asked.
export async function pullAllConnectedPhones(opts) {
  const open = [...links.values()].filter(l => !l.connecting);
  await Promise.all(open.map(l => pullAndSyncLink(l, opts)));
  return open.length;
}

// Pull one phone now (also the poll tick's body).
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
    // still alive" check even when neither leg below finds anything new — the proof the background
    // loop is actually still ticking.
    let reachable = false;
    try { reachable = await apiLocalPing(link); } catch { reachable = false; }
    if (!reachable) {
      // Once, on the transition — this repeats every poll while the phone stays unreachable.
      if (!link.connectionIssue) connError(`[wifi] phone "${link.deviceName}" unreachable (retrying every ${getServerPollIntervalSeconds()}s)`);
      link.connectionIssue = true;
      noteFailedPoll(link);
      link.lastPollStatusText = `Poll failed at ${nowClock()} — phone unreachable (retrying)`;
      if (!silent) showStatus(`Could not reach ${link.deviceName} — check it’s still on the same WiFi network.`, true);
      return;
    }
    if (link.connectionIssue) connLog(`[wifi] phone "${link.deviceName}" reachable again`);
    link.connectionIssue = false;
    if (link.failStreak) { link.failStreak = 0; markLinkRecovered(link.deviceName); }
    link.lastOkAt = Date.now();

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
    // pure-Mule phone's relayed data — see leg 2+ below — never got a chance to sync at all).
    if (link.raceLabel) {
      const sinceKey = directSinceKey(localStorage, link.deviceName, link.raceLabel);
      const deviceName = link.deviceName;
      const raceLabel = link.raceLabel;
      rewindIfReset(sinceKey, phoneStatus?.lastLineNumber, `"${deviceName}" / ${raceLabel}`);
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
    // phone's behalf after pulling it phone-to-phone (LocalHttpServer.kt's relay routes). Without
    // this, a Mule's relayed data would never reach the web app.
    let manifest = [];
    try { manifest = await apiLocalRelayManifest(link); } catch { manifest = []; }
    link.relayCount = manifest.length;
    await forwardProgressToRelayedPhones(link, manifest);
    for (const entry of manifest) {
      const sinceKey = relaySinceKey(entry.originDeviceId, entry.originRaceLabel);
      const deviceName = entry.originDeviceName || entry.originDeviceId;
      // The phone's own "Skip races older than" filtering (PeripheralSyncService.freshRelayManifest) makes
      // this normally redundant against an up-to-date build; kept so an older build, or a different
      // setting on each side, still gets this browser's own threshold honoured.
      if (isRelayedRaceStale({
        ageDays: raceLabelAgeDays(entry.originRaceLabel), staleAfterDays: getRaceStaleAfterDays(),
        reportedLastLine: entry.lastLineNumber, cursor: Number(localStorage.getItem(sinceKey) || '0'),
      })) {
        connLog(`[wifi] skipping relayed race "${entry.originRaceLabel}" for "${deviceName}" (relayed via "${link.deviceName}") - older than the configured stale threshold (${getRaceStaleAfterDays()}d)`);
        continue;
      }
      rewindIfReset(sinceKey, entry.lastLineNumber, `"${deviceName}" / ${entry.originRaceLabel}`);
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
    noteFailedPoll(link);
    link.lastPollStatusText = `Poll failed at ${nowClock()} — ${e.message || 'unknown error'} (retrying)`;
    if (!silent) showStatus(e.message || `Failed to pull from ${link.deviceName}.`, true);
  } finally {
    link.pullInProgress = false;
    changed();
  }
}
