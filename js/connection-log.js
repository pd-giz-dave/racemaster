'use strict';

// "Connection logging" — one operator-facing switch (Mobile Files page's own options row) that
// turns on routine console tracing for EVERY way this app talks to something else: the server
// (HTTP, see installServerLogInterceptor below), a phone over WiFi (each bridge's call() in
// phone-bridge.js and phone-wifi-connect.js's own connect/poll legs) and a phone over Bluetooth (mule-ble.js and
// views/mobile-files-ble.js). Off by default; remembered across visits to this page (persisted,
// not just an in-memory flag) so switching it on survives navigating away from Mobile Files or
// reloading the page mid-investigation.
//
// Routine tracing (connLog/connWarn) is gated behind it. A genuine failure (connError) is never
// gated — a connect attempt that actually failed needs to be visible in the console regardless of
// whether this happened to be ticked beforehand, or every failure looks like a silent one. Server
// request failures are deliberately gated rather than always-on though: an unreachable server is
// the NORMAL state out on the course (see server-hide.js), polled for repeatedly, so logging each
// failed poll as an error would just bury the console.
//
// Was "Bluetooth logging" (localStorage key 'racemaster-ble-logging') before it grew to cover
// WiFi and the server too — the old key is still read as a fallback until the new one is first
// written, so someone who already had it ticked doesn't silently lose their setting.

const CONNECTION_LOGGING_KEY = 'racemaster-connection-logging';
const LEGACY_BLE_LOGGING_KEY = 'racemaster-ble-logging';

export function isConnectionLoggingEnabled() {
  const current = localStorage.getItem(CONNECTION_LOGGING_KEY);
  if (current !== null) return current === '1';
  return localStorage.getItem(LEGACY_BLE_LOGGING_KEY) === '1';
}

export function setConnectionLoggingEnabled(enabled) {
  try { localStorage.setItem(CONNECTION_LOGGING_KEY, enabled ? '1' : '0'); } catch { /* storage unavailable — best effort only */ }
}

// HH:MM:SS.mmm — every log line is timestamped with this so a real console dump (often spanning
// many minutes of a field session, and easy to lose the sequence of when things actually
// happened in relative to each other once pasted somewhere flat) can be read in order rather than
// relying on the browser's own per-line timestamp, which most pasted/exported logs don't carry.
function ts() {
  const d = new Date();
  return d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}

export function connLog(...args)   { if (isConnectionLoggingEnabled()) console.log(`[${ts()}]`, ...args); }
export function connWarn(...args)  { if (isConnectionLoggingEnabled()) console.warn(`[${ts()}]`, ...args); }
export function connError(...args) { console.error(`[${ts()}]`, ...args); }

// Method + path only — never the query string or any header/body: the bearer token travels in an
// Authorization header, but a query string is where anything else sensitive would most plausibly
// end up, so it's dropped wholesale rather than trying to guess what's safe to keep.
function describeRequest(input, init) {
  const raw = typeof input === 'string' ? input : (input && input.url) || String(input);
  const path = raw.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '').split('?')[0];
  const method = (init && init.method) || (input && input.method) || 'GET';
  return `${method} ${path}`;
}

let serverLogInstalled = false;

// Wraps window.fetch once, globally, the same way and for the same reason server-hide.js does —
// every fetch() this app makes, in any module, present or future, is traced with nothing to
// remember to route through it specially. Install AFTER server-hide's own interceptor so a
// request it rejects ("server hidden for testing") is still seen here, as the failure it is.
export function installServerLogInterceptor() {
  if (serverLogInstalled) return;
  serverLogInstalled = true;
  const wrapped = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (!isConnectionLoggingEnabled()) return wrapped(input, init);
    const what = describeRequest(input, init);
    const started = Date.now();
    try {
      const res = await wrapped(input, init);
      connLog(`[server] ${what} → ${res.status} (${Date.now() - started}ms)`);
      return res;
    } catch (e) {
      connWarn(`[server] ${what} failed after ${Date.now() - started}ms: ${e && e.message ? e.message : e}`);
      throw e;
    }
  };
}
