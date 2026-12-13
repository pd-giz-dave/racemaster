'use strict';

import { escHtml } from '../utils.js';
import { loadLinkAlerts, raiseLinkAlert, markLinkRecovered, dismissLinkAlert, linkAlertText, LINK_ALERTS_CHANGED } from '../link-alerts.js';
import { getLinkStates } from '../phone-wifi-connect.js';
import { linkSilent } from '../tab-icon.js';

// The red, sticky banner across the top of every page when a phone's WiFi link has been lost without
// the operator asking (see js/link-alerts.js for what counts, and why it stays). One line per phone
// with a Dismiss button; a new loss also plays a short two-tone alert, once. The banner lives above the
// views in index.html, so it shows whichever page is open — the operator is often on Results or
// Entries while the phones run. A small watchdog catches the case no event reports: a poll that hangs
// and never fails (the link goes quiet), and clears the banner for a lost window the operator
// has since reconnected.

const WATCHDOG_MS = 10_000;

function banner() { return document.getElementById('link-alert-banner'); }

function render() {
  const el = banner();
  if (!el) return;
  const alerts = loadLinkAlerts();
  el.hidden = alerts.length === 0;
  el.innerHTML = alerts.map(a => `
    <div class="link-alert${a.recoveredAt ? ' link-alert-recovered' : ''}">
      <span>⚠ ${escHtml(linkAlertText(a))}</span>
      <button type="button" class="btn-sm" data-action="dismiss-link-alert" data-device="${escHtml(a.deviceName)}">Dismiss</button>
    </div>`).join('');
}

// Two short tones. Browsers only allow sound after the person has used the page, which they always
// have by the time a phone is connected; any failure is silent (the banner is the real alert).
function playAlertTone() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const t = ctx.currentTime;
    for (const [delay, freq] of [[0, 880], [0.28, 660]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.25, t + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + delay);
      osc.stop(t + delay + 0.24);
    }
    setTimeout(() => ctx.close?.(), 900);
  } catch { /* no sound available */ }
}

function alertKeys() { return new Set(loadLinkAlerts().map(a => `${a.deviceName}|${a.at}`)); }

// What the links are doing now, against what the list says: a phone gone quiet is reported, one that
// has answered again is marked, and a "window closed" alert for a phone that is connected once more
// has nothing left to say.
function checkLinks() {
  const now = Date.now();
  const links = getLinkStates();
  const byName = new Map(links.map(l => [l.deviceName, l]));
  for (const l of links) {
    if (!l.connecting && linkSilent(l, now)) raiseLinkAlert(l.deviceName, 'stalled');
  }
  for (const a of loadLinkAlerts()) {
    const l = byName.get(a.deviceName);
    if (!l || l.connecting) continue;
    if (a.kind === 'closed') dismissLinkAlert(a.deviceName);
    else if (!l.issue && !linkSilent(l, now)) markLinkRecovered(a.deviceName);
  }
}

export function wireLinkAlertBanner() {
  let known = alertKeys(); // what was already showing at load: no sound for those
  render();
  window.addEventListener(LINK_ALERTS_CHANGED, () => {
    const now = alertKeys();
    if ([...now].some(k => !known.has(k))) playAlertTone();
    known = now;
    render();
  });
  banner()?.addEventListener('click', e => {
    const btn = e.target.closest('[data-action="dismiss-link-alert"]');
    if (btn) dismissLinkAlert(btn.dataset.device);
  });
  setInterval(checkLinks, WATCHDOG_MS);
}
