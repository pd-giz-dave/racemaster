'use strict';

// The "Scan for phones (WiFi)…" dialog (ToDo.MD "Mobile app discovery") — DOM only. The range
// parsing, the address walk and the store of known phones live in js/phone-scan.js; the per-phone
// connection engine in js/phone-wifi-connect.js. This builds the dialog (dynamically, like the other
// modals in ui.js), explains the dongle setup the scan relies on, takes an address (of which the first three numbers are used) and a range,
// echoes each address as it is probed and each phone as it is found, lets the operator add an address
// by hand or remove a phone before confirming (the address and range are remembered between uses, with a
// Reset to defaults button), and — only on Confirm — saves the list and tells each
// phone on it which race this browser has loaded ("prepping" it for the current race, done at Confirm
// so it covers exactly the confirmed list). Cancel throws the session's changes away, so a scan can
// always be abandoned.
//
// The Scan, Add address and Confirm clicks call scanRange()/preparePhones() with nothing awaited
// first: each opens its one popup synchronously, which popup blockers only permit from inside a click.
// That popup shows js/phone-bridge.js's holding page (what is happening; keep it open, minimising is
// fine) rather than sitting blank. A range sweep uses the short PROBE_TIMEOUT_MS per address; Add
// address and Confirm use the longer SINGLE_PROBE_TIMEOUT_MS.

import { createPhoneBridge } from '../phone-bridge.js';
import { connLog } from '../connection-log.js';
import {
  SCAN_DEFAULTS, PROBE_TIMEOUT_MS, SINGLE_PROBE_TIMEOUT_MS, parseScanRange, scanRange, preparePhones,
  loadKnownPhones, saveKnownPhones, upsertPhone, removePhone, loadScanRange, saveScanRange, clearScanRange,
} from '../phone-scan.js';
import { announceCurrentRace, isPhoneConnected } from '../phone-wifi-connect.js';
import { escHtml } from '../utils.js';
import { showStatus } from '../ui.js';

let dialogOpen = false;

// [onSaved](phones) runs after Confirm has stored the list.
export function openPhoneScanDialog({ onSaved } = {}) {
  if (dialogOpen) return;
  dialogOpen = true;

  let working = loadKnownPhones();
  const remembered = loadScanRange(); // the address and range as the operator last left them
  const foundThisSession = new Set();
  let scanning = false;
  let stopRequested = false;
  let bridge = null;

  const overlay = document.createElement('div');
  overlay.className = 'choice-dialog-overlay';
  const box = document.createElement('div');
  box.className = 'choice-dialog-box choice-dialog-box--wide phone-scan-box';
  box.innerHTML = `
    <h3>Scan for phones (WiFi)</h3>
    <p>This finds phones over a WiFi dongle plugged into this laptop's USB port. To set it up:</p>
    <ol>
      <li>Plug in the dongle and set it up as a WiFi hotspot (access point) with the address
          <b>${escHtml(SCAN_DEFAULTS.address)}</b>, subnet mask <b>255.255.255.0</b>, handing out
          addresses from <b>${SCAN_DEFAULTS.from}</b> to <b>${SCAN_DEFAULTS.to}</b> (or whatever range you scan below).
          An unusual subnet like this keeps it clear of the venue's own networks.</li>
      <li>On each phone, join the dongle's WiFi network and have the RaceMaster app open with its WiFi server on.</li>
      <li>Allow popups for this site. While it works, a scan opens one small window (it may flicker as it
          checks each address) — keep it open, minimise it if you like, but don't close it or the scan stops;
          it closes itself when done. Every phone you connect keeps its own window open until you
          press its Disconnect button — minimise those too, don't close them.</li>
    </ol>
    <p>When you press Confirm, each phone on the list is told which race this browser has loaded. Afterwards,
       press Connect on a phone's row on the Devices tab to connect to it, and Disconnect to drop it (the tick box
       on the row only selects it for Update Progress). A scan allows about
       ${PROBE_TIMEOUT_MS / 1000}s for each address that doesn't answer, so a range of ${SCAN_DEFAULTS.to - SCAN_DEFAULTS.from + 1}
       takes under half a minute.</p>
    <div class="phone-scan-row">
      <label>Address <input type="text" id="phone-scan-prefix" value="${escHtml(remembered.address)}" title="The dongle's address. Only the first three numbers are used; the last one is ignored."></label>
      <label>scan from <input type="number" id="phone-scan-from" min="1" max="254" value="${escHtml(remembered.from)}"></label>
      <label>to <input type="number" id="phone-scan-to" min="1" max="254" value="${escHtml(remembered.to)}"></label>
      <button class="btn btn-secondary" id="phone-scan-reset" title="Put the address and range back to the defaults (${escHtml(SCAN_DEFAULTS.address)}, ${SCAN_DEFAULTS.from} to ${SCAN_DEFAULTS.to})">Reset to defaults</button>
      <button class="btn" id="phone-scan-go">Scan</button>
    </div>
    <div class="phone-scan-progress" id="phone-scan-progress" aria-live="polite"></div>
    <div id="phone-scan-skipped"></div>
    <ul class="phone-scan-list" id="phone-scan-list"></ul>
    <div class="phone-scan-row">
      <label>Add address <input type="text" id="phone-scan-manual" placeholder="${escHtml(SCAN_DEFAULTS.prefix)}.130"></label>
      <button class="btn btn-secondary" id="phone-scan-add">Add</button>
    </div>
    <div class="choice-dialog-btns">
      <button class="btn" id="phone-scan-confirm">Confirm</button>
      <button class="btn btn-secondary choice-dialog-cancel" id="phone-scan-cancel">Cancel</button>
    </div>`;
  overlay.appendChild(box);
  document.body.appendChild(overlay);

  const $ = id => box.querySelector(`#${id}`);
  const progressEl = $('phone-scan-progress');
  const skippedEl = $('phone-scan-skipped');
  const listEl = $('phone-scan-list');
  listEl.tabIndex = 0; // a scrolling list is one Tab stop, so the keyboard can scroll it (js/regions.js)
  const goBtn = $('phone-scan-go');
  const resetBtn = $('phone-scan-reset');
  const rangeInputs = ['phone-scan-prefix', 'phone-scan-from', 'phone-scan-to'].map($);
  const addBtn = $('phone-scan-add');
  const confirmBtn = $('phone-scan-confirm');

  // The one line under the Scan button. A problem (bad range, blocked popup, a scan that could not
  // start) is shown in the warning colour and bold: in the plain small grey text of progress it read as
  // "the button did nothing".
  function say(text, problem = false) {
    progressEl.textContent = text;
    progressEl.classList.toggle('phone-scan-problem', problem);
  }

  function paintList() {
    listEl.innerHTML = working.length ? working.map(p => `
      <li>
        <b>${escHtml(p.deviceName)}</b>
        <span class="phone-scan-addr">${escHtml(p.address)}</span>
        ${foundThisSession.has(p.deviceName) ? '<span class="phone-scan-new">found now</span>' : ''}
        <button class="btn-sm phone-scan-remove" data-name="${escHtml(p.deviceName)}" ${scanning ? 'disabled' : ''}>Remove</button>
      </li>`).join('') : '<li style="color:var(--muted)">No phones yet.</li>';
  }

  function setBusy(busy) {
    scanning = busy;
    goBtn.textContent = busy ? 'Stop' : 'Scan';
    addBtn.disabled = busy;
    resetBtn.disabled = busy;
    confirmBtn.disabled = busy;
    paintList();
  }

  function addSkip(text) {
    const p = document.createElement('div');
    p.className = 'phone-scan-skipped';
    p.textContent = text;
    skippedEl.appendChild(p);
  }

  // One walk over [addresses], from inside a click handler. Shared by Scan and Add address.
  async function runScan(addresses, summary, timeoutMs) {
    skippedEl.innerHTML = '';
    stopRequested = false;
    bridge = createPhoneBridge();
    setBusy(true);
    let result = null;
    try {
      result = await scanRange({
        addresses, bridge, timeoutMs,
        shouldStop: () => stopRequested,
        onProbe: a => { say(`Scanning ${a} (${addresses.indexOf(a) + 1} of ${addresses.length})…`); },
        onFound: p => {
          working = upsertPhone(working, p);
          foundThisSession.add(p.deviceName);
          paintList();
        },
        onSkip: (a, reason) => addSkip(`${a}: ${reason}`),
      });
    } catch (e) {
      say(e.message || 'The scan could not start.', true);
      bridge.dispose();
      bridge = null;
      setBusy(false);
      return;
    }
    bridge.dispose();
    bridge = null;
    const why = result.stopped === 'user' ? ' (stopped)' : result.stopped === 'closed' ? ' (the scan window was closed)' : '';
    say(`${summary(result)}${why}`);
    setBusy(false);
  }

  // The three fields are remembered as they are edited (so closing the dialog unscanned keeps them), and
  // Reset puts them back to the defaults and forgets what was remembered.
  const saveRange = () => saveScanRange({ address: rangeInputs[0].value, from: rangeInputs[1].value, to: rangeInputs[2].value });
  for (const input of rangeInputs) input.addEventListener('input', saveRange);
  resetBtn.addEventListener('click', () => {
    clearScanRange();
    rangeInputs[0].value = SCAN_DEFAULTS.address;
    rangeInputs[1].value = SCAN_DEFAULTS.from;
    rangeInputs[2].value = SCAN_DEFAULTS.to;
    say(`Address and range reset to ${SCAN_DEFAULTS.address}, ${SCAN_DEFAULTS.from} to ${SCAN_DEFAULTS.to}.`);
  });

  goBtn.addEventListener('click', () => {
    if (scanning) { stopRequested = true; say('Stopping after the address being tried…'); return; }
    const range = parseScanRange($('phone-scan-prefix').value, $('phone-scan-from').value, $('phone-scan-to').value);
    connLog(`[scan] Scan pressed: ${range.ok ? `${range.addresses.length} addresses from ${range.addresses[0]}` : `not started — ${range.error}`}`);
    if (!range.ok) { say(range.error, true); return; }
    // No await before this point and none inside runScan() before scanRange() opens the popup.
    void runScan(range.addresses, r => `Scanned ${r.scanned} address${r.scanned === 1 ? '' : 'es'}, found ${r.found} phone${r.found === 1 ? '' : 's'}.`, PROBE_TIMEOUT_MS);
  });

  addBtn.addEventListener('click', () => {
    const address = $('phone-scan-manual').value.trim();
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(address) || address.split('.').some(n => Number(n) > 255)) {
      say('Enter a full address such as 192.168.77.130.', true);
      return;
    }
    void runScan([address], r => (r.found ? `Added ${address}.` : `No usable phone answered at ${address}.`), SINGLE_PROBE_TIMEOUT_MS);
  });

  listEl.addEventListener('click', e => {
    const btn = e.target.closest('.phone-scan-remove');
    if (!btn || scanning) return;
    working = removePhone(working, btn.dataset.name);
    foundThisSession.delete(btn.dataset.name);
    paintList();
  });

  function close() {
    if (bridge) { stopRequested = true; bridge.dispose(); bridge = null; }
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    dialogOpen = false;
  }

  function finish(saved, note) {
    close();
    showStatus(note || (saved.length ? `${saved.length} phone${saved.length === 1 ? '' : 's'} on the Devices list.` : 'No phones on the Devices list.'));
    onSaved?.(saved);
  }

  // Saves the confirmed list, then preps each phone on it that isn't already connected (a connected
  // phone is told every poll anyway). Called straight from the click: preparePhones() opens its popup
  // before awaiting anything.
  confirmBtn.addEventListener('click', () => {
    saveKnownPhones(working);
    const saved = working;
    const toPrep = saved.filter(p => !isPhoneConnected(p.deviceName));
    if (!toPrep.length) { finish(saved); return; }
    skippedEl.innerHTML = '';
    stopRequested = false;
    bridge = createPhoneBridge();
    setBusy(true);
    goBtn.textContent = 'Scan';
    goBtn.disabled = true;
    const failures = [];
    preparePhones({
      phones: toPrep, bridge, shouldStop: () => stopRequested,
      prepare: (phone, status) => announceCurrentRace(phone, status),
      onProbe: p => { say(`Telling ${p.deviceName} about the current race…`); },
      onFailed: (p, reason) => { failures.push(p.deviceName); addSkip(`${p.deviceName}: ${reason}`); },
    }).then(r => {
      bridge?.dispose();
      bridge = null;
      finish(saved, r.failed ? `${saved.length} phone${saved.length === 1 ? '' : 's'} on the Devices list; ${r.failed} could not be told the current race (${failures.join(', ')}).` : null);
    }, e => {
      bridge?.dispose();
      bridge = null;
      finish(saved, `${saved.length} phone${saved.length === 1 ? '' : 's'} on the Devices list; they were not told the current race — ${e.message}`);
    });
  });
  $('phone-scan-cancel').addEventListener('click', close);
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);

  paintList();
  say(working.length ? `${working.length} saved phone${working.length === 1 ? '' : 's'} listed below.` : '');
  setTimeout(() => goBtn.focus(), 0);
}
