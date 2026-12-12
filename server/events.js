'use strict';

import { EVENTS_HEARTBEAT_MS } from './config.js';
import { jsonReply } from './http-utils.js';

// Live change notifications for the web app (GET /api/mobile/events, a Server-Sent Events stream):
// the server tells an open browser the moment something under mobile/ changes, so the Mobile
// Files page no longer has to poll to find out. Events are only HINTS - {"t":"mobile","owner",
// "race","what","device"} says "go and look", never carries data - because the browser can always
// rediscover the truth with a normal fetch. That is what makes the stream safe to lose: a dropped
// connection, a proxy that buffers it, or a missed event costs latency, never correctness; the
// client re-checks on every (re)connect and keeps a slow backstop poll (js/server-events.js).
//
// This module is the in-memory registry of open streams plus the two things that touch it:
// publishMobileChange() (called by server/mobile.js and the delete route after a write succeeds)
// and openEventStream() (called by the route after authenticating). One process, nothing
// persisted; a restart simply drops every stream and each browser reconnects.
//
// A stream hears an owner's changes only if it belongs to that owner or to an admin - the same
// rule GET /api/mobile/status applies - so nobody learns that a race they cannot list exists.
// A comment line (": ping") goes out every EVENTS_HEARTBEAT_MS so a proxy or tunnel never sees an
// idle connection and the client can tell a live stream from a silently dead one; each beat also
// re-checks the session and ends the stream with an auth-expired event once it has lapsed.

export const MAX_STREAMS_PER_USER = 5;
export const MAX_STREAMS_TOTAL    = 50;
// A client that cannot keep up (a stuck connection nobody has noticed yet) must not make the
// server buffer without limit: past this much unsent data the stream is dropped and the client
// reconnects and re-syncs.
export const MAX_BUFFERED_BYTES   = 64 * 1024;

const streams = new Set(); // { username, admin, res, end }

export function openStreamCount(username = null) {
  if (username === null) return streams.size;
  let n = 0;
  for (const s of streams) if (s.username === username) n++;
  return n;
}

function send(stream, text) {
  try {
    if (stream.res.writableLength > MAX_BUFFERED_BYTES) { stream.end(); return; }
    stream.res.write(text);
  } catch { stream.end(); }
}

// Tells every stream allowed to see [owner]'s races that something changed. [what] is one of
// 'device' | 'progress' | 'beacons' | 'adoptions' | 'delete'; [device] is set when it applies.
export function publishMobileChange(owner, raceLabel, what, device = null) {
  if (streams.size === 0) return;
  const body = { t: 'mobile', owner, race: raceLabel, what };
  if (device) body.device = device;
  const text = `event: mobile\ndata: ${JSON.stringify(body)}\n\n`;
  for (const s of [...streams]) {
    if (s.admin || s.username === owner) send(s, text);
  }
}

// Opens the stream for an already-authenticated request. [stillValid] is asked on every heartbeat
// and returns false once the session has expired. Replies 429 (and opens nothing) past the caps.
export function openEventStream(req, res, username, admin, stillValid) {
  if (streams.size >= MAX_STREAMS_TOTAL || openStreamCount(username) >= MAX_STREAMS_PER_USER) {
    res.setHeader('Retry-After', '30');
    jsonReply(res, 429, { error: 'Too many open event streams' });
    return false;
  }
  // No idle timeout on this one socket, and no Nagle delay on tiny writes.
  req.socket.setTimeout(0);
  req.socket.setNoDelay(true);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no', // tell nginx-style proxies not to hold the stream back
  });

  let ended = false;
  const stream = {
    username, admin, res,
    end() {
      if (ended) return;
      ended = true;
      clearInterval(timer);
      streams.delete(stream);
      try { res.end(); } catch { /* already gone */ }
    },
  };
  const timer = setInterval(() => {
    if (!stillValid()) {
      try { res.write('event: auth-expired\ndata: {}\n\n'); } catch { /* closing anyway */ }
      stream.end();
      return;
    }
    send(stream, ': ping\n\n');
  }, EVENTS_HEARTBEAT_MS);
  timer.unref?.();

  streams.add(stream);
  res.on('close', stream.end);
  // The first bytes out: the browser's fetch has resolved on headers alone, but a proxy may hold
  // those back until there is a body, so say hello at once (it also tells the client it is live).
  send(stream, `event: hello\ndata: ${JSON.stringify({ heartbeatMs: EVENTS_HEARTBEAT_MS })}\n\n`);
  return true;
}

// Ends every open stream. For tests, and for a clean shutdown.
export function closeAllEventStreams() {
  for (const s of [...streams]) s.end();
}
