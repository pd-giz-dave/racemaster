'use strict';

import { connLog, connWarn, connError } from './connection-log.js';
import { deliverProgressPages, BLE_PAGE_RECORDS } from './progress-delivery.js';
import { ACK_CHAR_UUID, CONTROL_CHAR_UUID, DATA_CHAR_UUID, DEVICE_INFO_CHAR_UUID, MULE_MODE_MARKER_SERVICE_UUID, NOTIFY_SETTLE_MS, PROGRESS_CHAR_UUID, SERVICE_UUID, WEB_DEVICE_ID, collectDataStream, decodeJson, encodeJson, toStoredLine } from './ble-wire.js';
import { adoptionFields, adoptionTargetFor, advanceLastPulledLineNumber, forgetKnownDevice, getLastPulledLineNumber, getRaceStaleAfterDays, isRaceLabelStale, loadKnownDevices, rememberDevice, resetLastPulledLineNumber, sanitiseName } from './ble-stores.js';

// Public names other modules import from here, now defined in the split-out modules above.
export { getRaceStaleAfterDays, setRaceStaleAfterDays, raceLabelAgeDays, sanitiseName, resetLastPulledLineNumber, resetAllLastPulledLineNumbers, forgetKnownDevice, adoptionTargetFor, adoptionFields } from './ble-stores.js';
export { formatTimestamp, toStoredLine } from './ble-wire.js';

// Web Bluetooth client for racemaster-mobile's "Mule Mode" BLE sync (see
// ~/racemaster-mobile's MuleGattProfile.kt) — every racemaster-mobile phone runs a GATT
// peripheral advertising this same service so another phone (a "Mule") can pull its history
// with no network involved. This lets the RaceMaster web app act as that Mule directly, for
// use in the field with no internet access at all.
//
// Requires a secure context (HTTPS, or http://localhost) and a browser that supports Web
// Bluetooth (desktop Chrome/Edge, Android Chrome — not Firefox or Safari/iOS).
//
// This file holds the connection state and the connect/disconnect/pull logic. The GATT UUIDs,
// JSON encode/decode and notify-stream collector live in ble-wire.js; the localStorage bookkeeping
// (stale-race threshold, delta-sync cursor, known devices, adoption helpers) in ble-stores.js.
// Names other modules import from here are re-exported below, so those importers are unchanged.

export function isBluetoothAvailable() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth;
}

// ---- Logging ----
//
// Gated by the shared "Connection logging" switch (see connection-log.js's own doc) — routine
// tracing (bleLog/bleWarn: chunk counts, retry attempts, request details) is off by default so a
// normal field session's console stays quiet, while a genuine failure (bleError) is never gated.
const bleLog = connLog;
const bleWarn = connWarn;
const bleError = connError;

// ---- Connection state ----
//
// Kept alive across a connect click and one or more pulls, rather than connect-pull-
// disconnect in one shot, so the UI can show "Disconnect from <device>" while connected and
// let the user explicitly end the session.

let connectedDevice = null; // BluetoothDevice
let connectedInfo   = null; // last-read DeviceInfo
let disconnectListener = null;
let deliberateDisconnect = false; // set just before disconnectPhone()'s own .gatt.disconnect() call

// When the link last actually ended (deliberate or not — see forgetConnection() below, which
// sets this) — connectAndVerify() waits out the rest of RECONNECT_COOLDOWN_MS from this before
// its own first gatt.connect() attempt. 0 (i.e. "long ago") until the first disconnect ever
// happens, so a device's very first connect is never delayed by this.
let lastDisconnectAt = 0;

// Cached relay manifest — see pullFromConnectedPhone's own doc for why this exists. Reset
// alongside connectedDevice/connectedInfo in forgetConnection() below, same lifecycle: a fresh
// connection should never reuse a manifest fetched from a previous one.
let cachedRelayEntries = null;    // RelayManifestEntry[] | null
let cachedRelayManifestKey = null; // the value relayManifestCacheKey() returned when the cache above was fetched

// True only for the brief window between pullFromConnectedPhone()'s own withGattRecovery()
// issuing its recovery disconnect and the resulting reconnect actually completing (see
// withGattRecovery's own doc). That disconnect still fires the exact same 'gattserverdisconnected'
// event a genuine drop does — Web Bluetooth gives no other way to end a link — so a caller
// registered via onDisconnect() needs this to tell "just an internal mid-pull recovery, the
// session is continuing" apart from "the connection actually, meaningfully ended". mobile-files.js's
// own onBleDisconnected checks this first and skips its own stopAutoPull()/UI-reset entirely when
// it's set, leaving the recovery to finish quietly rather than tearing down the whole session for
// what both sides already expect to be a few-second blip.
let recoveringGattOperation = false;
export function isRecoveringGattOperation() {
  return recoveringGattOperation;
}

export function isConnected() {
  return !!connectedDevice?.gatt?.connected;
}

export function getConnectedDeviceName() {
  return connectedInfo ? (connectedInfo.deviceName || connectedInfo.deviceId) : null;
}

// The phone reports how often it wants to be re-polled (DeviceInfo.pollIntervalMs — see
// MuleGattProfile.RECOMMENDED_POLL_INTERVAL_MS on the racemaster-mobile side), so that cadence
// lives in exactly one place instead of being separately hardcoded/guessed here too. Falls back
// to the same 10s default an old, already-installed phone build predates this field with —
// DeviceInfo is JSON, so a missing field just comes through as undefined, never a parse error.
const DEFAULT_POLL_INTERVAL_MS = 10_000;

export function getRecommendedPollIntervalMs() {
  return connectedInfo?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
}

// Read-only snapshot of the connected phone's own last-read DeviceInfo — refreshed at connect
// time (connectAndVerify) and again on every pullFromConnectedPhone() call, same source
// getConnectedDeviceName()/getRecommendedPollIntervalMs() above already read from. Exposed as a
// whole object (rather than one getter per field, the way those two do) so a caller like
// mobile-files.js's poll-status display can surface relayCount — how many other devices this
// phone is currently relaying data for — without this file needing its own dedicated getter for
// every individual DeviceInfo field callers might eventually want to echo.
export function getConnectedDeviceInfo() {
  return connectedInfo;
}

// Registers a callback fired whenever the connection ends, whether from disconnectPhone()
// below or the phone dropping out of range/turning off — the one true place the UI needs to
// revert its "Disconnect from X" button back to "Connect to Phone (bluetooth)...". Called with
// wasDeliberate: true for a disconnectPhone()-triggered end, false for an unexpected drop —
// computed fresh here from deliberateDisconnect every time this fires, so the caller doesn't
// need its own parallel "was this expected" bookkeeping that could drift out of sync with it.
export function onDisconnect(callback) {
  disconnectListener = callback;
}

// A deliberately dumb function — no auto-reconnect (see abandonConnection() below for why that
// was removed). Just clears connection state and reports what happened. Does NOT forget the
// device on an unexpected drop any more than a deliberate one does (see rememberDevice's own doc
// on KNOWN_DEVICES_KEY for the full reasoning) — the single most common "unexpected drop" this
// app actually sees in the field is a mule going briefly out of Bluetooth range, which is
// routine, not evidence of anything wrong with the remembered identity. Forgetting on every such
// drop forced a full re-pick through the browser's slow native picker (tens of seconds) for
// something that would very likely have reconnected instantly via the known-device shortcut.
// Connect-time failures (GATT_CONNECT_ATTEMPTS exhausted, or DEVICE_INFO_ATTEMPTS exhausted
// against a device that stayed connected the whole time) still forget it themselves — that
// safety net is what actually catches a genuinely stale identity (e.g. Android's BLE address
// rotation), one extra failed attempt away, not an eager guess made the instant any drop occurs.
function forgetConnection() {
  const wasDeliberate = deliberateDisconnect;
  deliberateDisconnect = false;
  const name = getConnectedDeviceName() || 'unknown device'; // captured before connectedInfo is cleared below
  bleLog(`[mule-ble] gattserverdisconnected fired for "${name}" (wasDeliberate=${wasDeliberate})`);
  connectedDevice = null;
  connectedInfo = null;
  cachedRelayEntries = null;
  cachedRelayManifestKey = null;
  lastDisconnectAt = Date.now(); // see RECONNECT_COOLDOWN_MS's own doc
  disconnectListener?.(wasDeliberate);
}

// [reason] is purely for this function's own log line — it's called both from the operator's
// own "Disconnect from X" click (the default, genuinely manual wording) and internally by
// callers like abandonConnection() that end the connection programmatically for their own
// reasons; logging every call as "manual disconnect requested" regardless made an automatic
// abandon read as if the operator had clicked something they hadn't.
export function disconnectPhone(reason = 'manual disconnect requested') {
  bleLog(`[mule-ble] ===== ${reason} for "${getConnectedDeviceName() || 'unknown device'}" =====`);
  if (!connectedDevice?.gatt?.connected) return; // nothing live to disconnect
  // Only set once we know .gatt.disconnect() below will actually fire — forgetConnection() is
  // what resets this back to false, so setting it with no real event ever coming (e.g. called
  // after the link had already silently dropped, or from the "declined the confirm dialog"
  // path while the phone dropped out during that wait) would leave it stuck true forever,
  // misclassifying the *next* genuinely unexpected disconnect as deliberate too.
  deliberateDisconnect = true;
  connectedDevice.gatt.disconnect(); // triggers 'gattserverdisconnected' → forgetConnection()
}

// Called by a caller (mobile-files.js's own repeated-pull-failure watchdog) that's independently
// decided a persistently failing connection is unrecoverable, and given up trying — an earlier
// version of this tried to force a disconnect+reconnect automatically instead, but that turned
// out to only reliably work via a genuine, fresh, human-initiated disconnect+reconnect; fighting
// to reproduce that automatically (GATT service-discovery caching, races between this app's own
// recovery attempt and the browser's own event firing again mid-attempt) added a lot of
// complexity for something that, confirmed in the field, doesn't actually recover on its own.
// So: don't try. Just end the connection cleanly — a deliberate reconnect through the known-device
// shortcut or the picker is what's proven to actually work. Does NOT forget the device any more
// (see forgetConnection's own doc for the full reasoning) — a persistently failing connection
// while nominally still connected is, in the field, most often the same "mule briefly out of
// range" case that doc already covers, not confirmation the remembered identity has gone stale.
export function abandonConnection() {
  bleWarn(`[mule-ble] abandoning a persistently failing connection to "${getConnectedDeviceName() || 'unknown device'}" — leaving reconnection to a fresh, manual Connect to Phone (bluetooth)...`);
  disconnectPhone('abandoning a persistently failing connection');
}

// Kept deliberately small per write — unlike the DATA characteristic's notifications (which
// *have* to be chunked, since a GATT notification is hard-capped at the negotiated MTU with no
// protocol-level fallback), a write can in principle carry more via the stack's own queued/
// long-write support, but that's exactly the kind of stack-dependent behavior this shouldn't
// gamble on: Android's GATT server calls sendResponse(GATT_SUCCESS) unconditionally in
// onCharacteristicWriteRequest, whether or not the JSON actually decoded on its end (see
// PeripheralSyncService.kt) — a write that's silently too large for the link to carry reliably
// would report success here and simply never mark anything synced, with no error anywhere to
// see. The phone treats every separate ack write as its own complete, independent AckPayload,
// so sending several small ones is fully protocol-compatible, not a hack.
const ACK_BATCH_SIZE = 10;

// [ackedOrigins]: one { originDeviceId, originRaceLabel, lineNumbers } group per pull leg — a
// null originDeviceId/originRaceLabel means the connected phone's own race, not a relay; see
// AckedOrigin's own doc in racemaster-mobile's MuleGattProfile.kt. A single ack write must never
// merge two different origins' line numbers into one flat list (CP1's line 5 and CP2's line 5 are
// unrelated records), so batching flattens to (origin, lineNumber) pairs and regroups per chunk,
// mirroring MulePullClient.ackBatches on the phone side, rather than just slicing a flat array.
async function sendSinkAck(service, ackedOrigins) {
  // Aggregated across every leg this pull touched (own race + however many relay origins), so
  // there's no single per-leg label to echo the way the pull functions below have — but it's
  // always sent to whichever phone this connection actually is, which is exactly as useful here.
  const name = getConnectedDeviceName() || 'unknown device';
  const ackChar = await service.getCharacteristic(ACK_CHAR_UUID);
  const flat = ackedOrigins.flatMap(o => o.lineNumbers.map(lineNumber => (
    { originDeviceId: o.originDeviceId, originRaceLabel: o.originRaceLabel, lineNumber }
  )));
  for (let i = 0; i < flat.length; i += ACK_BATCH_SIZE) {
    const chunk = flat.slice(i, i + ACK_BATCH_SIZE);
    const grouped = new Map();
    for (const { originDeviceId, originRaceLabel, lineNumber } of chunk) {
      const key = `${originDeviceId ?? ''}\u0000${originRaceLabel ?? ''}`;
      if (!grouped.has(key)) grouped.set(key, { originDeviceId, originRaceLabel, lineNumbers: [] });
      grouped.get(key).lineNumbers.push(lineNumber);
    }
    try {
      await ackChar.writeValueWithResponse(encodeJson({
        deviceId: WEB_DEVICE_ID,
        ackedOrigins: [...grouped.values()],
        deviceName: 'RaceMaster (web)',
        isSink: true,
      }));
      bleLog(`[mule-ble] sent sink ack to "${name}" for ${chunk.length} record(s)`);
    } catch (e) {
      // Previously swallowed with zero logging — non-fatal to the pull itself (the caller
      // already has the data either way), but a silently-failing ack write here is exactly
      // what "records reach the web app fine but never turn green on the phone" looks like,
      // so this needs to be visible rather than invisible-by-design.
      bleError(`[mule-ble] sink ack write failed for "${name}", batch of ${chunk.length} record(s) — phone will still show them as unsynced`, e);
    }
  }
}

// Kept deliberately small per write, same reasoning as ACK_BATCH_SIZE's own doc just above — no
// requestMtu()-equivalent exists in Web Bluetooth for page JS to call or query, so this can't size
// itself to the actual negotiated link the way a native app could. Unlike ACK's small fixed
// batches though, a race's full progress.json can be far larger than one write, so this needs
// real multi-write chunking, not just "one write per logical batch."
const PROGRESS_CHUNK_SIZE_BYTES = 400;

// Where each relayed phone is believed to be after what was last forwarded for it via a Mule, keyed
// "<mule deviceId>|<relayed deviceId>[|adopt]" -> a progress vector - see pullFromConnectedPhone's
// relay-forward legs. Only a fallback: when the Mule's relay manifest reports the relayed phone's
// own vector (RelayManifestEntry.progressVector) that is used instead, since it is the phone's
// own word for what it holds. In-memory only.
const forwardedRelayProgress = new Map();

// Writes [progress] (a {raceName, raceDate, timingMethod, generatedAt, entries} object, exactly
// the folded view's shape — see foldView() in progress-log.js) to the phone's PROGRESS characteristic as a sequence of small
// writes terminated by a single 0x00 byte — the reverse-direction twin of collectDataStream's own
// framing (see its own doc: "concatenated until a single 0x00 byte marks the end"). The phone
// reassembles these the same way this file reassembles a DATA notify stream, just receiving
// ordinary characteristic writes instead of notifications.
async function deliverProgress(service, progress) {
  const progressChar = await service.getCharacteristic(PROGRESS_CHAR_UUID);
  const bytes = encodeJson(progress);
  for (let i = 0; i < bytes.length; i += PROGRESS_CHUNK_SIZE_BYTES) {
    await progressChar.writeValueWithResponse(bytes.slice(i, i + PROGRESS_CHUNK_SIZE_BYTES));
  }
  await progressChar.writeValueWithResponse(new Uint8Array([0]));
}

// Deterministically identifies one "give me your data since X" ask, mirroring
// MulePullClient.kt's own computeRequestKey exactly (same scheme, same field order) so the two
// clients stay wire-compatible — see that function's own doc for the full reasoning (why
// deterministic rather than a fresh random value per call: a random key could never collide
// with itself, so could never actually get deduped by the phone's response cache). Scoped to
// WEB_DEVICE_ID so this web client's own request never collides with a different phone
// puller's request for the same underlying data. This web client's connection model is
// single, point-to-point (one BluetoothDevice at a time, never multiple simultaneous routes to
// the same phone the way a multi-mule mesh can have), so in practice this mostly only helps its
// own retry-after-disconnect path (see connectAndVerify's retry loop) rather than the
// multi-route case the phone-to-phone mesh cares about — carried on every request regardless,
// for wire-protocol consistency with the phone side.
function computeRequestKey(originDeviceId, originRaceLabel, sinceLineNumber) {
  return `${WEB_DEVICE_ID}:${originDeviceId ?? 'self'}:${originRaceLabel ?? ''}:${sinceLineNumber}`;
}

// Writes [pullRequest] to CONTROL and returns whatever JSON array streams back over DATA once
// reassembled — shared by pullOne (SyncRecord[] shape) and pullRelayManifestEntries
// (RelayManifestEntry[] shape) below, which differ only in what shape the resulting array
// decodes as and what (if anything) each maps it into afterward. [label] is purely for logging —
// see collectDataStream's own doc — threaded through from whichever of those two callers knows
// whose data this actually is.
async function pullChunkedArray(service, pullRequest, label) {
  // Captured now, before anything else in here awaits — connectedDevice is what
  // collectDataStream listens on for an early 'gattserverdisconnected' (see its own doc); by the
  // time a disconnect actually happens, forgetConnection() has already nulled the module-level
  // variable out, so it has to be grabbed once, up front, while it's still this leg's device.
  const device = connectedDevice;
  const dataChar    = await service.getCharacteristic(DATA_CHAR_UUID);
  const controlChar = await service.getCharacteristic(CONTROL_CHAR_UUID);
  const streamPromise = collectDataStream(dataChar, device, label);
  try {
    await dataChar.startNotifications();
    await new Promise(r => setTimeout(r, NOTIFY_SETTLE_MS));
    // isSink mirrors the ack's own isSink (see sendSinkAck) but goes out on *every* request,
    // not just when there's something to ack — this is what identifies this connection's own
    // BluetoothDevice address as the web app's, on the very first poll tick, regardless of
    // whether anything ends up being pulled that time. Without it, the phone side
    // (BluetoothStateRepository.recordWebAppSeen — see its own doc) had no way to attribute a
    // CONTROL write to this client specifically until the next time an ack actually fired,
    // which sendSinkAck skips entirely whenever there's nothing new — confirmed in the field as
    // the phone's own "web app last seen" feedback staying stuck on "never" the whole time a
    // phone simply had no fresh data to push, even while this file's own log showed it polling
    // fine every few seconds.
    const requestWithIdentity = { ...pullRequest, isSink: true };
    bleLog(`[mule-ble] sending pull request for "${label}"`, requestWithIdentity);
    await controlChar.writeValueWithResponse(encodeJson(requestWithIdentity));
  } catch (e) {
    // startNotifications()/writeValueWithResponse() failing (e.g. the connection just dropped)
    // leaves streamPromise's own internal PULL_TIMEOUT_MS timer running with nothing left to
    // await it — left alone, that fires up to 15s later as a genuinely unhandled rejection
    // (Chrome logs it as "Uncaught (in promise)"), well after this failure already reported
    // itself. Swallowed here rather than left to surface on its own delay: this is already the
    // real, more immediate explanation for the pull failing, so a second, later error report
    // for the same underlying drop adds nothing but confusion.
    streamPromise.catch(() => {});
    throw e;
  }
  try {
    return await streamPromise;
  } finally {
    try { await dataChar.stopNotifications(); } catch { /* connection may already be gone */ }
  }
}

async function pullOne(service, pullRequest, label) {
  const records = await pullChunkedArray(service, pullRequest, label);
  return records.map(toStoredLine);
}

// Fetches the connected phone's own current relay manifest — everything else it's holding
// relayable data for on behalf of other, genuinely different origin devices (see
// RelayManifestEntry's own doc on the phone side for why this is its own separate, chunked pull
// rather than a DeviceInfo field: the manifest can grow arbitrarily large with however many
// devices are being relayed, and DeviceInfo is a single read bounded by
// ATT_MAX_ATTRIBUTE_VALUE_LENGTH). Only worth calling when DeviceInfo.relayCount was > 0 — see
// pullFromConnectedPhone below. sinceLineNumber is required by PullRequest's own wire shape but
// ignored by the phone for this request type; 0 is sent purely to satisfy that. [label] is the
// connected phone's own name — the manifest itself is always fetched from the phone we're talking
// to, never a relayed origin.
async function pullRelayManifestEntries(service, label) {
  return pullChunkedArray(service, { sinceLineNumber: 0, requestRelayManifest: true }, label);
}

// What cachedRelayEntries (see its own doc) is keyed on — prefers relayManifestVersion (see
// MuleGattProfile.DeviceInfo's own doc on the phone side), a counter the phone bumps only when
// the manifest's actual content changes (an origin added/removed, or an existing origin's own
// lastLineNumber/deviceName advancing), so a same-size membership swap between two ticks is
// correctly detected as a change even though relayCount alone wouldn't show it. Falls back to
// relayCount when relayManifestVersion is absent (an older phone build that predates this field
// — DeviceInfo is JSON, so a missing field just comes through as undefined) — the same coarser,
// count-only comparison this cache used before that field existed, with the same narrow known
// gap (a same-count swap can go briefly unnoticed) for exactly the phones that can't report
// anything better. `??`, not `||` — 0 is a legitimate version/count and must not be treated as
// "missing".
function relayManifestCacheKey(deviceInfo) {
  return deviceInfo.relayManifestVersion ?? deviceInfo.relayCount;
}

// navigator.bluetooth.getDevices() is a Chromium extension to the Web Bluetooth spec (not
// supported in every Web-Bluetooth-capable browser) returning every device this origin still
// holds a persistent permission grant for — cross-referenced against rememberDevice() above so
// only ones already verified as genuine RaceMaster Mobile phones are offered, never a stale or
// unrelated grant. Returns [] (never throws) wherever getDevices() isn't available, so callers
// can treat "no known devices" and "can't check" identically and just fall back to the picker.
export async function getKnownDevices() {
  if (!isBluetoothAvailable() || typeof navigator.bluetooth.getDevices !== 'function') return [];
  let granted;
  try {
    granted = await navigator.bluetooth.getDevices();
  } catch (e) {
    bleWarn('[mule-ble] getDevices() failed', e);
    return [];
  }
  const known = loadKnownDevices();
  return granted.filter(d => known[d.id]).map(d => ({ device: d, name: known[d.id] }));
}

// A fresh gatt.connect() attempted too soon after the *same* device's link just ended — our own
// deliberate disconnectPhone(), or an unexpected drop — has been observed, in the field, to
// connect but then fail to actually serve GATT traffic for many seconds afterward (DeviceInfo
// reads timing out on attempt after attempt) rather than failing outright the way an
// insufficient wait might suggest: a real BLE disconnect is an over-the-air handshake the
// platform's own Bluetooth stack (BlueZ, WinRT, CoreBluetooth) needs a real amount of time to
// actually finish, and a link re-established before it has stays unstable, not merely refused.
// Confirmed at 6.45s already elapsed since the previous disconnect and *still* failing (three
// DeviceInfo read timeouts in a row, ending in a genuine mid-verification drop), but succeeding
// promptly once ~9.5s had passed — this constant is set with real headroom above that single
// field data point, not tuned to the exact minimum, since BLE stack recovery time isn't something
// this code can measure and is surely hardware/OS-dependent.
//
// This is exactly what "Reconnect to <name>" (the known-device shortcut, see getKnownDevices()
// above) looks like failing even seconds after a manual Disconnect click, immediately followed by
// a fresh Connect to Phone (bluetooth)... → Reconnect — going straight from the click to gatt.connect() with no
// delay at all. reconnectToKnownDevice() below waits out the remainder of this from
// lastDisconnectAt (see its own doc) before its first connectAndVerify() attempt. Deliberately NOT
// applied there to connectToPhone()'s own picker path too: that one's requestDevice() call already
// burns real time on its own scan, so gating its first attempt the same way would only cost time
// on a path that's rarely short enough to need it.
//
// The picker's own natural delay, though, only ever covers connectAndVerify's *first* connect
// attempt — its inner DEVICE_INFO_ATTEMPTS retry loop (a few lines down) forces its own
// disconnect+reconnect between attempts with no such cushion at all, regardless of which path got
// it there, and empirically hits this exact same instability (that's what the 6.45s/9.5s field
// data above actually came from — attempt 1, then two further forced reconnects, all failing
// identically). So waitOutReconnectCooldown() below is called there too, unconditionally.
const RECONNECT_COOLDOWN_MS = 10_000;

// Shared by reconnectToKnownDevice() and connectAndVerify()'s own inner retry loop — see
// RECONNECT_COOLDOWN_MS's own doc for why both need it. A no-op (returns immediately) whenever
// enough real time has already passed since lastDisconnectAt on its own, which is the common case
// for a genuinely fresh connect (lastDisconnectAt is 0 — "long ago" — until the very first
// disconnect ever happens) and for a picker-driven first attempt.
async function waitOutReconnectCooldown(label, onProgress) {
  const sinceDisconnect = Date.now() - lastDisconnectAt;
  if (sinceDisconnect >= RECONNECT_COOLDOWN_MS) return;
  const wait = RECONNECT_COOLDOWN_MS - sinceDisconnect;
  bleLog(`[mule-ble] waiting ${wait}ms for the previous Bluetooth link to finish closing before reconnecting to "${label}"`);
  onProgress?.('Waiting for the previous Bluetooth session to close…');
  await new Promise(r => setTimeout(r, wait));
}

// Connects to an already-selected BluetoothDevice (either fresh from requestDevice()'s picker,
// or a remembered one from getKnownDevices() bypassing it) and reads its DeviceInfo — leaving
// the connection open (see disconnectPhone()/onDisconnect() above) rather than pulling and
// disconnecting in one shot. No pairing/bonding is required by this protocol (see
// getKnownDevices()'s own doc for why a bonding-based fix for the rotating-address problem was
// tried and reverted). Returns the DeviceInfo read at connect time, so a fresh-picker caller can
// echo the phone's own name back for confirmation before doing anything else with it (a
// known-device caller already knows the name — that's the whole point of remembering it — so has
// no need to).
//
// The requestDevice() filter already restricts the picker to devices advertising our service
// UUID and currently in Mule Mode (see connectToPhone's own doc), but that's an
// advertisement-layer claim, not a guarantee — reading DeviceInfo here is
// what actually confirms this is a genuine RaceMaster Mobile peripheral; anything that fails
// that gets disconnected immediately, forgotten if it was a remembered device, and rejected
// with a clear reason rather than a raw browser exception.
//
// Retried a few times rather than rejected on the first failure: service/characteristic
// discovery right after gatt.connect() resolves is a known source of spurious failures on some
// Android/Chrome combinations — the connection reports as established before discovery has
// actually settled, so the very next GATT call can fail transiently even against a phone that
// genuinely is running RaceMaster Mobile. Without a retry this showed up as an intermittent,
// misleading "doesn't appear to be running RaceMaster Mobile" for a phone that plainly is.
const DEVICE_INFO_ATTEMPTS = 3;
const DEVICE_INFO_RETRY_DELAY_MS = 400;

// gatt.connect() has no spec-guaranteed timeout of its own — against a device that's no longer
// reachable under the identity Chrome remembers it by (out of range, turned off, or its
// underlying BLE address rotated, e.g. after an app update/restart on the phone), it's been
// observed to simply hang rather than reject, leaving the caller with no error and nothing to
// show for it. Racing it against this gives every caller a definite answer either way — it
// doesn't cancel the underlying browser-level attempt (Web Bluetooth has no such mechanism), it
// just stops waiting on it.
const GATT_CONNECT_TIMEOUT_MS = 12000;

// A mid-verification reconnect (inside the DEVICE_INFO_ATTEMPTS loop below) uses a much shorter
// timeout than the initial connect above — reusing the same 12s there meant a genuinely dead
// connection could take up to 3 × 12s to actually give up, which just looks like "stopped
// retrying" long before anyone's waited that long. By this point the device was reachable only
// moments ago, so if a reconnect is going to succeed at all it does so quickly; if it doesn't,
// better to fail this attempt fast and let the loop move on (or give up) within a sane budget.
const GATT_RECONNECT_TIMEOUT_MS = 4000;

// The very first gatt.connect() (before verification even starts) had no retry at all until
// this was added — confirmed in the field as a single `NetworkError: Connection Error:
// Connection attempt failed.` failing the whole attempt outright, even for a phone that then
// connected fine on the operator's very next click. That's the same category of transient
// failure DEVICE_INFO_ATTEMPTS below already retries past for the *verification* step; the
// initial connect deserved the same treatment rather than forcing a manual retry via a whole
// second button click (and, for a known device, having forgotten it in the meantime — see the
// forgetKnownDevice call below, now only reached once every attempt here has failed). Retries
// reuse GATT_RECONNECT_TIMEOUT_MS's own reasoning: only the first attempt gets the full
// GATT_CONNECT_TIMEOUT_MS budget, since a device that was reachable moments ago either connects
// quickly on a retry or is genuinely gone.
//
// Originally spaced these retries by a flat 500ms (GATT_CONNECT_RETRY_DELAY_MS, since removed) —
// confirmed in the field as nowhere near enough on at least one real deployment: all 3 attempts
// failed identically, only 500ms apart, with the exact error this loop exists to retry past. A
// failed attempt now waits out the same RECONNECT_COOLDOWN_MS as an actual disconnect before
// trying again (see connectAndVerify's own call to waitOutReconnectCooldown, further down) —
// unlike a flat per-loop delay, that scales with whatever this environment's own Bluetooth stack
// actually needs, the same real-world grace period a slow *manual* retry click used to provide
// by accident before this loop's own automation replaced it.
const GATT_CONNECT_ATTEMPTS = 3;

// getPrimaryService()/getCharacteristic()/readValue() below have no spec-guaranteed timeout of
// their own either — against a connection device.gatt.connected still calls "connected" but that
// is, in practice, otherwise stuck, these have been observed to simply hang, same as
// gatt.connect() itself (see GATT_CONNECT_TIMEOUT_MS above). Without this, that hang happens
// *inside* the try block, so it never reaches the catch below at all — no retry, no log, no
// status update, nothing — which looked exactly like the whole attempt had silently vanished.
const DEVICE_INFO_READ_TIMEOUT_MS = 5000;

// Gives the newly-established link a moment to settle before the first real GATT traffic on it
// — full service/characteristic discovery, which reading DeviceInfo triggers implicitly — same
// idea as NOTIFY_SETTLE_MS elsewhere in this file, just for the connect step instead of the
// notify step. Confirmed in the field against a phone sitting a stable ~8ft from the laptop
// (rock solid once actually connected and streaming data, even much further away) that every
// DEVICE_INFO_ATTEMPTS retry was still failing the exact same way: gatt.connect() itself
// resolving quickly every time, but the link dying again within 1-3s, before discovery could
// finish — physical range wasn't the variable. That points at connection-parameter negotiation
// (the peripheral's BLE stack settling from its initial, often conservative connection interval
// to a stable one) rather than a discovery-not-settled-yet timing race retries alone can outlast
// — this doesn't replace the retry loop below (a genuinely unreachable phone still needs that),
// it just gives each attempt a better chance of landing inside the settled window instead of the
// unstable one right after connect(), rather than only ever retrying through it.
//
// 500ms turned out not to be generous enough on at least one real deployment: confirmed via
// timestamped logs (2026-08-31) — a genuinely fresh connect (no prior session with this device at
// all that session, the phone's own screen/app confirmed staying foregrounded throughout, so not
// Android backgrounding it) still failed on all 3 DEVICE_INFO_ATTEMPTS, each one dying with "GATT
// Server is disconnected" landing almost exactly 500ms after gatt.connect() resolved — i.e. right
// when this wait ends and the first real GATT call fires, not evidence the link had already died
// earlier. Raised well past that single data point's minimum, same reasoning as
// RECONNECT_COOLDOWN_MS's own doc: the cost of settling for longer than strictly necessary is a
// barely-noticeable pause, versus a verification attempt landing in the unstable window and
// failing outright.
const GATT_CONNECT_SETTLE_MS = 2000;

async function readDeviceInfoFromService(service) {
  const infoChar = await service.getCharacteristic(DEVICE_INFO_CHAR_UUID);
  return decodeJson(await infoChar.readValue());
}

async function readDeviceInfo(server) {
  const service = await server.getPrimaryService(SERVICE_UUID);
  return readDeviceInfoFromService(service);
}

// The rejection this manufactures when [ms] wins the race is tagged .isTimeout so a caller can
// tell "our own budget ran out" apart from a real GATT exception the underlying promise itself
// rejected with — that distinction matters because losing this race never cancels the real
// operation still running underneath (Web Bluetooth has no such mechanism): the browser can
// still be mid-way through it long after this has already moved on, ready to collide with
// whatever GATT call comes next and fail it with `GATT operation already in progress` —
// confirmed in the field as exactly that, repeatedly, after a mid-pull DeviceInfo refresh timed
// out. A caller that knows *why* a failure happened can react appropriately (e.g.
// pullAndSyncConnectedPhone treating this specific case as unrecoverable immediately, rather
// than waiting out several more guaranteed collisions with the same still-stuck operation).
function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => {
      const err = new Error(message);
      err.isTimeout = true;
      reject(err);
    }, ms)),
  ]);
}

// onProgress(message) is called at each real step so a caller showing it via ui.js's
// showStatus() gets its 10s auto-clear timer refreshed along the way — that auto-clear fires
// regardless of whether the work it was describing is actually done, so a single static
// "Connecting…" left unrefreshed for longer than that reads as "gave up" even while this is
// still genuinely retrying underneath it. Defaults to a no-op so callers that don't care about
// progress (there are none currently, but this keeps the signature uniform) aren't forced to.
async function connectAndVerify(device, onProgress = () => {}) {
  const label = device.name || 'that device';
  let server;
  let lastConnectError = null;
  for (let attempt = 1; attempt <= GATT_CONNECT_ATTEMPTS; attempt++) {
    onProgress(attempt === 1
      ? `Connecting to "${label}"…`
      : `Connecting to "${label}"… (attempt ${attempt}/${GATT_CONNECT_ATTEMPTS})`);
    try {
      server = await withTimeout(
        device.gatt.connect(),
        attempt === 1 ? GATT_CONNECT_TIMEOUT_MS : GATT_RECONNECT_TIMEOUT_MS,
        `Timed out connecting to "${label}" — it may be out of range or turned off.`,
      );
      lastConnectError = null;
      break;
    } catch (e) {
      lastConnectError = e;
      bleWarn(`[mule-ble] GATT connect attempt ${attempt}/${GATT_CONNECT_ATTEMPTS} failed for "${label}"`, e);
      if (attempt < GATT_CONNECT_ATTEMPTS) {
        // GATT_CONNECT_RETRY_DELAY_MS (500ms) alone, confirmed in the field (2026-08-31, three
        // days after this retry loop was added), is not enough real recovery time on at least
        // one real deployment: all 3 attempts failed identically with the exact
        // "Connection attempt failed." error this loop exists to retry past, even after a full
        // RECONNECT_COOLDOWN_MS wait had already been sat out before attempt 1 itself. Before
        // this retry loop existed at all, a failed connect needed a fresh *manual* click to
        // succeed — which, just by requiring a human to notice and react, imposed far more real
        // spacing between attempts than 500ms ever did; this loop's own automation removed that
        // incidental grace period without replacing it, which is the regression this restores by
        // treating a failed attempt exactly like a disconnect (see waitOutReconnectCooldown's own
        // doc) — a real connection attempt just ended, whether it ever fully connected or not.
        lastDisconnectAt = Date.now();
        await waitOutReconnectCooldown(label, onProgress);
      }
    }
  }
  if (lastConnectError) {
    // Any failure here — including a remembered device that's no longer reachable under the
    // identity it was recognised by, e.g. its BLE address rotated after an app update/restart —
    // means this entry is stale. Forgetting it now (rather than only ever on a DeviceInfo
    // failure further down) is what stops it lingering forever as a dead "Reconnect to X"
    // choice once a fresh pick of the same phone gets remembered under a new id alongside it.
    forgetKnownDevice(device.id);
    bleError(`[mule-ble] GATT connect failed for "${label}" after ${GATT_CONNECT_ATTEMPTS} attempts`, lastConnectError);
    throw new Error(lastConnectError.message || `Couldn't connect to "${label}" — it may be out of range, turned off, or no longer available. Try "Pick a different phone…" to select it fresh.`);
  }

  // The connection can drop again right after connect() resolves — a genuine disconnect, not
  // just the discovery-not-settled-yet timing race this loop was originally written for (that
  // one's still real too, hence still retrying rather than failing outright on attempt 1). The
  // two need telling apart: retrying getPrimaryService() against a server that's actually gone
  // can never succeed and just repeats the identical failure every time (confirmed against a
  // real "GATT Server is disconnected" log where all 3 attempts failed identically) — so each
  // attempt re-establishes the connection first whenever it's found dropped.
  //
  // GATT_CONNECT_SETTLE_MS (see its own doc) before the very first verification attempt too —
  // this is the freshest the link ever is, so the settle window matters here at least as much as
  // before any retry below.
  await new Promise(r => setTimeout(r, GATT_CONNECT_SETTLE_MS));
  onProgress(`Verifying "${label}" is running RaceMaster Mobile…`);
  let deviceInfo = null;
  let lastError = null;
  // How many attempts actually ran — DEVICE_INFO_ATTEMPTS is only the *ceiling* on the loop
  // below, not what genuinely happened: a nonRetryable failure (see decodeJson's own doc)
  // breaks out on the very first attempt it occurs on, same as a genuine success can. Logging
  // the ceiling instead of this after the loop (see the "gave up" bleError further down) is
  // what made a truncated-DeviceInfo failure claim "after 3 attempts" when only 1 ever ran.
  let attemptsMade = 0;
  for (let attempt = 1; attempt <= DEVICE_INFO_ATTEMPTS; attempt++) {
    attemptsMade = attempt;
    try {
      // Reconnects before every retry now, not just when device.gatt.connected already reads
      // false — Web Bluetooth allows only one GATT operation in flight per device at a time and
      // gives no way to cancel one still pending, including one DEVICE_INFO_READ_TIMEOUT_MS
      // below just gave up *waiting* on: that timeout losing the withTimeout() race does not
      // mean the browser actually abandoned the real getPrimaryService/readValue call
      // underneath, and device.gatt.connected keeps reading true throughout since the link
      // itself never dropped. Retrying readDeviceInfo() straight against that same still-open
      // connection collided with the still-in-flight prior attempt every time — confirmed in the
      // field as `NetworkError: GATT operation already in progress` on every retry after the
      // very first read ever timed out, guaranteed, not occasional, making the whole attempt
      // fail outright once that first hang happened. A full disconnect+reconnect between every
      // retry is what actually resets that stuck per-device operation queue — tearing the link
      // down and rebuilding it is the closest thing Web Bluetooth has to cancelling a stuck
      // operation.
      if (attempt > 1) {
        onProgress(`Reconnecting to "${label}"… (attempt ${attempt}/${DEVICE_INFO_ATTEMPTS})`);
        bleWarn(`[mule-ble] reconnecting before DeviceInfo attempt ${attempt}/${DEVICE_INFO_ATTEMPTS} for "${label}"`);
        if (device.gatt.connected) {
          // Marked deliberate first, same as disconnectPhone() itself (see its own doc on why
          // this order matters) — this is our own cleanup disconnect, not a real drop, and a
          // stale 'gattserverdisconnected' listener a past successful connection to this same
          // remembered device left attached (see this function's own addEventListener call
          // below, never removed) would otherwise report it as an unexpected one.
          deliberateDisconnect = true;
          device.gatt.disconnect();
        } else {
          // Confirmed in the field: device.gatt.connected can already read false here — the
          // previous attempt's own GATT call (e.g. getPrimaryService) already failed with "GATT
          // Server is disconnected" — without the 'gattserverdisconnected' event ever having
          // fired (at least not yet — forgetConnection(), which is the only other place
          // lastDisconnectAt updates, never ran, confirmed by its own bleLog line being absent
          // from the console around this failure). Left alone, waitOutReconnectCooldown() below
          // then measures against a stale-or-zero lastDisconnectAt and finds "plenty of time has
          // passed" when in fact the link only just died — skipping the wait it most needs to do
          // here. Treating arriving in this branch at all as proof enough that the link just
          // ended, regardless of whether the browser's own event has (or ever will) confirm it.
          lastDisconnectAt = Date.now();
        }
        // See RECONNECT_COOLDOWN_MS's own doc — this forced reconnect is exactly the case that
        // data came from: it used to go straight to gatt.connect() with no cushion at all,
        // regardless of which outer path (picker or known-device) got here, and reproduced the
        // same DeviceInfo-read instability every time.
        await waitOutReconnectCooldown(label, onProgress);
        server = await withTimeout(
          device.gatt.connect(), GATT_RECONNECT_TIMEOUT_MS,
          `Timed out reconnecting to "${label}".`,
        );
        // Same GATT_CONNECT_SETTLE_MS reasoning as before the first attempt above — this
        // reconnect is just as fresh a link as that one was.
        await new Promise(r => setTimeout(r, GATT_CONNECT_SETTLE_MS));
      }
      deviceInfo = await withTimeout(
        readDeviceInfo(server), DEVICE_INFO_READ_TIMEOUT_MS,
        `Timed out reading DeviceInfo from "${label}".`,
      );
      if (deviceInfo && typeof deviceInfo.raceLabel === 'string') break; // genuine success
      deviceInfo = null; // decoded but the wrong shape — still worth a retry, not immediately fatal
    } catch (e) {
      lastError = e;
      if (e.nonRetryable) {
        // Deterministic — retrying would just read the exact same oversized value and fail
        // identically (see decodeJson's own doc), so this is logged once, here, as the real
        // failure it is, rather than as a routine bleWarn retry note *and* duplicated again by
        // the generic "gave up" bleError after the loop (see the `attemptsMade`-gated skip
        // there) — the same underlying error doesn't need to appear in the console twice.
        bleError(`[mule-ble] DeviceInfo read failed permanently on attempt ${attempt} for "${label}" (non-retryable)`, e);
        break;
      }
      bleWarn(`[mule-ble] DeviceInfo read attempt ${attempt}/${DEVICE_INFO_ATTEMPTS} failed for "${label}"`, e);
    }
    if (attempt < DEVICE_INFO_ATTEMPTS) await new Promise(r => setTimeout(r, DEVICE_INFO_RETRY_DELAY_MS));
  }

  if (!deviceInfo) {
    // A link that kept dropping is a flaky-connection problem, not evidence this isn't a
    // genuine RaceMaster Mobile phone (it connected fine at least once) — worth keeping
    // remembered for next time, unlike a device that connected solidly throughout but never
    // spoke this protocol at all, which forgetKnownDevice below treats as the real thing. A
    // too-large DeviceInfo (lastError.nonRetryable) is the same case as a link that kept
    // dropping in that sense — a too-big payload is itself proof this is a genuine RaceMaster
    // Mobile phone (it's the app's own characteristic, correctly shaped, just oversized this
    // time), so forgetting it here would be wrong and would just make an otherwise-good phone
    // re-prompt for confirmation next time for no reason.
    const keptDisconnecting = !device.gatt.connected;
    // Marked deliberate first (see the retry loop's own matching comment above) — this cleanup
    // disconnect is ours, not a real drop, and a stale listener from a past successful
    // connection to this same remembered device would otherwise report it as an unexpected one.
    if (!keptDisconnecting) deliberateDisconnect = true;
    device.gatt.disconnect();
    if (!keptDisconnecting && !lastError?.nonRetryable) forgetKnownDevice(device.id);
    // Already logged (as the specific failure it is, via bleError) at the point it happened,
    // inside the loop above — skipped here so it isn't reported a second time under this
    // generic "gave up" wording too.
    if (!lastError?.nonRetryable) {
      bleError(`[mule-ble] gave up on DeviceInfo after ${attemptsMade} attempt${attemptsMade === 1 ? '' : 's'} for "${label}"`, lastError);
    }
    throw new Error(lastError && lastError.nonRetryable
      ? lastError.message
      : keptDisconnecting
        ? `Lost the Bluetooth connection to "${label}" while verifying it — try Connect to Phone (bluetooth)... again.`
        : `"${label}" doesn't appear to be running RaceMaster Mobile — pick a different device.`);
  }

  connectedDevice = device;
  connectedInfo = deviceInfo;
  device.addEventListener('gattserverdisconnected', forgetConnection);
  // See rememberDevice's own doc — true here means this same phone (by name) was already known
  // under a different device.id, the signature of a rotated Android BLE address (this protocol
  // doesn't bond, so there's no other way to notice — see the rotating-identity doc further up
  // this file). Attached directly onto the returned DeviceInfo (a fresh object from decodeJson
  // each call, so this can't leak into anything else) rather than changing this function's own
  // return shape, since connectToPhone/reconnectToKnownDevice both hand this straight back to
  // their own caller as-is and existing callers/tests read specific fields off it already.
  deviceInfo.addressRotated = rememberDevice(device.id, deviceInfo.deviceName || deviceInfo.deviceId);
  bleLog(`[mule-ble] ===== connected to "${label}" =====`, deviceInfo);

  return deviceInfo;
}

// onProgress(message), if given, is called at each real step of the connect/verify process —
// see connectAndVerify's own doc for why: a caller displaying it via showStatus() needs that
// refreshed periodically, or its 10s auto-clear makes a still-in-progress attempt look dead.
export async function connectToPhone(onProgress) {
  bleLog('[mule-ble] ===== manual connect requested: opening picker =====');
  if (!isBluetoothAvailable()) {
    throw new Error('Web Bluetooth is not available — use Chrome or Edge over HTTPS (or localhost).');
  }
  // Both UUIDs live in one filter object's services array, so a device must advertise BOTH to
  // match (Web Bluetooth's own "advertised UUIDs must be a superset of filter.services"
  // semantics) — not just our GATT service, but specifically MULE_MODE_MARKER_SERVICE_UUID too,
  // which racemaster-mobile only advertises while actually in Mule Mode (see its own doc). Every
  // other nearby racemaster-mobile phone (Time/Bibs/CP) still runs the exact same GATT
  // peripheral this file could otherwise connect to — this filter is purely so the operator
  // doesn't have to trial-and-error through the picker to find the one phone that's actually
  // meant to be pulled from directly. A phone on an older build that predates this marker simply
  // won't advertise it and so won't appear, same as it wouldn't have shown a meaningful name
  // before this either.
  bleLog(`[mule-ble] requestDevice() filter: services=[${SERVICE_UUID}, ${MULE_MODE_MARKER_SERVICE_UUID}]`);
  const device = await navigator.bluetooth.requestDevice({
    filters: [{ services: [SERVICE_UUID, MULE_MODE_MARKER_SERVICE_UUID] }],
  });
  bleLog(`[mule-ble] picker resolved to "${device.name || device.id}"`);
  return connectAndVerify(device, onProgress);
}

// Reconnects directly to a device from getKnownDevices() above, skipping the browser's own
// anonymous picker entirely — the whole point of remembering it in the first place. Still goes
// through the exact same DeviceInfo verification/retry as a fresh pick, so a remembered device
// that's since stopped running RaceMaster Mobile is caught and forgotten rather than blindly
// trusted just because it was chosen by name.
export async function reconnectToKnownDevice(device, onProgress) {
  bleLog(`[mule-ble] ===== manual connect requested: reconnecting to known device "${device.name || device.id}" =====`);
  // See RECONNECT_COOLDOWN_MS's own doc — this is the path that skips requestDevice()'s own
  // real-world scan delay, so it's the one that actually needs an explicit wait here, unlike
  // connectToPhone() below.
  await waitOutReconnectCooldown(device.name || device.id, onProgress);
  return connectAndVerify(device, onProgress);
}

// Pulls the currently-connected phone's own race history plus anything it's relaying on
// behalf of other devices (see DeviceInfo.relayCount/pullRelayManifestEntries above — a
// mule-to-mule chain), and returns one entry per origin device: { raceLabel, deviceName,
// deviceId, lines }[] — each containing
// only the delta since this same origin was last successfully pulled (see
// getLastPulledLineNumber above), not its full history every time. deviceId is the true origin
// device's own stable id (never the connected Mule's, for a relayed entry) — callers that
// persist a pull locally need it so they can later call resetLastPulledLineNumber if that copy
// ever gets discarded before being pushed. Does not disconnect afterward — call
// disconnectPhone() explicitly once done.
// currentRaceCandidates: one { raceLabel, state } pair per course (js/constants.js's COURSE) the
// web app holds a progress log for (state = the js/progress-log.js state) — passed in by the caller
// (js/views/mobile-files-ble.js) rather than read from state.js directly here, so this file stays
// free of any dependency on state.js. A phone's own race has no course of its own until one is
// chosen at Start time, and the web app's Event Settings has no course of its own at all (one
// event covers Seniors AND Juniors at once) — so there's no single label to compare the phone's
// own raceLabel against; this function's own progress-delivery leg below instead looks for
// whichever candidate (if any) matches the connected phone's own reported raceLabel exactly, and
// delivers only that one. Skipped entirely if the array is empty/omitted.
// adoptedTargets: [{ deviceName, fromRaceLabel, raceLabel, state }] — one entry per device the
// operator has adopted (see adoptionTargetFor above), with whatever progress log is currently
// held for the raceLabel it was adopted into (null when none) (built by the caller, mobile-files-ble.js's own
// currentRaceProgressContext(), the same way currentRaceCandidates already is — see that
// function's own doc for why this file stays free of any direct state.js dependency).
// Placeholder for pulling a beacons.json post-race housekeeping report over Bluetooth (ToDo.MD
// "Add a new timing method" — Beacons) — racemaster-mobile has no beacon-report GATT
// characteristic yet (its own "Close Beacons" screen is still a UI placeholder), so there is
// nothing to actually pull. Returns {supported: false} rather than throwing, so a caller (see
// js/views/mobile-files-beacons.js's "Read beacons report" button) can fall back to the
// server-read path (apiReadBeaconsReport) without treating this as an error. Once the mobile side
// adds a real characteristic (presumably alongside PROGRESS_CHARACTERISTIC_UUID — see the UUID
// list at the top of this file), only this function's body needs to change to a real
// pullChunkedArray()-style pull; nothing calling it needs to change.
export async function pullBeaconsReportFromConnectedPhone() {
  if (!isConnected()) return { supported: false, report: null };
  return { supported: false, report: null };
}

export async function pullFromConnectedPhone({ currentRaceCandidates = [], adoptedTargets = [] } = {}) {
  if (!isConnected()) throw new Error('Not connected to a phone.');
  // Captured now, before anything else in here awaits — same reasoning as pullChunkedArray's own
  // identical capture (see its own doc): forgetConnection() nulls the module-level connectedDevice
  // out the moment any disconnect event fires, including withGattRecovery's own recovery
  // disconnect below, so reconnecting needs a reference that survives that.
  const device = connectedDevice;
  let service;

  // Runs [fn] and, on failure, forces a disconnect+reconnect (respecting RECONNECT_COOLDOWN_MS —
  // see waitOutReconnectCooldown's own doc) and retries [fn] exactly once more before giving up.
  // Mirrors connectAndVerify's own DeviceInfo retry loop, which already relies on exactly this to
  // recover from the same underlying problem during the initial connect (see its own doc) — but
  // until now nothing did the equivalent once actually connected. Confirmed in the field
  // (2026-09-02): a single relay leg's pull genuinely timing out left every later GATT call on
  // that connection — the next leg in the same tick, and the next two auto-pull ticks' own
  // DeviceInfo refresh — failing instantly with a generic `NotSupportedError: GATT operation
  // failed for unknown reason`, cascading into a full abandonConnection() for what started as one
  // stuck operation on an otherwise perfectly healthy link (6500+ prior polls had succeeded). A
  // second field log the same day caught this same instant collision hitting the top-of-tick
  // getPrimaryService/DeviceInfo-refresh calls directly (not just as poisoning from a leg above),
  // so both are wrapped here too now, not just the three legs below. Web Bluetooth allows only
  // one GATT operation in flight per device with no way to cancel one still pending, so tearing
  // the link down and rebuilding it — the same recovery this file already trusts elsewhere — is
  // the closest thing to actually clearing it.
  //
  // Sets recoveringGattOperation (see its own doc) around the whole recovery so mobile-files.js's
  // onBleDisconnected can tell this apart from a real drop and leave auto-poll running rather than
  // tearing the whole session down for what both sides already expect to be a few-second blip. The
  // recovery disconnect still fires forgetConnection() like any other — nulling connectedDevice/
  // connectedInfo — so both are explicitly restored once reconnected, or every caller downstream
  // (isConnected(), getConnectedDeviceName(), this same function's own remaining legs) would keep
  // reading "disconnected" despite the recovery having actually worked. `service` is re-fetched
  // fresh too: the old one (and anything obtained from it) is tied to the connection session that
  // just ended, and this function's own remaining legs all close over this same `service` binding,
  // so refreshing it here is enough for them to keep working too, not just the call that failed.
  async function withGattRecovery(label, fn) {
    try {
      return await fn();
    } catch (e) {
      // A genuine timeout (see withTimeout's own doc) already waited out its full budget with
      // zero response, unlike the instant "GATT operation failed for unknown reason" collision
      // this function exists to recover from — DEVICE_INFO_READ_TIMEOUT_MS's own doc treats that
      // as the connection being genuinely dead, not a one-off collision a reconnect could clear,
      // and mobile-files.js's own auto-pull loop relies on seeing it tagged .isTimeout to abandon
      // immediately rather than retry (see "gives up on a stuck mid-pull DeviceInfo refresh..." in
      // the test file). Retrying it here anyway would just delay that correct call by a further,
      // pointless reconnect cycle.
      if (e.isTimeout) throw e;
      // [label] names whichever leg's own data call is what actually failed — a relayed leg's own
      // origin device name (e.g. "vivid-viper"), never a Bluetooth peer of its own — but the GATT
      // link being torn down and rebuilt below is always this same physical phone, for every leg
      // of this pull (see `device`'s own capture above). Confirmed misleading in the field
      // (2026-09-02): "waiting ... before reconnecting to 'vivid-viper'" read as if that were a
      // separate device actually being connected to, when the only GATT link that ever exists
      // this whole call is to the phone named here. connectedInfo.deviceName (the phone's own
      // self-reported name — same source getConnectedDeviceName()/connectedName above use) is
      // preferred over the raw BluetoothDevice itself: device.name came through empty for a real
      // phone in the field (2026-09-02), Web Bluetooth advertisement data doesn't always carry
      // it, falling all the way through to device.id — an opaque, unreadable blob like
      // "EL9DWAAS1YE+wvR0uFTVZA==" — instead of a name meaning anything to whoever's reading it.
      const deviceLabel = connectedInfo?.deviceName || connectedInfo?.deviceId || device.name || device.id || 'the phone';
      bleWarn(`[mule-ble] GATT call failed for "${label}" — reconnecting to "${deviceLabel}" once before giving up`, e);
      recoveringGattOperation = true;
      const savedConnectedInfo = connectedInfo;
      try {
        if (device.gatt.connected) {
          deliberateDisconnect = true;
          device.gatt.disconnect();
        } else {
          lastDisconnectAt = Date.now();
        }
        await waitOutReconnectCooldown(deviceLabel);
        await withTimeout(
          device.gatt.connect(), GATT_RECONNECT_TIMEOUT_MS,
          `Timed out reconnecting to "${deviceLabel}".`,
        );
        await new Promise(r => setTimeout(r, GATT_CONNECT_SETTLE_MS));
        service = await device.gatt.getPrimaryService(SERVICE_UUID);
        connectedDevice = device;
        connectedInfo = savedConnectedInfo;
      } catch (recoveryError) {
        // The recovery itself failed — not just the original call this was trying to paper over.
        // Confirmed in the field (2026-09-02, a separate log from the one that motivated
        // withGattRecovery in the first place): every leg from here on is doomed against this same
        // now-dead connection, yet nothing was telling mobile-files.js that. forgetConnection()'s
        // own disconnectListener call already fired for the disconnect just above, with
        // recoveringGattOperation true — mobile-files.js's onBleDisconnected saw that and
        // deliberately ignored it (see recoveringGattOperation's own doc), on the expectation this
        // reconnect would shortly succeed. Now that it hasn't, this fires the "real" notification
        // that call was withheld pending — flipping the flag back first, or onBleDisconnected
        // ignores this one too. Without it, connectedDevice stayed null (forgetConnection() already
        // cleared it, and it's never reached the restore two lines up) while nothing ever ran
        // stopAutoPull() or told the operator — every later auto-pull tick just silently no-opped
        // on isConnected() being false, forever, with the UI still reading "connected".
        recoveringGattOperation = false;
        disconnectListener?.(false);
        // Lets pullFromConnectedPhone's own per-leg loop tell "this leg's recovery failed, but the
        // connection may still be fine for the next one" (no tag) apart from "the connection itself
        // is gone, every remaining leg is doomed too" (tagged) — see its own doc at each catch site.
        recoveryError.connectionLost = true;
        throw recoveryError;
      } finally {
        recoveringGattOperation = false;
      }
      return await fn();
    }
  }

  try {
    // Raced against a timeout like every other bare GATT call in this file (see
    // DEVICE_INFO_READ_TIMEOUT_MS's own doc) — without it, a phone that's just gone out of range
    // left this hanging indefinitely rather than failing, confirmed in the field at ~10.6s for
    // one real drop and with no guaranteed upper bound at all. That mattered more once
    // mobile-files.js's own auto-pull loop started awaiting each pull before scheduling the next
    // (see scheduleNextAutoPull's own doc) — an unbounded hang here now stalls the *entire* loop,
    // not just this one tick.
    //
    // Wrapped in withGattRecovery, like every leg below — originally left out on the theory that
    // a failure here means this whole tick has nothing to work with yet, so recovering the
    // connection down at the leg level would already keep it from ever poisoning a *later* tick's
    // own copy of this same call. Confirmed wrong in the field (2026-09-02): this call can be hit
    // directly by the exact same instant "GATT operation failed for unknown reason" collision,
    // independent of any leg, and without recovery here it just burns ticks toward
    // PERSISTENT_FAILURE_THRESHOLD (mobile-files.js) — that watchdog decides when to give up, it
    // doesn't recover anything — extending the outage all the way to a full abandon+reconnect for
    // what a single retry here would have cleared. withGattRecovery itself still leaves a genuine
    // withTimeout hang (isTimeout-tagged) alone rather than retrying it — see its own doc.
    service = await withGattRecovery(getConnectedDeviceName() || 'unknown device', () => withTimeout(
      device.gatt.getPrimaryService(SERVICE_UUID), DEVICE_INFO_READ_TIMEOUT_MS,
      'Timed out getting the primary service — the connection may be dead despite isConnected() still reading true.',
    ));
  } catch (e) {
    // Unlike every leg below, this one has no try/catch of its own to fall into and log via —
    // confirmed in the field as a real, silent gap: isConnected() can still read true (a link
    // that's dead in practice but hasn't fired 'gattserverdisconnected' — see abandonConnection's
    // own doc above) while this very first GATT call already fails, and without this it
    // propagated straight to the caller with nothing logged here at all, making a run of failed
    // auto-pull ticks look like they'd done nothing rather than shown WHY.
    bleError(`[mule-ble] pull failed for "${getConnectedDeviceName() || 'unknown device'}": could not get the primary service (connection may be dead despite isConnected() still reading true)`, e);
    throw e;
  }
  // Re-read DeviceInfo fresh on every call rather than trusting connectedInfo (the connect-time
  // snapshot) — relayCount, unlike raceLabel, is a genuinely dynamic quantity: it drops as
  // relayed data finishes syncing away and rises as another device relays something new through
  // this one. Trusting the stale snapshot meant this function could never notice either
  // direction happening mid-connection: once relayCount was ever >0 at connect time, it kept
  // re-fetching the (potentially large, chunked) relay manifest on every single auto-pull tick
  // forever, even long after relayCount had genuinely dropped back to 0 — confirmed in the field
  // as continuous, pointless BLE traffic against an otherwise fully idle phone.
  //
  // Aborts the whole pull on failure here, same as the getPrimaryService call just above — no
  // "use the last-known copy and carry on" fallback. That fallback used to exist on the theory
  // that a single transient hiccup on this one read shouldn't cost the legs below a chance to
  // still succeed, but a failure here specifically via DEVICE_INFO_READ_TIMEOUT_MS below means
  // this waited the *entire* timeout budget with zero response — every bit as strong a "this
  // connection is dead" signal as getPrimaryService failing, not a one-off glitch on an
  // otherwise-healthy link. Confirmed in the field: continuing past a real timeout here every
  // time just cascaded into the exact same "GATT Server is disconnected" failure on every relay
  // leg below, one after another, for nothing but log noise — the fallback never once actually
  // salvaged a leg the abort-early path would have missed.
  //
  // Wrapped in withGattRecovery, same as the getPrimaryService call just above — this is in fact
  // the exact call the 2026-09-02 field evidence for wrapping that one was drawn from: "pull
  // failed ... could not refresh DeviceInfo ... GATT operation failed for unknown reason", an
  // instant collision, not a genuine DEVICE_INFO_READ_TIMEOUT_MS hang (that case stays
  // unretried — see withGattRecovery's own isTimeout guard).
  let deviceInfo;
  try {
    deviceInfo = await withGattRecovery(getConnectedDeviceName() || 'unknown device', () => withTimeout(
      readDeviceInfoFromService(service), DEVICE_INFO_READ_TIMEOUT_MS,
      'Timed out refreshing DeviceInfo before pulling.',
    ));
  } catch (e) {
    // Logged explicitly here for the same reason as the getPrimaryService catch above — this
    // has no try/catch of its own further out to fall into and log via, so without this the
    // failure would propagate silently as far as this file's own diagnostic trail is concerned.
    bleError(`[mule-ble] pull failed for "${getConnectedDeviceName() || 'unknown device'}": could not refresh DeviceInfo (connection may be dead despite isConnected() still reading true)`, e);
    throw e;
  }
  connectedInfo = deviceInfo;
  // Every device-specific log line for the rest of this pull uses this — the connected phone's
  // own name for its own race and the relay-manifest fetch, an individual relay's own origin name
  // for each relayed leg (see the loop below) — so a log spanning several legs/devices stays
  // self-identifying line by line.
  const connectedName = deviceInfo.deviceName || deviceInfo.deviceId || 'unknown device';
  // Progress delivery's two transport hooks (see js/progress-delivery.js). Closures here, not module
  // functions, because withGattRecovery() re-binds `service` after a reconnect and these must always
  // use the current one. [sendProgress]: one envelope ({pages, more, ...adoption/target fields}) to
  // the phone, with the same GATT recovery every other write here gets. [readProgressVector]: the
  // phone's own cursor vector re-read after a page, so the next page starts from what it actually
  // applied ("" = holds nothing); null when it cannot be read - the loop then stops rather than
  // guess. A dead link still propagates so connectionLost handling sees it.
  const sendProgress = (envelope) => withGattRecovery(connectedName, () => deliverProgress(service, envelope));
  const readProgressVector = async () => {
    try {
      const info = await withGattRecovery(connectedName, () => withTimeout(
        readDeviceInfoFromService(service), DEVICE_INFO_READ_TIMEOUT_MS, 'Timed out reading the progress cursor.'));
      return typeof info?.progressVector === 'string' ? info.progressVector : '';
    } catch (e) {
      if (e.connectionLost) throw e;
      return null;
    }
  };

  // Each leg (this device's own race, plus one per relay entry) is pulled independently —
  // one failing (a relay entry the phone can no longer actually serve, a mid-transfer BLE
  // hiccup) must never discard data another leg already successfully retrieved, which the
  // previous single-try/no-catch version did: any one exception rejected the whole call,
  // throwing away e.g. this device's own already-pulled history along with it.
  const results = [];
  const errors = [];
  // Set the moment any leg's own withGattRecovery reconnect attempt definitively fails (see its
  // own connectionLost-tagging doc) — every GATT call left in this tick is against that exact
  // same now-dead connection, so there's nothing left worth spending a whole further ~14s
  // recovery cycle (RECONNECT_COOLDOWN_MS + GATT_RECONNECT_TIMEOUT_MS) attempting per leg.
  // Confirmed in the field (2026-09-02): a second relay leg tried and failed its own doomed
  // recovery cycle right after the first one already proved the link was gone.
  let connectionLost = false;

  // A pure Mule phone (no race of its own — e.g. its operator is only there to bridge
  // Time/Bibs phones to the server, never recording anything itself) has an empty raceLabel
  // and a null servingState.raceId on the Kotlin side, which makes streamRecords() bail out
  // with a bare `return` — no response at all, guaranteeing this leg burns the full 15s
  // PULL_TIMEOUT_MS for nothing before the relay entries below (where such a phone's actual
  // data lives) ever get a turn. Skipping it here isn't just an optimization: without it, a
  // slow/impatient operator could give up during that pointless wait and never see the
  // relayed data at all.
  // Never staleness-checked — see isRaceLabelStale's own doc: deviceInfo.raceLabel being reported
  // at all already means it's what the phone is actively recording right now, no matter how old
  // its own label date is (a multi-day event's label is set once on day 1 and never changes).
  if (deviceInfo.raceLabel) {
    // Sanitised for the cursor key and the result we hand back — never for the wire request
    // itself, but this leg's own PullRequest carries no raceLabel at all (see pullOne below), so
    // there's nothing here that needs to stay raw.
    const raceLabel = sanitiseName(deviceInfo.raceLabel);
    const deviceName = sanitiseName(deviceInfo.deviceName || deviceInfo.deviceId) || 'unknown-device';
    const since = getLastPulledLineNumber(deviceInfo.deviceId, raceLabel);
    // A decrease is impossible under normal monotonic operation — the only way this phone's
    // own reported lastLineNumber can be LOWER than our already-pulled cursor is if its race
    // identity was reset out from under us (a local race deleted and recreated under the same
    // label — see the mobile app's HistoryAction.NEW_RACE). Reset our own cursor and pull from
    // scratch in that case; continuing to request "since <our now-stale, too-high cursor>"
    // would return nothing and silently miss the new race — including its own NewRace marker —
    // forever. advanceLastPulledLineNumber below only ever moves the cursor forward, so without
    // this explicit reset a correctly-fetched low-numbered pull would never actually update it.
    // Guarded on `typeof === 'number'`, not just falsy/nullish coalescing to 0 — a DeviceInfo
    // payload that genuinely omits this field (an older phone build) must never be treated the
    // same as a genuine "0" (a confirmed-empty race), which would otherwise force every single
    // poll into a full re-pull forever the moment our own cursor ever advances past 0.
    const raceLikelyReset = typeof deviceInfo.lastLineNumber === 'number' && deviceInfo.lastLineNumber < since;
    if (raceLikelyReset) resetLastPulledLineNumber(deviceInfo.deviceId, raceLabel);
    const effectiveSince = raceLikelyReset ? 0 : since;
    try {
      const ownLines = await withGattRecovery(connectedName, () => pullOne(service, {
        sinceLineNumber: effectiveSince,
        requestKey: computeRequestKey(null, null, effectiveSince),
      }, connectedName));
      advanceLastPulledLineNumber(deviceInfo.deviceId, raceLabel, ownLines);
      // originDeviceId/originRaceLabel null: this leg is the connected phone's own race, not a
      // relay — see sendSinkAck's own doc on why this must stay distinct from deviceId (which is
      // this same phone's true device id, used for local storage/cursor keying, not the ack's
      // origin identity).
      results.push({ raceLabel, deviceName, deviceId: deviceInfo.deviceId, originDeviceId: null, originRaceLabel: null, lines: ownLines });
    } catch (e) {
      bleError(`[mule-ble] pull failed for own race "${raceLabel}" for "${connectedName}"`, e);
      errors.push(e);
      if (e.connectionLost) connectionLost = true;
    }
  } else {
    bleLog(`[mule-ble] "${connectedName}" has no race of its own (pure Mule) — skipping straight to relay entries`);
  }

  // Delivers this browser's own progress log for whichever course this phone's own race actually
  // is - the BLE half of the "phone can ask for progress" feature (in practice, since Web Bluetooth
  // never lets a peripheral initiate anything, the browser volunteers it on every tick instead;
  // see this file's own top-of-function doc for currentRaceCandidates). No matching candidate is
  // the "reject" case: silently skipped, no wire-level error sent back - the browser is the sole
  // authority on whether delivery should happen at all, since it knows both sides of the
  // comparison. What is sent is whatever the phone lacks according to the cursor vector it reports
  // in DeviceInfo (docs/progress-log.md): a page at a time, re-reading the phone's cursor after each
  // so a page it did not apply is never followed by ones that depend on it. A phone that already
  // holds everything costs nothing beyond the DeviceInfo read this pull was making anyway.
  //
  // A delivery failure is logged but deliberately NOT pushed onto the shared `errors` array the
  // final "throw only if every leg failed" check below reads - this leg never contributes actual
  // device data to `results` either way, so folding its own failures into that check would make a
  // pure-Mule phone (no own race, no relay entries) with a failed-but-otherwise-healthy progress
  // delivery throw as if the whole pull had failed, when nothing it's actually responsible for
  // (device records) did. connectionLost still propagates as normal - a genuinely dead link is
  // exactly as relevant to the relay legs after this one as any other leg's own recovery failure.
  if (currentRaceCandidates.length && !connectionLost) {
    const phoneRaceLabel = sanitiseName(deviceInfo.raceLabel);
    const match = phoneRaceLabel ? currentRaceCandidates.find(c => c.raceLabel === phoneRaceLabel) : null;
    if (match) {
      try {
        const r = await deliverProgressPages({
          state: match.state, vector: deviceInfo.progressVector, maxRecords: BLE_PAGE_RECORDS,
          send: sendProgress,
          readVector: readProgressVector,
        });
        if (!r.sentPages) bleLog(`[mule-ble] "${connectedName}" already has the latest progress - nothing to deliver`);
        else bleLog(`[mule-ble] delivered ${r.sentRecords} progress record(s) in ${r.sentPages} page(s) to "${connectedName}"${r.complete ? '' : ' - more to follow on the next visit'}`);
      } catch (e) {
        bleError(`[mule-ble] failed to deliver progress to "${connectedName}"`, e);
        if (e.connectionLost) connectionLost = true;
      }
    } else {
      bleLog(`[mule-ble] "${connectedName}"'s own race ("${deviceInfo.raceLabel}") doesn't match any currently loaded race - not delivering progress`);
    }
  }

  // Phase 3, case 1 - the connected phone IS itself one of the operator's adopted devices (matched
  // by its own (deviceName, raceLabel) - the same identity the Devices tab's own adoption tick and
  // the server's adoption marker use; see adoptionTargetFor): deliver directly, tagged with
  // targetDeviceId/targetRaceLabel, bypassing the raceLabel-match gate entirely (racemaster-
  // mobile's PeripheralSyncService.handleProgressPayload adopts the identity on receipt). The
  // vector the phone reports belongs to its old race (different authors), so it simply means "send
  // everything" for the target race; once the first page has been applied the phone has renamed
  // itself and reports the new race's vector, which carries the remaining pages on. An adoption-only
  // envelope (no pages) goes when no progress is held yet for the target race.
  if (adoptedTargets.length && !connectionLost) {
    const directTarget = adoptionTargetFor(adoptedTargets, deviceInfo.deviceName || deviceInfo.deviceId, deviceInfo.raceLabel);
    if (directTarget) {
      try {
        const r = await deliverProgressPages({
          state: directTarget.state, vector: deviceInfo.progressVector, maxRecords: BLE_PAGE_RECORDS,
          send: sendProgress,
          readVector: readProgressVector,
          extra: adoptionFields(directTarget, deviceInfo.deviceId), sendAdoptionOnly: true,
        });
        if (r.sentPages) bleLog(`[mule-ble] delivered ${r.sentRecords} targeted progress record(s) in ${r.sentPages} page(s) to adopted device "${connectedName}" (direct, raceLabel="${directTarget.raceLabel}")`);
      } catch (e) {
        bleError(`[mule-ble] failed to deliver targeted progress to adopted device "${connectedName}"`, e);
        if (e.connectionLost) connectionLost = true;
      }
    }
  }

  // Only bothered with at all when relayCount says there's something to fetch, so a leaf
  // Time/Bibs/CP phone (always relayCount 0) never pays this extra round trip. Beyond that,
  // cachedRelayEntries (see its own doc above) is reused as-is whenever relayManifestCacheKey()
  // (below) reports no change since it was last fetched — an *existing* origin's own new data is
  // picked up by its own per-origin delta pull below via its cursor regardless, with no need to
  // re-fetch the manifest just to learn that. This is what turns "refetch the whole manifest
  // every single auto-pull tick, forever" into "refetch only when the manifest's actual content
  // last changed." A failure here is treated the same as any other leg failing (see the
  // try/catch pattern above/below) — logged and pushed onto errors, never discarding whatever
  // the own-race leg above already retrieved, and never left cached under a key it wasn't
  // actually fetched for.
  let relayEntries = [];
  if (connectionLost) {
    // Skip the fetch entirely (never mind attempting it and catching another doomed failure) —
    // no cache update either, since it was never actually fetched this tick.
  } else if (deviceInfo.relayCount > 0) {
    const cacheKey = relayManifestCacheKey(deviceInfo);
    if (cachedRelayEntries && cachedRelayManifestKey === cacheKey) {
      relayEntries = cachedRelayEntries;
    } else {
      try {
        relayEntries = await withGattRecovery(connectedName, () => pullRelayManifestEntries(service, connectedName));
        cachedRelayEntries = relayEntries;
        cachedRelayManifestKey = cacheKey;
      } catch (e) {
        bleError(`[mule-ble] failed to fetch relay manifest from "${connectedName}"`, e);
        errors.push(e);
        if (e.connectionLost) connectionLost = true;
      }
    }
  } else {
    cachedRelayEntries = null;
    cachedRelayManifestKey = null;
  }

  // Phase 3, case 2 - relay-forward: relayEntries just proved "connectedName" can reach each of
  // these origins (it's already relaying their records), so for any adopted target found among
  // them, hand its progress off here too, tagged the same way as the direct case above - the
  // receiving phone either adopts it (if it turns out to BE the target) or caches-and-forwards it
  // again itself, recursively, through however many further mule hops separate it from the true
  // target (see racemaster-mobile's own MuleSyncEngine.deliverTargetedProgressIfPending).
  // There is no way to ask the target what it holds from here, so the vector to send from is the
  // one the Mule's relay manifest reports for it (the phone's own word, when the Mule has read it),
  // else the one remembered from what this browser last forwarded for it - see
  // forwardedRelayProgress. Pages are assumed applied once the Mule accepted them.
  if (adoptedTargets.length && !connectionLost) {
    for (const relay of relayEntries) {
      const target = adoptionTargetFor(adoptedTargets, relay.originDeviceName || relay.originDeviceId, relay.originRaceLabel);
      if (!target) continue;
      const key = `${deviceInfo.deviceId}|${relay.originDeviceId}|adopt`;
      try {
        const r = await deliverProgressPages({
          state: target.state, vector: relay.progressVector ?? forwardedRelayProgress.get(key) ?? {},
          maxRecords: BLE_PAGE_RECORDS, send: sendProgress,
          extra: adoptionFields(target, relay.originDeviceId), sendAdoptionOnly: true,
        });
        forwardedRelayProgress.set(key, r.vector);
        if (r.sentPages) bleLog(`[mule-ble] forwarded ${r.sentRecords} progress record(s) in ${r.sentPages} page(s) for adopted device "${relay.originDeviceId}" (raceLabel="${target.raceLabel}") via relay through "${connectedName}"`);
      } catch (e) {
        bleError(`[mule-ble] failed to forward progress for adopted device "${relay.originDeviceId}" via "${connectedName}"`, e);
        if (e.connectionLost) connectionLost = true;
        break;
      }
    }
  }

  // Relay-forward of the CURRENT race's progress - the relayed-phone twin of the own-race leg
  // above, for a connected Mule that has no race of its own (or a different one) but is relaying
  // for phones that ARE running a race loaded here. That leg's raceLabel match only ever looks at
  // the connected phone itself, so a pure Mule - the normal field setup - never matched and never
  // got progress for the phones it serves. Same hand-off as the adopted-device case just above
  // (targetDeviceId = the relayed phone; the Mule caches it and delivers it on its next
  // connection to that phone, see racemaster-mobile's MuleSyncEngine.deliverTargetedProgressIfPending),
  // but with NO targetRaceLabel/fromRaceLabel/targetDeviceName: the receiver is already on the
  // right race, so this is plain delivery, not an adoption signal (and a Mule never writes a
  // server adoption marker for it). Pages, never the whole log: a big race is far too much to push
  // over BLE for one changed runner, so only what the relayed phone lacks goes, from the vector the
  // manifest reports for it or, failing that, the one remembered from the last forward.
  if (currentRaceCandidates.length && !connectionLost) {
    for (const relay of relayEntries) {
      const label = sanitiseName(relay.originRaceLabel || '');
      const match = label ? currentRaceCandidates.find(c => c.raceLabel === label) : null;
      if (!match) continue;
      // Already covered by the adopted-device case above - don't send it twice.
      if (adoptionTargetFor(adoptedTargets, relay.originDeviceName || relay.originDeviceId, relay.originRaceLabel)) continue;
      const key = `${deviceInfo.deviceId}|${relay.originDeviceId}`;
      try {
        const r = await deliverProgressPages({
          state: match.state, vector: relay.progressVector ?? forwardedRelayProgress.get(key) ?? {},
          maxRecords: BLE_PAGE_RECORDS, send: sendProgress,
          extra: { targetDeviceId: relay.originDeviceId },
        });
        forwardedRelayProgress.set(key, r.vector);
        const who = relay.originDeviceName || relay.originDeviceId;
        if (!r.sentPages) bleLog(`[mule-ble] "${who}" (relayed via "${connectedName}") already has the latest progress - nothing to forward`);
        else bleLog(`[mule-ble] forwarded ${r.sentRecords} progress record(s) in ${r.sentPages} page(s) for relayed device "${who}" via "${connectedName}"${r.complete ? '' : ' - more to follow'}`);
      } catch (e) {
        bleError(`[mule-ble] failed to forward progress for relayed device "${relay.originDeviceName || relay.originDeviceId}" via "${connectedName}"`, e);
        if (e.connectionLost) connectionLost = true;
        break;
      }
    }
  } else if (relayEntries.length && !currentRaceCandidates.length) {
    bleLog(`[mule-ble] "${connectedName}" relays ${relayEntries.length} device(s) but no race is loaded here with progress - nothing to forward`);
  }

  for (const relay of relayEntries) {
    // Bails out of every remaining relay leg the instant one leg's own recovery has already
    // proven the connection dead — see connectionLost's own doc above.
    if (connectionLost) break;
    // The relayed race's own origin device name, not the connected phone's (connectedName) —
    // this identifies whose data a given leg actually is, which matters here specifically since
    // one connected Mule can be relaying several genuinely different origin devices in the same
    // pull; every message below names the one this particular leg is about.
    const relayDeviceLabel = relay.originDeviceName || relay.originDeviceId || 'unknown device';
    // See getRaceStaleAfterDays()'s own doc — racemaster-mobile's own equivalent facility DOES
    // already filter a stale relay source out of the manifest on the phone's own side
    // (PeripheralSyncService.freshRelayManifest), so this is normally redundant in practice
    // against an up-to-date phone build; kept as a real check anyway (not just relying on the
    // phone's own filtering) so an older phone build, or a different setting on each side, still
    // gets the web app's own threshold honoured. lastLineNumber (see isRaceLabelStale's own doc)
    // is what keeps a still-actively-relayed multi-day event's own old-dated label from being
    // wrongly excluded here.
    if (isRaceLabelStale(relay.originRaceLabel, relay.originDeviceId, relay.lastLineNumber)) {
      bleLog(`[mule-ble] skipping relayed race "${relay.originRaceLabel}" for "${relayDeviceLabel}" (relayed via "${connectedName}") — older than the configured stale threshold (${getRaceStaleAfterDays()}d)`);
      continue;
    }
    // originDeviceId/originRaceLabel go out on the wire below exactly as the phone itself
    // reported them — that's how it identifies which relayed race to stream back, and must
    // match its own internal records byte for byte. Only the sanitised copies (raceLabel/
    // deviceName below) are used for our own cursor key and the returned result.
    const raceLabel = sanitiseName(relay.originRaceLabel);
    const deviceName = sanitiseName(relay.originDeviceName || relay.originDeviceId) || 'unknown-device';
    const since = getLastPulledLineNumber(relay.originDeviceId, raceLabel);
    // See the identical check above (own-race leg) — a decrease means the origin device's race
    // was reset out from under this whole relay chain. Same typeof guard, same reasoning.
    const raceLikelyReset = typeof relay.lastLineNumber === 'number' && relay.lastLineNumber < since;
    if (raceLikelyReset) resetLastPulledLineNumber(relay.originDeviceId, raceLabel);
    const effectiveSince = raceLikelyReset ? 0 : since;
    try {
      const lines = await withGattRecovery(relayDeviceLabel, () => pullOne(service, {
        sinceLineNumber: effectiveSince,
        originDeviceId: relay.originDeviceId,
        originRaceLabel: relay.originRaceLabel,
        requestKey: computeRequestKey(relay.originDeviceId, relay.originRaceLabel, effectiveSince),
      }, relayDeviceLabel));
      advanceLastPulledLineNumber(relay.originDeviceId, raceLabel, lines);
      results.push({ raceLabel, deviceName, deviceId: relay.originDeviceId, originDeviceId: relay.originDeviceId, originRaceLabel: relay.originRaceLabel, lines });
    } catch (e) {
      bleError(`[mule-ble] pull failed for relayed race "${raceLabel}" for "${relayDeviceLabel}" (relayed via "${connectedName}")`, e);
      errors.push(e);
      if (e.connectionLost) connectionLost = true;
    }
  }

  // Best-effort ack, so the phone's own UI can show these lines as synced — not required
  // for the pull itself to have succeeded, so a failure here is never fatal. isSink: true is
  // what turns that into a genuine green "reached a sink" confirmation rather than just an
  // intermediate orange "relayed to somebody" one (see AckPayload's own doc in
  // ~/racemaster-mobile's MuleGattProfile.kt) — this connection's whole purpose is bringing
  // data home to the racemaster server, so it always identifies as a sink.
  // Skipped once connectionLost — the connection's already confirmed dead, and unlike every call
  // above, this one has no timeout of its own to bound how long a doomed attempt could hang for.
  const ackedOrigins = results
    .filter(r => r.lines.length)
    .map(r => ({ originDeviceId: r.originDeviceId, originRaceLabel: r.originRaceLabel, lineNumbers: r.lines.map(l => l.lineNumber) }));
  if (ackedOrigins.length && !connectionLost) {
    await sendSinkAck(service, ackedOrigins);
  }

  // Only throw if every leg failed — a fully-failed pull should still surface as an error
  // (existing behaviour, e.g. the "no active race" timeout), not silently resolve to nothing.
  if (!results.length && errors.length) throw errors[0];

  return results;
}