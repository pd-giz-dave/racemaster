'use strict';

// js/device-delta.js: sending only the news of a phone's append-only device file.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { latestNewRace, lineMarkers, canAppend, deltaFor, applyDelta } from '../js/device-delta.js';

const nr = (lineNumber, timestamp = '2026/12/13 06:00:00') => ({ action: 'NewRace', lineNumber, timestamp });
const fin = (lineNumber) => ({ action: 'Finish', lineNumber, bibNumber: String(lineNumber) });

describe('device-delta.js: markers', () => {
  it('latestNewRace is the highest-numbered NewRace', () => {
    assert.equal(latestNewRace([nr(1), fin(2), nr(7), fin(8)]).lineNumber, 7);
    assert.equal(latestNewRace([fin(1)]), null);
  });

  it('lineMarkers reports count, the last line number and the generation', () => {
    assert.deepEqual(lineMarkers([nr(1, 'T'), fin(2), fin(3)]), { count: 3, tail: 3, gen: { lineNumber: 1, timestamp: 'T' } });
    assert.deepEqual(lineMarkers([]), { count: 0, tail: null, gen: null });
    assert.deepEqual(lineMarkers([fin(5)]).gen, null);
  });
});

describe('device-delta.js: deltaFor', () => {
  const stored = [nr(1), fin(2), fin(3), fin(4)];

  it('sends only what follows when the holder is a prefix of the same generation', () => {
    const d = deltaFor(stored, lineMarkers(stored.slice(0, 2)));
    assert.equal(d.from, 2);
    assert.deepEqual(d.lines.map(l => l.lineNumber), [3, 4]);
  });

  it('sends nothing when the holder is already up to date', () => {
    const d = deltaFor(stored, lineMarkers(stored));
    assert.equal(d.from, 4);
    assert.deepEqual(d.lines, []);
  });

  it('sends the whole file with no holder, or one it can\'t append to', () => {
    assert.equal(deltaFor(stored, null).from, null);
    assert.equal(deltaFor(stored, { count: 'x' }).from, null);
    assert.equal(deltaFor(stored, { count: 9, tail: 9, gen: lineMarkers(stored).gen }).from, null); // holder has more than the file
  });

  it('sends the whole file when the generation changed, or the held tail no longer matches', () => {
    const reset = [nr(10, 'LATER'), fin(11)];
    assert.equal(deltaFor(reset, lineMarkers(stored.slice(0, 2))).from, null);
    const rewritten = [nr(1), fin(2), fin(30), fin(4)];
    assert.equal(deltaFor(rewritten, lineMarkers(stored.slice(0, 3))).from, null);
    assert.equal(canAppend(lineMarkers(stored.slice(0, 2)), lineMarkers(reset)), false);
  });
});

describe('device-delta.js: applyDelta', () => {
  const held = [nr(1), fin(2)];
  it('takes a whole-file reply as is', () => {
    assert.deepEqual(applyDelta(held, { from: null, lines: [fin(9)] }), [fin(9)]);
    assert.deepEqual(applyDelta(undefined, { lines: [fin(9)] }), [fin(9)]);
  });

  it('appends a delta that follows on from what is held', () => {
    assert.deepEqual(applyDelta(held, { from: 2, lines: [fin(3)] }).map(l => l.lineNumber), [1, 2, 3]);
  });

  it('refuses a delta that does not follow on (so the caller asks for everything)', () => {
    assert.equal(applyDelta(held, { from: 5, lines: [fin(6)] }), null);
    assert.equal(applyDelta(undefined, { from: 0, lines: [] }), null);
  });
});
