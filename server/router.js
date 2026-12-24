'use strict';

import { jsonReply, sendBody, PayloadTooLargeError, UnsupportedEncodingError, BadBodyError } from './http-utils.js';
import { acceptsGzip } from './compress.js';
import { PORT } from './config.js';
import { handleAuthRoutes } from './routes/auth.js';
import { handleDatasetRoutes } from './routes/datasets.js';
import { handleMobileRoutes } from './routes/mobile.js';
import { handleAppUpdateRoutes } from './routes/app-updates.js';
import { handleUserRoutes } from './routes/users.js';
import { handleResultsRoutes } from './routes/results.js';
import { handleStaticRoutes } from './routes/static.js';

// Top-level HTTP request dispatcher — the single handler passed to http.createServer() in
// server.js. Delegates to each route module in turn, falling through to the next on a false
// return (see http-utils.js's "Returns true if ... handled" convention each one follows).

// Route groups are tried in this exact order — datasets/mobile/users/results/static are each
// internally ordered the same way the original single-file handler was (e.g. the progress POST
// route in routes/mobile.js is checked before the general mobile POST route it would otherwise
// be swallowed by), so preserving THIS top-level order matters just as much as preserving each
// group's own internal order.
export async function route(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const { pathname } = url;
  const force = url.searchParams.get('force') === 'true';
  const since = url.searchParams.get('since');
  const maxAgeDays = url.searchParams.get('maxAgeDays');
  res.gzipOk = acceptsGzip(req); // replies of a useful size are gzipped for a client that takes it (http-utils sendBody)

  try {
    // GET /api/ping  — liveness check, no auth. `sink: true` is this server's own explicit
    // "I am a genuine data destination" declaration — mobile-sync data pushed here (see
    // POST /api/mobile/:raceLabel) is what the Android app's own sync coloring treats as
    // fully confirmed (green), same status a phone's local WiFi server
    // gets when the web app acks a pull (LocalHttpServer.kt's WEB_APP_WIFI_TARGET_ID, isSink = true).
    //
    // `nowMs` is this server's clock (ms since the epoch) read as the request is handled: the mobile app
    // uses it as its time reference (clocksync/, NTP-style: offset = nowMs - the midpoint of its own
    // send/receive instants), so every phone is corrected to this one clock whatever its own is doing.
    // That makes this host's clock the reference for the whole fleet, so it must itself be NTP-synced.
    // Never cached: a stale time would be worse than none.
    if (pathname === '/api/ping' && req.method === 'GET') {
      sendBody(res, 200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        JSON.stringify({ ok: true, sink: true, nowMs: Date.now() }), { compress: false });
      return;
    }

    if (await handleAuthRoutes(req, res, pathname))               return;
    if (await handleDatasetRoutes(req, res, pathname, force))     return;
    if (await handleMobileRoutes(req, res, pathname, since, maxAgeDays)) return;
    if (await handleAppUpdateRoutes(req, res, pathname, url.searchParams)) return;
    if (await handleUserRoutes(req, res, pathname))                return;
    if (await handleResultsRoutes(req, res, pathname))             return;
    await handleStaticRoutes(req, res, pathname);

  } catch (e) {
    if (e instanceof PayloadTooLargeError) {
      res.writeHead(413, { 'Content-Type': 'application/json', 'Connection': 'close' });
      res.end(JSON.stringify({ error: 'Request body too large' }));
      res.on('finish', () => req.destroy()); // stop the sender streaming the rest of it
      return;
    }
    if (e instanceof UnsupportedEncodingError || e instanceof BadBodyError) { jsonReply(res, e.status, { error: e.message }); return; }
    console.error('Request error:', e.message);
    jsonReply(res, 500, { error: 'Server error' });
  }
}