'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'zlib';

import { state } from '../js/state.js';
import { installLocalStorageMock, installFetchMock, installWindowMock, flushMicrotasks } from './helpers/mock-browser.js';
import { startProgressSync, pushProgressNow } from '../js/progress-sync.js';
import { resetProgressStoreForTests } from '../js/progress-store.js';
import { newProgressState, applyPages, pageSince, parseVector, foldView, vectorOf, emitProgress } from '../js/progress-log.js';

const LABEL = 'testfellrace-seniors-26-06-15';

beforeEach(() => {
  installLocalStorageMock();
  installWindowMock();
  // The browser's progress logs are held in memory as well as localStorage (see progress-store.js),
  // so installLocalStorageMock() alone doesn't reset them between tests.
  resetProgressStoreForTests();
  localStorage.setItem('racemaster-token', 'tok');
  localStorage.setItem('racemaster-dataset', 'me/race');
  state.event            = { name: 'Test Fell Race', date: '15/06/2026' };
  state.entries          = [{ bibNumber: '1', name: 'Dave', course: 'Seniors', category: 'MSEN' }];
  state.mobileProgress   = [{ action: 'Start', number: '1', time: '00:00:00' }, { action: 'Finish', number: '1', time: '00:45:00' }];
  state.mobileCheckpoints = [{ bibNumber: '1', cpTimes: { 1: '00:10:00' } }];
});

const res = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

// A stand-in for the server's progress routes, built from the same shared module the real server
// uses (so hole rejection, vectors and paging behave identically). `failDataPostsFrom` makes the
// Nth data-carrying POST onward throw (a dropped link); `offline` makes everything throw.
function fakeServer({ failDataPostsFrom = Infinity, offline = false } = {}) {
  const races = new Map();           // raceLabel -> shared-module state
  const dataPosts = [];              // every data-carrying POST: { label, owner, records, applied }
  const server = {
    races, dataPosts, offline, failDataPostsFrom,
    view: (label) => foldView(races.get(label) || newProgressState()),
    handler(url, opts = {}) {
      if (server.offline) throw new Error('offline');
      const post = /^\/api\/mobile\/([^/]+)\/([^/]+)\/progress$/.exec(url);
      if (post && opts.method === 'POST') {
        const [, owner, label] = post;
        // A big chunk is gzipped on its way up (js/sync-delta.js encodeBody), so decode it as the server would.
        const { pages } = JSON.parse(opts.headers['Content-Encoding'] === 'gzip' ? zlib.gunzipSync(Buffer.from(opts.body)).toString('utf8') : opts.body);
        const st = races.get(label) || newProgressState();
        if (pages.length) {
          if (dataPosts.length + 1 >= server.failDataPostsFrom) { dataPosts.push({ label, owner, records: 0, applied: 0, dropped: true }); throw new Error('link dropped'); }
        }
        const r = applyPages(st, pages);
        if (st.logs.size) races.set(label, st);
        if (pages.length) dataPosts.push({ label, owner, records: pages.reduce((n, p) => n + p.records.length, 0), applied: r.applied, pages });
        return res({ ok: true, applied: r.applied, rejected: r.rejected, vector: vectorOf(st) });
      }
      const get = /^\/api\/mobile\/([^/]+)\/progress(?:\?since=(.*))?$/.exec(url);
      if (get) {
        const st = races.get(get[1]);
        if (!st) return res({ error: 'none' }, 404);
        return res(pageSince(st, parseVector(decodeURIComponent(get[2] || '')), 150));
      }
      return res({ error: 'unexpected ' + url }, 500);
    },
  };
  return server;
}

const installServer = (opts) => { const s = fakeServer(opts); installFetchMock(s.handler); return s; };
const sync = async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  startProgressSync();
  t.mock.timers.tick(2000);
  await flushMicrotasks();
};

describe('progress-sync.js:startProgressSync', () => {
  it('pushes the race\'s progress log (derived race label + buildProgressRows() rows) after the debounce', async (t) => {
    const server = installServer();
    await sync(t);

    assert.deepEqual([...server.races.keys()], [LABEL]);
    assert.equal(server.dataPosts[0].owner, 'me');
    const view = server.view(LABEL);
    assert.equal(view.raceName, 'Test Fell Race');
    // getTimingMethod()'s own default when Event Settings hasn't set one at all.
    assert.equal(view.timingMethod, 'Stopwatch');
    assert.equal(view.course, 'Seniors');          // stated once in the header, not on every runner
    assert.deepEqual(view.entries, [{
      bibNumber: 1, name: 'Dave', category: 'MSEN',
      startTime: '00:00:00', finishTime: '00:45:00', cpTimes: { 1: '00:10:00' },
      beaconNumber: 0, beaconClosedAt: '', beaconBatteryPercent: null, beaconCountedAt: '',
    }]);
  });

  it('sends this course\'s own configured timing method, not just the default', async (t) => {
    state.event.timingMethod = 'Beacons';
    const server = installServer();
    await sync(t);
    assert.equal(server.view(LABEL).timingMethod, 'Beacons');
  });

  it('uses the dataset\'s own owner, not the logged-in username, when they differ (e.g. an admin working on someone else\'s dataset)', async (t) => {
    localStorage.setItem('racemaster-username', 'admin-user');
    localStorage.setItem('racemaster-dataset', 'someone-else/race');
    const server = installServer();
    await sync(t);
    assert.equal(server.dataPosts[0].owner, 'someone-else');
  });

  it('pushes each course separately, to that course\'s own race label, when both have entries', async (t) => {
    // Juniors only counts as "in use" (coursesInUse(), categories.js) once Event Settings
    // actually configures a junior age limit — without this, both bibs below would correctly
    // sweep into the one Seniors course instead (see the "all in one course" test further down).
    state.event.juniorLimit = 'U18';
    state.entries = [
      { bibNumber: '1', name: 'Dave', course: 'Seniors', category: 'MSEN' },
      { bibNumber: '2', name: 'Amy',  course: 'Juniors', category: 'U16' },
    ];
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    const server = installServer();
    await sync(t);

    assert.deepEqual([...server.races.keys()].sort(), ['testfellrace-juniors-26-06-15', LABEL]);
    assert.deepEqual(server.view(LABEL).entries.map(e => e.bibNumber), [1]);
    assert.deepEqual(server.view('testfellrace-juniors-26-06-15').entries.map(e => e.bibNumber), [2]);
    assert.equal(server.view(LABEL).course, 'Seniors');
    assert.equal(server.view('testfellrace-juniors-26-06-15').course, 'Juniors');
    assert.equal('course' in server.view(LABEL).entries[0], false);
  });

  it('timing method is per course: each course\'s log carries that course\'s own method, and a later change goes out as one record', async (t) => {
    state.event.juniorLimit = 'U18';
    state.event.timingMethod = 'Beacons';          // Seniors
    state.event.juniorTimingMethod = 'Dibbers';    // Juniors
    state.entries = [
      { bibNumber: '1', name: 'Dave', course: 'Seniors', category: 'MSEN' },
      { bibNumber: '2', name: 'Amy',  course: 'Juniors', category: 'U16' },
    ];
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    const server = installServer();
    await sync(t);

    assert.equal(server.view(LABEL).timingMethod, 'Beacons');
    assert.equal(server.view('testfellrace-juniors-26-06-15').timingMethod, 'Dibbers');

    state.event.juniorTimingMethod = 'Stopwatch'; // only the Juniors method changes
    window.dispatchEvent(new CustomEvent('racemaster-dirty-change'));
    t.mock.timers.tick(2000);
    await flushMicrotasks();

    assert.equal(server.view('testfellrace-juniors-26-06-15').timingMethod, 'Stopwatch');
    assert.equal(server.view(LABEL).timingMethod, 'Beacons');
    const last = server.dataPosts.at(-1);
    assert.equal(last.label, 'testfellrace-juniors-26-06-15');
    assert.deepEqual(last.pages[0].records.map(r => r.set), [{ timingMethod: 'Stopwatch' }]);
  });

  it('with no junior limit the one Seniors log uses the Seniors method, whatever the junior setting says', async (t) => {
    state.event.timingMethod = 'Beacons';
    state.event.juniorTimingMethod = 'Dibbers';
    const server = installServer();
    await sync(t);
    assert.equal(server.view(LABEL).timingMethod, 'Beacons');
  });

  it('only the change is sent next time: a new checkpoint time is one record, not the runner again', async (t) => {
    const server = installServer();
    await sync(t);
    const firstRecords = server.dataPosts.reduce((n, p) => n + p.records, 0);
    assert.ok(firstRecords >= 2);

    state.mobileCheckpoints = [{ bibNumber: '1', cpTimes: { 1: '00:10:00', 2: '00:20:00' } }];
    window.dispatchEvent(new CustomEvent('racemaster-dirty-change'));
    t.mock.timers.tick(2000);
    await flushMicrotasks();

    const last = server.dataPosts.at(-1);
    assert.equal(last.records, 1);
    assert.deepEqual(last.pages[0].records[0].set, { cp2: '00:20:00' });
    assert.deepEqual(server.view(LABEL).entries[0].cpTimes, { 1: '00:10:00', 2: '00:20:00' });
  });

  it('does nothing once no event name/date is set (no derivable race label)', async (t) => {
    state.event = { name: '', date: '' };
    const fetchMock = installFetchMock(() => res({ ok: true }));
    await sync(t);
    assert.equal(fetchMock.calls.length, 0);
  });

  // buildProgressRows() pre-populates a row per entry (see mobile-files-progress.js), so this only
  // stays a no-op when there are truly no entries and no mobile-recorded activity either. Not
  // forced through: an idle dataset must never spawn a progress log just by this background push
  // running — Event Settings' Clear Previous Event (pushProgressNow({force})) is the one
  // deliberate action that creates one from nothing.
  it('does nothing when there are no entries and no progress rows at all', async (t) => {
    state.entries = [];
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    const fetchMock = installFetchMock(() => res({ ok: true }));
    await sync(t);
    assert.equal(fetchMock.calls.length, 0);
    assert.equal(localStorage.getItem(`racemaster-progress-log:me:${LABEL}`), null);
  });

  // With no junior age limit configured there is only ever one course (coursesInUse()), so even a
  // bib whose own stored `course` says 'Juniors' (stale from before the limit was removed) lands
  // in the one Seniors log — never silently dropped, never a separate pointless Juniors one.
  it('sweeps every entry into the one Seniors log when no junior age limit is configured, regardless of their own course field', async (t) => {
    state.entries = [
      { bibNumber: '1', name: 'Dave', course: 'Seniors', category: 'MSEN' },
      { bibNumber: '2', name: 'Amy',  course: 'Juniors', category: 'U16' },
    ];
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    const server = installServer();
    await sync(t);
    assert.deepEqual([...server.races.keys()], [LABEL]);
    assert.deepEqual(server.view(LABEL).entries.map(e => e.bibNumber), [1, 2]);
  });

  it('pushes as soon as an entry exists, even with no mobile-recorded activity at all', async (t) => {
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    const server = installServer();
    await sync(t);
    assert.deepEqual(server.view(LABEL).entries, [{
      bibNumber: 1, name: 'Dave', category: 'MSEN', startTime: '', finishTime: '',
      cpTimes: {}, beaconNumber: 0, beaconClosedAt: '', beaconBatteryPercent: null, beaconCountedAt: '',
    }]);
  });

  it('does nothing when signed out', async (t) => {
    localStorage.removeItem('racemaster-token');
    const fetchMock = installFetchMock(() => res({ ok: true }));
    await sync(t);
    assert.equal(fetchMock.calls.length, 0);
  });

  it('reports a deleted entry as a remove, and still pushes even though there are no rows now', async (t) => {
    const server = installServer();
    await sync(t);
    assert.equal(server.view(LABEL).entries.length, 1);

    state.entries = []; // bib 1 deleted from Entries entirely
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    window.dispatchEvent(new CustomEvent('racemaster-dirty-change'));
    t.mock.timers.tick(2000);
    await flushMicrotasks();

    assert.equal(server.dataPosts.at(-1).pages[0].records[0].remove, true);
    assert.deepEqual(server.view(LABEL).entries, []);
  });
});

describe('progress-sync.js: chunking, resume and off-line', () => {
  const manyEntries = (n) => Array.from({ length: n }, (_, i) => ({ bibNumber: String(100 + i), name: `Runner ${i}`, course: 'Seniors', category: 'MSEN' }));

  it('a big race goes up in small chunks, none over 100 records, and arrives complete', async () => {
    state.entries = manyEntries(250);
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    const server = installServer();
    await pushProgressNow();

    assert.ok(server.dataPosts.length >= 3);
    for (const p of server.dataPosts) assert.ok(p.records <= 100, `chunk of ${p.records}`);
    assert.equal(server.view(LABEL).entries.length, 250);
  });

  it('a dropped request costs one chunk: the next run resumes from what the server holds, sending nothing twice', async () => {
    state.entries = manyEntries(250);
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    const server = installServer({ failDataPostsFrom: 3 });     // chunks 1 and 2 land, chunk 3 is dropped
    await pushProgressNow();
    const landed = server.view(LABEL).entries.length;
    assert.ok(landed > 0 && landed < 250, `landed ${landed}`);

    server.failDataPostsFrom = Infinity;
    await pushProgressNow();                                    // a later run (e.g. the next change)
    assert.equal(server.view(LABEL).entries.length, 250);
    const applied = server.dataPosts.filter(p => !p.dropped).reduce((n, p) => n + p.applied, 0);
    assert.equal(applied, 251);                                 // 250 runners + the race header, each exactly once
  });

  it('works with the server off-line, keeps the log across a reload, and catches up later with the same author', async () => {
    const server = installServer({ offline: true });
    await assert.doesNotReject(pushProgressNow());
    const stored = JSON.parse(localStorage.getItem(`racemaster-progress-log:me:${LABEL}`));
    assert.match(stored.author, /^[0-9a-f]{8}$/);
    assert.ok(stored.logs[stored.author].length >= 2);

    resetProgressStoreForTests();                               // a page reload: memory gone, storage kept
    server.offline = false;
    await pushProgressNow();
    assert.deepEqual([...server.races.get(LABEL).logs.keys()], [stored.author]);   // same author, numbering continued
    assert.equal(server.view(LABEL).entries.length, 1);
    // and a reload did not re-state anything: exactly the records written off-line, once
    const sent = server.dataPosts.reduce((n, p) => n + p.applied, 0);
    assert.equal(sent, stored.logs[stored.author].length);
  });

  it('a browser with no stored log first pulls the server\'s, so a runner deleted since is removed, not left behind', async () => {
    const server = installServer();
    // An earlier author (this browser before a wipe) registered bibs 1 and 9.
    const old = newProgressState();
    emitProgress(old, 'aaaa0001', {
      header: { raceName: 'Test Fell Race', raceDate: '15/06/2026', course: 'Seniors', timingMethod: 'Stopwatch' },
      rows: [
        { bibNumber: 1, name: 'Dave', category: 'MSEN', course: 'Seniors', startTime: '00:00:00', finishTime: '00:45:00', cpTimes: { 1: '00:10:00' }, beaconNumber: 0 },
        { bibNumber: 9, name: 'Gone', category: 'MSEN', course: 'Seniors', startTime: '', finishTime: '', cpTimes: {}, beaconNumber: 0 },
      ],
      now: 1000,
    });
    server.races.set(LABEL, old);

    await pushProgressNow();                                    // dataset has bib 1 only

    assert.deepEqual(server.view(LABEL).entries.map(e => e.bibNumber), [1]);
    // bib 1 matched what the server already held, so only the removal (and nothing else) was new
    const fresh = server.dataPosts.reduce((n, p) => n + p.applied, 0);
    assert.equal(fresh, 1);
  });
});

// pushProgressNow — used by Clear Progress so the persisted progress reflects an explicit clear
// right away, rather than however long the usual debounce takes to fire (or never, if the tab
// closes/navigates away before it does).
describe('progress-sync.js:pushProgressNow', () => {
  it('pushes immediately, with no debounce wait at all', async () => {
    const server = installServer();
    await pushProgressNow();
    assert.equal(server.view(LABEL).entries.length, 1);
  });

  it('cancels an already-scheduled debounced push rather than letting both fire', async (t) => {
    const server = installServer();
    t.mock.timers.enable({ apis: ['setTimeout'] });

    startProgressSync(); // schedules its own initial debounced push
    await pushProgressNow();
    const calls = globalThis.fetch.calls.length;
    assert.ok(server.races.has(LABEL));

    // The debounce startProgressSync() itself scheduled must not also fire later and double-push.
    t.mock.timers.tick(2000);
    await flushMicrotasks();
    assert.equal(globalThis.fetch.calls.length, calls);
  });

  it('reflects the very latest state, not whatever it was when some earlier debounce was scheduled', async () => {
    const server = installServer();
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    await pushProgressNow();
    assert.equal(server.view(LABEL).entries[0].finishTime, '');

    state.mobileProgress = [{ action: 'Finish', number: '1', time: '00:45:00' }];
    await pushProgressNow();
    assert.equal(server.view(LABEL).entries[0].finishTime, '00:45:00');
  });

  it('clearing a time is pushed as a clear, so a value the server held is really gone', async () => {
    const server = installServer();
    await pushProgressNow();
    assert.equal(server.view(LABEL).entries[0].finishTime, '00:45:00');

    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    await pushProgressNow();
    assert.equal(server.view(LABEL).entries[0].finishTime, '');
    assert.deepEqual(server.view(LABEL).entries[0].cpTimes, {});
  });

  it('{force} creates a header-only log from nothing, for the race that was just started', async () => {
    state.entries = [];
    state.mobileProgress = [];
    state.mobileCheckpoints = [];
    const server = installServer();
    await pushProgressNow();
    assert.equal(server.races.size, 0);                         // an idle dataset spawns nothing

    await pushProgressNow({ force: true, only: [LABEL] });
    assert.equal(server.view(LABEL).raceName, 'Test Fell Race');
    assert.deepEqual(server.view(LABEL).entries, []);
  });

  it('does nothing when signed out, same as the debounced path', async () => {
    localStorage.removeItem('racemaster-token');
    const fetchMock = installFetchMock(() => res({ ok: true }));
    await pushProgressNow();
    assert.equal(fetchMock.calls.length, 0);
  });
});
