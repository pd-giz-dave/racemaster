'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { formatTimestamp, toStoredLine } from '../js/phone-lines.js';

describe('phone-lines.js:formatTimestamp', () => {
  it('formats an epoch as yyyy/MM/dd HH:mm:ss in local time, zero-padded', () => {
    const d = new Date(2026, 0, 5, 9, 3, 7);
    assert.equal(formatTimestamp(d.getTime()), '2026/01/05 09:03:07');
  });
});

describe('phone-lines.js:toStoredLine', () => {
  it('maps a SyncRecord to the stored line shape, with a formatted timestamp', () => {
    const d = new Date(2026, 8, 23, 14, 30, 0);
    assert.deepEqual(toStoredLine({
      action: 'Finish', bibNumber: 12, splitTime: '10:00:01', splitNumber: 2, lineNumber: 7, refLineNumber: 5, note: 'n', timestampMillis: d.getTime(),
    }), {
      action: 'Finish', bibNumber: 12, splitTime: '10:00:01', splitNumber: 2, lineNumber: 7, refLineNumber: 5, note: 'n',
      timestamp: '2026/09/23 14:30:00',
    });
  });

  it('turns every absent optional field into null', () => {
    const line = toStoredLine({ action: 'Ping', lineNumber: 1, timestampMillis: 0 });
    for (const k of ['bibNumber', 'splitTime', 'splitNumber', 'refLineNumber', 'note']) assert.equal(line[k], null, k);
  });
});
