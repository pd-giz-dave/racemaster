'use strict';

// End-to-end HTTP tests: spawns the real `node server.js` as a child process, pointed at a
// scratch RACEMASTER_ROOT so it never touches this checkout's real data/users.txt/etc., and
// drives it entirely over real HTTP with fetch() — no mocking, no importing server internals.
// This is deliberately the "does the wiring actually work end-to-end" layer; exact per-field
// behavior of each route's logic is already covered by the other test/server/*.test.js files
// against the individual modules directly.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import { newProgressState, emitProgress, pageSince } from '../../js/progress-log.js';
import fs from 'fs';
import http from 'http';
import os from 'os';
import crypto from 'crypto';
import zlib from 'zlib';
import path from 'path';
import { fileURLToPath } from 'url';

const SERVER_JS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server.js');

let child;
let base;
let scratchRoot;

// A fixed port, not PORT=0 — the startup banner logs the *configured* PORT value, not the
// OS-assigned one server.address() would report, so with PORT=0 there'd be no reliable way to
// discover which port it actually bound to short of changing server.js just for this. Only
// this one file uses it, so no collision risk even though node --test runs files concurrently.
const TEST_PORT = 39875;

before(async () => {
  scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'racemaster-integration-'));
  fs.writeFileSync(path.join(scratchRoot, 'index.html'), '<!doctype html><title>scratch</title>', 'utf8');
  fs.writeFileSync(path.join(scratchRoot, 'sw.js'), "'use strict';\nconst CACHE = 'x';\nconst PRECACHE = [\n  '/',\n];\n", 'utf8');
  base = `http://127.0.0.1:${TEST_PORT}`;

  let stderr = '';
  child = spawn(process.execPath, [SERVER_JS], {
    env: { ...process.env, RACEMASTER_ROOT: scratchRoot, PORT: String(TEST_PORT), HOST: '127.0.0.1', RACEMASTER_EVENTS_HEARTBEAT_MS: '150' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  const deadline = Date.now() + 5000;
  for (;;) {
    if (!child || child.exitCode !== null) throw new Error(`server exited early; stderr:\n${stderr}`);
    try {
      const r = await fetch(`${base}/api/ping`);
      if (r.ok) break;
    } catch { /* not up yet */ }
    if (Date.now() > deadline) throw new Error(`server did not respond to /api/ping within 5s; stderr:\n${stderr}`);
    await new Promise(r => setTimeout(r, 50));
  }
});

after(() => {
  child?.kill();
  fs.rmSync(scratchRoot, { recursive: true, force: true });
});

async function createAndLogin(username, password = 'secret123') {
  await fetch(`${base}/api/auth/create`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const { token } = await r.json();
  return token;
}

describe('server integration: liveness', () => {
  it('GET /api/ping responds ok, no auth required', async () => {
    const r = await fetch(`${base}/api/ping`);
    assert.equal(r.status, 200);
    const before = Date.now();
    const body = await r.json();
    assert.equal(body.ok, true);
    assert.equal(body.sink, true);
    // nowMs is the server's clock, the mobile app's time reference: a whole number of ms close to now, and never cached.
    assert.ok(Number.isInteger(body.nowMs));
    assert.ok(Math.abs(body.nowMs - before) < 2000, `nowMs ${body.nowMs} is not near ${before}`);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });
});

describe('server integration: auth', () => {
  it('the first-ever account created becomes admin; a second does not', async () => {
    const r1 = await fetch(`${base}/api/auth/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'first-user', password: 'secret123' }),
    });
    assert.equal((await r1.json()).isAdmin, true);

    const r2 = await fetch(`${base}/api/auth/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'second-user', password: 'secret123' }),
    });
    assert.equal((await r2.json()).isAdmin, false);
  });

  it('rejects login with the wrong password', async () => {
    await createAndLogin('wrongpw-user');
    const r = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'wrongpw-user', password: 'nope' }),
    });
    assert.equal(r.status, 401);
  });

  it('rejects an unauthenticated request to a protected route', async () => {
    const r = await fetch(`${base}/api/datasets`);
    assert.equal(r.status, 401);
  });
});

describe('server integration: datasets', () => {
  it('create -> list -> get -> put with version conflict, end to end', async () => {
    const token = await createAndLogin('dataset-user');
    const auth = { Authorization: `Bearer ${token}` };

    const created = await fetch(`${base}/api/datasets`, {
      method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'my-race', visibility: 'private' }),
    });
    assert.equal(created.status, 200);

    const list = await (await fetch(`${base}/api/datasets`, { headers: auth })).json();
    assert.ok(list.some(d => d.fullName === 'my-race-private'));

    const got = await (await fetch(`${base}/api/data/dataset-user/my-race-private`, { headers: auth })).json();
    assert.deepEqual(got, { _version: 1 });

    const put1 = await fetch(`${base}/api/data/dataset-user/my-race-private`, {
      method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ _version: 1, entries: [{ bibNumber: 1 }] }),
    });
    assert.equal((await put1.json()).version, 2);

    // Stale version -> 409
    const put2 = await fetch(`${base}/api/data/dataset-user/my-race-private`, {
      method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ _version: 1, entries: [] }),
    });
    assert.equal(put2.status, 409);
  });

  it('cannot read another user\'s private dataset', async () => {
    const tokenA = await createAndLogin('owner-user');
    const tokenB = await createAndLogin('other-user');
    await fetch(`${base}/api/datasets`, {
      method: 'POST', headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'secret-race', visibility: 'private' }),
    });
    const r = await fetch(`${base}/api/data/owner-user/secret-race-private`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(r.status, 403);
  });

  it('a non-admin cannot copy a dataset into another user\'s folder', async () => {
    const token = await createAndLogin('copy-plain-user');
    await createAndLogin('copy-plain-target');
    await fetch(`${base}/api/datasets`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'own-race', visibility: 'private' }),
    });
    const r = await fetch(`${base}/api/datasets/copy`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fromOwner: 'copy-plain-user', fromFullName: 'own-race-private',
        toName: 'copied-race', visibility: 'private', toOwner: 'copy-plain-target',
      }),
    });
    assert.equal(r.status, 403);
  });

  it('an admin can copy a dataset into a different, existing user\'s folder', async () => {
    // 'first-user' from the earlier auth test is this run's admin.
    const adminToken = await (await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'first-user', password: 'secret123' }),
    }).then(r => r.json())).token;
    const sourceToken = await createAndLogin('copy-admin-source');
    const targetToken = await createAndLogin('copy-admin-target');
    await fetch(`${base}/api/datasets`, {
      method: 'POST', headers: { Authorization: `Bearer ${sourceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'donor-race', visibility: 'private' }),
    });

    const copy = await fetch(`${base}/api/datasets/copy`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fromOwner: 'copy-admin-source', fromFullName: 'donor-race-private',
        toName: 'donor-race-copy', visibility: 'private', toOwner: 'copy-admin-target',
      }),
    });
    assert.equal(copy.status, 200);
    assert.deepEqual(await copy.json(), {
      ok: true, name: 'donor-race-copy', fullName: 'donor-race-copy-private',
      owner: 'copy-admin-target', visibility: 'private',
    });

    const got = await fetch(`${base}/api/data/copy-admin-target/donor-race-copy-private`, {
      headers: { Authorization: `Bearer ${targetToken}` },
    });
    assert.equal(got.status, 200);
  });

  it('rejects an admin copy to a user that does not exist', async () => {
    const adminToken = await (await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'first-user', password: 'secret123' }),
    }).then(r => r.json())).token;
    const sourceToken = await createAndLogin('copy-admin-source2');
    await fetch(`${base}/api/datasets`, {
      method: 'POST', headers: { Authorization: `Bearer ${sourceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'donor-race2', visibility: 'private' }),
    });

    const r = await fetch(`${base}/api/datasets/copy`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fromOwner: 'copy-admin-source2', fromFullName: 'donor-race2-private',
        toName: 'donor-race2-copy', visibility: 'private', toOwner: 'no-such-user',
      }),
    });
    assert.equal(r.status, 404);
  });
});

describe('server integration: pre-entries are private to the owner and admins (GDPR)', () => {
  const json = { 'Content-Type': 'application/json' };
  const rows = [{ participantNumber: '7', firstName: 'Ann', lastName: 'Fell', dob: '1980-01-02', email: 'ann@example.org' }];

  async function adminAuth() {
    const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: json, body: JSON.stringify({ username: 'first-user', password: 'secret123' }) });
    return { Authorization: `Bearer ${(await r.json()).token}`, ...json };
  }
  async function makeRace(token, name, visibility) {
    const auth = { Authorization: `Bearer ${token}`, ...json };
    await fetch(`${base}/api/datasets`, { method: 'POST', headers: auth, body: JSON.stringify({ name, visibility }) });
    const fullName = `${name}-${visibility}`;
    return { auth, fullName };
  }
  async function save(owner, auth, fullName, body) {
    const cur = await (await fetch(`${base}/api/data/${owner}/${fullName}`, { headers: auth })).json();
    const r = await fetch(`${base}/api/data/${owner}/${fullName}`, { method: 'PUT', headers: auth, body: JSON.stringify({ _version: cur._version, ...body }) });
    assert.equal(r.status, 200);
  }
  const read = async (owner, fullName, auth) => (await fetch(`${base}/api/data/${owner}/${fullName}`, { headers: auth })).json();

  it('the owner and an admin read the pre-entries; another signed-in user of a public race does not', async () => {
    const token = await createAndLogin('pe-owner');
    const { auth, fullName } = await makeRace(token, 'pe-race', 'public');
    await save('pe-owner', auth, fullName, { event: [{ name: 'Race' }], preEntries: rows, entries: [{ bibNumber: 1 }] });
    const other = { Authorization: `Bearer ${await createAndLogin('pe-other')}` };

    assert.deepEqual((await read('pe-owner', fullName, auth)).preEntries, rows);
    assert.deepEqual((await read('pe-owner', fullName, await adminAuth())).preEntries, rows);
    const seen = await read('pe-owner', fullName, other);
    assert.ok(!('preEntries' in seen));
    assert.deepEqual(seen.event, [{ name: 'Race' }]);
    assert.deepEqual(seen.entries, [{ bibNumber: 1 }]);
  });

  it('the owner\'s own save round-trips them unchanged', async () => {
    const token = await createAndLogin('pe-owner2');
    const { auth, fullName } = await makeRace(token, 'pe-race2', 'public');
    await save('pe-owner2', auth, fullName, { preEntries: rows });
    const again = await read('pe-owner2', fullName, auth);
    await save('pe-owner2', auth, fullName, again);
    assert.deepEqual((await read('pe-owner2', fullName, auth)).preEntries, rows);
  });

  it('a copy of someone else\'s public race has no pre-entries, and still has none when the copier reads it back', async () => {
    const token = await createAndLogin('pe-owner3');
    const { auth, fullName } = await makeRace(token, 'pe-race3', 'public');
    await save('pe-owner3', auth, fullName, { event: [{ name: 'Race3' }], preEntries: rows });

    const copierAuth = { Authorization: `Bearer ${await createAndLogin('pe-copier')}`, ...json };
    const c = await fetch(`${base}/api/datasets/copy`, { method: 'POST', headers: copierAuth, body: JSON.stringify({ fromOwner: 'pe-owner3', fromFullName: fullName, toName: 'pe-copy', visibility: 'private' }) });
    assert.equal(c.status, 200);
    const copied = await read('pe-copier', 'pe-copy-private', copierAuth);
    assert.deepEqual(copied.event, [{ name: 'Race3' }]);
    assert.ok(!('preEntries' in copied));
  });

  it('the owner copying their own race, or an admin copying one, keeps its pre-entries', async () => {
    const token = await createAndLogin('pe-owner4');
    const { auth, fullName } = await makeRace(token, 'pe-race4', 'private');
    await save('pe-owner4', auth, fullName, { preEntries: rows });

    const own = await fetch(`${base}/api/datasets/copy`, { method: 'POST', headers: auth, body: JSON.stringify({ fromOwner: 'pe-owner4', fromFullName: fullName, toName: 'pe-own-copy', visibility: 'private' }) });
    assert.equal(own.status, 200);
    assert.deepEqual((await read('pe-owner4', 'pe-own-copy-private', auth)).preEntries, rows);

    const adm = await adminAuth();
    const byAdmin = await fetch(`${base}/api/datasets/copy`, { method: 'POST', headers: adm, body: JSON.stringify({ fromOwner: 'pe-owner4', fromFullName: fullName, toName: 'pe-admin-copy', visibility: 'private' }) });
    assert.equal(byAdmin.status, 200);
    assert.deepEqual((await read('first-user', 'pe-admin-copy-private', adm)).preEntries, rows);
  });

  it('a name already used by a race in either visibility cannot be created, copied or renamed to', async () => {
    const token = await createAndLogin('pe-owner5');
    const { auth } = await makeRace(token, 'twin', 'private');
    const create = await fetch(`${base}/api/datasets`, { method: 'POST', headers: auth, body: JSON.stringify({ name: 'twin', visibility: 'public' }) });
    assert.equal(create.status, 409);
    await makeRace(token, 'other-twin', 'private');
    const copy = await fetch(`${base}/api/datasets/copy`, { method: 'POST', headers: auth, body: JSON.stringify({ fromOwner: 'pe-owner5', fromFullName: 'other-twin-private', toName: 'twin', visibility: 'public' }) });
    assert.equal(copy.status, 409);
    const ren = await fetch(`${base}/api/datasets/pe-owner5/other-twin-private`, { method: 'PATCH', headers: auth, body: JSON.stringify({ name: 'twin', visibility: 'public' }) });
    assert.equal(ren.status, 409);
  });
});

describe('server integration: mobile sync', () => {
  it('push -> status -> list, with delta-merge dedup by lineNumber', async () => {
    const token = await createAndLogin('mobile-user');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'integration-race-26-08-23';

    const push1 = await fetch(`${base}/api/mobile/${raceLabel}`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ devices: { PhoneA: [{ action: 'Finish', bibNumber: 1, lineNumber: 1 }] } }),
    });
    assert.deepEqual(await push1.json(), { ok: true, added: 1, received: 1, version: 1 });

    // Re-push the same record -> not re-added
    const push2 = await fetch(`${base}/api/mobile/${raceLabel}`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ devices: { PhoneA: [{ action: 'Finish', bibNumber: 1, lineNumber: 1 }] } }),
    });
    assert.equal((await push2.json()).added, 0);

    const status = await (await fetch(`${base}/api/mobile/${raceLabel}/status`, { headers: auth })).json();
    assert.deepEqual(status, { phonea: 1 });

    const list = await (await fetch(`${base}/api/mobile`, { headers: auth })).json();
    const race = list.find(r => r.raceLabel === raceLabel);
    assert.equal(race.recordCount, 1);
  });

  it('a NewRace marker wipes a device\'s stale stored file instead of merging with it', async () => {
    // Reproduces the real-world bug this exists to fix: a local race deleted and recreated
    // under the exact same label pushes its own fresh, low-numbered history — without this,
    // its lineNumber 1 would collide with (and be silently dropped in favor of) the old race's
    // already-stored lineNumber 1, permanently masking the new race's real data.
    const token = await createAndLogin('mobile-newrace-user');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'integration-newrace-race';

    // First race: a genuine Reset at lineNumber 1.
    const firstPush = await fetch(`${base}/api/mobile/${raceLabel}`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ devices: { PhoneA: [{ action: 'Reset', lineNumber: 1 }] } }),
    });
    assert.deepEqual(await firstPush.json(), { ok: true, added: 1, received: 1, version: 1 });

    // Second, unrelated race reusing the same label: its own fresh history starts with a
    // NewRace marker, then a genuine Stop, both at lineNumbers the old race already "has".
    const secondPush = await fetch(`${base}/api/mobile/${raceLabel}`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({
        devices: { PhoneA: [{ action: 'NewRace', lineNumber: 1 }, { action: 'Stop', lineNumber: 2 }] },
      }),
    });
    // Both records are genuinely new to the wiped file, not just the one past the old max.
    assert.deepEqual(await secondPush.json(), { ok: true, added: 2, received: 2, version: 1 });

    const status = await (await fetch(`${base}/api/mobile/${raceLabel}/status`, { headers: auth })).json();
    assert.deepEqual(status, { phonea: 2 });

    const list = await (await fetch(`${base}/api/mobile`, { headers: auth })).json();
    const race = list.find(r => r.raceLabel === raceLabel);
    assert.equal(race.recordCount, 2);
    const phoneA = race.devices.find(d => d.name.toLowerCase() === 'phonea');
    // The old Reset must be genuinely gone (wiped), not merged alongside the new content.
    assert.equal(phoneA.lines.some(r => r.action === 'Reset'), false);
    assert.deepEqual(phoneA.lines.map(r => r.action), ['NewRace', 'Stop']);
  });

  it('adoption markers: set by owner route, read per device, cleared, and never listed as a device', async () => {
    const token = await createAndLogin('mobile-adopt-user');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const arbitrary = 'unknown-26-09-23';
    await fetch(`${base}/api/mobile/${arbitrary}`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ devices: { 'brave-reef': [{ action: 'NewRace', lineNumber: 1 }], 'quiet-fox': [{ action: 'NewRace', lineNumber: 1 }] } }),
    });

    const set = await fetch(`${base}/api/mobile/mobile-adopt-user/${arbitrary}/adoptions`, {
      method: 'POST', headers: auth, body: JSON.stringify({ deviceName: 'brave-reef', raceLabel: 'lmv-seniors' }),
    });
    assert.equal(set.status, 200);

    // Keyed per device — the other phone sharing the same arbitrary folder is untouched.
    const get = n => fetch(`${base}/api/mobile/${arbitrary}/adoption/${n}`, { headers: auth }).then(r => r.json());
    assert.deepEqual(await get('brave-reef'), { raceLabel: 'lmv-seniors' });
    assert.deepEqual(await get('quiet-fox'), { raceLabel: null });

    const status = await (await fetch(`${base}/api/mobile/${arbitrary}/status`, { headers: auth })).json();
    assert.deepEqual(status, { 'brave-reef': 1, 'quiet-fox': 1 });
    const list = await (await fetch(`${base}/api/mobile`, { headers: auth })).json();
    const race = list.find(r => r.raceLabel === arbitrary);
    assert.deepEqual(race.devices.map(d => d.name), ['brave-reef', 'quiet-fox']);
    assert.equal(race.adoptions['brave-reef'].raceLabel, 'lmv-seniors');
    const quick = await (await fetch(`${base}/api/mobile/status`, { headers: auth })).json();
    assert.deepEqual(quick.find(r => r.raceLabel === arbitrary).devices.map(d => d.name), ['brave-reef', 'quiet-fox']);

    // Own-folder variant (a mule writing on the web app's behalf), and clearing.
    await fetch(`${base}/api/mobile/${arbitrary}/adoptions`, {
      method: 'POST', headers: auth, body: JSON.stringify({ deviceName: 'brave-reef', raceLabel: null }),
    });
    assert.deepEqual(await get('brave-reef'), { raceLabel: null });
  });

  it('POST /api/mobile/listing answers with deltas and a window, and is not mistaken for a race label', async () => {
    const token = await createAndLogin('mobile-listing-user');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'listing-race-26-09-26';
    const nr = { action: 'NewRace', lineNumber: 1, timestamp: '2026/09/26 06:00:00' };
    const fin = n => ({ action: 'Finish', lineNumber: n, timestamp: '2026/09/26 06:30:00', bibNumber: String(n) });
    await fetch(`${base}/api/mobile/${raceLabel}`, { method: 'POST', headers: auth, body: JSON.stringify({ devices: { 'brave-reef': [nr, fin(2), fin(3)] } }) });
    const ask = body => fetch(`${base}/api/mobile/listing`, { method: 'POST', headers: auth, body: JSON.stringify(body) });

    const full = await (await ask({})).json();
    const race = full.find(r => r.raceLabel === raceLabel);
    assert.equal(race.devices[0].from, null);
    assert.equal(race.devices[0].lines.length, 3);

    const have = { [`mobile-listing-user/${raceLabel}/brave-reef`]: { count: 2, tail: 2, gen: { lineNumber: 1, timestamp: '2026/09/26 06:00:00' } } };
    const delta = (await (await ask({ have })).json()).find(r => r.raceLabel === raceLabel).devices[0];
    assert.equal(delta.from, 2);
    assert.deepEqual(delta.lines.map(l => l.lineNumber), [3]);

    // 2026-09-26 is long past in the test's own clock-independent terms only if the window is tiny.
    const windowed = await (await ask({ maxAgeDays: 0.000001 })).json();
    assert.equal(windowed.some(r => r.raceLabel === raceLabel), false);

    // Progress: a summary in the listing, the table only from its own route, owner-or-admin.
    const prog = await fetch(`${base}/api/mobile/${'mobile-listing-user'}/${raceLabel}/progress/view`, { headers: auth });
    assert.equal(prog.status, 404); // nothing pushed yet
    assert.equal((await fetch(`${base}/api/mobile/someone-else/${raceLabel}/progress/view`, { headers: auth })).status, 403);
    assert.equal((await fetch(`${base}/api/mobile/mobile-listing-user/${raceLabel}/progress/view`)).status, 401);

    assert.equal((await fetch(`${base}/api/mobile/listing`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    assert.equal((await fetch(`${base}/api/mobile/listing`, { method: 'POST', headers: auth, body: '{not json' })).status, 400);

    // And the plain status takes the same window.
    const status = await (await fetch(`${base}/api/mobile/status?maxAgeDays=0.000001`, { headers: auth })).json();
    assert.equal(status.some(r => r.raceLabel === raceLabel), false);
    const statusAll = await (await fetch(`${base}/api/mobile/status`, { headers: auth })).json();
    assert.equal(statusAll.some(r => r.raceLabel === raceLabel), true);
  });

  it('a deletion tombstone hides the file, refuses an older generation, and yields to a newer race', async () => {
    const token = await createAndLogin('mobile-tombstone-user');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'tombstone-race-26-09-25';
    const push = records => fetch(`${base}/api/mobile/${raceLabel}`, {
      method: 'POST', headers: auth, body: JSON.stringify({ devices: { 'brave-reef': records } }),
    }).then(r => r.json());
    const oldGen = [
      { action: 'NewRace', lineNumber: 1, timestamp: '2026/09/25 09:00:00' },
      { action: 'Finish', bibNumber: 101, lineNumber: 2, timestamp: '2026/09/25 09:10:00' },
      { action: 'Finish', bibNumber: 102, lineNumber: 3, timestamp: '2026/09/25 09:11:00' },
    ];
    await push(oldGen);

    // Deleted on the phone: its history becomes a lone tombstone NewRace.
    const tombstone = { action: 'NewRace', lineNumber: 1, note: 'Deleted', timestamp: '2026/09/25 10:00:00' };
    await push([tombstone]);
    const list = await (await fetch(`${base}/api/mobile`, { headers: auth })).json();
    assert.deepEqual(list.find(r => r.raceLabel === raceLabel)?.devices ?? [], []);
    // Still reported to the phone, so it can confirm the tombstone landed.
    const status = await (await fetch(`${base}/api/mobile/${raceLabel}/status`, { headers: auth })).json();
    assert.deepEqual(status, { 'brave-reef': 1 });

    // A lagging mule resends the old generation (whole history) and then just its deltas.
    assert.deepEqual((await push(oldGen)).superseded, ['brave-reef']);
    assert.deepEqual((await push(oldGen.slice(1))).superseded, ['brave-reef']);
    const afterStale = await (await fetch(`${base}/api/mobile/${raceLabel}/status`, { headers: auth })).json();
    assert.deepEqual(afterStale, { 'brave-reef': 1 });

    // The same label reused later on the phone: a newer NewRace replaces the tombstone.
    const res = await push([{ action: 'NewRace', lineNumber: 1, timestamp: '2026/09/26 08:00:00' }]);
    assert.equal(res.superseded, undefined);
    const relisted = await (await fetch(`${base}/api/mobile`, { headers: auth })).json();
    assert.deepEqual(relisted.find(r => r.raceLabel === raceLabel).devices.map(d => d.name), ['brave-reef']);
  });

  it('a race adopted into a label holding this device\'s tombstone lands once its full history is sent', async () => {
    // Field report: nifty-wombat deleted its webtest-seniors race (tombstone at line 1), then a new
    // race set up as unknown-26-09-25 was adopted into webtest-seniors. The phone's status cursor
    // (1, from the tombstone) made it send only lines 2+, which the server refused as deltas
    // against a tombstone — forever. The generations route is what lets the sender notice.
    const token = await createAndLogin('mobile-adopt-tombstone-user');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const label = 'webtest-seniors-26-09-15';
    const post = body => fetch(`${base}/api/mobile/${label}`, { method: 'POST', headers: auth, body: JSON.stringify(body) }).then(r => r.json());
    await post({ devices: { 'nifty-wombat': [{ action: 'NewRace', lineNumber: 1, note: 'Deleted', timestamp: '2026/09/25 15:19:40' }] } });

    const generations = await (await fetch(`${base}/api/mobile/${label}/generations`, { headers: auth })).json();
    assert.deepEqual(generations, { 'nifty-wombat': '2026/09/25 15:19:40' });

    const newerRace = [
      { action: 'NewRace', lineNumber: 1, timestamp: '2026/09/25 15:47:55' },
      { action: 'Finish', bibNumber: 101, lineNumber: 2, timestamp: '2026/09/25 15:50:00' },
    ];
    assert.deepEqual((await post({ devices: { 'nifty-wombat': newerRace.slice(1) } })).superseded, ['nifty-wombat']);
    assert.equal((await post({ devices: { 'nifty-wombat': newerRace } })).added, 2);

    // An OLDER race adopted in: a relay's copy is refused, the device's own push is not.
    await post({ devices: { 'nifty-wombat': [{ action: 'NewRace', lineNumber: 1, note: 'Deleted', timestamp: '2026/09/25 16:00:00' }] } });
    const olderRace = [{ action: 'NewRace', lineNumber: 1, timestamp: '2026/09/25 14:00:00' }, { action: 'Finish', bibNumber: 7, lineNumber: 2 }];
    assert.deepEqual((await post({ devices: { 'nifty-wombat': olderRace } })).superseded, ['nifty-wombat']);
    const own = await post({ devices: { 'nifty-wombat': olderRace }, authoritative: ['nifty-wombat'] });
    assert.equal(own.superseded, undefined);
    assert.equal(own.added, 2);
  });

  it('a non-owner cannot write an adoption into someone else\'s folder', async () => {
    await createAndLogin('adopt-folder-owner');
    const other = await createAndLogin('adopt-intruder');
    const r = await fetch(`${base}/api/mobile/adopt-folder-owner/some-race/adoptions`, {
      method: 'POST', headers: { Authorization: `Bearer ${other}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceName: 'x', raceLabel: 'y' }),
    });
    assert.equal(r.status, 403);
  });

  it('a lagging mule resending an already-known NewRace record does not wipe a faster mule\'s fuller push', async () => {
    // Reproduces the "every push" bug: two mule phones relaying the SAME still-current race for
    // the same physical device (PhoneA), both pushing under the one shared owner login (see this
    // route's own doc above — data lands under the *pushing user's* own folder, and two mules
    // relaying the same source device always share that one login) — mule-a fully caught up,
    // mule-b genuinely behind (it hasn't pulled PhoneA's later splits yet). The Android app's own
    // MuleRepository.pushToServer bypasses its normal delta filter and resends a mule's ENTIRE
    // held history — that device's own NewRace record included — whenever the server's reported
    // status looks ahead of what that one mule alone has pulled, which is exactly what happens
    // here once mule-a's fuller push lands first. Without this route's own fix, mule-b's later,
    // smaller push would look indistinguishable from a genuine race recreation and wipe mule-a's
    // already-delivered splits down to mule-b's own stale subset.
    const token = await createAndLogin('mobile-mule-owner');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'integration-lagging-mule-race';
    const newRaceRecord = { action: 'NewRace', lineNumber: 1, timestamp: '2026/09/23 10:00:00' };

    // mule-a is fully caught up: NewRace plus two genuine splits.
    const pushA = await fetch(`${base}/api/mobile/${raceLabel}`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({
        devices: {
          PhoneA: [
            newRaceRecord,
            { action: 'Finish', bibNumber: 101, lineNumber: 2, timestamp: '2026/09/23 10:01:00' },
            { action: 'Finish', bibNumber: 102, lineNumber: 3, timestamp: '2026/09/23 10:02:00' },
          ],
        },
      }),
    });
    assert.deepEqual(await pushA.json(), { ok: true, added: 3, received: 3, version: 1 });

    // mule-b is still behind — its own bypass resends everything it personally holds for
    // PhoneA, which is only that same NewRace record (same lineNumber, same timestamp: the same
    // generation, just an incomplete copy of it).
    const pushB = await fetch(`${base}/api/mobile/${raceLabel}`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ devices: { PhoneA: [newRaceRecord] } }),
    });
    assert.deepEqual(await pushB.json(), { ok: true, added: 0, received: 1, version: 1 });

    const list = await (await fetch(`${base}/api/mobile`, { headers: auth })).json();
    const race = list.find(r => r.raceLabel === raceLabel);
    const phoneA = race.devices.find(d => d.name.toLowerCase() === 'phonea');
    // Both of mule-a's already-delivered splits must survive mule-b's later, smaller push.
    assert.deepEqual(phoneA.lines.map(r => r.action), ['NewRace', 'Finish', 'Finish']);
  });
});

// Reads a Server-Sent Events response until [done](text so far) is true or [timeoutMs] passes,
// then drops the connection. Returns everything read.
async function readStream(token, done, timeoutMs = 3000, before = async () => {}) {
  const abort = new AbortController();
  const res = await fetch(`${base}/api/mobile/events`, { headers: { Authorization: `Bearer ${token}` }, signal: abort.signal });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const deadline = Date.now() + timeoutMs;
  const kicked = before();
  try {
    let pending = null; // one read at a time: abandoning a pending read() would swallow its chunk
    while (!done(text) && Date.now() < deadline) {
      pending ??= reader.read();
      const r = await Promise.race([pending, new Promise(r => setTimeout(() => r({ timeout: true }), 100))]);
      if (r.timeout) continue;
      pending = null;
      if (r.done) break;
      text += decoder.decode(r.value, { stream: true });
    }
  } finally { abort.abort(); }
  await kicked;
  return text;
}

describe('server integration: live event stream', () => {
  it('rejects a missing or bad token with 401', async () => {
    assert.equal((await fetch(`${base}/api/mobile/events`)).status, 401);
    const bad = await fetch(`${base}/api/mobile/events`, { headers: { Authorization: 'Bearer nope' } });
    assert.equal(bad.status, 401);
  });

  it('says hello, then reports a phone push to the same user, then heartbeats', async () => {
    const token = await createAndLogin('sse-owner');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const text = await readStream(token, t => /: ping/.test(t) && /"what":"device"/.test(t), 3000, async () => {
      await new Promise(r => setTimeout(r, 120));
      await fetch(`${base}/api/mobile/sse-race-26-08-23`, {
        method: 'POST', headers: auth,
        body: JSON.stringify({ devices: { PhoneA: [{ action: 'Finish', bibNumber: 1, lineNumber: 1 }] } }),
      });
    });
    assert.match(text, /^event: hello\ndata: \{"heartbeatMs":150\}/);
    assert.match(text, /event: mobile\ndata: \{"t":"mobile","owner":"sse-owner","race":"sse-race-26-08-23","what":"device","device":"phonea"\}/);
    assert.match(text, /: ping/);
  });

  it('reports progress, beacons, adoptions and deletes too', async () => {
    const token = await createAndLogin('sse-kinds');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const race = 'sse-kinds-26-08-23';
    const text = await readStream(token, t => /"what":"delete"/.test(t), 4000, async () => {
      await new Promise(r => setTimeout(r, 120));
      await fetch(`${base}/api/mobile/${race}`, { method: 'POST', headers: auth,
        body: JSON.stringify({ devices: { PhoneB: [{ action: 'Finish', bibNumber: 2, lineNumber: 1 }] } }) });
      await fetch(`${base}/api/mobile/sse-kinds/${race}/adoptions`, { method: 'POST', headers: auth,
        body: JSON.stringify({ deviceName: 'phoneb', raceLabel: 'sse-kinds-real-26-08-23' }) });
      await fetch(`${base}/api/mobile/sse-kinds/${race}/phoneb`, { method: 'DELETE', headers: auth });
    });
    assert.match(text, /"what":"device"/);
    assert.match(text, /"what":"delete","device":"phoneb"/);
  });

  it('does not tell one user about another user\'s races, but does tell an admin', async () => {
    const ownerToken = await createAndLogin('sse-private-owner');
    const otherToken = await createAndLogin('sse-bystander');
    const adminToken = (await (await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'first-user', password: 'secret123' }),
    })).json()).token;
    const push = () => new Promise(r => setTimeout(r, 120)).then(() => fetch(`${base}/api/mobile/sse-priv-26-08-23`, {
      method: 'POST', headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ devices: { PhoneC: [{ action: 'Finish', bibNumber: 3, lineNumber: 1 }] } }),
    }));
    const [bystander, admin] = await Promise.all([
      readStream(otherToken, () => false, 700, push),
      readStream(adminToken, t => /sse-private-owner/.test(t), 2000),
    ]);
    assert.doesNotMatch(bystander, /sse-private-owner/);
    assert.match(admin, /"owner":"sse-private-owner"/);
  });

  it('answers 429 once one user already holds the maximum number of streams', async () => {
    const token = await createAndLogin('sse-greedy');
    const aborts = [];
    const open = []; // keep every Response referenced: a garbage-collected one cancels its stream, closing the connection
    try {
      for (let i = 0; i < 5; i++) {
        const abort = new AbortController(); aborts.push(abort);
        const r = await fetch(`${base}/api/mobile/events`, { headers: { Authorization: `Bearer ${token}` }, signal: abort.signal });
        open.push(r);
        assert.equal(r.status, 200);
      }
      const sixth = await fetch(`${base}/api/mobile/events`, { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(sixth.status, 429);
      assert.equal(sixth.headers.get('retry-after'), '30');
    } finally { aborts.forEach(a => a.abort()); open.length = 0; }
  });
});

describe('server integration: progress', () => {
  // A web-app author's log for some rows, as the pages it would push.
  const authorPages = (author, rows, { now = 1000, header = { raceName: 'X', raceDate: '23/08/2026', timingMethod: 'Beacons' }, vector = {}, max = 100000 } = {}, state = newProgressState()) => {
    emitProgress(state, author, { header, rows, now });
    return { state, ...pageSince(state, vector, max) };
  };
  const row = (bib, extra = {}) => ({
    bibNumber: bib, name: `Runner ${bib}`, category: 'MSEN', course: 'Seniors', startTime: '', finishTime: '',
    cpTimes: {}, beaconNumber: 0, beaconClosedAt: '', beaconBatteryPercent: null, beaconCountedAt: '', ...extra,
  });
  const pushPages = (owner, raceLabel, auth, pages) => fetch(`${base}/api/mobile/${owner}/${raceLabel}/progress`, {
    method: 'POST', headers: auth, body: JSON.stringify({ pages }),
  });

  it('an owner pushing their own progress lands under their own mobile/ folder', async () => {
    const token = await createAndLogin('prog-owner');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'prog-race-26-08-23';
    const { pages } = authorPages('aaaa0001', [row(1, { finishTime: '00:20:00', cpTimes: { 1: '00:10:00' } })]);

    const push = await pushPages('prog-owner', raceLabel, auth, pages);
    assert.equal(push.status, 200);
    const body = await push.json();
    assert.equal(body.rejected, 0);
    assert.deepEqual(body.vector, { aaaa0001: 2 });

    const list = await (await fetch(`${base}/api/mobile`, { headers: auth })).json();
    const race = list.find(r => r.raceLabel === raceLabel);
    assert.ok(race.progress);
    assert.equal(race.progress.entries[0].cpTimes[1], '00:10:00');
    assert.equal(race.progress.entries[0].finishTime, '00:20:00');
  });

  it('carries the beacon, beacon-housekeeping and timing-method fields end to end', async () => {
    const token = await createAndLogin('prog-fields-owner');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'prog-fields-race-26-08-30';
    const { pages } = authorPages('aaaa0002', [row(1, {
      beaconNumber: 7, beaconClosedAt: '2026/08/30 09:10:00', beaconBatteryPercent: 80, beaconCountedAt: '2026/08/30 08:00:00',
    })]);
    await pushPages('prog-fields-owner', raceLabel, auth, pages);

    const list = await (await fetch(`${base}/api/mobile`, { headers: auth })).json();
    const progress = list.find(r => r.raceLabel === raceLabel).progress;
    assert.equal(progress.timingMethod, 'Beacons');
    assert.deepEqual(
      [progress.entries[0].beaconNumber, progress.entries[0].beaconClosedAt, progress.entries[0].beaconBatteryPercent, progress.entries[0].beaconCountedAt],
      [7, '2026/08/30 09:10:00', 80, '2026/08/30 08:00:00']);
  });

  it('GET .../progress is paged by the caller\'s vector and says when more remain', async () => {
    const token = await createAndLogin('prog-page-owner');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'prog-page-race-26-08-23';
    const rows = Array.from({ length: 300 }, (_, i) => row(100 + i));
    const { state } = authorPages('aaaa0003', rows);
    // pushed in chunks under the per-request cap, the way the web app does it
    let vector = {};
    for (;;) {
      const chunk = pageSince(state, vector, 100);
      if (!chunk.pages.length) break;
      const r = await (await pushPages('prog-page-owner', raceLabel, auth, chunk.pages)).json();
      assert.equal(r.rejected, 0);
      vector = r.vector;
    }

    const first = await (await fetch(`${base}/api/mobile/${raceLabel}/progress`, { headers: auth })).json();
    assert.equal(first.more, true);
    assert.equal(first.pages[0].records.length, 150);
    const second = await (await fetch(`${base}/api/mobile/${raceLabel}/progress?since=aaaa0003.${first.pages[0].upTo}`, { headers: auth })).json();
    assert.equal(second.more, true);
    const third = await (await fetch(`${base}/api/mobile/${raceLabel}/progress?since=aaaa0003.${second.pages[0].upTo}`, { headers: auth })).json();
    assert.equal(third.more, false);
    assert.equal(first.pages[0].records.length + second.pages[0].records.length + third.pages[0].records.length, 301);
    const done = await (await fetch(`${base}/api/mobile/${raceLabel}/progress?since=aaaa0003.${third.pages[0].upTo}`, { headers: auth })).json();
    assert.deepEqual(done, { pages: [], more: false });
  });

  it('a chunk that arrives without the one before it is rejected, and the reply says where to resume', async () => {
    const token = await createAndLogin('prog-hole-owner');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'prog-hole-race-26-08-23';
    const { state } = authorPages('aaaa0004', Array.from({ length: 30 }, (_, i) => row(100 + i)));
    const one = pageSince(state, {}, 10);
    const two = pageSince(state, { aaaa0004: one.pages[0].upTo }, 10);

    const lost = await (await pushPages('prog-hole-owner', raceLabel, auth, two.pages)).json();   // chunk one was dropped in transit
    assert.equal(lost.rejected, 1);
    assert.deepEqual(lost.vector, {});
    const landed = await (await pushPages('prog-hole-owner', raceLabel, auth, one.pages)).json();
    assert.deepEqual(landed.vector, { aaaa0004: one.pages[0].upTo });
    const resumed = await (await pushPages('prog-hole-owner', raceLabel, auth, two.pages)).json();
    assert.equal(resumed.rejected, 0);
  });

  it('refuses a request with more records than the per-request cap, and an old-style body', async () => {
    const token = await createAndLogin('prog-cap-owner');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const { pages } = authorPages('aaaa0005', Array.from({ length: 600 }, (_, i) => row(100 + i)));
    assert.equal((await pushPages('prog-cap-owner', 'prog-cap-race-26-08-23', auth, pages)).status, 413);
    const old = await fetch(`${base}/api/mobile/prog-cap-owner/prog-cap-race-26-08-23/progress`, {
      method: 'POST', headers: auth, body: JSON.stringify({ entries: [{ bibNumber: 1 }] }),
    });
    assert.equal(old.status, 400);
  });

  it('GET .../progress is 404 until something has been pushed, and needs a login', async () => {
    const token = await createAndLogin('prog-none-owner');
    const auth = { Authorization: `Bearer ${token}` };
    assert.equal((await fetch(`${base}/api/mobile/prog-none-race-26-08-23/progress`, { headers: auth })).status, 404);
    assert.equal((await fetch(`${base}/api/mobile/prog-none-race-26-08-23/progress`)).status, 401);
    assert.equal((await fetch(`${base}/api/mobile/prog-none-owner/prog-none-race-26-08-23/progress`, { method: 'POST', body: '{}' })).status, 401);
  });

  it('rejects pushing progress under a dataset owned by a different, non-admin user', async () => {
    await createAndLogin('prog-victim');
    const attackerToken = await createAndLogin('prog-attacker');
    const { pages } = authorPages('aaaa0006', [row(2)]);
    const r = await pushPages('prog-victim', 'some-race', { Authorization: `Bearer ${attackerToken}`, 'Content-Type': 'application/json' }, pages);
    assert.equal(r.status, 403);
  });

  it('lets an admin push progress under another user\'s dataset', async () => {
    // 'first-user' from the earlier auth test is this run's admin.
    const adminToken = await (await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'first-user', password: 'secret123' }),
    }).then(r => r.json())).token;
    await createAndLogin('prog-someone-else');
    const { pages } = authorPages('aaaa0007', [row(3)]);
    const r = await pushPages('prog-someone-else', 'admin-pushed-race', { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' }, pages);
    assert.equal(r.status, 200);
  });
});

describe('server integration: beacons', () => {
  it('an owner posting a beacons report can read it back', async () => {
    const token = await createAndLogin('beacon-report-owner');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'beacon-race-26-08-23';

    const push = await fetch(`${base}/api/mobile/beacon-report-owner/${raceLabel}/beacons`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({
        powerOffBatch: [
          { beaconNumber: 7, batteryLevel: 55, poweredOffAt: '2026-08-23T16:00:00.000Z', closeCount: 2 },
          { beaconNumber: 8, batteryLevel: 60, poweredOffAt: '2026-08-23T16:01:00.000Z' },
        ],
      }),
    });
    assert.equal(push.status, 200);

    const got = await (await fetch(`${base}/api/mobile/beacon-report-owner/${raceLabel}/beacons`, { headers: auth })).json();
    assert.equal(got.powerOffBatch[0].beaconNumber, 7);
    assert.equal(got.powerOffBatch[0].batteryLevel, 55);
    assert.equal(got.powerOffBatch[0].closeCount, 2);
    // Defaults to 1 for a beacon reported with no closeCount at all (an older mobile build).
    assert.equal(got.powerOffBatch[1].closeCount, 1);
  });

  it('does not surface beacons.json as a device in the mobile files listing', async () => {
    const token = await createAndLogin('beacon-report-owner2');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const raceLabel = 'beacon-race2-26-08-23';

    await fetch(`${base}/api/mobile/beacon-report-owner2/${raceLabel}/beacons`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ powerOffBatch: [{ beaconNumber: 1, batteryLevel: 90, poweredOffAt: '2026-08-23T16:00:00.000Z' }] }),
    });

    const list = await (await fetch(`${base}/api/mobile`, { headers: auth })).json();
    const race = list.find(r => r.raceLabel === raceLabel);
    assert.equal(race.devices.some(d => d.name === 'beacons'), false);
  });

  it('rejects posting a beacons report under a dataset owned by a different, non-admin user', async () => {
    const victimToken = await createAndLogin('beacon-victim');
    await fetch(`${base}/api/mobile/beacon-victim/some-race/beacons`, {
      method: 'POST', headers: { Authorization: `Bearer ${victimToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ powerOffBatch: [] }),
    });

    const attackerToken = await createAndLogin('beacon-attacker');
    const r = await fetch(`${base}/api/mobile/beacon-victim/some-race/beacons`, {
      method: 'POST', headers: { Authorization: `Bearer ${attackerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ powerOffBatch: [] }),
    });
    assert.equal(r.status, 403);
  });
});

describe('server integration: admin users routes', () => {
  it('a non-admin gets 403 from the admin-only user routes', async () => {
    const token = await createAndLogin('plain-user');
    const r = await fetch(`${base}/api/users`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(r.status, 403);
  });

  it('an admin can create a user without it starting a session for them', async () => {
    // 'first-user' from the earlier auth test is this run's admin.
    const adminToken = await (await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'first-user', password: 'secret123' }),
    }).then(r => r.json())).token;

    const create = await fetch(`${base}/api/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin-made-user', password: 'secret123' }),
    });
    assert.equal(create.status, 200);
    assert.deepEqual(await create.json(), { ok: true, username: 'admin-made-user' });

    // The new account can log in with the password the admin set...
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin-made-user', password: 'secret123' }),
    });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).isAdmin, false);
  });

  it('a non-admin cannot create a user', async () => {
    const token = await createAndLogin('create-user-plain');
    const r = await fetch(`${base}/api/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sneaky-user', password: 'secret123' }),
    });
    assert.equal(r.status, 403);
  });

  it('rejects creating a user with a name that already exists', async () => {
    const adminToken = await (await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'first-user', password: 'secret123' }),
    }).then(r => r.json())).token;
    await createAndLogin('dupe-user');

    const r = await fetch(`${base}/api/users`, {
      method: 'POST', headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'dupe-user', password: 'secret123' }),
    });
    assert.equal(r.status, 409);
  });

  it('deleting a user revokes their existing session', async () => {
    // 'first-user' from the earlier test is this run's admin.
    const adminToken = await (await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'first-user', password: 'secret123' }),
    }).then(r => r.json())).token;
    const victimToken = await createAndLogin('victim-user');

    const del = await fetch(`${base}/api/users/victim-user`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(del.status, 200);

    const r = await fetch(`${base}/api/datasets`, { headers: { Authorization: `Bearer ${victimToken}` } });
    assert.equal(r.status, 401);
  });
});

describe('server integration: password storage and login throttling', () => {
  const login = (username, password) => fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const usersFile = () => path.join(scratchRoot, 'users.txt');
  const storedHash = name => fs.readFileSync(usersFile(), 'utf8').split('\n')
    .find(l => l.startsWith(`${name}:`))?.slice(name.length + 1);

  it('stores a new account\'s password salted (scrypt), never as plain sha256', async () => {
    const r = await fetch(`${base}/api/auth/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'salted-user', password: 'secret123' }),
    });
    assert.equal(r.status, 200);
    assert.match(storedHash('salted-user'), /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.equal((await login('salted-user', 'secret123')).status, 200);
  });

  it('logs in with a legacy sha256 hash and upgrades it to scrypt on that login', async () => {
    const legacy = crypto.createHash('sha256').update('oldpass').digest('hex');
    fs.appendFileSync(usersFile(), `legacy-user:${legacy}\n`);
    assert.equal((await login('legacy-user', 'wrong')).status, 401);
    assert.equal(storedHash('legacy-user'), legacy, 'a failed login must not rewrite the hash');
    assert.equal((await login('legacy-user', 'oldpass')).status, 200);
    assert.match(storedHash('legacy-user'), /^scrypt\$/);
    assert.equal((await login('legacy-user', 'oldpass')).status, 200, 'still works after the upgrade');
  });

  it('refuses further attempts with 429 + Retry-After after five wrong passwords, even the right one', async () => {
    await fetch(`${base}/api/auth/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'throttled-user', password: 'secret123' }),
    });
    for (let i = 0; i < 5; i++) assert.equal((await login('throttled-user', 'bad')).status, 401);
    const locked = await login('throttled-user', 'secret123');
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get('retry-after')) > 0);
    // Another account is unaffected by that lockout.
    assert.equal((await login('salted-user', 'secret123')).status, 200);
  });

  it('answers an unknown user the same as a wrong password', async () => {
    const r = await login('no-such-user', 'whatever');
    assert.equal(r.status, 401);
    assert.match((await r.json()).error, /Invalid username or password/);
  });
});

describe('server integration: request body limits', () => {
  it('refuses an oversized sign-in body with 413 before parsing it', async () => {
    const r = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'x', password: 'p'.repeat(64 * 1024) }),
    });
    assert.equal(r.status, 413);
    assert.match((await r.json()).error, /too large/i);
  });

  it('still serves normal requests afterwards', async () => {
    assert.equal((await fetch(`${base}/api/ping`)).status, 200);
  });
});

describe('server integration: static files', () => {
  it('serves the scratch root\'s index.html at /, and 404s an unknown path', async () => {
    const root = await fetch(`${base}/`);
    assert.equal(root.status, 200);
    assert.match(await root.text(), /scratch/);
    const missing = await fetch(`${base}/definitely-not-a-real-file.xyz`);
    assert.equal(missing.status, 404);
  });

  // The static route is a whitelist: the repo root also holds credentials, tokens, logs and
  // every user's datasets/device files, none of which may be fetched without logging in.
  describe('public whitelist', () => {
    const put = (rel, content) => {
      const full = path.join(scratchRoot, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    };
    // Raw request so the client doesn't normalise ".." away before the server sees it.
    const rawGet = (reqPath) => new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: TEST_PORT, path: reqPath }, res => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }).on('error', reject);
    });

    before(() => {
      put('js/app.js', '// app');
      put('css/app.css', 'body{}');
      put('results/Race_2026-01-01_results.html', '<html></html>');
      put('downloads/app.apk', 'apk');
      put('favicon.ico', 'ico');
      put('manifest.json', '{}');
      put('phone-scan-window.html', '<html></html>');
      put('users.txt', 'someone:deadbeef\n');
      put('sessions.txt', 'sometoken:someone:9999999999999\n');
      put('admins.txt', 'someone\n');
      put('server.log', 'log');
      put('data/someone/ds-private.json', '{"secret":true}');
      put('mobile/someone/race-26-01-01/device.json', '[]');
      put('server/auth.js', '// source');
      put('package.json', '{}');
    });

    for (const rel of ['js/app.js', 'css/app.css', 'results/Race_2026-01-01_results.html',
                       'downloads/app.apk', 'favicon.ico', 'manifest.json', 'phone-scan-window.html']) {
      it(`serves the public asset /${rel}`, async () => {
        assert.equal((await fetch(`${base}/${rel}`)).status, 200);
      });
    }

    for (const rel of ['users.txt', 'sessions.txt', 'admins.txt', 'server.log',
                       'data/someone/ds-private.json', 'mobile/someone/race-26-01-01/device.json',
                       'server/auth.js', 'package.json']) {
      it(`answers 404 for the protected file /${rel}`, async () => {
        const r = await fetch(`${base}/${rel}`);
        assert.equal(r.status, 404);
        assert.doesNotMatch(await r.text(), /deadbeef|sometoken|secret|source/);
      });
    }

    it('cannot be bypassed by climbing out of a public directory', async () => {
      assert.equal(await rawGet('/js/../users.txt'), 404);
      assert.equal(await rawGet('/css/../sessions.txt'), 404);
      assert.equal(await rawGet('/js/../../etc/passwd'), 404);
    });

    it('answers 404 for a directory rather than listing or redirecting', async () => {
      for (const dir of ['/js', '/js/', '/data/', '/data/someone/', '/results/']) {
        assert.equal((await fetch(`${base}${dir}`, { redirect: 'manual' })).status, 404, dir);
      }
    });
  });

  it('serves the dynamically generated /sw.js', async () => {
    const r = await fetch(`${base}/sw.js`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /const CACHE = 'racemaster-[0-9a-f]{12}';/);
  });
});

// Keeping the data transfer small: gzip in both directions, and PATCH for the tables that changed.
describe('server integration: compressed transfers and PATCH', () => {
  const big = n => Array.from({ length: n }, (_, i) => ({ bibNumber: i, name: `Runner number ${i}`, club: 'Some Fell Running Club' }));
  const bearer = token => ({ 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' });

  async function makeDataset(user, name, tables) {
    const token = await createAndLogin(user);
    const auth = bearer(token);
    await fetch(`${base}/api/datasets`, { method: 'POST', headers: auth, body: JSON.stringify({ name, visibility: 'private' }) });
    const url = `${base}/api/data/${user}/${name}-private`;
    await fetch(url, { method: 'PUT', headers: auth, body: JSON.stringify({ _version: 1, ...tables }) }); // -> version 2
    return { token, auth, url };
  }

  // fetch() decodes a gzip reply itself; asking for a raw HTTP exchange shows what really went over the wire.
  function rawGet(urlPath, headers) {
    return new Promise((resolve, reject) => {
      http.get(`${base}${urlPath}`, { headers }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }).on('error', reject);
    });
  }

  it('gzips a large JSON reply for a client that accepts it, and not for one that does not', async () => {
    const { token, url } = await makeDataset('gz-user', 'gz-race', { people: big(400) });
    const path = new URL(url).pathname;
    const zipped = await rawGet(path, { Authorization: `Bearer ${token}`, 'Accept-Encoding': 'gzip' });
    assert.equal(zipped.headers['content-encoding'], 'gzip');
    const plain = await rawGet(path, { Authorization: `Bearer ${token}` });
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.ok(zipped.body.length < plain.body.length / 3, `${zipped.body.length} vs ${plain.body.length}`);
    assert.deepEqual(JSON.parse(zlib.gunzipSync(zipped.body)), JSON.parse(plain.body));
  });

  it('does not compress a small reply', async () => {
    const r = await rawGet('/api/ping', { 'Accept-Encoding': 'gzip' });
    assert.equal(r.headers['content-encoding'], undefined);
  });

  it('serves a static text file gzipped, identical once inflated, and the APK-style binaries untouched', async () => {
    fs.mkdirSync(path.join(scratchRoot, 'js'), { recursive: true });
    const source = `// ${'x'.repeat(5000)}\nexport const a = 1;\n`;
    fs.writeFileSync(path.join(scratchRoot, 'js', 'gzip-probe.js'), source, 'utf8');
    const zipped = await rawGet('/js/gzip-probe.js', { 'Accept-Encoding': 'gzip' });
    assert.equal(zipped.headers['content-encoding'], 'gzip');
    assert.equal(zlib.gunzipSync(zipped.body).toString('utf8'), source);
    const plain = await rawGet('/js/gzip-probe.js', {});
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.equal(plain.body.toString('utf8'), source);
    fs.mkdirSync(path.join(scratchRoot, 'downloads'), { recursive: true });
    fs.writeFileSync(path.join(scratchRoot, 'downloads', 'probe.apk'), Buffer.alloc(8000, 7));
    const apk = await rawGet('/downloads/probe.apk', { 'Accept-Encoding': 'gzip' });
    assert.equal(apk.headers['content-encoding'], undefined);
    assert.equal(apk.body.length, 8000);
  });

  it('accepts a gzipped PUT body, and answers 400 for a body that is not gzip at all', async () => {
    const { auth, url } = await makeDataset('gzput-user', 'gzput-race', { people: [] });
    const body = JSON.stringify({ _version: 2, people: big(300) });
    const ok = await fetch(url, { method: 'PUT', headers: { ...auth, 'Content-Encoding': 'gzip' }, body: zlib.gzipSync(body) });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).version, 3);
    const saved = await (await fetch(url, { headers: auth })).json();
    assert.equal(saved.people.length, 300);
    const bad = await fetch(url, { method: 'PUT', headers: { ...auth, 'Content-Encoding': 'gzip' }, body: 'this is not gzip' });
    assert.equal(bad.status, 400);
  });

  it('refuses a gzip body that inflates past the size limit (413) and an unknown Content-Encoding (415)', async () => {
    const { auth, url } = await makeDataset('gzbomb-user', 'gzbomb-race', {});
    const bomb = zlib.gzipSync(Buffer.alloc(40 * 1024 * 1024, 0x20)); // 40 MB of spaces, a few KB sent
    assert.ok(bomb.length < 100 * 1024);
    const r = await fetch(url, { method: 'PUT', headers: { ...auth, 'Content-Encoding': 'gzip' }, body: bomb });
    assert.equal(r.status, 413);
    const odd = await fetch(url, { method: 'PUT', headers: { ...auth, 'Content-Encoding': 'br' }, body: '{}' });
    assert.equal(odd.status, 415);
  });

  it('PATCH replaces just the named tables, keeps the rest, and bumps the version', async () => {
    const { auth, url } = await makeDataset('patch-user', 'patch-race', { people: big(50), entries: [{ bibNumber: 1 }] });
    const r = await fetch(url, { method: 'PATCH', headers: auth, body: JSON.stringify({ _version: 2, tables: { entries: [{ bibNumber: 1 }, { bibNumber: 2 }] } }) });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).version, 3);
    const got = await (await fetch(url, { headers: auth })).json();
    assert.equal(got._version, 3);
    assert.equal(got.entries.length, 2);
    assert.equal(got.people.length, 50); // untouched
  });

  it('PATCH with a stale version is a 409 and changes nothing', async () => {
    const { auth, url } = await makeDataset('patch409-user', 'patch409-race', { entries: [] });
    const r = await fetch(url, { method: 'PATCH', headers: auth, body: JSON.stringify({ _version: 1, tables: { entries: [{ bibNumber: 9 }] } }) });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).needFull, undefined);
    assert.deepEqual((await (await fetch(url, { headers: auth })).json()).entries, []);
  });

  it('PATCH on a dataset with no saved version answers 409 needFull', async () => {
    const token = await createAndLogin('patchnew-user');
    const auth = bearer(token);
    await fetch(`${base}/api/datasets`, { method: 'POST', headers: auth, body: JSON.stringify({ name: 'new-race', visibility: 'private' }) });
    const url = `${base}/api/data/patchnew-user/new-race-private`;
    // A just-created dataset is at version 1 on disk; one that was never written has none — use a fresh path the server has no file for.
    const missing = await fetch(`${base}/api/data/patchnew-user/nothing-yet-private`, { method: 'PATCH', headers: auth, body: JSON.stringify({ _version: 0, tables: { entries: [] } }) });
    assert.equal(missing.status, 409);
    assert.equal((await missing.json()).needFull, true);
    assert.equal((await fetch(url, { headers: auth })).status, 200);
  });

  it('PATCH validates its body: table names must be plain identifiers, tables must be an object', async () => {
    const { auth, url } = await makeDataset('patchbad-user', 'patchbad-race', { entries: [] });
    for (const tables of [{ _version: [] }, { __proto__x: [] }, { 'a b': [] }, [], 'entries', null]) {
      const r = await fetch(url, { method: 'PATCH', headers: auth, body: JSON.stringify({ _version: 2, tables }) });
      assert.equal(r.status, 400, JSON.stringify(tables));
    }
    const notJson = await fetch(url, { method: 'PATCH', headers: auth, body: 'nope' });
    assert.equal(notJson.status, 400);
    assert.equal((await (await fetch(url, { headers: auth })).json())._version, 2); // nothing was written
  });

  it('PATCH needs a login and the owner (or an admin)', async () => {
    const { url } = await makeDataset('patchauth-owner', 'patchauth-race', { entries: [] });
    const anon = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ _version: 2, tables: { entries: [] } }) });
    assert.equal(anon.status, 401);
    const other = bearer(await createAndLogin('patchauth-other'));
    const denied = await fetch(url, { method: 'PATCH', headers: other, body: JSON.stringify({ _version: 2, tables: { entries: [] } }) });
    assert.equal(denied.status, 403);
  });

  it('a gzipped PATCH body works too', async () => {
    const { auth, url } = await makeDataset('patchgz-user', 'patchgz-race', { entries: [] });
    const body = zlib.gzipSync(JSON.stringify({ _version: 2, tables: { entries: big(200) } }));
    const r = await fetch(url, { method: 'PATCH', headers: { ...auth, 'Content-Encoding': 'gzip' }, body });
    assert.equal(r.status, 200);
    assert.equal((await (await fetch(url, { headers: auth })).json()).entries.length, 200);
  });
});


describe('server integration: app updates', () => {
  const releases = () => path.join(scratchRoot, 'app-releases');
  const apkBytes = Buffer.from('not really an apk, but bytes are bytes');
  const sha = crypto.createHash('sha256').update(apkBytes).digest('hex');

  function publishDebug() {
    fs.mkdirSync(releases(), { recursive: true });
    fs.writeFileSync(path.join(releases(), 'racemaster-mobile-debug-0.0.37.apk'), apkBytes);
    fs.writeFileSync(path.join(releases(), 'manifest.json'), JSON.stringify({ builds: { debug: {
      versionName: '0.0.37', versionCode: 37, file: 'racemaster-mobile-debug-0.0.37.apk', size: apkBytes.length, sha256: sha,
    } } }));
  }

  it('needs a bearer token on every route', async () => {
    for (const p of ['/api/app/latest', '/api/app/whats-new?from=0.0.1', '/api/app/download/debug']) {
      assert.equal((await fetch(`${base}${p}`)).status, 401, p);
    }
  });

  it('reports nothing published as explicit nulls, not a fallback', async () => {
    const auth = { Authorization: `Bearer ${await createAndLogin('appnone')}` };
    fs.rmSync(releases(), { recursive: true, force: true });
    fs.mkdirSync(releases());
    assert.deepEqual(await (await fetch(`${base}/api/app/latest`, { headers: auth })).json(), { builds: { debug: null, release: null } });
    assert.equal((await fetch(`${base}/api/app/download/debug`, { headers: auth })).status, 404);
    assert.equal((await fetch(`${base}/api/app/whats-new?from=0.0.1`, { headers: auth })).status, 404);
  });

  it('serves the published debug build, and says release is not published', async () => {
    const auth = { Authorization: `Bearer ${await createAndLogin('appuser')}` };
    publishDebug();
    const latest = await (await fetch(`${base}/api/app/latest`, { headers: auth })).json();
    assert.deepEqual(latest.builds.debug, { versionName: '0.0.37', versionCode: 37, size: apkBytes.length, sha256: sha });
    assert.equal(latest.builds.release, null);

    const dl = await fetch(`${base}/api/app/download/debug`, { headers: auth });
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-length'), String(apkBytes.length));
    assert.equal(dl.headers.get('x-sha256'), sha);
    assert.equal(dl.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.deepEqual(Buffer.from(await dl.arrayBuffer()), apkBytes);

    assert.equal((await fetch(`${base}/api/app/download/release`, { headers: auth })).status, 404);
    assert.equal((await fetch(`${base}/api/app/download/..%2Fusers`, { headers: auth })).status, 404);
  });

  it('slices the what\'s-new document and validates the query', async () => {
    const auth = { Authorization: `Bearer ${await createAndLogin('appnotes')}` };
    fs.mkdirSync(releases(), { recursive: true });
    fs.writeFileSync(path.join(releases(), 'whats-new.json'), JSON.stringify([
      { version: '0.0.37', highlights: ['c'] }, { version: '0.0.36', highlights: ['b'] }, { version: '0.0.35', highlights: ['a'] },
    ]));
    const r = await (await fetch(`${base}/api/app/whats-new?from=0.0.35`, { headers: auth })).json();
    assert.deepEqual(r.entries.map(e => e.version), ['0.0.37', '0.0.36']);
    assert.equal(r.fromKnown, true);
    assert.equal((await fetch(`${base}/api/app/whats-new?from=banana`, { headers: auth })).status, 400);
    assert.equal((await fetch(`${base}/api/app/whats-new`, { headers: auth })).status, 400);
  });
});
