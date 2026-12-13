'use strict';

import fs from 'fs';
import { readBody, jsonReply, PayloadTooLargeError } from '../http-utils.js';
import { sanitiseName } from '../datasets.js';
import { getAuthUser, isAdmin } from '../auth.js';
import {
  mobileRaceDir, mobileDeviceFilePath, readMobileDeviceFile, writeMobileDeviceFile,
  applyProgressPages, progressPagesSince, progressDir, PROGRESS_PUSH_MAX_RECORDS,
  getMobileRacesForUser, getMobileRacesStatusForUser, getMobileListingForUser, getAvailableRacesForUser,
  isReservedMobileFile, readAdoptions, setAdoption, classifyPush, latestNewRace,
  readBeacons, writeBeacons, readProgress,
} from '../mobile.js';
import { MOBILE_DIR } from '../config.js';
import { publishMobileChange, openEventStream } from '../events.js';
import { parseVector } from '../../js/progress-log.js';
import path from 'path';

// /api/mobile/* route handlers for Mule Mode sync, race-wide progress, and beacon reports — by
// far the largest route module, since most of these endpoints exist purely to let a phone (or a
// mule relaying for one) send/fetch only the delta since its last sync rather than a full
// re-send. Storage format, merge/classify logic, and the field invariants live in
// server/mobile.js; this module is routing, auth/ownership checks, and payload sanitising only.

// Returns true if this request was matched and handled (a response was sent), false otherwise.
// `since` is only read by GET .../progress below (a query-string value, extracted once in
// server/router.js the same way that file already extracts `force` for handleDatasetRoutes) —
// every other route in this file ignores it. `maxAgeDays` is read by GET /api/mobile/races (required)
// and GET /api/mobile/status (optional: only the races inside that window).
function positiveNumberOrNull(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function handleMobileRoutes(req, res, pathname, since, maxAgeDays) {
  // GET /api/mobile/events — the live change stream (Server-Sent Events); see server/events.js
  // for what it carries and why a lost event or stream is harmless. Bearer-authenticated like
  // every other /api/mobile route (the client reads it with fetch(), not EventSource, precisely
  // so the token can go in the Authorization header rather than the URL). Checked first: it is a
  // single path segment under /api/mobile, so nothing below can be allowed to swallow it.
  if (pathname === '/api/mobile/events' && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    openEventStream(req, res, username, isAdmin(username), () => getAuthUser(req) === username);
    return true;
  }

  // POST /api/mobile/listing — the Mobile Files page's listing, windowed and sent as deltas (see
  // getMobileListingForUser in server/mobile.js). A POST only because what the browser already holds
  // (`have`) is too long for a URL. Checked before the catch-all POST /api/mobile/:raceLabel below,
  // which would otherwise take "listing" for a race label.
  if (pathname === '/api/mobile/listing' && req.method === 'POST') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch (e) { if (e instanceof PayloadTooLargeError) throw e; jsonReply(res, 400, { error: 'Invalid JSON' }); return true; }
    jsonReply(res, 200, getMobileListingForUser(username, isAdmin(username), {
      maxAgeDays: positiveNumberOrNull(body?.maxAgeDays), have: body?.have, haveProgress: body?.haveProgress,
    }));
    return true;
  }

  // POST /api/mobile/:owner/:raceLabel/progress — a web-app author pushes its progress log (see
  // docs/progress-log.md): {pages: [{author, from, upTo, records}]}, the same page shape every
  // transport speaks. The server numbers and stamps nothing - the author already did - it only
  // validates, stores and reports back. A page that would leave a hole after what the server holds
  // for that author (e.g. an earlier chunk never arrived) is rejected, and the reply's `vector`
  // says where each author's stored log ends so the sender resumes from there; the author's own
  // browser keeps its log, so nothing is lost by a rejected or dropped chunk. At most
  // PROGRESS_PUSH_MAX_RECORDS records per request keeps each request small enough to survive a
  // weak link (the web app sends in chunks well under that).
  // owner is the dataset's own owner (js/progress-sync.js sends session.dataset's owner half, not
  // necessarily the logged-in user) - same owner-only-or-admin write rule as PUT
  // /api/data/:owner/:fullName, so this lands in the owner-scoped mobile/<owner>/<raceLabel>/ folder
  // this race's per-device files already use.
  // Checked before the broader POST /api/mobile/:raceLabel below, which would otherwise swallow this
  // path too once decoded (both start with `/api/mobile/`).
  if (/^\/api\/mobile\/[^/]+\/[^/]+\/progress$/.test(pathname) && req.method === 'POST') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    const [owner, raceLabel] = pathname.slice('/api/mobile/'.length, -'/progress'.length)
      .split('/').map(decodeURIComponent).map(sanitiseName);
    if (!owner || !raceLabel) { jsonReply(res, 400, { error: 'Invalid path' }); return true; }
    if (owner !== username && !isAdmin(username)) { jsonReply(res, 403, { error: 'Cannot write to another user\'s dataset' }); return true; }
    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch (e) { if (e instanceof PayloadTooLargeError) throw e; jsonReply(res, 400, { error: 'Invalid JSON' }); return true; }
    const pages = Array.isArray(body?.pages) ? body.pages : null;
    if (!pages) { jsonReply(res, 400, { error: 'Expected {pages: [...]}' }); return true; }
    const total = pages.reduce((n, p) => n + (Array.isArray(p?.records) ? p.records.length : 0), 0);
    if (total > PROGRESS_PUSH_MAX_RECORDS) {
      jsonReply(res, 413, { error: `At most ${PROGRESS_PUSH_MAX_RECORDS} records per request` });
      return true;
    }
    const result = applyProgressPages(owner, raceLabel, pages);
    console.log(`[progress] ${username} -> ${owner}/${raceLabel}: ${result.applied} record(s) applied, ${result.rejected} page(s) rejected`);
    jsonReply(res, 200, { ok: true, applied: result.applied, rejected: result.rejected, vector: result.vector });
    return true;
  }

  // POST /api/mobile/:owner/:raceLabel/beacons — the mobile app's post-race beacon housekeeping
  // report lands here, same owner-or-admin rule and path shape as POST .../progress above: the
  // FULL current snapshot of beacons processed so far this race (not a delta), replacing whatever
  // was stored — see writeBeacons's own doc in server/mobile.js for why a plain replace is
  // correct here (idempotency/late-return handling is the web app's own job, not the server's).
  if (/^\/api\/mobile\/[^/]+\/[^/]+\/beacons$/.test(pathname) && req.method === 'POST') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    const [owner, raceLabel] = pathname.slice('/api/mobile/'.length, -'/beacons'.length)
      .split('/').map(decodeURIComponent).map(sanitiseName);
    if (!owner || !raceLabel) { jsonReply(res, 400, { error: 'Invalid path' }); return true; }
    if (owner !== username && !isAdmin(username)) { jsonReply(res, 403, { error: 'Cannot write to another user\'s dataset' }); return true; }
    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch (e) { if (e instanceof PayloadTooLargeError) throw e; jsonReply(res, 400, { error: 'Invalid JSON' }); return true; }
    const powerOffBatch = Array.isArray(body?.powerOffBatch)
      ? body.powerOffBatch
          .map(r => ({
            beaconNumber: Number(r?.beaconNumber) || 0,
            batteryLevel: Number.isFinite(Number(r?.batteryLevel)) ? Number(r.batteryLevel) : 0,
            poweredOffAt: typeof r?.poweredOffAt === 'string' ? r.poweredOffAt : '',
            closeCount: Number(r?.closeCount) || 1,
          }))
          .filter(r => r.beaconNumber > 0)
      : [];
    const payload = { raceLabel, generatedAt: new Date().toISOString(), powerOffBatch };
    writeBeacons(owner, raceLabel, payload);
    console.log(`[beacons] ${username} -> ${owner}/${raceLabel}: ${powerOffBatch.length} beacon(s) reported`);
    jsonReply(res, 200, { ok: true, generatedAt: payload.generatedAt });
    return true;
  }

  // GET /api/mobile/:owner/:raceLabel/beacons — the web app's "Read beacons report" action
  // (server-read leg, see js/views/mobile-files-beacons.js) — same owner-or-admin rule as the
  // POST above.
  if (/^\/api\/mobile\/[^/]+\/[^/]+\/beacons$/.test(pathname) && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    const [owner, raceLabel] = pathname.slice('/api/mobile/'.length, -'/beacons'.length)
      .split('/').map(decodeURIComponent).map(sanitiseName);
    if (!owner || !raceLabel) { jsonReply(res, 400, { error: 'Invalid path' }); return true; }
    if (owner !== username && !isAdmin(username)) { jsonReply(res, 403, { error: 'Cannot read another user\'s dataset' }); return true; }
    const report = readBeacons(owner, raceLabel);
    if (!report) { jsonReply(res, 404, { error: 'No beacons report recorded for this race yet' }); return true; }
    jsonReply(res, 200, report);
    return true;
  }

  // GET /api/mobile/:owner/:raceLabel/progress/view — a race's whole folded progress table, for the
  // Mobile Files All Files tab's View dialog. The listing itself only carries a summary of it (see
  // progressSummary in server/mobile.js), so this is fetched when someone actually opens the table.
  // Owner or admin, like the other :owner routes.
  if (/^\/api\/mobile\/[^/]+\/[^/]+\/progress\/view$/.test(pathname) && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    const [owner, raceLabel] = pathname.slice('/api/mobile/'.length, -'/progress/view'.length)
      .split('/').map(decodeURIComponent).map(sanitiseName);
    if (!owner || !raceLabel) { jsonReply(res, 400, { error: 'Invalid path' }); return true; }
    if (owner !== username && !isAdmin(username)) { jsonReply(res, 403, { error: 'Cannot read another user\'s dataset' }); return true; }
    const view = readProgress(owner, raceLabel);
    if (!view) { jsonReply(res, 404, { error: 'No progress recorded for this race yet' }); return true; }
    jsonReply(res, 200, view);
    return true;
  }

  // Adoption markers — see server/mobile.js's own readAdoptions doc. Body {deviceName, raceLabel}
  // (raceLabel null/empty clears that device's adoption).
  //   POST /api/mobile/:owner/:raceLabel/adoptions — the web app, same owner-or-admin rule as the
  //     progress POST above ([owner] is the folder the device's own file actually lives in).
  //   POST /api/mobile/:raceLabel/adoptions — the caller's own folder: a mule writing on behalf of
  //     a web app that can reach it over Bluetooth but not the server itself.
  // Both checked before the catch-all POST /api/mobile/:raceLabel below.
  const adoptionsPost = /^\/api\/mobile\/(?:([^/]+)\/)?([^/]+)\/adoptions$/.exec(pathname);
  if (adoptionsPost && req.method === 'POST') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    const owner = adoptionsPost[1] !== undefined ? sanitiseName(decodeURIComponent(adoptionsPost[1])) : username;
    const raceLabel = sanitiseName(decodeURIComponent(adoptionsPost[2]));
    if (!owner || !raceLabel) { jsonReply(res, 400, { error: 'Invalid path' }); return true; }
    if (owner !== username && !isAdmin(username)) { jsonReply(res, 403, { error: 'Cannot write to another user\'s dataset' }); return true; }
    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch (e) { if (e instanceof PayloadTooLargeError) throw e; jsonReply(res, 400, { error: 'Invalid JSON' }); return true; }
    const deviceName = sanitiseName(String(body?.deviceName ?? ''));
    if (!deviceName) { jsonReply(res, 400, { error: 'deviceName required' }); return true; }
    const target = body?.raceLabel ? sanitiseName(String(body.raceLabel)) : null;
    const adoptions = setAdoption(owner, raceLabel, deviceName, target || null);
    console.log(`[adoption] ${username} -> ${owner}/${raceLabel}/${deviceName}: ${target ? `adopted into ${target}` : 'cleared'}`);
    jsonReply(res, 200, { ok: true, adoptions });
    return true;
  }

  // GET /api/mobile/:raceLabel/adoption/:deviceName — a phone (or a mule on a Bluetooth-only
  // phone's behalf) asking "has [deviceName], pushing under [raceLabel], been adopted into a real
  // race?". The caller's own folder, like GET .../status. {raceLabel} or {raceLabel: null}.
  const adoptionGet = /^\/api\/mobile\/([^/]+)\/adoption\/([^/]+)$/.exec(pathname);
  if (adoptionGet && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    const raceLabel = sanitiseName(decodeURIComponent(adoptionGet[1]));
    const deviceName = sanitiseName(decodeURIComponent(adoptionGet[2]));
    if (!raceLabel || !deviceName) { jsonReply(res, 400, { error: 'Invalid path' }); return true; }
    jsonReply(res, 200, { raceLabel: readAdoptions(username, raceLabel)[deviceName]?.raceLabel ?? null });
    return true;
  }

  // POST /api/mobile/:raceLabel  —  Android App Mule Mode's sync target.
  //
  // Lands in data/mobile/<username>/<raceLabel>/<deviceName>.json — one file per physical
  // phone, not one shared file per race/user. Scoped to the *pushing* user's own folder
  // (username comes from the bearer token, never a path/body parameter) and keyed by the
  // race's own name/label as recorded on the phone — a single push (from a mule
  // that's pulled from several phones) can span more than one device, so records are
  // grouped by `deviceName` here before being written out. Each section a device appears in
  // this push is append-merged (new lineNumbers added, existing ones left alone) into
  // whatever's already stored — see the merge loop below; a section for a device not
  // present in this push is left untouched.
  //
  // Exception: a "NewRace" record anywhere in a device's own section (racemaster-mobile's
  // HistoryAction.NEW_RACE — always that device's own very first history line for a brand-new
  // race) means this file's whole existing content is from a DIFFERENT, since-superseded race
  // that merely reused the same label — a local race deleted and recreated under an identical
  // name (confirmed in the field: a genuine Stop permanently masked by a stale Reset left over
  // from an earlier race at the very same lineNumber). Wipe that device's file and write only
  // this push's own records in that case, instead of merging — see the loop below.
  //
  // ┌──────────────────────────────────────────────────────────────────────────────────┐
  // │ ⚠️  BIG FAT WARNING — DO NOT ADD `await` BETWEEN readMobileDeviceFile AND         │
  // │ writeMobileDeviceFile BELOW. Multiple phones/mules can legitimately push to the  │
  // │ same race at the same time. This is only safe because Node is single-threaded    │
  // │ and each device's read → replace-sections → write is 100% synchronous with no    │
  // │ `await`/Promise/setTimeout/callback in between.                                  │
  // └──────────────────────────────────────────────────────────────────────────────────┘
  if (pathname.startsWith('/api/mobile/') && req.method === 'POST') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }

    const raceLabel = sanitiseName(decodeURIComponent(pathname.slice('/api/mobile/'.length)));
    if (!raceLabel) { jsonReply(res, 400, { error: 'Invalid race label' }); return true; }

    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch (e) { if (e instanceof PayloadTooLargeError) throw e; jsonReply(res, 400, { error: 'Invalid JSON' }); return true; }
    const devices = body?.devices && typeof body.devices === 'object' && !Array.isArray(body.devices) ? body.devices : null;
    if (!devices) { jsonReply(res, 400, { error: 'Expected {devices: {"<deviceName>": [...lines]}}' }); return true; }

    const coerce = (r) => ({
      action: String(r?.action || 'Finish'),
      bibNumber: r?.bibNumber ?? null,
      splitTime: r?.splitTime ?? null,
      splitNumber: r?.splitNumber ?? null,
      // Permanent, ascending history position — see the Android app's RaceEntity.nextLineNumber.
      // What the merge logic below (and the /status route) key off for delta-sync.
      lineNumber: Number.isFinite(r?.lineNumber) ? r.lineNumber : null,
      // Non-null for an edit-echo/undo-marker record — points at the original root row's
      // lineNumber. Passed through as-is; this endpoint doesn't interpret it, it's here so
      // a downstream consumer (e.g. the racemaster web app) can eventually replay the full
      // event log in order.
      refLineNumber: Number.isFinite(r?.refLineNumber) ? r.refLineNumber : null,
      note: r?.note ?? null,
      // "yyyy/MM/dd HH:mm:ss" (the device's own local time), not a raw epoch value — the
      // Android app formats this before sending; passed through as-is. Renamed from
      // timestampMillis (which it never actually was, on this side of the wire — a
      // formatted string, not a millis count) to timestamp.
      timestamp: typeof r?.timestamp === 'string' && r.timestamp ? r.timestamp : null,
    });

    // Everything from here to writeMobileDeviceFile() must stay synchronous — see the warning above.
    let added = 0;
    let received = 0;
    let deviceCount = 0;
    // Devices this push comes straight from (see classifyPush's own doc) — the pushing phone's
    // own entry, or the web app's direct Bluetooth pull of a phone.
    const authoritative = new Set((Array.isArray(body?.authoritative) ? body.authoritative : [])
      .map(n => sanitiseName(String(n))).filter(Boolean));
    // Device names whose batch was refused as an older/deleted generation (see classifyPush) —
    // lets a mule drop its stale copy instead of resending it forever.
    const superseded = [];
    for (const [rawDeviceName, records] of Object.entries(devices)) {
      if (!Array.isArray(records)) continue;
      const deviceName = sanitiseName(rawDeviceName) || 'unknown-device';
      deviceCount++;
      received += records.length;

      const previousFile = readMobileDeviceFile(username, raceLabel, deviceName);
      // See classifyPush (server/mobile.js). A NewRace already stored at the same lineNumber and
      // timestamp is the same generation being resent — a mule lagging behind a faster one
      // resends a device's whole history, NewRace included (confirmed in the field: that used to
      // dump and reload the file on every push). A genuinely newer NewRace (a race recreated
      // under the same label, or a deletion tombstone) replaces the file; an OLDER one, or plain
      // deltas against a tombstone, is refused — otherwise a mule that pulled the race before
      // it was deleted/replaced on the phone would resurrect it on its next push. Checked
      // against the RAW incoming records (before coerce()'s own 'Finish' fallback).
      const kind = classifyPush(previousFile, records, authoritative.has(deviceName));
      if (kind === 'superseded') {
        superseded.push(deviceName);
        console.log(`[mobile-sync] ${username}/${raceLabel}/${deviceName}: refused ${records.length} record(s) from an older/deleted generation`);
        continue;
      }
      const startingFresh = kind === 'fresh';
      if (startingFresh && previousFile.length > 0) {
        console.log(`[mobile-sync] ${username}/${raceLabel}/${deviceName}: NewRace marker — discarding ${previousFile.length} stale line(s) from a previous race under this label`);
      }
      const current = startingFresh ? [] : previousFile;
      const previousLineNumbers = new Set(current.map(r => r.lineNumber).filter(n => Number.isFinite(n)));
      const genuinelyNew = records.map(coerce).filter(r => Number.isFinite(r.lineNumber) && !previousLineNumbers.has(r.lineNumber));
      added += genuinelyNew.length;
      // Append-merge, not replace: the app now sends only the lineNumber delta rather than
      // its full current record set every time, so wholesale-replacing this file with just
      // the delta would drop every previously-stored line not present in this smaller
      // payload. lineNumber still backstops dedup for a re-sent/overlapping range — this file
      // is already scoped to one device (its own filename), so a bare lineNumber is already
      // unambiguous here, the same way the /status route's own maxLineNumber cursor treats it.
      // (startingFresh's own `current = []` above makes this a full replace in that one case.)
      writeMobileDeviceFile(username, raceLabel, deviceName, [...current, ...genuinelyNew]);
    }

    console.log(`[mobile-sync] ${username}/${raceLabel}: updated ${deviceCount} device file(s), ${received} record(s) received`);
    jsonReply(res, 200, { ok: true, added, received, version: 1, ...(superseded.length ? { superseded } : {}) });
    return true;
  }

  // DELETE /api/mobile/:owner/:raceLabel/:deviceName  —  Mobile Files page's Delete button.
  // Owner or admin only. Also removes the raceLabel/owner directories once they're left empty.
  if (/^\/api\/mobile\/[^/]+\/[^/]+\/[^/]+$/.test(pathname) && req.method === 'DELETE') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }

    const [owner, raceLabel, deviceName] = pathname.slice('/api/mobile/'.length).split('/').map(decodeURIComponent).map(sanitiseName);
    if (!owner || !raceLabel || !deviceName) { jsonReply(res, 400, { error: 'Invalid path' }); return true; }
    if (owner !== username && !isAdmin(username)) { jsonReply(res, 403, { error: 'Cannot delete another user\'s mobile file' }); return true; }

    // "progress" is not a device: it is the folder of per-author progress logs (see
    // server/mobile.js progressDir), removed whole - the Mobile Files page's Discard button on a
    // progress row, and Clear Previous Event wiping a stale race at the same label.
    const fp = deviceName === 'progress' ? progressDir(owner, raceLabel) : mobileDeviceFilePath(owner, raceLabel, deviceName);
    if (!fs.existsSync(fp)) { jsonReply(res, 404, { error: 'Not found' }); return true; }
    if (deviceName === 'progress') fs.rmSync(fp, { recursive: true, force: true });
    else fs.unlinkSync(fp);

    const raceDir = mobileRaceDir(owner, raceLabel);
    try { if (fs.readdirSync(raceDir).length === 0) fs.rmdirSync(raceDir); } catch { /* not empty, or already gone */ }
    const ownerDirPath = path.join(MOBILE_DIR, owner);
    try { if (fs.readdirSync(ownerDirPath).length === 0) fs.rmdirSync(ownerDirPath); } catch { /* not empty, or already gone */ }

    console.log(`[mobile-files] ${username} deleted ${owner}/${raceLabel}/${deviceName}`);
    publishMobileChange(owner, raceLabel, 'delete', deviceName);
    jsonReply(res, 200, { ok: true });
    return true;
  }

  // GET /api/mobile/:raceLabel/generations — which generation of each device's history the
  // server holds for this race: {"<deviceName>": "<that generation's NewRace timestamp>" | null}.
  // A sender compares it with the generation it's about to send; they differ whenever the
  // server's copy is from a race the device has since deleted, recreated, or been adopted away
  // from, and then /status's line cursor doesn't describe the sender's lines at all — the
  // sender must send its full history (NewRace included) instead of just the lines past it.
  // Tombstoned files included. The caller's own folder, like /status.
  if (/^\/api\/mobile\/[^/]+\/generations$/.test(pathname) && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    const raceLabel = sanitiseName(decodeURIComponent(pathname.slice('/api/mobile/'.length, -'/generations'.length)));
    if (!raceLabel) { jsonReply(res, 400, { error: 'Invalid race label' }); return true; }
    const result = {};
    let files = [];
    try { files = fs.readdirSync(mobileRaceDir(username, raceLabel)); } catch { /* nothing pushed for this race yet */ }
    for (const file of files) {
      if (!file.endsWith('.json') || isReservedMobileFile(file)) continue;
      const deviceName = file.slice(0, -'.json'.length);
      result[deviceName] = latestNewRace(readMobileDeviceFile(username, raceLabel, deviceName))?.timestamp ?? null;
    }
    jsonReply(res, 200, result);
    return true;
  }

  // GET /api/mobile/:raceLabel/status  —  lets a phone ask what the server already has,
  // per device, for this race before pushing — so it only needs to send the lineNumber
  // delta rather than resending everything every time. Scoped to the requesting user's
  // own folder, same as the POST route above. Returns the max lineNumber for every device
  // file already stored under this race, e.g. {"clever-gecko": 12, "quiet-thicket": 7} — a
  // device absent from the response (or with a value of 0) means the server has nothing
  // for it yet.
  if (/^\/api\/mobile\/[^/]+\/status$/.test(pathname) && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }

    const raceLabel = sanitiseName(decodeURIComponent(pathname.slice('/api/mobile/'.length, -'/status'.length)));
    if (!raceLabel) { jsonReply(res, 400, { error: 'Invalid race label' }); return true; }

    const dir = mobileRaceDir(username, raceLabel);
    const result = {};
    let files = [];
    try { files = fs.readdirSync(dir); } catch { /* no folder yet — nothing pushed for this race */ }
    const maxLineNumber = (records) => records.reduce((max, r) => Math.max(max, r.lineNumber || 0), 0);
    for (const file of files) {
      if (!file.endsWith('.json') || isReservedMobileFile(file)) continue;
      const deviceName = file.slice(0, -'.json'.length);
      result[deviceName] = maxLineNumber(readMobileDeviceFile(username, raceLabel, deviceName));
    }
    jsonReply(res, 200, result);
    return true;
  }

  // GET /api/mobile/:raceLabel/progress?since=<vector>  —  lets a phone or the web app fetch
  // race-wide progress straight from the server, bypassing Bluetooth entirely. `since` is the
  // caller's own cursor vector ("a1b2c3d4.17,e5f6a7b8.3", see docs/progress-log.md); omitting it
  // asks for everything. The reply is {pages, more}: at most PROGRESS_PAGE_RECORDS records, and
  // `more: true` means ask again at once with the vector you now hold - a dropped reply costs one
  // page, and the next ask resumes from what actually arrived. Scoped to the requesting user's own
  // folder, same as GET .../status above, and login-gated like every other mobile sync endpoint
  // (deliberately not the unauthenticated static-file exposure of the files themselves).
  if (/^\/api\/mobile\/[^/]+\/progress$/.test(pathname) && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }

    const raceLabel = sanitiseName(decodeURIComponent(pathname.slice('/api/mobile/'.length, -'/progress'.length)));
    if (!raceLabel) { jsonReply(res, 400, { error: 'Invalid race label' }); return true; }

    const reply = progressPagesSince(username, raceLabel, parseVector(since));
    if (!reply) { jsonReply(res, 404, { error: 'No progress recorded for this race yet' }); return true; }
    jsonReply(res, 200, reply);
    return true;
  }

  // GET /api/mobile/races?maxAgeDays=N — the mobile app's setup-time server-race-scan (see
  // getAvailableRacesForUser's own doc in server/mobile.js for why this is a separate, lean route
  // rather than client-side filtering of GET /api/mobile below). Checked before that route since
  // both are exact-pathname matches with no prefix relationship, order doesn't actually matter
  // between them, but kept together for readability. maxAgeDays is required — a malformed/missing
  // value is a 400, not a silent "no filtering" fallback, since an unfiltered scan is exactly the
  // heavy behavior this route exists to avoid.
  if (pathname === '/api/mobile/races' && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    const parsedMaxAgeDays = Number(maxAgeDays);
    if (!Number.isFinite(parsedMaxAgeDays) || parsedMaxAgeDays <= 0) {
      jsonReply(res, 400, { error: 'maxAgeDays must be a positive number' });
      return true;
    }
    jsonReply(res, 200, getAvailableRacesForUser(username, parsedMaxAgeDays, isAdmin(username)));
    return true;
  }

  // GET /api/mobile/status  —  lightweight "has anything changed" probe for the whole listing
  // (unlike GET /api/mobile/:raceLabel/status above, which is per-race and the requesting
  // user's own folder only). Same owner/admin scoping as GET /api/mobile below, but each
  // device file costs one fs.statSync (mtime+size) instead of a full read+parse — see
  // getMobileRacesStatusForUser's own doc in server/mobile.js. Used by the web app's own
  // background poll (js/views/mobile-files.js) to decide whether the full GET /api/mobile
  // fetch is actually worth making this tick.
  if (pathname === '/api/mobile/status' && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    jsonReply(res, 200, getMobileRacesStatusForUser(username, isAdmin(username), { maxAgeDays: positiveNumberOrNull(maxAgeDays) }));
    return true;
  }

  // GET /api/mobile  — races/devices under mobile/. Own races only, unless admin (all users').
  if (pathname === '/api/mobile' && req.method === 'GET') {
    const username = getAuthUser(req);
    if (!username) { jsonReply(res, 401, { error: 'Unauthorised' }); return true; }
    jsonReply(res, 200, getMobileRacesForUser(username, isAdmin(username)));
    return true;
  }

  return false;
}