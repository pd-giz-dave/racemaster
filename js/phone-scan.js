'use strict';

// The subnet scan behind Mobile Files' "Scan for phones (WiFi)…" (ToDo.MD "Mobile app discovery"),
// and the store of phones it has found. No DOM here — js/views/phone-scan-dialog.js is the thin UI
// over it — so the range parsing, the address walk and the store can all be tested on their own.
//
// A scan has to go through a phone's own bridge page (phone-bridge.js): this page is served over
// HTTPS, and a plain http:// phone cannot be fetched directly (mixed content). Popup blockers only
// allow the initial window.open from a click, not one fresh popup per address after a long await, so
// the walk opens ONE popup and re-points it at each address in turn (bridge.navigate()), giving each a
// short window to answer (see PROBE_TIMEOUT_MS). An address that answers with its bridge page is asked for its identity
// (the phone's unauthenticated ping carries its device name), the pairing token is derived from that
// name (phone-token.js), and the phone is then checked with one authenticated status call — so a
// phone is only reported as found once the whole path to it works, not merely because something
// answered on the port.
//
// Phones are remembered by deviceName, not address: a DHCP-leased address can change between
// sessions, which with an address-keyed list produced a second entry for the same phone.

import { apiLocalIdentity, apiLocalStatus } from './phone-api.js';
import { phoneTokenFor } from './phone-token.js';
import { connLog } from './connection-log.js';

// [address] is what the dialog's Address field starts as (the dongle's own address); only its first
// three numbers are used, so [prefix] is that same thing without the ignored last element.
export const SCAN_DEFAULTS = { address: '192.168.77.1', prefix: '192.168.77', from: 100, to: 120 };
export const MAX_SCAN_ADDRESSES = 100; // 100 × the 1s probe timeout is under two minutes
export const PHONE_PORT = 8787;
// How long one address of a range sweep gets to answer (its page loading AND posting bridge-ready).
// A healthy phone on the dongle takes well under 500ms (a power-saving phone's first packet can wait
// for a ~100-300ms beacon, the browser starts a renderer for the new origin, the phone serves a tiny
// page), so a second leaves margin while keeping a 21-address range to ~20s. An estimate, not a
// measurement: each hit's time-to-ready is logged (Connection logging) so it can be tuned.
export const PROBE_TIMEOUT_MS = 1000;
// For a single address the operator named (Add address) or phones already on the confirmed list
// (Confirm): there a wrong "no answer" costs more than waiting a little longer.
export const SINGLE_PROBE_TIMEOUT_MS = 3000;

const KNOWN_PHONES_KEY = 'racemaster-phone-wifi-phones';
const SCAN_RANGE_KEY = 'racemaster-phone-scan-range';
const MAX_KNOWN_PHONES = 40;

// The dialog's "Address" field: a full address such as 192.168.77.1 (the dongle's own), of which only
// the first three numbers are used — the scan supplies the last one itself — so whatever the last
// element is (1, 0, x, blank) is ignored. The first three on their own ("192.168.77") work too, and a
// trailing "/24" is tolerated. Returns "192.168.77", or null when it isn't three numbers 0-255 followed
// by at most one more element.
export function normaliseSubnetPrefix(text) {
  const parts = String(text ?? '').trim().replace(/\/\d{1,2}$/, '').split('.');
  if (parts.length === 4) parts.pop();
  if (parts.length !== 3) return null;
  if (!parts.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255)) return null;
  return parts.map(Number).join('.');
}

// -> { ok: true, addresses: ['192.168.77.100', ...] } or { ok: false, error }.
export function parseScanRange(prefixText, fromText, toText) {
  const prefix = normaliseSubnetPrefix(prefixText);
  if (!prefix) return { ok: false, error: 'Enter an address such as 192.168.77.1.' };
  const from = Number(fromText), to = Number(toText);
  const valid = n => Number.isInteger(n) && n >= 1 && n <= 254;
  if (!valid(from) || !valid(to)) return { ok: false, error: 'The address range must be whole numbers from 1 to 254.' };
  if (from > to) return { ok: false, error: 'The range start must not be after its end.' };
  if (to - from + 1 > MAX_SCAN_ADDRESSES) {
    return { ok: false, error: `Scan at most ${MAX_SCAN_ADDRESSES} addresses at a time.` };
  }
  const addresses = [];
  for (let n = from; n <= to; n++) addresses.push(`${prefix}.${n}`);
  return { ok: true, addresses };
}

// Walks [addresses] through [bridge] (a fresh createPhoneBridge()). MUST be called synchronously from
// the Scan button's click handler — nothing here awaits before the popup is opened. Resolves with
// { scanned, found, stopped } where stopped is null, 'user' (shouldStop) or 'closed' (the scan
// window was closed by hand); rejects only when the popup could not be opened at all.
//   onProbe(address)            about to try this address
//   onFound(phone)              { address, port, deviceName, deviceId, token, raceLabel }
//   onSkip(address, reason)     something answered but the phone cannot be used (reason is shown)
export async function scanRange({
  addresses, port = PHONE_PORT, bridge, timeoutMs = PROBE_TIMEOUT_MS, deriveToken = phoneTokenFor,
  onProbe, onFound, onSkip, shouldStop = () => false,
}) {
  let scanned = 0, found = 0, stopped = null;
  const foundNames = [];
  try {
    for (let i = 0; i < addresses.length; i++) {
      if (shouldStop()) { stopped = 'user'; break; }
      const address = addresses[i];
      onProbe?.(address);
      scanned++;
      const holdingText = { heading: 'RaceMaster is scanning for phones', status: `Trying ${address} (${i + 1} of ${addresses.length})…`, found: foundNames.length ? `Found: ${foundNames.join(', ')}` : '' };
      bridge.setHolding?.(holdingText); // before the first open() there is no window yet; open() shows it itself
      const probeStarted = Date.now();
      try {
        if (i === 0) await bridge.open(address, port, { timeoutMs, name: 'racemaster-phone-scan', holding: true, holdingText });
        else await bridge.navigate(address, port, { timeoutMs });
      } catch (e) {
        if (!bridge.hasWindow()) {
          if (i === 0 && /blocked/i.test(e.message)) throw e;
          stopped = 'closed';
          break;
        }
        continue; // nothing answered here — the usual outcome for most of a range
      }
      connLog(`[scan] ${address} answered in ${Date.now() - probeStarted}ms`);
      const probe = { token: '', bridge };
      let identity = null;
      try { identity = await apiLocalIdentity(probe); } catch { identity = null; }
      if (!identity) { onSkip?.(address, 'answered, but not like a RaceMaster phone'); continue; }
      if (!identity.deviceName) {
        onSkip?.(address, 'a RaceMaster phone, but an older build that does not give its name — update its app');
        continue;
      }
      const token = await deriveToken(identity.deviceName);
      const phone = { token, bridge };
      let status;
      try {
        status = await apiLocalStatus(phone);
      } catch (e) {
        onSkip?.(address, `"${identity.deviceName}" refused its pairing token — ${e.message}`);
        continue;
      }
      found++;
      foundNames.push(identity.deviceName);
      onFound?.({
        address, port, deviceName: identity.deviceName, deviceId: identity.deviceId || status.deviceId || null,
        token, raceLabel: status.raceLabel || null,
      });
    }
  } finally {
    bridge.close();
  }
  return { scanned, found, stopped };
}

// Once the operator has CONFIRMED the list, each phone on it is "prepped for the current race": told
// which race(s) this browser has loaded (the dialog passes announceCurrentRace as [prepare]). Done at
// Confirm rather than while scanning so it covers exactly the confirmed list — phones added by hand
// included, phones removed excluded. Like the scan it goes through ONE popup re-pointed at each phone
// in turn, and MUST be called synchronously from the Confirm click. Best effort per phone: one that
// cannot be reached or refuses its token is reported through onFailed and the rest carry on.
//   onProbe(phone)              about to prepare this phone
//   onPrepared(phone)           it was told
//   onFailed(phone, reason)     it could not be
// Resolves { prepared, failed, stopped } (stopped: null, 'user' or 'closed'); rejects only when the
// popup could not be opened at all.
export async function preparePhones({
  phones, bridge, prepare, timeoutMs = SINGLE_PROBE_TIMEOUT_MS, onProbe, onPrepared, onFailed, shouldStop = () => false,
}) {
  let prepared = 0, failed = 0, stopped = null;
  try {
    for (let i = 0; i < phones.length; i++) {
      if (shouldStop()) { stopped = 'user'; break; }
      const p = phones[i];
      onProbe?.(p);
      const holdingText = { heading: 'RaceMaster is telling phones about the current race', status: `${p.deviceName} (${i + 1} of ${phones.length})…`, found: prepared ? `Done: ${prepared}` : '' };
      bridge.setHolding?.(holdingText);
      try {
        if (i === 0) await bridge.open(p.address, p.port || PHONE_PORT, { timeoutMs, name: 'racemaster-phone-scan', holding: true, holdingText });
        else await bridge.navigate(p.address, p.port || PHONE_PORT, { timeoutMs });
      } catch (e) {
        if (!bridge.hasWindow()) {
          if (i === 0 && /blocked/i.test(e.message)) throw e;
          stopped = 'closed';
          break;
        }
        failed++;
        onFailed?.(p, `nothing answered at ${p.address} — scan again if its address has changed`);
        continue;
      }
      const phone = { token: p.token, bridge };
      try {
        const status = await apiLocalStatus(phone);
        await prepare?.(phone, status);
        prepared++;
        onPrepared?.(p);
      } catch (e) {
        failed++;
        onFailed?.(p, e.message || 'could not be prepared');
      }
    }
  } finally {
    bridge.close();
  }
  return { prepared, failed, stopped };
}

// ---- The dialog's remembered address and range ----------------------------------------------------

// What the Address / scan from / to fields were last left as (kept as typed, so a half-edited or
// invalid entry comes back as it was rather than being silently "fixed"); anything missing or not a
// short string falls back to the default for that field.
export function loadScanRange() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SCAN_RANGE_KEY) || 'null'); } catch { saved = null; }
  const pick = (value, fallback) => ((typeof value === 'string' || typeof value === 'number') && String(value).length <= 40 ? String(value) : String(fallback));
  return {
    address: pick(saved?.address, SCAN_DEFAULTS.address),
    from: pick(saved?.from, SCAN_DEFAULTS.from),
    to: pick(saved?.to, SCAN_DEFAULTS.to),
  };
}

export function saveScanRange({ address, from, to }) {
  try { localStorage.setItem(SCAN_RANGE_KEY, JSON.stringify({ address: String(address), from: String(from), to: String(to) })); } catch { /* best effort only */ }
}

// Back to the defaults: forgets what was remembered.
export function clearScanRange() {
  try { localStorage.removeItem(SCAN_RANGE_KEY); } catch { /* best effort only */ }
}

// ---- Known phones ----------------------------------------------------------------------------

export function loadKnownPhones() {
  let list;
  try { list = JSON.parse(localStorage.getItem(KNOWN_PHONES_KEY) || '[]'); } catch { list = []; }
  return Array.isArray(list) ? list.filter(p => p && p.deviceName && p.address) : [];
}

export function saveKnownPhones(list) {
  try { localStorage.setItem(KNOWN_PHONES_KEY, JSON.stringify(list.slice(0, MAX_KNOWN_PHONES))); } catch { /* best effort only */ }
}

// Pure: [list] with [phone] added, or replacing the entry of the same deviceName in place (so a
// phone found again at a new address updates rather than duplicates, and re-running a scan changes
// nothing that was already right).
export function upsertPhone(list, phone) {
  const entry = {
    deviceName: phone.deviceName, address: phone.address, port: phone.port || PHONE_PORT,
    token: phone.token, deviceId: phone.deviceId || null, raceLabel: phone.raceLabel || null,
  };
  const at = list.findIndex(p => p.deviceName === entry.deviceName);
  if (at < 0) return [...list, entry];
  const next = list.slice();
  next[at] = entry;
  return next;
}

export function removePhone(list, deviceName) {
  return list.filter(p => p.deviceName !== deviceName);
}
