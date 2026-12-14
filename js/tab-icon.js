'use strict';

// The browser tab's icon (favicon) as a status light for the phone links, and — the real reason it
// exists — what keeps the tab from being discarded.
//
// Chromium browsers (Chrome, Brave, Edge) discard background tabs they judge idle ("Memory Saver"),
// throwing away the page and everything in it. A discarded tab has lost every phone link: the bridge
// windows stay open, orphaned, and a new link needs a click to open (see connectPhone). Found in the
// field 2026-12-13: the page was discarded at about 00:51 and the WiFi link stayed dead until morning
// (brave://discards: discard count 1). A tab that is "updating its favicon or title in the background"
// is never discarded — how a Gmail tab survives for days — so this repaints the favicon every
// REPAINT_EVERY_MS for as long as the app is open, whether or not a phone is connected, and a
// background tab is not discarded whatever it is doing. The title is left alone (it just made the tab
// harder to read).
//
// The repaint has to genuinely change the icon, or the browser sees no update: each one flips a
// single, all-but-transparent pixel in the corner ("the beat"), invisible but a different image.
// On top of that sits a dot showing the link health: none with no phone connected, green while
// every connected phone is answering, red when one is not.

// A link counts as stalled when it reports trouble, or has not answered for this many poll intervals
// (min STALLED_MIN_MS) — a poll that hangs forever reports nothing, so silence has to count too.
const STALLED_POLL_INTERVALS = 4;
const STALLED_MIN_MS = 30_000;
const REPAINT_EVERY_MS = 20_000;

// links: getLinkStates() entries ({ connecting, issue, lastOkAt, intervalSeconds }). Pure.
// 'none' (no phone), 'ok', or 'stalled' (any one phone not answering).
export function phoneLinkHealth(links, nowMs) {
  if (!links.length) return 'none';
  return links.some(l => linkStalled(l, nowMs)) ? 'stalled' : 'ok';
}

// One link: reporting trouble, or silent for longer than the stall limit. Also what raises the
// "stopped answering" alert (js/views/link-alert-banner.js).
export function linkStalled(l, nowMs) {
  return !l.connecting && (!!l.issue || linkSilent(l, nowMs));
}

// Whether failed polls justify the sticky "stopped answering" alert (js/link-alerts.js): at least
// FAILED_POLLS_BEFORE_ALERT in a row AND no good answer for STALLED_MIN_MS. Both, because a count alone
// is a few seconds on a short poll interval — a WiFi hiccup or a phone's power-save blip would sound
// an alarm — while a phone that has really gone still fails both within about half a minute.
// [lastOkAt] null (never answered) counts as long enough.
export const FAILED_POLLS_BEFORE_ALERT = 2;
export function failedPollsLostLink(failStreak, lastOkAt, nowMs) {
  return failStreak >= FAILED_POLLS_BEFORE_ALERT && (lastOkAt == null || nowMs - lastOkAt >= STALLED_MIN_MS);
}

// A link that has not reported trouble but has not answered for too long — a poll that hangs says
// nothing, so silence is the only sign.
export function linkSilent(l, nowMs) {
  if (l.connecting) return false;
  const limit = Math.max(STALLED_MIN_MS, STALLED_POLL_INTERVALS * (l.intervalSeconds || 0) * 1000);
  return l.lastOkAt != null && nowMs - l.lastOkAt > limit;
}

const DOT_COLOUR = { ok: '#2e9e4f', stalled: '#d93025' };
const SIZE = 64;

// Draws the icon for [health] and returns it as a data: URL. [beat] (0 or 1) sets the invisible
// corner pixel's alpha to 1 or 2 out of 255, so consecutive icons always differ. [base] is the app
// icon as an <img> once loaded, or null (a plain square then).
export function drawTabIcon(canvas, base, health, beat) {
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, SIZE, SIZE);
  if (base) {
    ctx.drawImage(base, 0, 0, SIZE, SIZE);
  } else {
    ctx.fillStyle = '#1b5e20';
    ctx.fillRect(4, 4, SIZE - 8, SIZE - 8);
  }
  const colour = DOT_COLOUR[health];
  if (colour) {
    const r = 15, cx = SIZE - r - 1, cy = SIZE - r - 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; // a ring, so the dot reads against any part of the icon
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = `rgba(255, 255, 255, ${(beat ? 2 : 1) / 255})`;
  ctx.fillRect(0, 0, 1, 1);
  return canvas.toDataURL('image/png');
}

// Replaces the page's <link rel="icon"> with one showing [url]. A fresh element rather than a changed
// href, because that is what browsers reliably treat as a new favicon.
export function setPageIcon(doc, url) {
  const old = doc.querySelector('link[rel~="icon"]');
  const link = doc.createElement('link');
  link.rel = 'icon';
  link.type = 'image/png';
  link.href = url;
  doc.head.appendChild(link);
  old?.remove();
}

let timer = null;
let state = null; // { getLinks, now, paint, health, beat }

// Paints the icon now. A [beat] flips the corner pixel (the timer's repaint); without one (a link
// changed) it only repaints if the health shown has changed, so a poll every few seconds does not
// churn the icon.
function paint(flip) {
  if (!state) return;
  const health = phoneLinkHealth(state.getLinks(), state.now());
  if (!flip && health === state.health) return;
  if (flip) state.beat = state.beat ? 0 : 1;
  state.health = health;
  state.paint(health, state.beat);
}

// Called whenever a phone link's state changes.
export function refreshTabIcon() {
  paint(false);
}

// Starts the repaint timer and paints once. [paintIcon](health, beat) draws and installs the icon;
// the default loads icon-192.png and uses the page's own document. Safe to call again.
export function startTabIcon(getLinks, { now = Date.now, intervalMs = REPAINT_EVERY_MS, paintIcon = null } = {}) {
  stopTabIcon();
  state = { getLinks, now, paint: paintIcon || browserPainter(), health: null, beat: 0 };
  timer = setInterval(() => paint(true), intervalMs);
  timer.unref?.();
  paint(true);
}

export function stopTabIcon() {
  if (timer) clearInterval(timer);
  timer = null;
  state = null;
}

function browserPainter() {
  const canvas = document.createElement('canvas');
  let base = null;
  let last = { health: 'none', beat: 0 };
  const paintNow = () => setPageIcon(document, drawTabIcon(canvas, base, last.health, last.beat));
  const img = new Image();
  img.onload = () => { base = img; paintNow(); }; // the first paint, before this, used a plain square
  img.src = 'icon-192.png';
  return (health, beat) => {
    last = { health, beat };
    paintNow();
  };
}
