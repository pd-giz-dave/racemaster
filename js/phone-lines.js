'use strict';

// Converts a phone's SyncRecord (the shape its local WiFi API speaks — LocalServerProfile.kt — with a
// raw epoch `timestampMillis`) into the line shape the server stores (a pre-formatted `timestamp`
// string; see server.js's coerce() for the server-side twin). Used by js/phone-wifi-connect.js for
// every record it pulls, direct or relayed, so they are all stored identically.

// "yyyy/MM/dd HH:mm:ss" — the same format racemaster-mobile's own sync path formats timestamps as
// (MuleSyncClient.kt) before sending. Uses the browser's local timezone, since a raw epoch value
// carries none of its own — fine in practice since the puller and the phone are at the same event.
export function formatTimestamp(epochMillis) {
  const d = new Date(epochMillis);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// SyncRecord (raw epoch timestampMillis) → the stored line shape.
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
