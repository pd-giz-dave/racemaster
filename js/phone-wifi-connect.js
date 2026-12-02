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
import { openPhoneBridge, closePhoneBridge, isPhoneBridgeOpen, onPhoneBridgeClosed } from './phone-bridge.js';
import { on, getEl, showStatus, showChoiceDialog } from './ui.js';

const KNOWN_CONNECTIONS_KEY = 'racemaster-phone-wifi-known';
const MAX_KNOWN_CONNECTIONS = 8; // BLE's own known-device list stays naturally bounded by the
// browser's real permission grants; this has no such bound, so cap it the same way the choice
// dialog itself stays scannable at a glance.
const DEFAULT_PORT = 8787;
const POLL_INTERVAL_MS = 5000; // matches MuleGattProfile.RECOMMENDED_POLL_INTERVAL_MS

let renderAll = null;
let pollTimer = null;
let connection = null; // { address, port, token, deviceName, raceLabel }
let pullInProgress = false;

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
  btn.textContent = isPhoneBridgeOpen() ? `Disconnect (${connection?.deviceName || connection?.address})` : 'Connect to Phone (WiFi)…';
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
    showForm(false);
    updateButtonLabel();
    startAutoPoll();
    showStatus(`Connected to ${deviceName || address}.`);
  } catch (e) {
    showStatus(e.message || 'Could not connect to the phone.', true);
  }
}

async function onConnectButtonClick() {
  if (isPhoneBridgeOpen()) {
    closePhoneBridge();
    connection = null;
    updateButtonLabel();
    stopAutoPoll();
    showStatus('Disconnected from phone.');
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
  pollTimer = setTimeout(pollTick, POLL_INTERVAL_MS);
}

async function pollTick() {
  try {
    await pullAndSyncConnectedPhone({ silent: true });
  } finally {
    if (isPhoneBridgeOpen()) pollTimer = setTimeout(pollTick, POLL_INTERVAL_MS);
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

export async function pullAndSyncConnectedPhone({ silent = false } = {}) {
  if (pullInProgress || !isPhoneBridgeOpen() || !connection) return;
  const session = getSession();
  const username = getUsername();
  if (!session || !username) {
    if (!silent) showStatus('Sign in on the Datasets page first.', true);
    return;
  }
  pullInProgress = true;
  try {
    const raceLabel = connection.raceLabel;
    if (!raceLabel) {
      if (!silent) showStatus('No active race known for this phone yet — try Refresh after it starts one.', true);
      return;
    }
    const since = Number(localStorage.getItem(`racemaster-phone-wifi-since-${raceLabel}`) || '0');
    const records = await apiLocalGetHistory(connection.token, raceLabel, since);
    if (!records.length) {
      if (!silent) showStatus('Nothing new from the phone.');
      return;
    }
    const lines = records.map(toStoredLine);
    const deviceName = connection.deviceName || connection.address;
    let pushed;
    try {
      const result = await apiPushMobileSync(session.token, raceLabel, deviceName, lines, { authoritative: true });
      pushed = !result.error;
    } catch {
      pushed = false;
    }
    const maxLine = Math.max(...records.map(r => r.lineNumber));
    localStorage.setItem(`racemaster-phone-wifi-since-${raceLabel}`, String(maxLine));
    if (pushed) {
      await apiLocalAck(connection.token, raceLabel, records.map(r => r.lineNumber));
      await renderAll?.();
      showStatus(`Pulled ${lines.length} record(s) from the phone — synced to the server.`);
    } else {
      savePendingMobileFile(username, raceLabel, deviceName, deviceName, lines);
      await renderAll?.();
      showStatus(`Pulled ${lines.length} record(s) from the phone — server unreachable, saved locally.`, true);
    }
  } catch (e) {
    if (!silent) showStatus(e.message || 'Failed to pull from the phone.', true);
  } finally {
    pullInProgress = false;
  }
}

export function wirePhoneWifiControls() {
  on('btn-connect-phone-wifi', 'click', onConnectButtonClick);
  on('btn-phone-wifi-save', 'click', onSaveFormClick);
  on('btn-phone-wifi-cancel', 'click', onCancelFormClick);
  onPhoneBridgeClosed(() => {
    connection = null;
    updateButtonLabel();
    stopAutoPoll();
  });
  updateButtonLabel();
}
