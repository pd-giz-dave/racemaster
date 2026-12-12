'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createSseParser, nextReconnectDelay, createServerEvents,
  WATCHDOG_MS, RECONNECT_MIN_MS, RECONNECT_MAX_MS, HEALTHY_AFTER_MS,
} from '../js/server-events.js';

function parse(chunks) {
  const out = [];
  const p = createSseParser(e => out.push(e));
  for (const c of chunks) p.feed(c);
  return out;
}

describe('createSseParser', () => {
  it('emits one event per blank-line-terminated frame', () => {
    assert.deepEqual(parse(['event: mobile\ndata: {"a":1}\n\nevent: hello\ndata: {}\n\n']), [
      { event: 'mobile', data: '{"a":1}' }, { event: 'hello', data: '{}' },
    ]);
  });
  it('copes with a frame split at any byte', () => {
    const text = 'event: mobile\ndata: {"owner":"x"}\n\n';
    for (let cut = 1; cut < text.length; cut++) {
      assert.deepEqual(parse([text.slice(0, cut), text.slice(cut)]), [{ event: 'mobile', data: '{"owner":"x"}' }], `cut at ${cut}`);
    }
  });
  it('ignores comment lines (the heartbeat) and unknown fields', () => {
    assert.deepEqual(parse([': ping\n\n: ping\n\nid: 7\nretry: 5\nevent: mobile\ndata: 1\n\n']), [{ event: 'mobile', data: '1' }]);
  });
  it('accepts CRLF and joins multi-line data with a newline', () => {
    assert.deepEqual(parse(['event: x\r\ndata: a\r\ndata: b\r\n\r\n']), [{ event: 'x', data: 'a\nb' }]);
  });
  it('copes with CRLF split between the CR and the LF', () => {
    assert.deepEqual(parse(['event: x\r', '\ndata: a\r\n', '\r', '\n']), [{ event: 'x', data: 'a' }]);
  });
  it('defaults the event name to "message"', () => {
    assert.deepEqual(parse(['data: hi\n\n']), [{ event: 'message', data: 'hi' }]);
  });
  it('does not emit a half-received frame', () => {
    assert.deepEqual(parse(['event: mobile\ndata: 1\n']), []);
  });
});

describe('nextReconnectDelay', () => {
  it('starts at the minimum, doubles, and caps', () => {
    let d = nextReconnectDelay(0, 0);
    assert.equal(d, RECONNECT_MIN_MS);
    const seen = [d];
    for (let i = 0; i < 8; i++) { d = nextReconnectDelay(d, 0); seen.push(d); }
    assert.deepEqual(seen.slice(0, 4), [1000, 2000, 4000, 8000]);
    assert.equal(seen.at(-1), RECONNECT_MAX_MS);
  });
  it('starts over after a connection that stayed up long enough', () => {
    assert.equal(nextReconnectDelay(16000, HEALTHY_AFTER_MS), RECONNECT_MIN_MS);
    assert.equal(nextReconnectDelay(16000, HEALTHY_AFTER_MS - 1), RECONNECT_MAX_MS);
  });
});

// A fake clock and a fake network, so every timing rule can be checked without waiting.
function harness({ token = 'tok-1' } = {}) {
  let t = 0;
  const timers = [];
  const connections = [];
  const events = [];
  const states = [];
  const h = {
    token, events, states, connections, nextResponse: null, fetchError: null,
    now: () => t,
    setTimer: (fn, ms) => { const timer = { fn, at: t + ms }; timers.push(timer); return timer; },
    clearTimer: (timer) => { const i = timers.indexOf(timer); if (i >= 0) timers.splice(i, 1); },
    async advance(ms) {
      const target = t + ms;
      for (;;) {
        const due = timers.filter(x => x.at <= target).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1);
        t = due.at;
        due.fn();
        await h.flush();
      }
      t = target;
      await h.flush();
    },
    flush: () => new Promise(r => setImmediate(r)),
    pendingTimers: () => timers.length,
  };
  h.fetchImpl = async (url, opts) => {
    const conn = { url, opts, aborted: false };
    connections.push(conn);
    if (h.fetchError) throw h.fetchError;
    opts.signal.addEventListener('abort', () => {
      conn.aborted = true;
      try { conn.controller?.error(new DOMException('aborted', 'AbortError')); } catch { /* already closed */ }
    });
    const r = h.nextResponse ?? { status: 200 };
    h.nextResponse = null;
    if (r.status !== 200) return { status: r.status, ok: false, body: null, headers: new Headers() };
    const body = new ReadableStream({ start(c) { conn.controller = c; } });
    conn.push = (text) => conn.controller.enqueue(new TextEncoder().encode(text));
    conn.close = () => conn.controller.close();
    return { status: 200, ok: true, body };
  };
  h.client = createServerEvents({
    fetchImpl: h.fetchImpl, getToken: () => h.token, now: h.now, setTimer: h.setTimer, clearTimer: h.clearTimer,
    random: () => 0.5, // jitter factor exactly 1.0
    onEvent: e => events.push(e), onState: s => states.push(s),
  });
  return h;
}
const HELLO = 'event: hello\ndata: {"heartbeatMs":15000}\n\n';

describe('createServerEvents: connecting', () => {
  it('sends the token in the Authorization header, never the URL, and goes live on hello', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    assert.equal(h.connections.length, 1);
    assert.equal(h.connections[0].url, '/api/mobile/events');
    assert.equal(h.connections[0].opts.headers.Authorization, 'Bearer tok-1');
    assert.equal(h.client.state, 'connecting');
    h.connections[0].push(HELLO); await h.flush();
    assert.equal(h.client.state, 'live');
    assert.deepEqual(h.events, [{ type: 'hello', heartbeatMs: 15000 }]);
    assert.deepEqual(h.states, ['connecting', 'live']);
  });

  it('does not connect without a session', async () => {
    const h = harness({ token: null });
    h.client.nudge(); await h.flush();
    assert.equal(h.connections.length, 0);
    assert.equal(h.client.state, 'down');
  });

  it('delivers mobile events with their fields', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    h.connections[0].push(HELLO + 'event: mobile\ndata: {"t":"mobile","owner":"a","race":"r","what":"device","device":"p"}\n\n');
    await h.flush();
    assert.deepEqual(h.events.at(-1), { t: 'mobile', owner: 'a', race: 'r', what: 'device', device: 'p', type: 'mobile' });
  });

  it('a second nudge while connecting, live or waiting to retry opens nothing new', async () => {
    const h = harness();
    h.client.nudge(); h.client.nudge(); await h.flush();
    assert.equal(h.connections.length, 1);
    h.connections[0].push(HELLO); await h.flush();
    h.client.nudge(); await h.flush();
    assert.equal(h.connections.length, 1);
    h.connections[0].close(); await h.flush();
    assert.equal(h.client.state, 'down');
    h.client.nudge(); await h.flush();
    assert.equal(h.connections.length, 1, 'a retry is already scheduled');
  });
});

describe('createServerEvents: staying alive on a flaky link', () => {
  it('keeps the connection while bytes (pings) keep arriving, and drops it after WATCHDOG_MS of silence', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    h.connections[0].push(HELLO); await h.flush();
    for (let i = 0; i < 4; i++) {
      await h.advance(WATCHDOG_MS - 5000);
      h.connections[0].push(': ping\n\n'); await h.flush();
    }
    assert.equal(h.client.state, 'live');
    await h.advance(WATCHDOG_MS + 1);
    assert.equal(h.client.state, 'down');
    assert.equal(h.connections[0].aborted, true);
  });

  it('reconnects after the backoff delay, and the stream is live again on hello', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    h.connections[0].push(HELLO); await h.flush();
    h.connections[0].close(); await h.flush();
    assert.equal(h.client.state, 'down');
    await h.advance(RECONNECT_MIN_MS - 1);
    assert.equal(h.connections.length, 1);
    await h.advance(2);
    assert.equal(h.connections.length, 2);
    h.connections[1].push(HELLO); await h.flush();
    assert.equal(h.client.state, 'live');
  });

  it('backs off 1s, 2s, 4s while connections keep dying young', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    const delays = [];
    for (let i = 0; i < 4; i++) {
      const before = h.connections.length;
      h.connections[before - 1].push(HELLO); await h.flush();
      h.connections[before - 1].close(); await h.flush();
      let waited = 0;
      while (h.connections.length === before) { await h.advance(500); waited += 500; }
      delays.push(waited);
    }
    assert.deepEqual(delays, [1000, 2000, 4000, 8000]);
  });

  it('starts the backoff over after a connection that stayed live', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    h.connections[0].push(HELLO); await h.flush();
    h.connections[0].close(); await h.flush();
    await h.advance(1000);              // reconnect 1 (1s)
    h.connections[1].push(HELLO); await h.flush();
    h.connections[1].close(); await h.flush();
    await h.advance(2000);              // reconnect 2 (2s)
    h.connections[2].push(HELLO); await h.flush();
    await h.advance(HEALTHY_AFTER_MS + 1000);
    h.connections[2].push(': ping\n\n'); await h.flush();
    h.connections[2].close(); await h.flush();
    await h.advance(RECONNECT_MIN_MS - 1);
    assert.equal(h.connections.length, 3);
    await h.advance(2);
    assert.equal(h.connections.length, 4, 'back to the 1s delay, not 4s');
  });

  it('retries when the request itself fails', async () => {
    const h = harness();
    h.fetchError = new TypeError('Failed to fetch');
    h.client.nudge(); await h.flush();
    assert.equal(h.client.state, 'down');
    h.fetchError = null;
    await h.advance(RECONNECT_MIN_MS + 1);
    assert.equal(h.connections.length, 2);
  });

  it('retries after a server error status', async () => {
    const h = harness();
    h.nextResponse = { status: 502 };
    h.client.nudge(); await h.flush();
    assert.equal(h.client.state, 'down');
    await h.advance(RECONNECT_MIN_MS + 1);
    assert.equal(h.connections.length, 2);
  });

  it('waits at least 30s after a 429 (too many streams)', async () => {
    const h = harness();
    h.nextResponse = { status: 429 };
    h.client.nudge(); await h.flush();
    await h.advance(29_000);
    assert.equal(h.connections.length, 1);
    await h.advance(2_000);
    assert.equal(h.connections.length, 2);
  });

  it('reconnectNow() skips a pending backoff (the browser said it is back online)', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    h.connections[0].push(HELLO); await h.flush();
    h.connections[0].close(); await h.flush();
    h.client.reconnectNow(); await h.flush();
    assert.equal(h.connections.length, 2);
  });
});

describe('createServerEvents: logins', () => {
  it('goes unauthorised on 401 and stops retrying', async () => {
    const h = harness();
    h.nextResponse = { status: 401 };
    h.client.nudge(); await h.flush();
    assert.equal(h.client.state, 'unauthorised');
    await h.advance(120_000);
    assert.equal(h.connections.length, 1);
    assert.equal(h.pendingTimers(), 0);
  });

  it('tries again on the next nudge (a fresh sign-in may have fixed the token)', async () => {
    const h = harness();
    h.nextResponse = { status: 401 };
    h.client.nudge(); await h.flush();
    h.token = 'tok-2';
    h.client.nudge(); await h.flush();
    assert.equal(h.connections.length, 2);
    assert.equal(h.connections[1].opts.headers.Authorization, 'Bearer tok-2');
  });

  it('goes unauthorised and aborts when the server says the session expired', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    h.connections[0].push(HELLO + 'event: auth-expired\ndata: {}\n\n'); await h.flush();
    assert.equal(h.client.state, 'unauthorised');
    assert.equal(h.connections[0].aborted, true);
    await h.advance(120_000);
    assert.equal(h.connections.length, 1);
  });

  it('closes the old connection and opens a new one when a different user signs in', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    h.connections[0].push(HELLO); await h.flush();
    h.token = 'tok-other';
    h.client.nudge(); await h.flush();
    assert.equal(h.connections[0].aborted, true);
    assert.equal(h.connections.length, 2);
    assert.equal(h.connections[1].opts.headers.Authorization, 'Bearer tok-other');
  });

  it('closes the connection and stays closed when the user signs out', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    h.connections[0].push(HELLO); await h.flush();
    h.token = null;
    h.client.nudge(); await h.flush();
    assert.equal(h.connections[0].aborted, true);
    assert.equal(h.client.state, 'down');
    assert.equal(h.connections.length, 1);
  });

  it('stop() aborts the connection and cancels every pending retry', async () => {
    const h = harness();
    h.client.nudge(); await h.flush();
    h.connections[0].close(); await h.flush();
    h.client.stop(); await h.flush();
    await h.advance(120_000);
    assert.equal(h.connections.length, 1);
    assert.equal(h.pendingTimers(), 0);
  });
});
