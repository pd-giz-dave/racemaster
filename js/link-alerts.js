'use strict';

// Sticky alerts for a phone's WiFi link disappearing without the operator asking (ToDo.MD "make the
// unexpected disappearance of any mobile file wifi link noisy and sticky"). A link can end three ways:
// the operator disconnects it (unticking the row, the Disconnect button, or dropping the phone from
// the scan list) — that needs no alert; its bridge window is closed by accident or by the browser
// ('closed'); or the phone stops answering ('stalled': a failed poll, or silence past the stall limit
// in tab-icon.js). The last two are recorded here, one entry per phone, and stay until dismissed —
// "sticky" — so an operator who looked away for ten minutes still finds out when they look back.
// Kept in localStorage so a page reload does not make a lost link forget it was lost. The banner that
// shows them, and the sound, are js/views/link-alert-banner.js; this file is only the list.

const KEY = 'racemaster-link-alerts';
export const LINK_ALERTS_CHANGED = 'rm:link-alerts-changed';

function nowIso() { return new Date().toISOString(); }

export function loadLinkAlerts() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter(a => a && typeof a.deviceName === 'string') : [];
  } catch { return []; }
}

function save(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage unavailable — the alert is then only shown until the next reload */ }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new CustomEvent(LINK_ALERTS_CHANGED));
}

// Records that [deviceName]'s link was lost, as 'closed' or 'stalled'. Returns true when this is news
// worth a sound: no alert for that phone yet, one that had recovered, or a stalled one that has now
// closed outright. An alert already showing for it is left alone (a phone failing every poll must
// not make a new noise every poll).
export function raiseLinkAlert(deviceName, kind, at = nowIso()) {
  const list = loadLinkAlerts();
  const i = list.findIndex(a => a.deviceName === deviceName);
  if (i >= 0) {
    const have = list[i];
    const worse = kind === 'closed' && have.kind !== 'closed';
    if (!have.recoveredAt && !worse) return false;
    list[i] = { deviceName, kind, at };
  } else {
    list.push({ deviceName, kind, at });
  }
  save(list);
  return true;
}

// The phone is answering again. The alert stays (the operator may not have seen it) but says so.
export function markLinkRecovered(deviceName, at = nowIso()) {
  const list = loadLinkAlerts();
  const a = list.find(x => x.deviceName === deviceName);
  if (!a || a.recoveredAt || a.kind === 'closed') return false;
  a.recoveredAt = at;
  save(list);
  return true;
}

// The operator has seen it, or has dealt with it (reconnected or disconnected the phone on purpose).
export function dismissLinkAlert(deviceName) {
  const list = loadLinkAlerts();
  const rest = list.filter(a => a.deviceName !== deviceName);
  if (rest.length === list.length) return false;
  save(rest);
  return true;
}

// "HH:MM:SS" of an ISO time, in local time; '' for a missing/bad one.
function clock(iso) {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-GB');
}

// The sentence the banner shows for one alert.
export function linkAlertText(a) {
  const when = clock(a.at);
  if (a.kind === 'closed') {
    return `Lost the WiFi link to "${a.deviceName}"${when ? ` at ${when}` : ''}: its window was closed. Press Connect on its row to reconnect.`;
  }
  const back = a.recoveredAt ? ` It is answering again since ${clock(a.recoveredAt)}.` : ' Check the phone is on the dongle WiFi with the app open.';
  return `"${a.deviceName}" stopped answering${when ? ` at ${when}` : ''}.${back}`;
}
