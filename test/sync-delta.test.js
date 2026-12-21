'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'zlib';

import { installLocalStorageMock } from './helpers/mock-browser.js';
import {
  fingerprints, loadBaseline, saveBaseline, clearBaseline, planPush, encodeBody,
  DELTA_MIN_BYTES, COMPRESS_MIN_BYTES,
} from '../js/sync-delta.js';

beforeEach(() => { installLocalStorageMock(); });

const rows = (n, tag = 'a') => Array.from({ length: n }, (_, i) => ({ bibNumber: i, name: `${tag} runner ${i}`, club: 'A Fell Running Club' }));
// A dataset comfortably over DELTA_MIN_BYTES, with one large table and a few small ones.
const dataset = () => ({ _version: 4, people: rows(1200), entries: rows(5, 'e'), helpers: [], event: { name: 'Race' } });

describe('sync-delta.js:fingerprints', () => {
  it('fingerprints every table, ignoring _-prefixed keys, and changes when a table changes', () => {
    const d = dataset();
    const a = fingerprints(d);
    assert.deepEqual(Object.keys(a).sort(), ['entries', 'event', 'helpers', 'people']);
    d.entries.push({ bibNumber: 99 });
    const b = fingerprints(d);
    assert.notEqual(b.entries, a.entries);
    assert.equal(b.people, a.people);
  });

  it('does not depend on _version', () => {
    const d = dataset();
    const a = fingerprints(d);
    d._version = 99;
    assert.deepEqual(fingerprints(d), a);
  });

  it('tells apart two tables of the same length', () => {
    assert.notEqual(fingerprints({ t: ['aaaa'] }).t, fingerprints({ t: ['aaab'] }).t);
  });
});

describe('sync-delta.js:baseline', () => {
  it('round-trips, and ignores version 0 or a missing dataset', () => {
    saveBaseline('me/race-private', 3, dataset());
    const b = loadBaseline();
    assert.equal(b.dataset, 'me/race-private');
    assert.equal(b.version, 3);
    assert.ok(b.tables.people);
    clearBaseline();
    assert.equal(loadBaseline(), null);
    saveBaseline('me/race-private', 0, dataset());
    saveBaseline('', 3, dataset());
    assert.equal(loadBaseline(), null);
  });

  it('treats a corrupt stored value as no baseline', () => {
    localStorage.setItem('racemaster-sync-baseline', '{not json');
    assert.equal(loadBaseline(), null);
    localStorage.setItem('racemaster-sync-baseline', JSON.stringify({ dataset: 'x' }));
    assert.equal(loadBaseline(), null);
  });
});

describe('sync-delta.js:planPush', () => {
  const ctx = (d, over = {}) => ({ dataset: 'me/race-private', version: 4, bodyBytes: JSON.stringify(d).length, ...over });

  it('sends the whole dataset when there is no baseline', () => {
    const d = dataset();
    assert.equal(planPush(d, ctx(d)).mode, 'full');
  });

  it('sends only the changed tables once a baseline for this dataset and version exists', () => {
    const d = dataset();
    saveBaseline('me/race-private', 4, d);
    d.entries.push({ bibNumber: 77, name: 'new runner' });
    const plan = planPush(d, ctx(d));
    assert.equal(plan.mode, 'delta');
    assert.deepEqual(plan.changed, ['entries']);
    assert.deepEqual(Object.keys(plan.tables), ['entries']);
    assert.equal(plan.tables.entries.length, 6);
  });

  it('includes a table that did not exist when the baseline was taken', () => {
    const d = dataset();
    saveBaseline('me/race-private', 4, d);
    d.dibbers = [{ id: 1 }];
    assert.deepEqual(planPush(d, ctx(d)).changed, ['dibbers']);
  });

  it('says there is nothing to send when every table matches the baseline', () => {
    const d = dataset();
    saveBaseline('me/race-private', 4, d);
    assert.equal(planPush(d, ctx(d)).mode, 'none');
  });

  it('falls back to a full push for a different dataset, a different version, or force', () => {
    const d = dataset();
    saveBaseline('me/race-private', 4, d);
    d.entries.push({ bibNumber: 1 });
    assert.equal(planPush(d, ctx(d, { dataset: 'me/other-private' })).mode, 'full');
    assert.equal(planPush(d, ctx(d, { version: 5 })).mode, 'full');
    assert.equal(planPush(d, ctx(d, { force: true })).mode, 'full');
  });

  it('falls back to a full push when a table has been removed', () => {
    const d = dataset();
    saveBaseline('me/race-private', 4, d);
    delete d.helpers;
    assert.equal(planPush(d, ctx(d)).mode, 'full');
  });

  it('falls back to a full push for a small dataset', () => {
    const d = { _version: 4, entries: rows(3) };
    assert.ok(JSON.stringify(d).length < DELTA_MIN_BYTES);
    saveBaseline('me/race-private', 4, d);
    d.entries.push({ bibNumber: 9 });
    assert.equal(planPush(d, ctx(d)).mode, 'full');
  });

  it('falls back to a full push when most of the dataset changed anyway', () => {
    const d = dataset();
    saveBaseline('me/race-private', 4, d);
    d.people = rows(1200, 'changed');
    assert.equal(planPush(d, ctx(d)).mode, 'full');
  });
});

describe('sync-delta.js:encodeBody', () => {
  it('leaves a small body alone', async () => {
    const r = await encodeBody('{"a":1}');
    assert.equal(r.body, '{"a":1}');
    assert.deepEqual(r.headers, {});
  });

  it('gzips a large body, marking it Content-Encoding: gzip, and it inflates to the original', async () => {
    const text = JSON.stringify(rows(500));
    assert.ok(text.length > COMPRESS_MIN_BYTES);
    const r = await encodeBody(text);
    assert.equal(r.headers['Content-Encoding'], 'gzip');
    assert.ok(r.body.byteLength < text.length / 3);
    assert.equal(zlib.gunzipSync(Buffer.from(r.body)).toString('utf8'), text);
  });
});
