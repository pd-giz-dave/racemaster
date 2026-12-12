'use strict';

// Small localStorage-backed settings and name helpers shared by Mobile Files and the phone sync
// code: the "Skip races older than N days" threshold and race-label age, the name sanitiser that
// has to match server.js's, and a one-off tidy-up of state the removed Web Bluetooth client left in
// localStorage. None of it needs a live connection to a phone.

// ---- Stale-race threshold (default 2 days, persisted) ----
//
// Shadows racemaster-mobile's own facility (SettingsRepository.raceStaleAfterDays, default 2, UI
// label "Skip races older than (days)") — same purpose (don't keep bothering with a race nobody's
// actually still running). Here it hides old races from the Devices and All Files tabs and stops them
// counting as live; see js/mobile-files-shared.js's filterStaleRaces/isDeviceStale/isProgressStale,
// which are pure functions of this setting applied at render time.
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
// own doc — duplicated rather than imported since the browser can't import from the server).
// Returns null (never stale) for a label with no such suffix.
export function raceLabelAgeDays(raceLabel) {
  const m = /-(\d{2})-(\d{2})-(\d{2})$/.exec(raceLabel || '');
  if (!m) return null;
  const [, yy, mm, dd] = m;
  const raceDate = new Date(2000 + Number(yy), Number(mm) - 1, Number(dd));
  if (isNaN(raceDate.getTime())) return null;
  return (Date.now() - raceDate.getTime()) / (24 * 60 * 60 * 1000);
}

// Mirrors server.js's own sanitiseName() exactly. A phone reports its raceLabel/deviceName as free
// text (whatever the operator typed) — server.js re-sanitises whatever it receives on every push
// regardless, so the race/device a pull is about must be identified the same way here too, or a
// race already known from the server (already sanitised) and the same race just pulled fresh from a
// phone (still raw) look like two different races in Mobile Files. Exported so
// js/mobile-files-shared.js's own deriveRaceLabel() can reuse this exact implementation rather than
// a third hand-copy (server.js and the browser each need their own, since neither can import from
// the other).
export function sanitiseName(s) {
  return (s || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64).toLowerCase();
}

// Web Bluetooth was removed (WiFi, via the dongle, replaced it). These are the two localStorage keys
// it left behind — the per-device delta cursor and the remembered phones — which nothing reads any
// more. Called once when Mobile Files is wired up; harmless to repeat.
export function forgetLegacyBluetoothState() {
  for (const key of ['racemaster-ble-last-pulled', 'racemaster-ble-known-devices']) {
    try { localStorage.removeItem(key); } catch { /* storage unavailable — best effort only */ }
  }
}
