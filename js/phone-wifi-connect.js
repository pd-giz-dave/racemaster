'use strict';

// The WiFi connect/poll/sync engine — TODO.md's "Mule mode tweak": a browser-and-platform-
// agnostic alternative to mule-ble.js's Web Bluetooth path, for when a phone is reachable over
// a WiFi dongle instead (or a browser with no Web Bluetooth support at all). Connects to a
// phone's own local server (racemaster-mobile's LocalHttpServer.kt) via the bridge-popup
// protocol in phone-bridge.js, pulls its history on a timer, and pushes each pull on to the
// remote server exactly the way mule-ble.js's own pullAndSyncConnectedPhone() already does —
// same apiPushMobileSync()/savePendingMobileFile() fallback, just a different way of reaching
// the phone in the first place. Deliberately simpler than mule-ble.js's own retry/backoff logic
// (no BLE-specific connection contention to recover from here) — see this feature's own plan
// doc for why a lighter first cut is the deliberate scope for this phase.
//
// The connect button follows the same remembered-connections pattern as mule-ble.js's own
// "Connect to Phone (bluetooth)…" (see mobile-files-ble.js's onConnectButtonClick/
// getKnownDevices/forgetKnownDevice): a click offers a pick list of previously-connected phones
// (Reconnect/Forget each) plus "Connect to a different phone…"/Cancel, rather than silently
// retrying one single saved connection — that one-saved-connection shape was tried first and
// had no way back to the manual form once a saved phone was still reachable but the wrong one.

import { getSession, getUsername, apiPushMobileSync, savePendingMobileFile } from './storage.js';
import { apiLocalPing, apiLocalStatus, apiLocalGetHistory, apiLocalAck } from './storage.js';
import { apiLocalRelayManifest, apiLocalRelayHistory, apiLocalRelayAck, apiLocalAnnounceRace } from './storage.js';
import { apiLocalPushProgress, apiLocalPushRelayProgress } from './storage.js';
import { sanitiseName } from './mule-ble.js';
import { deliverProgressPages, WIFI_PAGE_RECORDS } from './progress-delivery.js';
import { currentRaceProgressContext } from './views/mobile-files-ble.js';
import { connLog, connWarn, connError } from './connection-log.js';
import { pullLegPages } from './phone-wifi-pages.js';
import { openPhoneBridge, closePhoneBridge, isPhoneBridgeOpen, onPhoneBridgeClosed } from './phone-bridge.js';
import { on, getEl, showStatus, showChoiceDialog } from './ui.js';
import { state } from './state.js';
import { coursesInUse } from './categories.js';
import { eventCourseLabels } from './mobile-files-adoption.js';
import { recordDeviceContact, maxLineNumber, announcementIsCurrent, getServerPollIntervalSeconds } from './mobile-files-shared.js';

const KNOWN_CONNECTIONS_KEY = 'racemaster-phone-wifi-known';
const MAX_KNOWN_CONNECTIONS = 8; // BLE's own known-device list stays naturally bounded by the
// browser's real permission grants; this has no such bound, so cap it the same way the choice
// dialog itself stays scannable at a glance.
const DEFAULT_PORT = 8787;
// The ping period is Mobile Files' own "Poll server every N seconds" setting (shared with the
// server poll — getServerPollIntervalSeconds(), min 1s), read afresh at each reschedule so an
// edit takes effect on the next tick. Unlike a Bluetooth poll this is plain HTTP on the local
// network with no radio shared with anything else, so a short period is cheap. The poll is also
// the loop's slowest-to-react step once the phone has pulled something: the ack it sends is what
// starts the confirmation back to the leaf phone, which only keeps its link open for a few
// seconds after the pull — so a long period here delays that hand-back.
const pollIntervalMs = () => getServerPollIntervalSeconds() * 1000;

let renderAll = null;
let pollTimer = null;
let connection = null; // { address, port, token, deviceName, raceLabel }
let pullInProgress = false;

// HH:MM:SS only, same as mobile-files-ble.js's own nowClock — the poll-status line below is a
// glance at "when did this last check in", not millisecond precision.
function nowClock() {
  return new Date().toTimeString().slice(0, 8);
}

// Mirrors mobile-files-ble.js's own lastPollStatusText/updatePollStatus/pollCount/connectionIssue
// pattern exactly (same reasoning: a persistent "is this link actually still alive" line, distinct
// from showStatus()'s own toast which auto-clears after ~10s and, for a silent/empty auto-poll
// tick, was never shown at all) — the WiFi link had no equivalent of its own until now, so a dead
// connection (phone's local server killed, WiFi dropped) looked identical on screen to a live one
// quietly finding nothing new.
let lastPollStatusText = '';
let pollCount = 0;
let connectionIssue = false;
// Set alongside pollCount's own reset, in connectAndRemember() — survives connection being set
// back to null on disconnect (any path: the Disconnect button, the phone going unresponsive, or
// the bridge closing on its own) so the leftover "Disconnected from ... after N pings" line below
// still names which phone it was, instead of going anonymous right when it's most useful: a
// reminder of which phone to reconnect to.
let lastDeviceName = '';

function updatePollStatus(text) {
  const el = getEl('phone-wifi-poll-status');
  if (!el) return;
  el.textContent = text || '';
  el.hidden = !text;
}

function updatePollIntervalLine() {
  const el = getEl('phone-wifi-poll-interval');
  if (!el) return;
  if (isPhoneBridgeOpen()) {
    const suffix = pullInProgress ? ' — polling…' : '';
    el.textContent = `Pinging every ${getServerPollIntervalSeconds()}s`
      + ` — ${pollCount} ping${pollCount === 1 ? '' : 's'}${suffix}`;
    el.hidden = false;
  } else {
    if (pollCount > 0) {
      el.textContent = `Disconnected from ${lastDeviceName} after ${pollCount} ping${pollCount === 1 ? '' : 's'}`;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
    lastPollStatusText = '';
    updatePollStatus(null);
  }
}

export function initPhoneWifi({ renderAll: r }) {
  renderAll = r;
}

// Identifies a remembered phone by its own deviceName (stable — set once on the phone and
// persisted there, see SettingsRepository.getOrCreateDeviceName) rather than address:port —
// a DHCP-leased address can change between sessions, which with an address-keyed identity
// produced a second entry for the same phone under its new IP instead of updating the existing
// one. Falls back to address:port only for the (never normally reached) case of a connection
// remembered without a deviceName at all.
const connectionKey = c => c.deviceName || `${c.address}:${c.port}`;

function loadKnownConnections() {
  let list;
  try { list = JSON.parse(localStorage.getItem(KNOWN_CONNECTIONS_KEY) || '[]'); } catch { list = []; }
  // Self-heals a list saved before connectionKey was keyed on deviceName (or any other way
  // duplicates crept in) — collapses to one entry per phone, keeping the most-recently-used
  // (earliest) occurrence, and persists the cleaned-up result so this only has to run once.
  const seen = new Set();
  const deduped = list.filter(c => {
    const key = connectionKey(c);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (deduped.length !== list.length) saveKnownConnections(deduped);
  return deduped;
}

function saveKnownConnections(list) {
  try { localStorage.setItem(KNOWN_CONNECTIONS_KEY, JSON.stringify(list)); } catch { /* best effort only */ }
}

// Upserts on every successful connect — moves the phone to the front so the list reads
// most-recently-used first, same as a real "recent" list.
function rememberConnection(conn) {
  const key = connectionKey(conn);
  const list = loadKnownConnections().filter(c => connectionKey(c) !== key);
  list.unshift({ address: conn.address, port: conn.port, token: conn.token, deviceName: conn.deviceName || null });
  saveKnownConnections(list.slice(0, MAX_KNOWN_CONNECTIONS));
}

function forgetKnownConnection(conn) {
  const key = connectionKey(conn);
  saveKnownConnections(loadKnownConnections().filter(c => connectionKey(c) !== key));
}

function updateButtonLabel() {
  const btn = getEl('btn-connect-phone-wifi');
  if (!btn) return;
  const name = connection?.deviceName || connection?.address;
  btn.textContent = isPhoneBridgeOpen()
    ? (connectionIssue ? `⚠ ${name} not responding — Disconnect?` : `Disconnect (${name})`)
    : 'Connect to Phone (WiFi)…';
  updatePollIntervalLine();
}

function showForm(show) {
  const form = getEl('phone-wifi-form');
  if (form) form.hidden = !show;
}

function showNewConnectionForm() {
  const address = getEl('phone-wifi-address');
  const port = getEl('phone-wifi-port');
  const token = getEl('phone-wifi-token');
  if (address) address.value = '';
  if (port) port.value = DEFAULT_PORT;
  if (token) token.value = '';
  showForm(true);
  address?.focus();
}

// Returns { raceLabel, deviceName } (the phone's own reported active race and device name —
// deviceName null never happens in practice, raceLabel null just means no race is active right
// now) — throws if the phone is unreachable or the token is wrong. apiLocalPing ignores the
// token entirely (see its own doc in storage.js) so it only rules out "phone unreachable";
// apiLocalStatus is the first call that actually exercises the token, and throws its own
// specific message on a 401.
async function tryConnect(address, port, token) {
  await openPhoneBridge(address, port);
  let reachable = false;
  try { reachable = await apiLocalPing(token); } catch { reachable = false; }
  if (!reachable) {
    closePhoneBridge();
    throw new Error('Could not reach the phone at this address — check it’s on the same WiFi network.');
  }
  try {
    const status = await apiLocalStatus(token);
    return { raceLabel: status.raceLabel || null, deviceName: status.deviceName || null };
  } catch (e) {
    closePhoneBridge();
    throw e;
  }
}

async function connectAndRemember(address, port, token) {
  showStatus(`Connecting to ${address}…`);
  try {
    const { raceLabel, deviceName } = await tryConnect(address, port, token);
    connection = { address, port, token, deviceName, raceLabel };
    rememberConnection(connection);
    pollCount = 0;
    lastDeviceName = deviceName || address;
    connectionIssue = false;
    showForm(false);
    updateButtonLabel();
    startAutoPoll();
    connLog(`[wifi] connected to "${deviceName || address}" at ${address}:${port} (race "${raceLabel || ''}")`);
    showStatus(`Connected to ${deviceName || address}.`);
  } catch (e) {
    connError(`[wifi] connect to ${address}:${port} failed:`, e);
    showStatus(e.message || 'Could not connect to the phone.', true);
  }
}

async function onConnectButtonClick() {
  if (isPhoneBridgeOpen()) {
    const name = connection?.deviceName || connection?.address;
    closePhoneBridge();
    connection = null;
    connectionIssue = false; // moot once the link has formally ended
    updateButtonLabel();
    stopAutoPoll();
    connLog(`[wifi] disconnected from "${name}" after ${pollCount} ping${pollCount === 1 ? '' : 's'}`);
    showStatus(`Disconnected from ${name} after ${pollCount} ping${pollCount === 1 ? '' : 's'}.`);
    return;
  }

  // Loops rather than returning after a Forget click — mirrors mobile-files-ble.js's own
  // onConnectButtonClick: forgetting a stale entry is usually a step on the way to picking a
  // different phone, not the end of the interaction.
  let known = loadKnownConnections();
  while (known.length) {
    const choices = known.map(c => ({
      label: c.deviceName || c.address,
      buttons: [
        { label: 'Reconnect', value: { reconnect: c } },
        { label: 'Forget', value: { forget: c }, danger: true },
      ],
    }));
    choices.push({ label: 'Connect to a different phone…', value: { other: true }, inline: true });
    const picked = await showChoiceDialog('Connect to which phone?', choices, { vertical: true });
    if (picked === null) { showStatus('Cancelled.'); return; }
    if (picked.forget) {
      forgetKnownConnection(picked.forget);
      known = known.filter(c => connectionKey(c) !== connectionKey(picked.forget));
      continue;
    }
    if (picked.other) break;
    await connectAndRemember(picked.reconnect.address, picked.reconnect.port, picked.reconnect.token);
    return;
  }
  showNewConnectionForm();
}

async function onSaveFormClick() {
  const address = getEl('phone-wifi-address')?.value.trim();
  const port = parseInt(getEl('phone-wifi-port')?.value, 10) || DEFAULT_PORT;
  const token = getEl('phone-wifi-token')?.value.trim();
  if (!address || !token) {
    showStatus('Enter the phone’s address and token (shown on its own “Connect via WiFi” screen).', true);
    return;
  }
  await connectAndRemember(address, port, token);
}

function onCancelFormClick() {
  showForm(false);
}

function stopAutoPoll() {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
}

function startAutoPoll() {
  stopAutoPoll();
  pollTimer = setTimeout(pollTick, pollIntervalMs());
}

async function pollTick() {
  try {
    await pullAndSyncConnectedPhone({ silent: true });
  } finally {
    if (isPhoneBridgeOpen()) pollTimer = setTimeout(pollTick, pollIntervalMs());
  }
}

// Mirrors mule-ble.js's own pullFromConnectedPhone()'s wire-shape conversion exactly (BLE's
// SyncRecord — raw epoch timestampMillis — into the same shape server.js stores) since this
// device's local API deliberately speaks the identical SyncRecord shape — see
// LocalServerProfile.kt's own doc for why.
function formatTimestamp(epochMillis) {
  const d = new Date(epochMillis);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function toStoredLine(r) {
  return {
    action: r.action,
    bibNumber: r.bibNumber ?? null,
    splitTime: r.splitTime ?? null,
    splitNumber: r.splitNumber ?? null,
    lineNumber: r.lineNumber,
    refLineNumber: r.refLineNumber ?? null,
    note: r.note ?? null,
    timestamp: formatTimestamp(r.timestampMillis),
  };
}

// One-way, best-effort: tells the connected phone which race(s) this browser currently has
// loaded — the offline-safe substitute a Mule phone's own Setup Race picker falls back to when
// it can't reach the real server (see MuleRepository.getAvailableRaces), which that phone also
// relays on over Bluetooth to its own nearby peers. Reuses eventCourseLabels (already exported
// from mobile-files-adoption.js for the device-adoption tick) rather than re-deriving per-course
// labels by hand — exactly the same label set progress-sync.js already pushes progress for, per
// course in use. Silently does nothing with no event name/date yet, or no course in use (an
// empty label list) — not an error, just nothing to announce this tick. Never throws — a failed
// announce is no worse than one this tick simply didn't happen; the next tick retries it.
async function announceCurrentRace(phoneStatus = null) {
  const labels = eventCourseLabels(state.event, coursesInUse());
  if (!labels.length) return;
  const races = labels.map(raceLabel => ({ raceLabel, raceName: state.event.name, raceDate: state.event.date }));
  // Only what differs from what the phone says it holds: the same list sent every poll moves nothing
  // the phone does not already have. A phone that does not report it (older build) gets it as before.
  if (phoneStatus && announcementIsCurrent(phoneStatus.announcedRaces, races)) return;
  try {
    await apiLocalAnnounceRace(connection.token, races);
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
// (connection.raceLabel is only what it was at connect time, and a phone can change race while
// connected). Best-effort and never throws, same as announceCurrentRace - a failed push is no
// worse than one this tick simply didn't make; the next tick resumes from what the phone reports.
// Skipped silently when nothing matches (not signed in, no event name/date, no progress held for
// the phone's race, phone has no race yet).
async function deliverProgressToPhone(phoneStatus = null) {
  try {
    const { currentRaceCandidates } = currentRaceProgressContext();
    if (!currentRaceCandidates.length) {
      connLog('[wifi] progress: nothing to deliver - no progress held here (signed out, no event name/date, or nothing entered yet)');
      return;
    }
    const status = phoneStatus ?? await apiLocalStatus(connection.token);
    const phoneRaceLabel = sanitiseName(status.raceLabel || '');
    const match = phoneRaceLabel ? currentRaceCandidates.find(c => c.raceLabel === phoneRaceLabel) : null;
    const who = connection.deviceName || connection.address;
    if (!match) {
      connLog(`[wifi] progress: "${who}"'s own race ("${status.raceLabel || ''}") doesn't match any currently loaded race - not delivering`);
      return;
    }
    const r = await deliverProgressPages({
      state: match.state, vector: status.progressVector, maxRecords: WIFI_PAGE_RECORDS,
      send: async (envelope) => {
        if (!(await apiLocalPushProgress(connection.token, status.raceLabel, envelope))) throw new Error('phone rejected the progress delivery');
      },
      readVector: async () => {
        try { return (await apiLocalStatus(connection.token)).progressVector ?? ''; } catch { return null; }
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

async function forwardProgressToRelayedPhones(manifest) {
  if (!manifest.length) return;
  try {
    const { currentRaceCandidates } = currentRaceProgressContext();
    if (!currentRaceCandidates.length) {
      connLog(`[wifi] progress: "${connection.deviceName || connection.address}" relays ${manifest.length} device(s) but no progress is held here - nothing to forward`);
      return;
    }
    for (const entry of manifest) {
      const label = sanitiseName(entry.originRaceLabel || '');
      const match = label ? currentRaceCandidates.find(c => c.raceLabel === label) : null;
      if (!match) continue;
      const who = entry.originDeviceName || entry.originDeviceId;
      const key = `${connection.deviceName || connection.address}|${entry.originDeviceId}`;
      const r = await deliverProgressPages({
        state: match.state, vector: entry.progressVector ?? forwardedRelayProgress.get(key) ?? {},
        maxRecords: WIFI_PAGE_RECORDS, extra: { targetDeviceId: entry.originDeviceId },
        send: async (envelope) => {
          if (!(await apiLocalPushRelayProgress(connection.token, envelope))) throw new Error(`phone rejected the relay forward for "${who}"`);
        },
      });
      forwardedRelayProgress.set(key, r.vector);
      if (!r.sentPages) connLog(`[wifi] progress: relayed "${who}" already forwarded the latest - skipping`);
      else connLog(`[wifi] progress: forwarded ${r.sentRecords} record(s) in ${r.sentPages} page(s) for relayed "${who}" via "${connection.deviceName || connection.address}"`);
    }
  } catch (e) {
    connWarn('[wifi] relay progress forward failed:', e && e.message ? e.message : e);
  }
}

// Pushes one leg's records on through the existing remote-sync machinery (same
// apiPushMobileSync()/savePendingMobileFile() fallback mule-ble.js's own pullAndSyncConnectedPhone
// already uses) and acks what got through via [ackFn] — shared by the direct-race leg and every
// relay-manifest leg below, which differ only in where their records/ack come from.
async function syncLeg(session, username, raceLabel, deviceName, records, authoritative, ackFn) {
  const lines = records.map(toStoredLine);
  recordDeviceContact(username, raceLabel, deviceName, 'WiFi', maxLineNumber(lines));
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

export async function pullAndSyncConnectedPhone({ silent = false } = {}) {
  if (pullInProgress || !isPhoneBridgeOpen() || !connection) return;
  const session = getSession();
  const username = getUsername();
  if (!session || !username) {
    if (!silent) showStatus('Sign in on the Datasets page first.', true);
    return;
  }
  pullInProgress = true;
  pollCount++; // counts this attempt, whatever its outcome — see its own doc
  updateButtonLabel();
  try {
    // A deliberate ping, ahead of any data call — what makes this tick a genuine "is the link
    // still alive" check even when neither leg below finds anything new, rather than the WiFi
    // connection having no equivalent at all of mobile-files-ble.js's own "proof the background
    // loop is actually still ticking" status line.
    let reachable = false;
    try { reachable = await apiLocalPing(connection.token); } catch { reachable = false; }
    if (!reachable) {
      // Once, on the transition — this repeats every poll while the phone stays unreachable.
      if (!connectionIssue) connError(`[wifi] phone "${connection.deviceName || connection.address}" unreachable (retrying every ${getServerPollIntervalSeconds()}s)`);
      connectionIssue = true;
      lastPollStatusText = `Poll failed at ${nowClock()} — phone unreachable (retrying)`;
      updatePollStatus(lastPollStatusText);
      if (!silent) showStatus('Could not reach the phone — check it’s still on the same WiFi network.', true);
      return;
    }
    if (connectionIssue) connLog(`[wifi] phone "${connection.deviceName || connection.address}" reachable again`);
    connectionIssue = false;

    // Best-effort, not counted in totalLegs below — this isn't a device-file sync, just this
    // browser telling the phone what it currently has loaded (see announceCurrentRace's own doc).
    // One status read serves both: what the phone last heard from us (to skip an unchanged
    // announcement) and what it holds of the progress (to page from).
    let phoneStatus = null;
    try { phoneStatus = await apiLocalStatus(connection.token); } catch { phoneStatus = null; }
    await announceCurrentRace(phoneStatus);
    await deliverProgressToPhone(phoneStatus);

    let totalPushed = 0, totalPending = 0, totalLegs = 0;

    // Leg 1: the mule's own directly-run race. connection.raceLabel is null for a phone running
    // pure Mule Mode with no race of its own (see tryConnect's own doc) — this leg is simply
    // skipped in that case now, rather than aborting the whole pull the way the old code did
    // (confirmed in the field 2026-12-02: that abort meant a connected pure-Mule phone's own
    // BLE-relayed data — see leg 2+ below — never got a chance to sync at all).
    if (connection.raceLabel) {
      const sinceKey = `racemaster-phone-wifi-since-${connection.raceLabel}`;
      const deviceName = connection.deviceName || connection.address;
      const leg = await pullLegPages({
        sinceKey,
        fetchPage: since => apiLocalGetHistory(connection.token, connection.raceLabel, since),
        syncPage: records => syncLeg(
          session, username, connection.raceLabel, deviceName, records, true,
          lineNumbers => apiLocalAck(connection.token, connection.raceLabel, lineNumbers),
        ),
        store: localStorage, warn: connWarn, label: `"${deviceName}" / ${connection.raceLabel}`,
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
    try { manifest = await apiLocalRelayManifest(connection.token); } catch { manifest = []; }
    await forwardProgressToRelayedPhones(manifest);
    for (const entry of manifest) {
      const sinceKey = `racemaster-phone-wifi-since-relay-${entry.originDeviceId}-${entry.originRaceLabel}`;
      const deviceName = entry.originDeviceName || entry.originDeviceId;
      let leg;
      try {
        leg = await pullLegPages({
          sinceKey,
          fetchPage: since => apiLocalRelayHistory(connection.token, entry.originDeviceId, entry.originRaceLabel, since),
          syncPage: records => syncLeg(
            session, username, entry.originRaceLabel, deviceName, records, false,
            lineNumbers => apiLocalRelayAck(connection.token, entry.originDeviceId, entry.originRaceLabel, lineNumbers),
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

    lastPollStatusText = totalLegs === 0
      ? `Last seen ${nowClock()} — nothing new`
      : `Last seen ${nowClock()} — ${totalPushed + totalPending} record(s) across ${totalLegs} device file${totalLegs === 1 ? '' : 's'}`
        + (totalPending > 0 ? `, ${totalPending} saved locally (server unreachable)` : ' — synced to the server');
    updatePollStatus(lastPollStatusText);
    connLog(`[wifi] poll: ${lastPollStatusText}`);
    if (totalLegs > 0) {
      await renderAll?.();
      if (!silent) showStatus(lastPollStatusText, totalPending > 0);
    } else if (!silent) {
      showStatus('Nothing new from the phone.');
    }
  } catch (e) {
    if (!connectionIssue) connError('[wifi] poll failed:', e);
    else connWarn('[wifi] poll failed again:', e && e.message ? e.message : e);
    connectionIssue = true;
    lastPollStatusText = `Poll failed at ${nowClock()} — ${e.message || 'unknown error'} (retrying)`;
    updatePollStatus(lastPollStatusText);
    if (!silent) showStatus(e.message || 'Failed to pull from the phone.', true);
  } finally {
    pullInProgress = false;
    updateButtonLabel();
  }
}

export function wirePhoneWifiControls() {
  on('btn-connect-phone-wifi', 'click', onConnectButtonClick);
  on('btn-phone-wifi-save', 'click', onSaveFormClick);
  on('btn-phone-wifi-cancel', 'click', onCancelFormClick);
  onPhoneBridgeClosed(() => {
    connError(`[wifi] bridge window closed — disconnected from "${connection?.deviceName || connection?.address || 'phone'}"`);
    connection = null;
    connectionIssue = false;
    updateButtonLabel();
    stopAutoPoll();
  });
  updateButtonLabel();
}
