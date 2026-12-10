'use strict';

import { connLog, connWarn, connError } from './connection-log.js';

// The wire-level half of the Web Bluetooth Mule client: the GATT service/characteristic UUIDs
// racemaster-mobile's MuleGattProfile.kt defines, the few timing constants tied to them, JSON
// encode/decode of characteristic values, SyncRecord -> stored-line conversion, and the notify-
// stream collector that reassembles a chunked reply. Nothing here holds connection state or
// touches localStorage; mule-ble.js (connect, disconnect, pull) builds on it and re-exports the
// names other modules already import from there.

// Routine tracing is gated by the shared "Connection logging" switch (connection-log.js); a
// genuine failure (bleError) never is.
const bleLog = connLog;
const bleWarn = connWarn;
const bleError = connError;

export const SERVICE_UUID          = '6d6f6269-6c65-2e72-6163-656d61737465';

export const DEVICE_INFO_CHAR_UUID = '6d6f6269-6c65-2e72-6163-000000000001';

export const CONTROL_CHAR_UUID     = '6d6f6269-6c65-2e72-6163-000000000002';

export const DATA_CHAR_UUID        = '6d6f6269-6c65-2e72-6163-000000000003';

export const ACK_CHAR_UUID         = '6d6f6269-6c65-2e72-6163-000000000004';

// Write-only from the browser, like ACK — but unlike ACK's small fixed batches, even one page of a
// race's progress log (docs/progress-log.md) is larger than one write, so this needs real chunking (see
// deliverProgress()/PROGRESS_CHUNK_SIZE_BYTES below). Mirrors ~/racemaster-mobile's own
// MuleGattProfile.kt PROGRESS_CHARACTERISTIC_UUID exactly.
export const PROGRESS_CHAR_UUID    = '6d6f6269-6c65-2e72-6163-000000000005';

// Advertised (never a real GATT service — see MuleGattProfile.MULE_MODE_MARKER_SERVICE_UUID's
// own doc on the phone side) only while a racemaster-mobile phone is currently in Mule Mode.
// connectToPhone() below requires both this and SERVICE_UUID in one requestDevice() filter so
// its picker only offers phones currently in Mule Mode, not every nearby Time/Bibs/CP phone too.
//
// This is the second attempt at that goal — the first encoded mode as a byte in the scan-response
// manufacturer data and filtered on it via requestDevice()'s manufacturerData/dataPrefix option.
// Confirmed in the field (2026-08-27, against a Chromium-based browser on a remote Windows
// laptop) that the manufacturerData filter matched nothing even though
// chrome://bluetooth-internals' raw advertisement view proved the phone's bytes were exactly
// correct; removing just that one filter field made the same phone appear immediately, isolating
// the browser's own filter-matching for that option (not this wire format) as the broken part on
// that specific deployment. The exact underlying reason wasn't chased further — manufacturerData
// filtering is generally a less mature/less exercised part of most Web Bluetooth implementations
// than plain service-UUID filtering, across platforms, but nothing here should be read as a claim
// about *why* it failed on that machine specifically, only that it did. Service-UUID filtering is
// the one path confirmed reliable there, hence this approach instead.
//
// Why this string, despite looking exactly like every other full 128-bit UUID here, is secretly
// a "16-bit UUID" (explained for anyone who hasn't worked with BLE UUIDs before): the Bluetooth
// SIG (Special Interest Group) defined one official 128-bit UUID, the "Bluetooth Base UUID" —
// 00000000-0000-1000-8000-00805F9B34FB. A "16-bit UUID" is, by definition, that exact value with
// only its first 4 hex digits swapped out, so 16-bit UUID 0xFFF0 and
// 0000FFF0-0000-1000-8000-00805F9B34FB are, byte for byte, the identical value. There's no
// separate "16-bit UUID" type in the Web Bluetooth API (or Android's, on the phone side) — you
// always write/read the full 128-bit string; its "16-bit-ness" is a fact about *which value it
// happens to be*, not about how it's spelled here. SERVICE_UUID above, by contrast, does NOT end
// in that fixed -0000-1000-8000-00805F9B34FB suffix — it's a genuinely random, one-off custom
// value — so it can never be treated as a short form the way this one can.
//
// That distinction is *why* this exists as its own separate UUID instead of just reusing
// SERVICE_UUID's pattern: BLE's own advertisement format has two ways to encode a service UUID —
// the full 16 raw bytes (+2 bytes of framing = 18 bytes total), or, only for a value matching the
// Base UUID pattern, just its 2 changed bytes (+2 bytes of framing = 4 bytes total), since a
// receiver can always reconstruct the full 128 bits by re-inserting that same fixed suffix. The
// legacy advertisement packet this rides in is capped at 31 bytes total, and SERVICE_UUID alone
// already costs the full 18 of those (it can't be shortened, per above) — a second *custom*
// 128-bit UUID would cost another 18 bytes and blow the budget outright, whereas this short-form
// value costs only 4. The phone's own BLE stack performs this compaction on the wire
// automatically (see MuleGattProfile.MULE_MODE_MARKER_SERVICE_UUID's own doc); by the time it
// reaches this browser, the OS's own Bluetooth stack has already expanded it back to the full
// 128-bit string below — this file never sees or handles a "short" UUID directly either.
export const MULE_MODE_MARKER_SERVICE_UUID = '0000fff0-0000-1000-8000-00805f9b34fb';

export const PULL_TIMEOUT_MS = 15000;

// Gives the peripheral's CCCD subscription time to land before it starts streaming —
// racemaster-mobile's own MulePullClient waits the same way before writing its PullRequest.
export const NOTIFY_SETTLE_MS = 300;

// This web client's own stable identity on the wire — used both as the ack's deviceId (see
// sendSinkAck below) and as the "puller" half of computeRequestKey (see its own doc).
export const WEB_DEVICE_ID = 'racemaster-web';

export function encodeJson(obj) {
  return new TextEncoder().encode(JSON.stringify(obj));
}

// ATT's maximum attribute value length (Bluetooth Core Spec, Vol 3, Part F, §3.2.9) — a single
// GATT characteristic read can never return more than this many bytes, for any client, on any
// platform; there is no larger single read to ask for instead. DeviceInfo used to grow
// unboundedly with relayEntries (one per device a phone was relaying for), which could push it
// past this cap; it now only ever reports relayCount (a plain number) there, with the actual
// manifest fetched via its own separate chunked pull (see pullRelayManifestEntries below,
// mirroring MuleGattProfile.kt's RelayManifestEntry doc on the phone side) precisely so it's
// never bounded by this single-read cap regardless of how many devices are being relayed. Kept
// as a defensive check regardless — if DeviceInfo's JSON payload ever did grow past this (e.g.
// an unexpectedly long deviceName/raceLabel), the value would arrive silently truncated
// mid-string, and JSON.parse would fail with a generic "Unterminated string" error that gives no
// hint this is a hard protocol ceiling rather than corrupt data — detected explicitly below so
// the real cause is obvious the first time.
export const ATT_MAX_ATTRIBUTE_VALUE_LENGTH = 512;

export function decodeJson(dataView) {
  const text = new TextDecoder('utf-8').decode(dataView);
  try {
    return JSON.parse(text);
  } catch (e) {
    if (dataView.byteLength >= ATT_MAX_ATTRIBUTE_VALUE_LENGTH) {
      const err = new Error(
        `DeviceInfo is ${dataView.byteLength} bytes — at or beyond Bluetooth's hard ${ATT_MAX_ATTRIBUTE_VALUE_LENGTH}-byte limit for a single characteristic read, so it arrived truncated. `
        + `This phone's device/race name is unusually long for DeviceInfo to fit in one read — the app needs to split DeviceInfo across multiple reads.`
      );
      // The payload size is a property of the phone's current state, not a transient BLE
      // hiccup — retrying reads the exact same oversized value and fails identically every
      // time (unlike a dropped connection, which reconnecting can genuinely fix). Marked so
      // connectAndVerify's retry loop can stop immediately instead of burning through all
      // DEVICE_INFO_ATTEMPTS for a guaranteed-identical failure.
      err.nonRetryable = true;
      throw err;
    }
    throw e;
  }
}

// "yyyy/MM/dd HH:mm:ss" — the same format racemaster-mobile's own HTTP sync path formats
// timestamps as (MuleSyncClient.kt) before sending, so a BLE pull is stored identically to a
// WiFi one. Uses the browser's local timezone, since a raw epoch value carries none of its
// own — fine in practice since the puller and the phone are at the same event.
export function formatTimestamp(epochMillis) {
  const d = new Date(epochMillis);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// SyncRecord (BLE wire shape, raw epoch timestampMillis) → the same shape server.js stores
// (timestamp, a pre-formatted string) — see server.js's coerce() for the server-side twin.
// Exported for phone-wifi-connect.js too: a phone's local WiFi API speaks the identical SyncRecord
// shape (see LocalServerProfile.kt), and both transports must store a record identically.
export function toStoredLine(r) {
  return {
    action: r.action,
    bibNumber: r.bibNumber ?? null,
    splitTime: r.splitTime ?? null,
    splitNumber: r.splitNumber ?? null,
    lineNumber: r.lineNumber,
    refLineNumber: r.refLineNumber ?? null,
    note: r.note ?? null,
    timestamp: formatTimestamp(r.timestampMillis),
  };
}

// Reassembles a chunked SyncRecord[] stream: notifications arrive in order and are
// concatenated until a single 0x00 byte marks the end (see MuleGattProfile.kt's class doc).
// A timeout here — nothing ever arrives, not even the end marker — is what a phone with no
// currently-active race looks like from this side: PeripheralSyncService.streamRecords()
// bails out with a bare `return` (no response sent at all, not even an empty stream) whenever
// its own servingState.raceId is null, which happens whenever the operator has backed out to
// the mode picker/home screen, even if that race's history is still sitting in its database.
// Logged plainly (not hidden behind a debug flag) since this is exactly the trail needed to
// tell "phone sent nothing at all" apart from "sent some chunks then stalled" apart from "sent
// everything fine" the next time a pull silently comes back empty — each of those points at a
// different layer (phone has no active race / a mid-transfer BLE drop / a client-side parsing
// bug) and this is the only place that distinction is visible from.
// [device], if given, is the BluetoothDevice this pull is running against — captured by the
// caller before it can go null (see pullChunkedArray's own doc), so a real disconnect landing
// while this is waiting purely on incoming notifications (already past writeValueWithResponse,
// with no further outbound GATT call left to reject on its own) is caught immediately here too,
// rather than only being discovered PULL_TIMEOUT_MS later. Confirmed in the field as exactly
// this: a manual disconnect mid-pull, with several other in-flight legs failing within
// milliseconds (their own next GATT call threw immediately) while one leg that happened to have
// already reached this wait sat blocking for the full 15s regardless — this same leg would fail
// just as fast as the others once wired up to react to the same event they're reacting to.
// [label] identifies whose data this leg is — the connected phone's own name for its own race, or
// a relay's origin device name for a relayed one (see pullFromConnectedPhone's own call sites) —
// so every line below is self-identifying in a log spanning several legs/devices in one pull.
export function collectDataStream(dataChar, device, label) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let chunkCount = 0;
    const timer = setTimeout(() => {
      cleanup();
      const gotBytes = chunks.reduce((n, c) => n + c.length, 0);
      bleError(`[mule-ble] pull timed out after ${PULL_TIMEOUT_MS}ms for "${label}" — received ${chunkCount} chunk(s), ${gotBytes} byte(s) before giving up`);
      reject(new Error('No data arrived from the phone — it may not have a race currently open (Bluetooth sync only serves an active race), or may have gone out of range.'));
    }, PULL_TIMEOUT_MS);

    function cleanup() {
      clearTimeout(timer);
      dataChar.removeEventListener('characteristicvaluechanged', onValue);
      device?.removeEventListener('gattserverdisconnected', onDisconnected);
    }

    function onDisconnected() {
      cleanup();
      bleWarn(`[mule-ble] connection dropped while waiting on "${label}"'s data stream — giving up immediately rather than waiting out the full pull timeout`);
      reject(new Error('GATT Server is disconnected. Cannot perform GATT operations.'));
    }

    function onValue(event) {
      const value = event.target.value; // DataView
      if (value.byteLength === 1 && value.getUint8(0) === 0) {
        cleanup();
        const total = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
        let offset = 0;
        for (const c of chunks) { total.set(c, offset); offset += c.length; }
        try {
          const text = new TextDecoder('utf-8').decode(total);
          const records = text ? JSON.parse(text) : [];
          bleLog(`[mule-ble] pull complete for "${label}" — ${chunkCount} chunk(s), ${total.length} byte(s), ${records.length} record(s)`);
          resolve(records);
        } catch (e) { reject(e); }
        return;
      }
      chunkCount++;
      chunks.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    }
    dataChar.addEventListener('characteristicvaluechanged', onValue);
    device?.addEventListener('gattserverdisconnected', onDisconnected);
  });
}
