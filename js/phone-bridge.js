'use strict';

// The laptop-side half of the phone-WiFi bridge protocol — see TODO.md's "Mule mode tweak" and
// racemaster-mobile's bridge.html (served by the phone itself) for the other half.
//
// This page is normally served over HTTPS, and a phone's own local server is plain HTTP — a
// direct fetch() from here to the phone would be blocked as mixed content in most browsers. So
// instead of fetching the phone directly, this opens the phone's own bridge.html in a popup
// (same-origin to the phone's API, so IT can fetch freely) and exchanges requests/responses with
// it via postMessage. See bridge.html's own doc for the full protocol.
//
// Any number of bridges can exist at once (ToDo.MD "Mobile app discovery": the web app talks to
// every ticked phone simultaneously): createPhoneBridge() makes one independent bridge — one popup,
// one pending-request table — and a single shared window 'message' listener hands each incoming
// message to whichever bridge's popup it came from. A bridge can also be re-pointed at another
// address with navigate() while its popup stays open; that is how the subnet scan (phone-scan.js)
// probes a whole range through ONE popup (popup blockers only allow the initial window.open from a
// click, not a fresh one per address after a long await).
//
// A scan's popup would otherwise sit blank: a browser keeps showing the page already on screen while
// a navigation is pending, and nearly every address has no phone, so each navigation is abandoned
// (timeout) before it ever commits. open(..., { holding: true }) therefore opens our own same-origin
// /phone-scan-window.html first — "keep this window open, you can minimise it" — which then stays
// visible through every unanswered address; navigate() puts it back after a phone's own page or a
// browser error page has replaced it, and setHolding() lets the scan show live progress in it.

import { connLog, connWarn } from './connection-log.js';
import { POPUP_BLOCKED_MESSAGE } from './popup-guard.js';

const RESPONSE_TIMEOUT_MS = 15000;
const HOLDING_URL = '/phone-scan-window.html';
const HOLDING_WAIT_MS = 1000; // longest to wait for the holding page to show before carrying on without it

function originOf(address, port) {
  return `http://${address}:${port}`;
}

const bridges = new Set();

// Registered lazily (on the first createPhoneBridge() call) rather than at module load — this
// module is imported by storage.js, which plain Node unit tests import without a `window`
// global at all (see test/helpers/mock-browser.js's installWindowMock(), only ever called from
// inside a test's own beforeEach(), well after module evaluation would otherwise have run this).
let listenerInstalled = false;
function ensureListenerInstalled() {
  if (listenerInstalled) return;
  listenerInstalled = true;
  window.addEventListener('message', event => {
    for (const bridge of bridges) if (bridge.handleMessage(event)) return;
  });
}

// Closes and forgets every bridge and the shared listener flag — tests only (a fresh `window` mock
// per test has no listener from the previous one, and an open bridge's poll timer would keep the
// test process alive).
export function resetPhoneBridgesForTests() {
  for (const bridge of [...bridges]) bridge.close(); // stops each one's popup-closed poll timer
  bridges.clear();
  listenerInstalled = false;
}

export function createPhoneBridge() {
  ensureListenerInstalled();

  let popup = null;
  let popupOrigin = null;
  let ready = false;
  let readyWaiters = [];
  let nextRequestId = 1;
  const pending = new Map(); // id -> { resolve, reject, timer }
  let onClosedCallback = null;
  let closedPollTimer = null;
  let useHolding = false; // this bridge's popup was opened with { holding: true }
  let holdingState = {};  // the text last asked for, re-painted whenever the holding page comes back

  // True when [event] was for this bridge (so the shared listener can stop looking).
  function handleMessage(event) {
    if (!popupOrigin || event.origin !== popupOrigin || event.source !== popup) return false;
    const msg = event.data;
    if (!msg) return true;
    if (msg.type === 'bridge-ready') {
      ready = true;
      readyWaiters.forEach(resolve => resolve());
      readyWaiters = [];
    } else if (msg.type === 'bridge-response') {
      const waiting = pending.get(msg.id);
      if (!waiting) return true;
      pending.delete(msg.id);
      clearTimeout(waiting.timer);
      if (msg.status > 0) {
        waiting.resolve({ status: msg.status, body: msg.body });
      } else {
        waiting.reject(new Error(msg.error || 'Request to phone failed'));
      }
    }
    return true;
  }

  function waitUntilReady(timeoutMs, timeoutMessage) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        readyWaiters = readyWaiters.filter(w => w !== onReady);
        reject(new Error(timeoutMessage));
      }, timeoutMs);
      function onReady() {
        clearTimeout(timer);
        resolve();
      }
      if (ready) { clearTimeout(timer); resolve(); return; }
      readyWaiters.push(onReady);
    });
  }

  // window.close() on the popup's own side (or the operator closing it by hand) fires no event
  // the opener can listen to directly — polling .closed is the standard, only reliable way to
  // detect it.
  function startClosedPolling() {
    if (closedPollTimer) clearInterval(closedPollTimer);
    closedPollTimer = setInterval(() => {
      if (popup && popup.closed) {
        close();
        onClosedCallback?.();
      }
    }, 1000);
  }

  function bridgeUrl(address, port) {
    return `${originOf(address, port)}/bridge.html?origin=${encodeURIComponent(location.origin)}`;
  }

  // True while the popup is showing OUR holding page. Reading another origin's document throws, which
  // is exactly the signal wanted: a phone's page or a browser error page is on screen instead.
  function holdingVisible() {
    try { return !!popup && !popup.closed && popup.document.body?.dataset?.holding === '1'; }
    catch { return false; }
  }

  // Resolves once the holding page is showing, or after HOLDING_WAIT_MS regardless (the walk carries
  // on rather than stall on a cosmetic page).
  function waitForHolding() {
    return new Promise(resolve => {
      const started = Date.now();
      (function check() {
        if (holdingVisible() || !popup || popup.closed || Date.now() - started >= HOLDING_WAIT_MS) { resolve(); return; }
        setTimeout(check, 10);
      })();
    });
  }

  // Paints the remembered text onto the holding page if it is showing — silently does nothing while a
  // phone's page or an error page is on screen instead (it is painted again when the page comes back).
  function paintHolding() {
    if (!useHolding || !holdingVisible()) return;
    try {
      const doc = popup.document;
      if (holdingState.heading != null) doc.getElementById('holding-heading').textContent = holdingState.heading;
      if (holdingState.status != null) doc.getElementById('holding-status').textContent = holdingState.status;
      if (holdingState.found != null) doc.getElementById('holding-found').textContent = holdingState.found;
    } catch { /* cosmetic only */ }
  }

  // Best-effort update of the holding page's text; remembered, so a page that has been navigated away
  // from and back shows the latest text rather than its defaults.
  function setHolding(text = {}) {
    if (!useHolding) return;
    holdingState = { ...holdingState, ...text };
    paintHolding();
  }

  // Opens the phone's own bridge page in a popup — MUST be called synchronously from inside a
  // click handler, with no `await` before it, or some browsers' popup blockers silently kill it
  // (confirmed a real risk in Safari in particular). Returns once the popup has announced itself
  // ready, or rejects on a timeout (wrong address/port, phone unreachable, popup blocked). The
  // popup is named per address so several phones' popups coexist rather than replacing one
  // another; [name] overrides that (the scan's own shared popup). [holding] opens our own holding page
  // first (see the file header) and only then points the window at the phone — the window itself is
  // still opened synchronously, inside the click. [holdingText] ({ heading, status, found }) is shown
  // on it before that first probe starts.
  function open(address, port, { timeoutMs = RESPONSE_TIMEOUT_MS, name = `racemaster-phone-bridge-${address}`, holding = false, holdingText = null } = {}) {
    close();
    popupOrigin = originOf(address, port);
    ready = false;
    useHolding = holding;
    holdingState = {};
    popup = window.open(holding ? HOLDING_URL : bridgeUrl(address, port), name, `width=420,height=${holding ? 260 : 200}`);
    if (!popup) {
      popupOrigin = null;
      useHolding = false;
      // Rejected rather than reported through the app-wide event: every caller shows a rejection
      // itself (the scan dialog's red line, a connect's status), and a second message would double up.
      return Promise.reject(Object.assign(new Error(POPUP_BLOCKED_MESSAGE), { popupBlocked: true }));
    }
    startClosedPolling();
    if (!holding) return waitUntilReady(timeoutMs, 'Timed out waiting for the phone to respond — check the address/port.');
    return waitForHolding().then(() => {
      if (!popup || popup.closed) throw new Error('The scan window was closed.');
      if (holdingText) setHolding(holdingText); // the first address's text, shown before the first probe starts
      else paintHolding();
      popup.location.href = bridgeUrl(address, port);
      return waitUntilReady(timeoutMs, 'Timed out waiting for the phone to respond — check the address/port.');
    });
  }

  // Re-points the already-open popup at another phone's bridge page (the subnet scan's per-address
  // step). Allowed any time after the initial click-driven open(): navigating a window this page
  // opened is not a new popup. Any request still in flight to the previous address is failed.
  async function navigate(address, port, { timeoutMs = RESPONSE_TIMEOUT_MS } = {}) {
    if (!popup || popup.closed) throw new Error('The scan window was closed.');
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(new Error('Phone connection closed'));
    }
    pending.clear();
    ready = false;
    readyWaiters = [];
    popupOrigin = null; // nothing is expected from the popup while the holding page is being restored
    if (useHolding && !holdingVisible()) {
      popup.location.href = HOLDING_URL;
      await waitForHolding();
      if (!popup || popup.closed) throw new Error('The scan window was closed.');
      paintHolding();
    }
    popupOrigin = originOf(address, port);
    popup.location.href = bridgeUrl(address, port);
    return waitUntilReady(timeoutMs, 'No phone answered at this address.');
  }

  function isOpen() {
    return popup != null && !popup.closed && ready;
  }

  // True while the popup window itself still exists (even when no phone has answered in it yet).
  function hasWindow() {
    return popup != null && !popup.closed;
  }

  function close() {
    if (popup && !popup.closed) popup.close();
    popup = null;
    popupOrigin = null;
    ready = false;
    useHolding = false;
    readyWaiters = [];
    if (closedPollTimer) { clearInterval(closedPollTimer); closedPollTimer = null; }
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(new Error('Phone connection closed'));
    }
    pending.clear();
  }

  function onClosed(callback) {
    onClosedCallback = callback;
  }

  function sendRequest(method, path, token, body) {
    if (!isOpen()) return Promise.reject(new Error('Not connected to a phone'));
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

  // Sends one request through the open bridge and resolves with { status, body }. Throws if no
  // bridge is open — callers are expected to have called open() and awaited it first. Every call is
  // traced when Connection logging is on (method + path + outcome only — never the token or any
  // body): the single choke point every apiLocal* function in phone-api.js goes through, so this one
  // place covers the whole WiFi transport. A failed call is a gated warning, not an always-on
  // error — the poll (every "Poll phones every" seconds) hits this repeatedly while a phone is
  // unreachable, and phone-wifi-connect.js logs the actual "link lost" transition once, as a real
  // error.
  async function call(method, path, token, body) {
    const what = `${method} ${path.split('?')[0]}`;
    const started = Date.now();
    try {
      const result = await sendRequest(method, path, token, body);
      connLog(`[wifi] ${what} → ${result.status} (${Date.now() - started}ms)`);
      return result;
    } catch (e) {
      connWarn(`[wifi] ${what} failed after ${Date.now() - started}ms: ${e && e.message ? e.message : e}`);
      throw e;
    }
  }

  // Closes the popup AND stops the shared listener consulting this bridge — for one that will not
  // be used again. A merely close()d bridge stays reusable (the scan reuses one across addresses)
  // and, idle, ignores every message because popupOrigin is null.
  function dispose() {
    close();
    bridges.delete(bridge);
  }

  const bridge = { handleMessage, open, navigate, setHolding, isOpen, hasWindow, close, dispose, onClosed, call };
  bridges.add(bridge);
  return bridge;
}
