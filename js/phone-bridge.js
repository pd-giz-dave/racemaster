'use strict';

// The laptop-side half of the phone-WiFi bridge protocol — see TODO.md's "Mule mode tweak" and
// racemaster-mobile's bridge.html (served by the phone itself) for the other half.
//
// This page is normally served over HTTPS, and a phone's own local server is plain HTTP — a
// direct fetch() from here to the phone would be blocked as mixed content in most browsers. So
// instead of fetching the phone directly, this opens the phone's own bridge.html in a popup
// (same-origin to the phone's API, so IT can fetch freely) and exchanges requests/responses with
// it via postMessage. See bridge.html's own doc for the full protocol.

import { connLog, connWarn } from './connection-log.js';

const RESPONSE_TIMEOUT_MS = 15000;

let popup = null;
let popupOrigin = null;
let ready = false;
let readyWaiters = [];
let nextRequestId = 1;
const pending = new Map(); // id -> { resolve, reject, timer }
let onClosedCallback = null;
let closedPollTimer = null;

function originOf(address, port) {
  return `http://${address}:${port}`;
}

// Registered lazily (on the first openPhoneBridge() call) rather than at module load — this
// module is imported by storage.js, which plain Node unit tests import without a `window`
// global at all (see test/helpers/mock-browser.js's installWindowMock(), only ever called from
// inside a test's own beforeEach(), well after module evaluation would otherwise have run this).
let listenerInstalled = false;
function ensureListenerInstalled() {
  if (listenerInstalled) return;
  listenerInstalled = true;
  window.addEventListener('message', event => {
    if (!popupOrigin || event.origin !== popupOrigin || event.source !== popup) return;
    const msg = event.data;
    if (!msg) return;
    if (msg.type === 'bridge-ready') {
      ready = true;
      readyWaiters.forEach(resolve => resolve());
      readyWaiters = [];
    } else if (msg.type === 'bridge-response') {
      const waiting = pending.get(msg.id);
      if (!waiting) return;
      pending.delete(msg.id);
      clearTimeout(waiting.timer);
      if (msg.status > 0) {
        waiting.resolve({ status: msg.status, body: msg.body });
      } else {
        waiting.reject(new Error(msg.error || 'Request to phone failed'));
      }
    }
  });
}

// Opens the phone's own bridge page in a popup — MUST be called synchronously from inside a
// click handler, with no `await` before it, or some browsers' popup blockers silently kill it
// (confirmed a real risk in Safari in particular). Returns once the popup has announced itself
// ready, or rejects on a timeout (wrong address/port, phone unreachable, popup blocked).
export function openPhoneBridge(address, port) {
  ensureListenerInstalled();
  closePhoneBridge();
  popupOrigin = originOf(address, port);
  ready = false;
  const url = `${popupOrigin}/bridge.html?origin=${encodeURIComponent(location.origin)}`;
  popup = window.open(url, 'racemaster-phone-bridge', 'width=420,height=200');
  if (!popup) return Promise.reject(new Error('Popup blocked — allow popups for this site and try again.'));
  startClosedPolling();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      readyWaiters = readyWaiters.filter(w => w !== onReady);
      reject(new Error('Timed out waiting for the phone to respond — check the address/port.'));
    }, RESPONSE_TIMEOUT_MS);
    function onReady() {
      clearTimeout(timer);
      resolve();
    }
    if (ready) { clearTimeout(timer); resolve(); return; }
    readyWaiters.push(onReady);
  });
}

export function isPhoneBridgeOpen() {
  return popup != null && !popup.closed && ready;
}

export function closePhoneBridge() {
  if (popup && !popup.closed) popup.close();
  popup = null;
  popupOrigin = null;
  ready = false;
  if (closedPollTimer) { clearInterval(closedPollTimer); closedPollTimer = null; }
  for (const { reject, timer } of pending.values()) {
    clearTimeout(timer);
    reject(new Error('Phone connection closed'));
  }
  pending.clear();
}

export function onPhoneBridgeClosed(callback) {
  onClosedCallback = callback;
}

// window.close() on the popup's own side (or the operator closing it by hand) fires no event
// the opener can listen to directly — polling .closed is the standard, only reliable way to
// detect it.
function startClosedPolling() {
  if (closedPollTimer) clearInterval(closedPollTimer);
  closedPollTimer = setInterval(() => {
    if (popup && popup.closed) {
      closePhoneBridge();
      onClosedCallback?.();
    }
  }, 1000);
}

// Sends one request through the open bridge and resolves with { status, body }. Throws if no
// bridge is open — callers are expected to have called openPhoneBridge() and awaited it first.
// Every call is traced when Connection logging is on (method + path + outcome only — never the
// token or any body): the single choke point every apiLocal* function in storage.js goes through,
// so this one place covers the whole WiFi transport. A failed call is a gated warning, not an
// always-on error — the poll (every "Poll server every" seconds) hits this repeatedly while a phone is unreachable, and
// phone-wifi-connect.js logs the actual "link lost" transition once, as a real error.
export async function callPhone(method, path, token, body) {
  const what = `${method} ${path.split('?')[0]}`;
  const started = Date.now();
  try {
    const result = await sendBridgeRequest(method, path, token, body);
    connLog(`[wifi] ${what} → ${result.status} (${Date.now() - started}ms)`);
    return result;
  } catch (e) {
    connWarn(`[wifi] ${what} failed after ${Date.now() - started}ms: ${e && e.message ? e.message : e}`);
    throw e;
  }
}

function sendBridgeRequest(method, path, token, body) {
  if (!isPhoneBridgeOpen()) return Promise.reject(new Error('Not connected to a phone'));
  const id = nextRequestId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Timed out waiting for a response from the phone'));
    }, RESPONSE_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    popup.postMessage({ type: 'bridge-request', id, method, path, token, body }, popupOrigin);
  });
}
