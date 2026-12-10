'use strict';

import { callPhone } from './phone-bridge.js';

// Clients for a connected phone's own local HTTP API (racemaster-mobile's LocalHttpServer.kt),
// reached through the popup bridge in phone-bridge.js rather than fetch() — the WiFi twin of the
// Bluetooth path in mule-ble.js. Split out of storage.js, which re-exports all of it, so existing
// `import ... from './storage.js'` callers are unchanged.

// ---- Phone-WiFi API calls (racemaster-mobile's LocalHttpServer.kt — TODO.md's "Mule mode
// tweak") ----
//
// A separate, parallel set of functions rather than a mode flag threaded through the
// apiXxx/apiPushMobileSync functions above: the auth (a phone-pairing token, not this app's own
// login token), base path (/api/local/ vs /api/mobile/), and transport (postMessage via
// phone-bridge.js, not a same-origin fetch()) all differ enough that keeping them separate is
// clearer than making the existing functions polymorphic over "remote server vs phone" — mirrors
// how mule-ble.js's own Bluetooth path already sits alongside these as a third, independent way
// to reach a phone.

// GET /api/local/ping is deliberately the one unauthenticated route (LocalHttpServer.kt) — a
// reachability probe only. It ignores whatever token it's given, so a 200 here says nothing
// about whether that token is actually valid; only the auth-gated calls below can tell you that.
export async function apiLocalPing(token) {
  const { status, body } = await callPhone('GET', '/api/local/ping', token);
  return status === 200 && body?.ok === true;
}

// Every other /api/local/... route is bearer-gated against the phone's own local pairing token
// (requireLocalToken in LocalServerAuth.kt) — a 401 here means that token, not the connection
// itself; everything below surfaces that distinctly rather than a bare "Phone returned 401".
function throwOnLocalApiError(status) {
  if (status === 401) {
    throw new Error('The phone rejected this token — check it matches the one shown on its own "Connect via WiFi" screen.');
  }
  throw new Error(`Phone returned ${status}`);
}

export async function apiLocalStatus(token) {
  const { status, body } = await callPhone('GET', '/api/local/status', token);
  if (status !== 200) throwOnLocalApiError(status);
  return body; // { deviceId, deviceName, raceLabel, lastLineNumber }
}

// One page of the phone's own history past `since`: the phone sends at most a bounded number of
// records, lowest line first (LocalServerTuning.HISTORY_PAGE_RECORDS in the Android app), so a big
// backlog never has to survive one long transfer over a weak link. `more` is true when records past
// this page exist — the caller pulls again at once, from the highest line it received. A phone that
// predates the marker sends none, which reads as false (the whole history, as it always did).
export async function apiLocalGetHistory(token, raceLabel, since) {
  const { status, body } = await callPhone('GET', `/api/local/${encodeURIComponent(raceLabel)}/history?since=${since}`, token);
  if (status !== 200) throwOnLocalApiError(status);
  return { records: body.records || [], more: body.more === true };
}

export async function apiLocalAck(token, raceLabel, lineNumbers) {
  const { status } = await callPhone('POST', `/api/local/${encodeURIComponent(raceLabel)}/ack`, token, { lineNumbers });
  return status === 200;
}

// A Mule phone with no active race of its own (pure relay duty) reports an empty raceLabel from
// apiLocalStatus — these three cover what apiLocalGetHistory/apiLocalAck never could: whatever
// it's separately holding on OTHER, genuinely different nearby phones' behalf after pulling it
// over BLE (LocalHttpServer.kt's relay routes, the WiFi twin of mule-ble.js's own relay-manifest
// pull). Without these, a web app connected over WiFi to a Mule only ever saw that Mule's own
// race — nothing it was relaying for anyone else ever made it through.
export async function apiLocalRelayManifest(token) {
  const { status, body } = await callPhone('GET', '/api/local/relay/manifest', token);
  if (status !== 200) throwOnLocalApiError(status);
  return body.entries || []; // [{ originDeviceId, originDeviceName, originRaceLabel, lastLineNumber }]
}

// One page, with the same `more` marker as apiLocalGetHistory.
export async function apiLocalRelayHistory(token, sourceDeviceId, sourceRaceLabel, since) {
  const path = `/api/local/relay/history?sourceDeviceId=${encodeURIComponent(sourceDeviceId)}&sourceRaceLabel=${encodeURIComponent(sourceRaceLabel)}&since=${since}`;
  const { status, body } = await callPhone('GET', path, token);
  if (status !== 200) throwOnLocalApiError(status);
  return { records: body.records || [], more: body.more === true };
}

export async function apiLocalRelayAck(token, sourceDeviceId, sourceRaceLabel, lineNumbers) {
  const { status } = await callPhone('POST', '/api/local/relay/ack', token, { sourceDeviceId, sourceRaceLabel, lineNumbers });
  return status === 200;
}

export async function apiLocalPushProgress(token, raceLabel, payload) {
  const { status } = await callPhone('POST', `/api/local/${encodeURIComponent(raceLabel)}/progress`, token, { payload });
  return status === 200;
}

// Progress addressed to a device this phone merely RELAYS for (payload.targetDeviceId set) — the
// WiFi twin of mule-ble.js's relay-forward over Bluetooth. A different route from
// apiLocalPushProgress because that one only stores into a race the phone itself holds, and a
// pure Mule holds none; this one makes the Mule cache it and hand it on to the target.
export async function apiLocalPushRelayProgress(token, payload) {
  const { status } = await callPhone('POST', '/api/local/relay/progress', token, { payload });
  return status === 200;
}

// One-way, best-effort: tells a connected phone which race(s) this browser currently has loaded
// (see phone-wifi-connect.js's announceCurrentRace) — the offline-safe substitute a Mule phone's
// own Setup Race picker falls back to when it can't ask the remote server, and which it also
// relays on over Bluetooth to its own nearby peers (LocalHttpServer.kt's
// POST /api/local/announce-race, MuleRepository.getAvailableRaces).
export async function apiLocalAnnounceRace(token, races) {
  const { status } = await callPhone('POST', '/api/local/announce-race', token, { races });
  return status === 200;
}
