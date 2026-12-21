'use strict';

// flushPendingMobileFiles is covered in test/storage-mobile.test.js — this file covers the rest of
// js/storage.js. downloadCSV is deliberately not covered — it's pure DOM/Blob wiring
// (document.createElement, URL.createObjectURL), no logic of its own beyond formatCSV
// (already tested in test/csv.test.js).

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'zlib';

import { installLocalStorageMock, installFetchMock, installWindowMock, jsonResponse, flushMicrotasks } from './helpers/mock-browser.js';

const storage = await import('../js/storage.js');

beforeEach(() => {
  installLocalStorageMock();
  installWindowMock();
});

describe('storage.js:session management', () => {
  it('getSession requires both a token and a dataset', () => {
    assert.equal(storage.getSession(), null);
    localStorage.setItem('racemaster-token', 't');
    assert.equal(storage.getSession(), null); // dataset still missing
    storage.setSession('tok', 'me/race');
    assert.deepEqual(storage.getSession(), { token: 'tok', dataset: 'me/race' });
  });

  it('setSession clears standalone mode; clearSession removes token+dataset only', () => {
    storage.setStandalone(true);
    storage.setSession('tok', 'me/race');
    assert.equal(storage.isStandalone(), false);
    storage.setUsername('dave');
    storage.clearSession();
    assert.equal(storage.getSession(), null);
    assert.equal(storage.getUsername(), 'dave'); // clearSession doesn't touch credentials
  });

  it('clearCredentials removes username and admin flag', () => {
    storage.setUsername('dave');
    storage.setIsAdmin(true);
    storage.clearCredentials();
    assert.equal(storage.getUsername(), '');
    assert.equal(storage.getIsAdmin(), false);
  });

  it('getUsername/getIsAdmin default to empty/false when unset', () => {
    assert.equal(storage.getUsername(), '');
    assert.equal(storage.getIsAdmin(), false);
  });

  it('isStandalone/setStandalone round-trip, false removes the key entirely', () => {
    storage.setStandalone(true);
    assert.equal(storage.isStandalone(), true);
    storage.setStandalone(false);
    assert.equal(storage.isStandalone(), false);
    assert.equal(localStorage.getItem('racemaster-standalone'), null);
  });

  it('isDirty reflects the dirty flag literally', () => {
    assert.equal(storage.isDirty(), false);
    localStorage.setItem('racemaster-dirty', 'true');
    assert.equal(storage.isDirty(), true);
  });

  it('getVersion reads _version from the cache, 0 if absent', () => {
    assert.equal(storage.getVersion(), 0);
    localStorage.setItem('racemaster-data', JSON.stringify({ _version: 7 }));
    assert.equal(storage.getVersion(), 7);
  });

  it('hasCachedData is true only when some table in the cache is a non-empty array', () => {
    assert.equal(storage.hasCachedData(), false);
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [] }));
    assert.equal(storage.hasCachedData(), false);
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [{ bibNumber: '1' }] }));
    assert.equal(storage.hasCachedData(), true);
  });
});

describe('storage.js:readTable / writeTable / dumpState', () => {
  it('readTable returns [] for a missing/non-array table', async () => {
    assert.deepEqual(await storage.readTable('entries'), []);
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: 'not an array' }));
    assert.deepEqual(await storage.readTable('entries'), []);
  });

  it('writeTable saves to the cache immediately, marks dirty, and round-trips through readTable', async () => {
    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    assert.equal(storage.isDirty(), true);
    assert.deepEqual(await storage.readTable('entries'), [{ bibNumber: '1' }]);
  });

  it('dumpState returns the whole cache object', async () => {
    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    assert.deepEqual(storage.dumpState(), { entries: [{ bibNumber: '1' }] });
  });
});

describe('storage.js:restoreState', () => {
  it('replaces the cache, marks dirty, and force-pushes to the server', async (t) => {
    storage.setSession('tok', 'me/race');
    const fetchMock = installFetchMock(() => jsonResponse({ version: 2 }));
    await storage.restoreState({ entries: [{ bibNumber: '1' }] });
    assert.deepEqual(storage.dumpState().entries, [{ bibNumber: '1' }]);
    assert.equal(fetchMock.calls.length, 1);
    assert.match(fetchMock.calls[0].url, /force=true/);
    assert.equal(storage.isDirty(), false); // synced immediately (restoreState awaits the push)
  });
});

describe('storage.js:discardConflict', () => {
  it('clears the dirty flag (conflict-resolution escape hatch)', () => {
    localStorage.setItem('racemaster-dirty', 'true');
    storage.discardConflict();
    assert.equal(storage.isDirty(), false);
    assert.equal(storage.isConflicted(), false);
  });
});

describe('storage.js:restoreDirectory', () => {
  it('standalone (no session) returns true immediately, using the cache as-is', async () => {
    const result = await storage.restoreDirectory();
    assert.equal(result, true);
  });

  it('pulls fresh state from the server when not dirty', async () => {
    storage.setSession('tok', 'me/race');
    installFetchMock(() => jsonResponse({ entries: [{ bibNumber: '9' }] }));
    const result = await storage.restoreDirectory();
    assert.equal(result, true);
    assert.deepEqual(storage.dumpState().entries, [{ bibNumber: '9' }]);
  });

  it('clears the session on a 401 (expired token), falling back to the cache', async () => {
    storage.setSession('tok', 'me/race');
    // jsonResponse's `ok` flag alone doesn't carry a status code, so build the 401 shape directly.
    installFetchMock(() => ({ ok: false, status: 401, json: async () => ({}) }));
    await storage.restoreDirectory();
    assert.equal(storage.getSession(), null);
  });

  it('falls back to the cache (returns false) when the server is unreachable', async () => {
    storage.setSession('tok', 'me/race');
    installFetchMock(() => { throw new Error('offline'); });
    const result = await storage.restoreDirectory();
    assert.equal(result, false);
    assert.equal(storage.getSession() !== null, true); // session preserved, not cleared, on network error
  });

  it('pushes pending local changes first when dirty, and does not overwrite them on a 409 conflict', async () => {
    storage.setSession('tok', 'me/race');
    await storage.writeTable('entries', [{ bibNumber: 'local-only' }]); // marks dirty
    installFetchMock(() => ({ ok: false, status: 409, json: async () => ({}) }));
    const result = await storage.restoreDirectory();
    assert.equal(result, true);
    assert.equal(storage.isConflicted(), true);
    // Must NOT have fallen through to a GET that would overwrite the local edit.
    assert.deepEqual(storage.dumpState().entries, [{ bibNumber: 'local-only' }]);
  });
});

describe('storage.js:switchDataset', () => {
  it('sets the session and, by default, discards the local cache before fetching', async () => {
    await storage.writeTable('entries', [{ bibNumber: 'old-dataset' }]);
    installFetchMock(() => jsonResponse({ entries: [{ bibNumber: 'new-dataset' }] }));
    await storage.switchDataset('tok', 'me', 'race2-private');
    assert.deepEqual(storage.getSession(), { token: 'tok', dataset: 'me/race2-private' });
    assert.deepEqual(storage.dumpState().entries, [{ bibNumber: 'new-dataset' }]);
  });

  it('with pushFirst, keeps (and pushes) the local cache instead of discarding it', async () => {
    await storage.writeTable('entries', [{ bibNumber: 'unsynced' }]);
    const fetchMock = installFetchMock(() => jsonResponse({ entries: [{ bibNumber: 'unsynced' }] }));
    await storage.switchDataset('tok', 'me', 'race2-private', { pushFirst: true });
    // dirty -> restoreDirectory's own push-first branch fires a PUT before the GET
    assert.ok(fetchMock.calls.some(c => c.opts.method === 'PUT'));
  });
});

describe('storage.js:representative API wrappers', () => {
  it('apiLogin posts credentials and returns the parsed response', async () => {
    const fetchMock = installFetchMock(() => jsonResponse({ token: 'tok', username: 'dave' }));
    const r = await storage.apiLogin('dave', 'pw');
    assert.deepEqual(r, { token: 'tok', username: 'dave' });
    assert.equal(fetchMock.calls[0].url, '/api/auth/login');
    assert.deepEqual(JSON.parse(fetchMock.calls[0].opts.body), { username: 'dave', password: 'pw' });
  });

  it('apiListDatasets/apiListMobileFiles return [] on a non-ok response instead of throwing', async () => {
    installFetchMock(() => ({ ok: false, json: async () => ({ error: 'nope' }) }));
    assert.deepEqual(await storage.apiListDatasets('tok'), []);
    assert.deepEqual(await storage.apiListMobileFiles('tok'), []);
  });

  it('apiReadDataset throws on a non-ok response instead of returning an error shape', async () => {
    installFetchMock(() => ({ ok: false, status: 404, json: async () => ({}) }));
    await assert.rejects(() => storage.apiReadDataset('tok', 'me', 'race'), /HTTP 404/);
  });

  it('apiDeleteDataset sends a DELETE with an auth header', async () => {
    const fetchMock = installFetchMock(() => jsonResponse({ ok: true }));
    await storage.apiDeleteDataset('tok', 'me', 'race-private');
    assert.equal(fetchMock.calls[0].opts.method, 'DELETE');
    assert.equal(fetchMock.calls[0].opts.headers['Authorization'], 'Bearer tok');
  });
});

describe('storage.js:saveAsDataset', () => {
  it('creates the dataset, then force-pushes the current cache into it', async () => {
    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    const calls = [];
    installFetchMock((url, opts) => {
      calls.push(url);
      if (url === '/api/datasets') return jsonResponse({ fullName: 'race-private' });
      return jsonResponse({ ok: true });
    });
    const r = await storage.saveAsDataset('tok', 'me', 'race', 'private');
    assert.equal(r.fullName, 'race-private');
    assert.equal(calls[1], '/api/data/me/race-private?force=true');
  });

  it('stops and returns the error if dataset creation itself fails', async () => {
    installFetchMock(() => jsonResponse({ error: 'name taken' }));
    const r = await storage.saveAsDataset('tok', 'me', 'race', 'private');
    assert.equal(r.error, 'name taken');
  });

  it('reports a distinct error when creation succeeds but the push fails', async () => {
    installFetchMock((url) => url === '/api/datasets'
      ? jsonResponse({ fullName: 'race-private' })
      : jsonResponse({}, { ok: false }));
    const r = await storage.saveAsDataset('tok', 'me', 'race', 'private');
    assert.match(r.error, /push failed/);
  });
});

describe('storage.js:debounced sync to server (via writeTable)', () => {
  it('syncs to the server ~2s after a write, when reachable', async (t) => {
    storage.setSession('tok', 'me/race');
    const fetchMock = installFetchMock(() => jsonResponse({ version: 3 }));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    assert.equal(storage.isDirty(), true);
    t.mock.timers.tick(2000);
    await flushMicrotasks(); // let the full syncToServer -> fetchTimed -> res.json() chain settle

    assert.equal(fetchMock.calls.length, 1);
    assert.equal(fetchMock.calls[0].opts.method, 'PUT');
    assert.equal(storage.isDirty(), false);
    assert.equal(storage.getVersion(), 3);
  });

  it('a second write within the debounce window resets the timer rather than firing twice', async (t) => {
    storage.setSession('tok', 'me/race');
    const fetchMock = installFetchMock(() => jsonResponse({ version: 1 }));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(1000);
    await storage.writeTable('entries', [{ bibNumber: '1' }, { bibNumber: '2' }]); // resets the debounce
    t.mock.timers.tick(1000); // total 2000ms since first write, but only 1000ms since second
    await flushMicrotasks();
    assert.equal(fetchMock.calls.length, 0);

    t.mock.timers.tick(1000); // now 2000ms since the second write
    await flushMicrotasks();
    assert.equal(fetchMock.calls.length, 1);
  });
});

// Field report: a single-user race over a dodgy connection, where a PUT's response was lost
// (connection drop, or our own fetchTimed() timeout) even though the server had already applied
// it — see reconcileAmbiguousPush's own doc in js/storage.js. On the next write's debounced
// retry, a reconciling GET must tell "my own write just landed without its ack" apart from "a
// genuine conflicting write from elsewhere", never confusing the two.
describe('storage.js:reconciling a PUT whose response was lost', () => {
  // _conflicted is module-level state in js/storage.js with no reset hook of its own (normally
  // cleared only by a successful restoreDirectory() GET elsewhere) — one of this describe's own
  // tests deliberately leaves it true to verify the conflict path, so every test here needs its
  // own clean slate rather than inheriting whatever the previous one left behind.
  beforeEach(() => { storage.discardConflict(); });

  it('adopts the server version and clears dirty once a reconciling GET shows our own content already landed', async (t) => {
    storage.setSession('tok', 'me/race');
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [], _version: 5 }));
    installFetchMock((url, opts) => {
      if (opts.method === 'PUT') throw new Error('connection dropped before the response arrived');
      // The reconciling GET: the server already applied our PUT (now version 6), with exactly
      // the content we tried to send.
      return jsonResponse({ entries: [{ bibNumber: '1' }], _version: 6 });
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(2000);
    await flushMicrotasks();

    assert.equal(storage.getVersion(), 6);
    assert.equal(storage.isDirty(), false);
    assert.equal(storage.isConflicted(), false);
  });

  it('adopts the server version but leaves the dirty flag set when the cache has moved on since', async (t) => {
    storage.setSession('tok', 'me/race');
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [], _version: 5 }));
    installFetchMock((url, opts) => {
      if (opts.method === 'PUT') throw new Error('connection dropped before the response arrived');
      return jsonResponse({ entries: [{ bibNumber: '1' }], _version: 6 });
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(2000);
    // A further edit lands in the cache before the reconciling GET's own response is read — the
    // cache is now ahead of what was actually sent, so it must stay dirty even once the sent
    // write is confirmed, rather than being wrongly marked fully synced. Written directly to
    // localStorage (bypassing writeTable's own scheduleSyncToServer) so this doesn't leave a
    // second, never-ticked debounce timer dangling in this test's fake-timer environment.
    const movedOn = JSON.parse(localStorage.getItem('racemaster-data'));
    movedOn.entries = [{ bibNumber: '1' }, { bibNumber: '2' }];
    localStorage.setItem('racemaster-data', JSON.stringify(movedOn));
    await flushMicrotasks();
    await flushMicrotasks(); // let the whole (now single-flight) sync settle so it can't leak into the next test

    assert.equal(storage.getVersion(), 6);
    assert.equal(storage.isDirty(), true);
    assert.equal(storage.isConflicted(), false);
  });

  it('flags a genuine conflict (never silently overwritten) when the server content does not match what was sent', async (t) => {
    storage.setSession('tok', 'me/race');
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [], _version: 5 }));
    let conflictFired = false;
    window.addEventListener('racemaster-conflict', () => { conflictFired = true; });
    installFetchMock((url, opts) => {
      if (opts.method === 'PUT') throw new Error('connection dropped before the response arrived');
      // A genuinely different write beat us to it — different content, not just ours landing late.
      return jsonResponse({ entries: [{ bibNumber: '999' }], _version: 6 });
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(2000);
    await flushMicrotasks();
    await flushMicrotasks();

    assert.equal(storage.getVersion(), 5); // not adopted — this version's content isn't ours
    assert.equal(storage.isDirty(), true);
    assert.equal(storage.isConflicted(), true);
    assert.equal(conflictFired, true);
  });

  it('leaves dirty state untouched when the reconciling GET shows the write genuinely never landed', async (t) => {
    storage.setSession('tok', 'me/race');
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [], _version: 5 }));
    installFetchMock((url, opts) => {
      if (opts.method === 'PUT') throw new Error('connection dropped before the response arrived');
      // Server version is unchanged — our PUT really didn't reach it.
      return jsonResponse({ entries: [], _version: 5 });
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(2000);
    await flushMicrotasks();

    assert.equal(storage.getVersion(), 5);
    assert.equal(storage.isDirty(), true);
    assert.equal(storage.isConflicted(), false);
  });

  it('leaves dirty state untouched when the reconciling GET itself also fails (genuinely offline)', async (t) => {
    storage.setSession('tok', 'me/race');
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [], _version: 5 }));
    installFetchMock(() => { throw new Error('offline'); });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(2000);
    await flushMicrotasks();

    assert.equal(storage.getVersion(), 5);
    assert.equal(storage.isDirty(), true);
    assert.equal(storage.isConflicted(), false);
  });
});

describe('storage.js:overlapping and late-landing saves (flaky link)', () => {
  beforeEach(() => { storage.discardConflict(); });

  it('never has two PUTs in flight at once, and the follow-up carries the new version', async (t) => {
    storage.setSession('tok', 'me/race');
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [], _version: 5 }));
    let releaseFirst;
    let serverVersion = 5;
    const puts = [];
    installFetchMock((url, opts) => {
      if (opts.method !== 'PUT') return jsonResponse({ _version: serverVersion });
      const incoming = JSON.parse(opts.body);
      puts.push(incoming._version);
      const respond = () => {
        if (incoming._version !== serverVersion) return { ok: false, status: 409, json: async () => ({}) };
        serverVersion++;
        return jsonResponse({ version: serverVersion });
      };
      if (puts.length === 1) return new Promise(resolve => { releaseFirst = () => resolve(respond()); });
      return respond();
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(2000);
    await flushMicrotasks();
    await storage.writeTable('entries', [{ bibNumber: '1' }, { bibNumber: '2' }]); // typed while PUT #1 is slow
    t.mock.timers.tick(2000);
    await flushMicrotasks();
    assert.deepEqual(puts, [5]); // second sync waited rather than racing the first

    releaseFirst();
    await flushMicrotasks();
    await flushMicrotasks();

    assert.deepEqual(puts, [5, 6]); // follow-up goes out against the version PUT #1 produced
    assert.equal(storage.isConflicted(), false);
    assert.equal(storage.isDirty(), false);
    assert.equal(storage.getVersion(), 7);
  });

  it('does not mark the cache clean when edits were made while the PUT was in flight — a follow-up pass sends them', async (t) => {
    storage.setSession('tok', 'me/race');
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [], _version: 5 }));
    let release;
    let putCount = 0;
    installFetchMock((url, opts) => {
      if (opts.method !== 'PUT') return jsonResponse({ _version: 6 });
      // Only the first PUT is held open — the follow-up pass it triggers must be able to finish.
      return ++putCount === 1
        ? new Promise(resolve => { release = () => resolve(jsonResponse({ version: 6 })); })
        : jsonResponse({ version: 7 });
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(2000);
    await flushMicrotasks();
    const movedOn = JSON.parse(localStorage.getItem('racemaster-data'));
    movedOn.entries = [{ bibNumber: '1' }, { bibNumber: '2' }];
    localStorage.setItem('racemaster-data', JSON.stringify(movedOn)); // bypasses writeTable's own re-schedule
    release();
    await flushMicrotasks();

    assert.equal(putCount, 2); // dirty after PUT #1, so a follow-up pass carried bib 2
    assert.equal(storage.getVersion(), 7);
    assert.equal(storage.isDirty(), false);
  });

  it('treats a 409 as our own late-landing write, not a conflict, when the server holds content we sent earlier', async (t) => {
    storage.setSession('tok', 'me/race');
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [], _version: 5 }));
    let n = 0;
    let conflictFired = false;
    window.addEventListener('racemaster-conflict', () => { conflictFired = true; });
    installFetchMock((url, opts) => {
      if (opts.method === 'PUT') {
        n++;
        if (n === 1) throw new Error('timed out'); // PUT #1: response lost...
        const v = JSON.parse(opts.body)._version;
        if (v === 5) return { ok: false, status: 409, json: async () => ({}) }; // ...but it landed late: stale version now rejected
        return jsonResponse({ version: v + 1 });
      }
      // GETs: first (right after the lost response) it hasn't landed yet; afterwards it has.
      return jsonResponse(n === 1 ? { entries: [], _version: 5 } : { entries: [{ bibNumber: '1' }], _version: 6 });
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(2000);
    await flushMicrotasks();
    // user keeps typing; PUT #2 still carries the stale _version 5
    await storage.writeTable('entries', [{ bibNumber: '1' }, { bibNumber: '2' }]);
    t.mock.timers.tick(2000);
    await flushMicrotasks();
    await flushMicrotasks();
    await flushMicrotasks();

    assert.equal(storage.isConflicted(), false);
    assert.equal(conflictFired, false);
    assert.equal(storage.getVersion(), 7);
    assert.equal(storage.isDirty(), false);
  });

  it('fires the conflict notification only once however many PUTs are rejected', async (t) => {
    storage.setSession('tok', 'me/race');
    localStorage.setItem('racemaster-data', JSON.stringify({ entries: [], _version: 5 }));
    let fired = 0;
    window.addEventListener('racemaster-conflict', () => { fired++; });
    installFetchMock((url, opts) => opts.method === 'PUT'
      ? { ok: false, status: 409, json: async () => ({}) }
      : jsonResponse({ entries: [{ bibNumber: '999' }], _version: 9 }));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.writeTable('entries', [{ bibNumber: '1' }]);
    t.mock.timers.tick(2000);
    await flushMicrotasks();
    await flushMicrotasks();
    await storage.restoreDirectory(); // another sync attempt while already conflicted
    await flushMicrotasks();

    assert.equal(storage.isConflicted(), true);
    assert.equal(fired, 1);
  });
});

// Keeping uploads small (js/sync-delta.js): the first save of a big dataset sends all of it, gzipped;
// later saves send only the tables that changed. These tests share one module instance, so the two
// that teach the engine a server limit (no PATCH, no gzip) are last.
describe('storage.js:small uploads (changed tables only, gzipped)', () => {
  beforeEach(() => { storage.discardConflict(); }); // an earlier test may have left the module conflicted
  const rows = (n, tag = 'p') => Array.from({ length: n }, (_, i) => ({ id: i, name: `${tag} person ${i}`, club: 'Some Fell Running Club' }));
  const seed = (version = 4) => localStorage.setItem('racemaster-data', JSON.stringify({ _version: version, people: rows(1200), entries: [{ bibNumber: '1' }] }));
  const body = opts => (opts.headers['Content-Encoding'] === 'gzip'
    ? JSON.parse(zlib.gunzipSync(Buffer.from(opts.body)).toString('utf8'))
    : JSON.parse(opts.body));
  // Compression is real async work, so wait for the event loop rather than a fixed number of microtasks.
  const until = async (cond) => { for (let i = 0; i < 500 && !cond(); i++) await new Promise(r => setImmediate(r)); };
  async function save(t, fetchMock, table, rowsNow, expectCalls) {
    await storage.writeTable(table, rowsNow);
    t.mock.timers.tick(2000);
    await until(() => fetchMock.calls.length >= expectCalls);
    await flushMicrotasks();
  }

  it('the first save sends everything, gzipped; the next sends just the changed table', async (t) => {
    storage.setSession('tok', 'me/race-private');
    seed(4);
    let version = 4;
    const fetchMock = installFetchMock(() => jsonResponse({ version: ++version }));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }], 1);
    assert.equal(fetchMock.calls[0].opts.method, 'PUT');
    assert.equal(fetchMock.calls[0].opts.headers['Content-Encoding'], 'gzip');
    assert.equal(body(fetchMock.calls[0].opts).people.length, 1200);
    assert.equal(storage.getVersion(), 5);
    assert.equal(storage.isDirty(), false);

    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }, { bibNumber: '3' }], 2);
    const second = fetchMock.calls[1];
    assert.equal(second.opts.method, 'PATCH');
    assert.equal(second.url, '/api/data/me/race-private');
    const sent = body(second.opts);
    assert.equal(sent._version, 5);
    assert.deepEqual(Object.keys(sent.tables), ['entries']);
    assert.equal(sent.tables.entries.length, 3);
    assert.equal(storage.getVersion(), 6);
    assert.equal(storage.isDirty(), false);
  });

  it('each later save is measured against the last one the server confirmed', async (t) => {
    storage.setSession('tok', 'me/race-private');
    seed(10);
    let version = 10;
    const fetchMock = installFetchMock(() => jsonResponse({ version: ++version }));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }], 1); // full: no baseline for this version yet
    await save(t, fetchMock, 'helpers', [{ name: 'Sam' }], 2);                         // helpers is new
    await save(t, fetchMock, 'entries', [{ bibNumber: '9' }], 3);                      // entries changed again; helpers is not resent
    assert.deepEqual(fetchMock.calls.map(c => c.opts.method), ['PUT', 'PATCH', 'PATCH']);
    assert.deepEqual(Object.keys(body(fetchMock.calls[1].opts).tables), ['helpers']);
    assert.deepEqual(Object.keys(body(fetchMock.calls[2].opts).tables), ['entries']);
  });

  it('an edit that is undone before it is sent sends nothing and still clears the dirty flag', async (t) => {
    storage.setSession('tok', 'me/race-private');
    seed(20);
    let version = 20;
    const fetchMock = installFetchMock(() => jsonResponse({ version: ++version }));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }], 1); // full; baseline recorded
    await storage.writeTable('entries', [{ bibNumber: '1' }, { bibNumber: '2' }]);     // same content again
    t.mock.timers.tick(2000);
    await until(() => !storage.isDirty());
    assert.equal(fetchMock.calls.length, 1);
    assert.equal(storage.isDirty(), false);
  });

  it('a forced overwrite always sends the whole dataset', async (t) => {
    storage.setSession('tok', 'me/race-private');
    seed(30);
    let version = 30;
    const fetchMock = installFetchMock(() => jsonResponse({ version: ++version }));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }], 1);
    await storage.writeTable('entries', [{ bibNumber: '5' }]);
    const done = storage.overwriteServer();
    await until(() => fetchMock.calls.length >= 2);
    await done;
    assert.equal(fetchMock.calls[1].opts.method, 'PUT');
    assert.match(fetchMock.calls[1].url, /\?force=true$/);
    assert.equal(body(fetchMock.calls[1].opts).people.length, 1200);
  });

  it('a pull from the server becomes the baseline, so the first save after loading is already small', async (t) => {
    storage.setSession('tok', 'me/race-private');
    const server = { _version: 40, people: rows(1200), entries: [{ bibNumber: '1' }] };
    const fetchMock = installFetchMock((url, opts) => (opts.method ? jsonResponse({ version: 41 }) : jsonResponse(server)));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await storage.restoreDirectory();
    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }], 2);
    assert.equal(fetchMock.calls[1].opts.method, 'PATCH');
    assert.deepEqual(Object.keys(body(fetchMock.calls[1].opts).tables), ['entries']);
  });

  it('a patch the server cannot apply (no saved version, needFull) is resent as the whole dataset', async (t) => {
    storage.setSession('tok', 'me/race-private');
    seed(50);
    let version = 50;
    const fetchMock = installFetchMock((url, opts) => {
      if (opts.method === 'PATCH') return { ok: false, status: 409, json: async () => ({ needFull: true }) };
      return jsonResponse({ version: ++version });
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }], 1);
    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }], 3);
    assert.deepEqual(fetchMock.calls.map(c => c.opts.method), ['PUT', 'PATCH', 'PUT']);
    assert.equal(body(fetchMock.calls[2].opts).people.length, 1200);
    assert.equal(storage.isConflicted(), false);
    assert.equal(storage.isDirty(), false);
  });

  it('a patch that hits a real version conflict is a conflict, as a PUT would be', async (t) => {
    storage.setSession('tok', 'me/race-private');
    seed(60);
    let version = 60;
    const fetchMock = installFetchMock((url, opts) => {
      if (opts.method === 'PATCH') return { ok: false, status: 409, json: async () => ({}) };
      if (opts.method === 'PUT') return jsonResponse({ version: ++version });
      return jsonResponse({ _version: 99, people: rows(3), entries: [{ bibNumber: 'elsewhere' }] }); // someone else's save
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }], 1);
    await save(t, fetchMock, 'entries', [{ bibNumber: '7' }], 3);
    assert.equal(fetchMock.calls[1].opts.method, 'PATCH');
    assert.equal(storage.isConflicted(), true);
    assert.equal(storage.isDirty(), true); // never silently discarded
  });

  it('a server with no PATCH (404) is sent the whole dataset from then on', async (t) => {
    storage.setSession('tok', 'me/race-private');
    seed(70);
    let version = 70;
    const fetchMock = installFetchMock((url, opts) => (opts.method === 'PATCH'
      ? { ok: false, status: 404, json: async () => ({}) }
      : jsonResponse({ version: ++version })));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }], 1);
    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }], 3);
    assert.deepEqual(fetchMock.calls.map(c => c.opts.method), ['PUT', 'PATCH', 'PUT']);
    await save(t, fetchMock, 'entries', [{ bibNumber: '4' }], 4);
    assert.equal(fetchMock.calls[3].opts.method, 'PUT'); // no further PATCH attempts
    assert.equal(storage.isDirty(), false);
  });

  it('a server that cannot read a gzipped body (400) is sent a plain one from then on', async (t) => {
    storage.setSession('tok', 'me/race-private');
    seed(80);
    let version = 80;
    const fetchMock = installFetchMock((url, opts) => (opts.headers['Content-Encoding'] === 'gzip'
      ? { ok: false, status: 400, json: async () => ({ error: 'Invalid JSON' }) }
      : jsonResponse({ version: ++version })));
    t.mock.timers.enable({ apis: ['setTimeout'] });

    await save(t, fetchMock, 'entries', [{ bibNumber: '1' }, { bibNumber: '2' }], 2);
    assert.equal(fetchMock.calls[0].opts.headers['Content-Encoding'], 'gzip');
    assert.equal(fetchMock.calls[1].opts.headers['Content-Encoding'], undefined);
    assert.equal(JSON.parse(fetchMock.calls[1].opts.body).people.length, 1200);
    assert.equal(storage.isDirty(), false);
  });
});

describe('storage.js:mobile-data pushes are gzipped when big', () => {
  const lines = n => Array.from({ length: n }, (_, i) => ({ action: 'Split', bibNumber: i, lineNumber: i, note: 'a repeated note', timestamp: '2026/12/21 10:00:00' }));

  it('apiPushMobileSync sends a big history gzipped and a small one as plain JSON', async () => {
    const fetchMock = installFetchMock(() => jsonResponse({ added: 1 }));
    await storage.apiPushMobileSync('tok', 'race-26-12-21', 'dev', lines(400));
    const big = fetchMock.calls[0].opts;
    assert.equal(big.headers['Content-Encoding'], 'gzip');
    const decoded = JSON.parse(zlib.gunzipSync(Buffer.from(big.body)).toString('utf8'));
    assert.equal(decoded.devices.dev.length, 400);
    await storage.apiPushMobileSync('tok', 'race-26-12-21', 'dev', lines(2));
    const small = fetchMock.calls[1].opts;
    assert.equal(small.headers['Content-Encoding'], undefined);
    assert.equal(JSON.parse(small.body).devices.dev.length, 2);
  });
});
