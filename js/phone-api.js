'use strict';

// Clients for a connected phone's own local HTTP API (racemaster-mobile's LocalHttpServer.kt),
// reached through the popup bridge in phone-bridge.js rather than fetch(). Every function takes a `phone` handle, { token, bridge } — that
// phone's own pairing token (see phone-token.js) and its own bridge (createPhoneBridge()) — so any
// number of phones can be talked to at once. Split out of storage.js, which re-exports all of it,
// so existing `import ... from './storage.js'` callers are unchanged.

// One request through this phone's own bridge, authenticated with this phone's own token.
function callPhone(phone, method, path, body) {
  return phone.bridge.call(method, path, phone.token, body);
}

// ---- Phone-WiFi API calls (racemaster-mobile's LocalHttpServer.kt — TODO.md's "Mule mode
// tweak") ----
//
// A separate, parallel set of functions rather than a mode flag threaded through the
// apiXxx/apiPushMobileSync functions above: the auth (a phone-pairing token, not this app's own
// login token), base path (/api/local/ vs /api/mobile/), and transport (postMessage via
// phone-bridge.js, not a same-origin fetch()) all differ enough that keeping them separate is
// clearer than making the existing functions polymorphic over "remote server vs phone".

// GET /api/local/ping is deliberately the one unauthenticated route (LocalHttpServer.kt) — a
// reachability probe only. It ignores whatever token it's given, so a 200 here says nothing
// about whether that token is actually valid; only the auth-gated calls below can tell you that.
export async function apiLocalPing(phone) {
  const { status, body } = await callPhone(phone, 'GET', '/api/local/ping');
  return status === 200 && body?.ok === true;
}

// The same unauthenticated ping, for what it says about the phone: { deviceName, deviceId } (a phone
// build that predates the identity reply yields neither — null). This is how the subnet scan names
// a phone and derives its token (phone-token.js) before it has any token to present. Returns null
// when nothing sensible answered.
export async function apiLocalIdentity(phone) {
  const { status, body } = await callPhone(phone, 'GET', '/api/local/ping');
  if (status !== 200 || body?.ok !== true) return null;
  return { deviceName: body.deviceName || null, deviceId: body.deviceId || null };
}

// Every other /api/local/... route is bearer-gated against the phone's own local pairing token
// (requireLocalToken in LocalServerAuth.kt) — a 401 here means that token, not the connection
// itself; everything below surfaces that distinctly rather than a bare "Phone returned 401".
function throwOnLocalApiError(status) {
  if (status === 401) {
    throw new Error('The phone rejected the pairing token — it is derived from the phone\u2019s name, so this usually means an older RaceMaster build on the phone.');
  }
  throw new Error(`Phone returned ${status}`);
}

export async function apiLocalStatus(phone) {
  const { status, body } = await callPhone(phone, 'GET', '/api/local/status');
  if (status !== 200) throwOnLocalApiError(status);
  return body; // { deviceId, deviceName, raceLabel, lastLineNumber }
}

// One page of the phone's own history past `since`: the phone sends at most a bounded number of
// records, lowest line first (LocalServerTuning.HISTORY_PAGE_RECORDS in the Android app), so a big
// backlog never has to survive one long transfer over a weak link. `more` is true when records past
// this page exist — the caller pulls again at once, from the highest line it received. A phone that
// predates the marker sends none, which reads as false (the whole history, as it always did).
export async function apiLocalGetHistory(phone, raceLabel, since) {
  const { status, body } = await callPhone(phone, 'GET', `/api/local/${encodeURIComponent(raceLabel)}/history?since=${since}`);
  if (status !== 200) throwOnLocalApiError(status);
  return { records: body.records || [], more: body.more === true };
}

// How long the phone is asked to hold apiLocalWait's request when nothing new is written: it answers the
// moment something is, so this only bounds an idle request. Under the bridge's 15 s per-request limit.
export const WAIT_HOLD_MS = 10_000;

// Like apiLocalGetHistory, but held open by the phone until a line past `since` is written (or WAIT_HOLD_MS
// runs out, an empty reply), so a bib closed on a Close phone arrives at once, in this reply, instead of at
// the next poll. A phone build that predates the route answers 404, thrown as an error with `unsupported`
// set: the caller then just polls that phone, as it always did.
export async function apiLocalWait(phone, raceLabel, since) {
  const { status, body } = await callPhone(phone, 'GET', `/api/local/${encodeURIComponent(raceLabel)}/wait?since=${since}&holdMs=${WAIT_HOLD_MS}`);
  if (status === 404) { const e = new Error('This phone cannot hold a request open (older RaceMaster build) - it is polled instead'); e.unsupported = true; throw e; }
  if (status !== 200) throwOnLocalApiError(status);
  return { records: body.records || [], more: body.more === true };
}

export async function apiLocalAck(phone, raceLabel, lineNumbers) {
  const { status } = await callPhone(phone, 'POST', `/api/local/${encodeURIComponent(raceLabel)}/ack`, { lineNumbers });
  return status === 200;
}

// A Mule phone with no active race of its own (pure relay duty) reports an empty raceLabel from
// apiLocalStatus — these three cover what apiLocalGetHistory/apiLocalAck never could: whatever
// it's separately holding on OTHER, genuinely different nearby phones' behalf after pulling it
// phone-to-phone (LocalHttpServer.kt's relay routes). Without these, a web app connected over WiFi to a Mule only ever saw that Mule's own
// race — nothing it was relaying for anyone else ever made it through.
export async function apiLocalRelayManifest(phone) {
  const { status, body } = await callPhone(phone, 'GET', '/api/local/relay/manifest');
  if (status !== 200) throwOnLocalApiError(status);
  return body.entries || []; // [{ originDeviceId, originDeviceName, originRaceLabel, lastLineNumber }]
}

// One page, with the same `more` marker as apiLocalGetHistory.
export async function apiLocalRelayHistory(phone, sourceDeviceId, sourceRaceLabel, since) {
  const path = `/api/local/relay/history?sourceDeviceId=${encodeURIComponent(sourceDeviceId)}&sourceRaceLabel=${encodeURIComponent(sourceRaceLabel)}&since=${since}`;
  const { status, body } = await callPhone(phone, 'GET', path);
  if (status !== 200) throwOnLocalApiError(status);
  return { records: body.records || [], more: body.more === true };
}

export async function apiLocalRelayAck(phone, sourceDeviceId, sourceRaceLabel, lineNumbers) {
  const { status } = await callPhone(phone, 'POST', '/api/local/relay/ack', { sourceDeviceId, sourceRaceLabel, lineNumbers });
  return status === 200;
}

export async function apiLocalPushProgress(phone, raceLabel, payload) {
  const { status } = await callPhone(phone, 'POST', `/api/local/${encodeURIComponent(raceLabel)}/progress`, { payload });
  return status === 200;
}

// Progress addressed to a device this phone merely RELAYS for (payload.targetDeviceId set). A different route from
// apiLocalPushProgress because that one only stores into a race the phone itself holds, and a
// pure Mule holds none; this one makes the Mule cache it and hand it on to the target.
export async function apiLocalPushRelayProgress(phone, payload) {
  const { status } = await callPhone(phone, 'POST', '/api/local/relay/progress', { payload });
  return status === 200;
}

// One-way, best-effort: tells a connected phone which race(s) this browser currently has loaded
// (see phone-wifi-connect.js's announceCurrentRace) — the offline-safe substitute a Mule phone's
// own Setup Race picker falls back to when it can't ask the remote server, and which it also
// relays on to its own nearby peers (LocalHttpServer.kt's
// POST /api/local/announce-race, MuleRepository.getAvailableRaces).
export async function apiLocalAnnounceRace(phone, races) {
  const { status } = await callPhone(phone, 'POST', '/api/local/announce-race', { races });
  return status === 200;
}
