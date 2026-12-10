'use strict';

// The localStorage-backed bookkeeping behind the Web Bluetooth Mule client — none of it needs a
// live connection: the "skip races older than N days" threshold and race-label helpers, the
// per-device/per-race delta-sync cursor (last line number pulled), the memory of phones this
// browser has connected to before, and the device-adoption field helpers. Split out of
// mule-ble.js, which re-exports the public names so existing importers are unchanged.

// ---- Stale-race threshold (default 2 days, persisted) ----
//
// Shadows racemaster-mobile's own facility (SettingsRepository.raceStaleAfterDays, default
// DEFAULT_RACE_STALE_AFTER_DAYS = 2, UI label "Skip races older than (days)") — same purpose
// (don't keep bothering with a race nobody's actually still running), same default, but a
// necessarily different enforcement point: the phone's own version only ever filters what it
// *advertises* to a connecting Mule (PeripheralSyncService.freshRelayManifest — a stale relay
// source is dropped from the manifest, but the phone's own actively-recorded race is never
// filtered, and an explicitly-requested pull is served regardless of staleness) — there's no
// Kotlin precedent for a *puller* deciding not to ask in the first place, since the real app
// never had to be one. pullFromConnectedPhone() below is what actually applies this, skipping a
// leg (a relay entry — never its own race, see isRaceLabelStale's own doc) entirely rather than
// requesting and discarding it.
export const RACE_STALE_AFTER_DAYS_KEY = 'racemaster-race-stale-after-days';

export const DEFAULT_RACE_STALE_AFTER_DAYS = 2;

export function getRaceStaleAfterDays() {
  const n = parseInt(localStorage.getItem(RACE_STALE_AFTER_DAYS_KEY), 10);
  return Number.isFinite(n) && n >= 1 ? n : DEFAULT_RACE_STALE_AFTER_DAYS;
}

export function setRaceStaleAfterDays(days) {
  try { localStorage.setItem(RACE_STALE_AFTER_DAYS_KEY, String(days)); } catch { /* storage unavailable — best effort only */ }
}

// raceLabel's own trailing "-YY-MM-DD" (mirrors server/mobile.js's parseRaceLabelDate — see its
// own doc — duplicated rather than imported since mule-ble.js has no existing dependency on
// either the server or view layers and this is the only date-related bit it needed from one).
// Returns null (never stale) for a label with no such suffix. Exported so
// js/mobile-files-shared.js's own filterStaleRaces() can apply the exact same age check to
// server-fetched races, not just this file's own BLE relay-pull decision below.
export function raceLabelAgeDays(raceLabel) {
  const m = /-(\d{2})-(\d{2})-(\d{2})$/.exec(raceLabel || '');
  if (!m) return null;
  const [, yy, mm, dd] = m;
  const raceDate = new Date(2000 + Number(yy), Number(mm) - 1, Number(dd));
  if (isNaN(raceDate.getTime())) return null;
  return (Date.now() - raceDate.getTime()) / (24 * 60 * 60 * 1000);
}

// A race label's own date is when it was *created*, not when it was last touched — fine for a
// one-off event, wrong for a multi-day one, where the label is set once on day 1 and never
// changes while the race keeps being actively recorded for days afterward. Confirmed as a real
// bug: date alone would start skipping a still-running multi-day event's own data the moment its
// label crossed the configured threshold, silently stopping the sync mid-event. racemaster-
// mobile's own version avoids this by tracking genuine last-*activity* timestamps locally
// (SettingsRepository/RaceStaleness.kt) — this file has no equivalent local history for a race it
// may never have pulled before, but DeviceInfo.lastLineNumber/RelayManifestEntry.lastLineNumber
// (the highest permanent history line the device currently reports holding for that race) is a
// real, wire-reported activity signal available regardless: comparing it against
// getLastPulledLineNumber's own cursor tells whether there's genuinely new data waiting, which a
// still-running multi-day event always has (its own lastLineNumber keeps climbing past whatever
// we last pulled), no matter how old its label is. Only treated as stale once BOTH the label is
// old AND there's nothing left to gain from pulling it anyway.
//
// Never called at all for a device's own currently-open race (see pullFromConnectedPhone below)
// — deviceInfo.raceLabel being reported at all already means it's what the phone is actively
// recording right now, exactly the case racemaster-mobile's own facility exempts too (see this
// section's own doc).
export function isRaceLabelStale(raceLabel, deviceId, reportedLastLineNumber) {
  const ageDays = raceLabelAgeDays(raceLabel);
  if (ageDays === null || ageDays < getRaceStaleAfterDays()) return false;
  return (reportedLastLineNumber ?? 0) <= getLastPulledLineNumber(deviceId, sanitiseName(raceLabel));
}

// Mirrors server.js's own sanitiseName() exactly. A phone reports its raceLabel/deviceName
// as free text (whatever the operator typed) — server.js re-sanitises whatever it receives on
// every push regardless, so the race/device this pull is about must be identified the same way
// here too, or a race already known from the server (already sanitised) and the same race just
// pulled fresh over Bluetooth (still raw) look like two different races in Mobile Files.
// Exported so js/mobile-files-shared.js's own deriveRaceLabel() can reuse this exact
// implementation rather than a third hand-copy (server.js and js/mobile-files-shared.js each
// need their own, since neither can import from the other without a cycle, but this file and
// mobile-files-shared.js can share one).
export function sanitiseName(s) {
  return (s || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64).toLowerCase();
}

// ---- Delta-sync bookkeeping ----
//
// racemaster-mobile's own phone-to-phone Mule pulls only ever request the delta since
// whatever lineNumber they last successfully retrieved (MuleRepository.lastPulledLineNumber)
// — this web client used to always request sinceLineNumber: 0 (full history) on every single
// pull, including every ~10s auto-pull tick, re-transferring everything all over again forever
// instead of just what's new. Persisted (not just in-memory) so reconnecting to the same phone
// later, even after a page reload, still resumes from where it left off rather than starting
// over — keyed by deviceId (stable across a rename) + raceLabel, since a relayed race's own
// deviceId/raceLabel is what's actually being pulled, not whichever Mule happens to be relaying
// it right now.

export const LAST_PULLED_KEY = 'racemaster-ble-last-pulled';

export function loadLastPulled() {
  try { return JSON.parse(localStorage.getItem(LAST_PULLED_KEY) || '{}'); } catch { return {}; }
}

export function lastPulledMapKey(deviceId, raceLabel) { return `${deviceId} ${raceLabel}`; }

export function getLastPulledLineNumber(deviceId, raceLabel) {
  return loadLastPulled()[lastPulledMapKey(deviceId, raceLabel)] || 0;
}

// Only ever moves forward — a partially-retried or out-of-order ack callback must never rewind
// the cursor and cause already-seen lines to be re-requested (and re-pushed/re-queued) again.
export function advanceLastPulledLineNumber(deviceId, raceLabel, lines) {
  const highest = lines.reduce((max, l) => Math.max(max, l.lineNumber ?? 0), 0);
  if (highest <= 0) return;
  const map = loadLastPulled();
  const key = lastPulledMapKey(deviceId, raceLabel);
  if (highest > (map[key] || 0)) {
    map[key] = highest;
    localStorage.setItem(LAST_PULLED_KEY, JSON.stringify(map));
  }
}

// Forgets this source's delta cursor, so its *next* pull starts from sinceLineNumber: 0 again
// instead of only the delta since whatever was last retrieved — needed when a locally-pulled
// (not yet pushed) copy is discarded, since without this the cursor stays advanced from the
// pull that produced the very copy just thrown away, and a subsequent pull would only fetch
// what's new since then rather than the whole file again.
export function resetLastPulledLineNumber(deviceId, raceLabel) {
  const map = loadLastPulled();
  const key = lastPulledMapKey(deviceId, raceLabel);
  if (!(key in map)) return;
  delete map[key];
  localStorage.setItem(LAST_PULLED_KEY, JSON.stringify(map));
}

// Backward-compat fallback for a pending file saved before deviceId was tracked alongside it
// at all (any entry from before this cursor-reset feature existed) — there's no way to target
// just its own cursor without a true deviceId to key on, so this conservatively clears every
// cursor instead of leaving a pre-existing entry's stale advance silently un-resettable
// forever. Self-limiting: every entry saved from here on carries its own deviceId, so this
// only ever fires for genuinely stale, already-pre-existing data.
export function resetAllLastPulledLineNumbers() {
  localStorage.removeItem(LAST_PULLED_KEY);
}

// ---- Known-device memory ----
//
// The browser's own picker can't show a meaningful name for any of these phones — even though
// racemaster-mobile's phones now advertise a name (see PeripheralSyncService.startAdvertising's
// scan-response payload, MuleGattProfile.encodeAdvertisedIdentity), that's not something this
// web client can read pre-connection: the only two Web Bluetooth APIs that could
// (`navigator.bluetooth.requestLEScan()`, `BluetoothDevice.watchAdvertisements()`) are both
// still gated behind `chrome://flags/#enable-experimental-web-platform-features` (not shipped to
// stable), and `requestDevice()`'s own native picker doesn't surface advertisement/scan-response
// fields to the page at all — it's the browser's own OS-level chooser UI, not something this
// script draws or has access to the contents of. So this gap is a genuine, currently-permanent
// platform limitation on the web side, not a leftover TODO — don't attempt to "fix" it here
// without first confirming one of those two APIs has actually shipped.
//
// This same rotating-identity issue is also the answer to "how to mitigate Android phones
// cycling their BLE id" (ToDo.MD): Android's default BLE advertising uses a rotating resolvable
// private address, and this protocol doesn't bond/pair (see connectAndVerify's own doc), so
// there's no IRK exchange letting the OS/browser resolve a rotated address back to "the same
// device" — each rotation looks like a genuinely new, unrelated device to Web Bluetooth's own
// permission system. That's a platform-level limitation with no code-level fix on this side
// either. What IS fixable, and is: (1) rememberDevice() below dedupes by name, so a phone
// reconnecting under a new id after its address rotates replaces its stale "Reconnect to <name>"
// entry rather than leaving a confusing duplicate; (2) connectAndVerify's own connect-time
// failure paths (see forgetConnection's own doc) forget a device once a reconnect attempt
// against it actually fails, which is what a rotated address eventually looks like from here —
// forgetConnection() itself no longer forgets on the drop alone, since the overwhelmingly common
// "unexpected end" in the field is a mule going briefly out of range, not an address rotation,
// and forcing a full picker re-pick for that routine case was worse than the rare extra failed
// reconnect attempt this now costs against a genuinely rotated/gone device instead.
//
// A bonding-based fix for this was attempted and reverted (2026-08-28): a dedicated encrypted
// characteristic (PAIRING_ANCHOR_CHAR_UUID) forced Android to bond with a phone on first
// connection, which should have let the OS resolve its rotated address transparently afterward —
// but confirmed in the field, on two independent Windows laptops, once bonded, *every* GATT
// operation to that phone started failing (not just the encrypted one), with no way found to
// recover it short of fully unbonding the devices again. Whatever the exact mechanism (BLE
// encryption applies to a whole connection, not per-characteristic, so a broken
// encryption-resumption step for the bonded link would explain reads failing across the board),
// the practical result was a phone that could no longer be connected to at all — categorically
// worse than the rotating-identity annoyance this was meant to fix. Not attempted again without
// a way to first confirm bonding actually works reliably against this deployment's real
// hardware/browser combinations.
//
// Once connected, though, a genuine phone's real name IS known (via DeviceInfo) — remembered
// here (browser-assigned device.id → that name) so a later connect can offer a direct
// "Reconnect to <name>" that skips the anonymous picker entirely for a phone that's been through
// it before. Persisted (not just in-memory) so this survives a page reload.
export const KNOWN_DEVICES_KEY = 'racemaster-ble-known-devices';

export function loadKnownDevices() {
  try { return JSON.parse(localStorage.getItem(KNOWN_DEVICES_KEY) || '{}'); } catch { return {}; }
}

// Returns true if this connection replaced a stale, differently-id'd entry for the same phone
// name — see connectAndVerify's own doc for why that's the signal a rotated BLE address just
// happened, and how that gets surfaced to the operator (deviceInfo.addressRotated below).
export function rememberDevice(id, name) {
  let rotated = false;
  try {
    const map = loadKnownDevices();
    // Any other id already remembered under this same name is a stale entry for this same
    // phone under a previous browser-assigned device.id (e.g. its underlying BLE address
    // rotated, or it was re-picked after a permission reset) — drop it so getKnownDevices()
    // doesn't offer two "Reconnect to <name>" entries for what is really one phone.
    for (const otherId of Object.keys(map)) {
      if (otherId !== id && map[otherId] === name) { delete map[otherId]; rotated = true; }
    }
    map[id] = name;
    localStorage.setItem(KNOWN_DEVICES_KEY, JSON.stringify(map));
  } catch { /* storage unavailable — best effort only */ }
  return rotated;
}

export function forgetKnownDevice(id) {
  try {
    const map = loadKnownDevices();
    if (!(id in map)) return;
    delete map[id];
    localStorage.setItem(KNOWN_DEVICES_KEY, JSON.stringify(map));
  } catch { /* storage unavailable — best effort only */ }
}

// ---- Phase 3: adopted devices ----
//
// "Adopting" a device is the operator telling it "this is your race" regardless of what raceLabel
// it's currently self-reporting (a phone set up offline only ever guesses a temporary name). The
// source of truth is the Mobile Files Devices tab's own row tick plus the server's adoption marker
// (js/mobile-files-adoption.js) — both keyed by (deviceName, raceLabel) as the device itself
// reports them, since the server never learns a phone's deviceId. adoptedTargets passed to
// pullFromConnectedPhone are [{ deviceName, fromRaceLabel, raceLabel, state|null }], all
// already sanitised.
export function adoptionTargetFor(adoptedTargets, deviceName, raceLabel) {
  const name = sanitiseName(deviceName || '');
  const label = sanitiseName(raceLabel || '');
  if (!name || !label) return null;
  return adoptedTargets.find(t => t.deviceName === name && t.fromRaceLabel === label) || null;
}

// The fields that mark a delivery as targeted at one device and, when [target] names a race, as an
// adoption signal. They ride on every page of the delivery (the phone applies the adoption on the
// first and ignores it on the rest), and on a page-less envelope when nothing is held yet for the
// target race.
export function adoptionFields(target, targetDeviceId) {
  return {
    targetDeviceId, targetRaceLabel: target.raceLabel,
    fromRaceLabel: target.fromRaceLabel, targetDeviceName: target.deviceName,
  };
}
