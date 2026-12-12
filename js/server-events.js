'use strict';

import { getSession } from './session.js';

// The browser end of GET /api/mobile/events (server/events.js): one long-lived Server-Sent
// Events stream per tab that tells the Mobile Files page "something changed on the server" the
// moment it does, so the page no longer has to poll to find out. Events are only hints, so this
// module's whole job is to keep one connection alive cheaply and to be honest about whether it
// currently is - while the stream is live the page's server poll slows to a rare backstop, and the
// moment it is not the page falls back to its normal poll. Nothing here can make the page wrong,
// only late.
//
// It reads the response with fetch() and its own small SSE parser rather than EventSource,
// because EventSource cannot send an Authorization header, which would put the token in the URL
// (and so in every server and proxy log). The same stream carries a ": ping" comment every
// heartbeat; any bytes at all - events or pings - feed the watchdog, and WATCHDOG_MS of silence
// means the connection is dead even though nothing errored (the usual way a mobile link or a NAT
// mapping fails), so it is dropped and re-opened.
//
// Reconnects back off from RECONNECT_MIN_MS to RECONNECT_MAX_MS with jitter, and the backoff only
// resets once a connection has stayed live for HEALTHY_AFTER_MS, so a link that connects and
// immediately dies cannot cause a retry storm. A 401 means the login is no longer accepted: the
// state becomes 'unauthorised' and retrying stops until nudge() is called again (after a
// sign-in). States: 'down' (not connected, will retry), 'connecting', 'live', 'unauthorised'.
//
// createServerEvents() is the testable core (every dependency injected); serverEvents is the one
// instance the app uses.

export const WATCHDOG_MS        = 35_000; // a little over two missed 15s heartbeats
export const RECONNECT_MIN_MS   = 1_000;
export const RECONNECT_MAX_MS   = 30_000;
export const HEALTHY_AFTER_MS   = 30_000;
const        TOO_MANY_RETRY_MS  = 30_000; // after a 429

// Incremental SSE parser. feed(text) may be called with arbitrary slices of the stream (a frame
// can be split anywhere, including between "\r" and "\n"); onEvent({event, data}) is called once
// per completed frame, data joined with "\n" when it spans lines. Comment lines (": ...") and
// fields other than event/data are ignored.
export function createSseParser(onEvent) {
  let buffer = '';
  let event = '';
  let data = [];

  function line(text) {
    if (text === '') {
      if (data.length || event) onEvent({ event: event || 'message', data: data.join('\n') });
      event = ''; data = [];
      return;
    }
    if (text.startsWith(':')) return;
    const colon = text.indexOf(':');
    const field = colon < 0 ? text : text.slice(0, colon);
    let value   = colon < 0 ? '' : text.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }

  return {
    feed(chunk) {
      buffer += chunk; // a trailing "\r" is left in the buffer: its "\n" may be next
      let i;
      while ((i = buffer.search(/\r\n|\r(?!$)|\n/)) >= 0) {
        line(buffer.slice(0, i));
        buffer = buffer.slice(i + (buffer.startsWith('\r\n', i) ? 2 : 1));
      }
    },
  };
}

// The next reconnect delay: doubles from RECONNECT_MIN_MS up to RECONNECT_MAX_MS, but starts over
// from the minimum when the connection that just ended had stayed live for HEALTHY_AFTER_MS.
export function nextReconnectDelay(previousMs, liveForMs) {
  if (liveForMs >= HEALTHY_AFTER_MS || !previousMs) return RECONNECT_MIN_MS;
  return Math.min(RECONNECT_MAX_MS, previousMs * 2);
}

const noop = () => {};

export function createServerEvents({
  fetchImpl     = (...a) => fetch(...a),
  getToken      = () => getSession()?.token || null,
  url           = '/api/mobile/events',
  onEvent       = noop,
  onState       = noop,
  now           = () => Date.now(),
  setTimer      = (fn, ms) => setTimeout(fn, ms),
  clearTimer    = (t) => clearTimeout(t),
  random        = Math.random,
  log           = noop,
} = {}) {
  let state = 'down';
  let running = false;           // start() has been called and stop() has not
  let abort = null;              // AbortController for the open request
  let watchdog = null;
  let retryTimer = null;
  let liveSince = 0;
  let delayMs = 0;
  let generation = 0;            // bumped per connection so a stale one's callbacks do nothing
  let usedToken = null;          // the token the current connection (or retry) was made with

  function setState(next) {
    if (next === state) return;
    state = next;
    onState(next);
  }

  function clearTimers() {
    if (watchdog !== null) { clearTimer(watchdog); watchdog = null; }
    if (retryTimer !== null) { clearTimer(retryTimer); retryTimer = null; }
  }

  function armWatchdog(gen) {
    if (watchdog !== null) clearTimer(watchdog);
    watchdog = setTimer(() => {
      if (gen !== generation) return;
      log(`[events] no data for ${WATCHDOG_MS}ms — reconnecting`);
      dropped(gen, 0);
    }, WATCHDOG_MS);
  }

  // The connection [gen] has ended (error, clean close, or watchdog): schedule the next try.
  function dropped(gen, forcedDelayMs = 0) {
    if (gen !== generation) return;
    generation++;
    abort?.abort();
    abort = null;
    if (watchdog !== null) { clearTimer(watchdog); watchdog = null; }
    const liveFor = liveSince ? now() - liveSince : 0;
    liveSince = 0;
    if (!running || state === 'unauthorised') return;
    setState('down');
    delayMs = forcedDelayMs || nextReconnectDelay(delayMs, liveFor);
    const jittered = Math.round(delayMs * (0.8 + random() * 0.4));
    log(`[events] reconnecting in ${jittered}ms`);
    retryTimer = setTimer(() => { retryTimer = null; connect(); }, jittered);
  }

  async function connect() {
    if (!running) return;
    const token = getToken();
    if (!token) { setState('down'); return; } // not signed in: nudge() starts it after sign-in
    const gen = ++generation;
    usedToken = token;
    abort = new AbortController();
    setState('connecting');
    armWatchdog(gen);
    let res;
    try {
      res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: abort.signal });
    } catch {
      dropped(gen);
      return;
    }
    if (gen !== generation) return;
    if (res.status === 401 || res.status === 403) {
      generation++; abort?.abort(); abort = null; clearTimers();
      setState('unauthorised');
      return;
    }
    if (res.status === 429) { dropped(gen, TOO_MANY_RETRY_MS); return; }
    if (!res.ok || !res.body) { dropped(gen); return; }

    const decoder = new TextDecoder();
    const parser = createSseParser(({ event, data }) => {
      if (gen !== generation) return;
      let body = null;
      try { body = data ? JSON.parse(data) : null; } catch { /* not JSON: pass the raw text on */ body = data; }
      if (event === 'hello') {
        liveSince = now();
        setState('live');
        onEvent({ type: 'hello', ...(body && typeof body === 'object' ? body : {}) });
      } else if (event === 'auth-expired') {
        generation++; abort?.abort(); abort = null; clearTimers(); liveSince = 0;
        setState('unauthorised');
      } else if (event === 'mobile') {
        onEvent({ ...(body && typeof body === 'object' ? body : {}), type: 'mobile' });
      }
    });
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (gen !== generation) return;
        if (done) break;
        armWatchdog(gen); // any bytes at all, events and pings alike, prove the link is alive
        parser.feed(decoder.decode(value, { stream: true }));
      }
    } catch {
      // aborted by us, or the link failed mid-stream — handled below either way
    }
    dropped(gen);
  }

  return {
    get state() { return state; },
    // Opens the stream if there is a session and nothing is already open or about to be. Safe to
    // call as often as convenient (every ping, every sign-in, the browser's 'online' event).
    nudge() {
      running = true;
      const token = getToken();
      // Signed out, or signed in as someone else: whatever is open belongs to the old token.
      if (usedToken !== null && token !== usedToken) {
        generation++;
        abort?.abort(); abort = null;
        clearTimers();
        liveSince = 0; usedToken = null;
        setState('down');
      }
      if (!token) return;
      if (state === 'unauthorised') state = 'down'; // a new sign-in may have replaced the rejected token
      if (state === 'live' || state === 'connecting' || retryTimer !== null) return;
      delayMs = 0;
      connect();
    },
    // The browser says the network is back: do not sit out a long backoff, try now.
    reconnectNow() {
      if (!running || state === 'live' || state === 'connecting') return;
      if (retryTimer !== null) { clearTimer(retryTimer); retryTimer = null; }
      delayMs = 0;
      connect();
    },
    stop() {
      running = false;
      generation++;
      abort?.abort(); abort = null;
      clearTimers();
      liveSince = 0;
      setState('down');
    },
  };
}

// The instance the app uses. Handlers are attached with onServerEvent()/onServerEventsState()
// rather than at construction so the Mobile Files page and the header status dot can each
// subscribe without importing one another.
// What the stream's own state means for the header status dot (js/connect.js): live proves the
// server reachable and the login accepted, so show online at once and catch up on any queued
// uploads; down or unauthorised is a reason to ask /api/ping what is really going on; connecting
// says nothing yet. Pure, so the decision is testable apart from the DOM.
export function streamStateAction(state) {
  if (state === 'live') return 'online';
  if (state === 'down' || state === 'unauthorised') return 'ping';
  return 'none';
}

const eventHandlers = new Set();
const stateHandlers = new Set();

export const serverEvents = createServerEvents({
  onEvent: (e) => { for (const h of [...eventHandlers]) h(e); },
  onState: (s) => { for (const h of [...stateHandlers]) h(s); },
});

export function onServerEvent(handler)        { eventHandlers.add(handler);  return () => eventHandlers.delete(handler); }
export function onServerEventsState(handler)  { stateHandlers.add(handler); return () => stateHandlers.delete(handler); }
export const serverEventsLive = () => serverEvents.state === 'live';
