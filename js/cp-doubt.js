'use strict';

import { state } from './state.js';
import { COURSE } from './constants.js';
import { ciEq, timeToSeconds } from './utils.js';
import { getEntry } from './entries.js';
import { courseSlots } from './course-bib.js';
import { getCpHeard } from './cp-heard.js';

// Which checkpoints a closed runner's splits slip should print as "???" instead of leaving them off
// (ToDo.MD "when a bib is closed a missed CP is only meaningful if that CP has had regular updates").
//
// A checkpoint with no time for a runner who went on past it can mean they missed it, or that the phone at
// that checkpoint hasn't got its data back to this browser yet. It is only a real miss once everything that
// phone recorded around the time the runner would have passed has arrived. A phone's lines arrive in order
// and it sends a Ping heartbeat every minute or so, so "the newest line held from that checkpoint's phone is
// stamped after the moment the runner would have been there" proves it (js/cp-heard.js keeps that figure).
// Until then the slip prints ??? against the checkpoint, to give the runner the benefit of the doubt.
//
// The moment they would have been there is predicted from their TIME NEIGHBOURS: the runners on the same
// course who reached the checkpoint before it (the one the runner was last recorded at) at a similar time
// and who have been recorded at the missing checkpoint. If the runner kept the same pace they would arrive
// about as far from each of them as they were at the earlier point, so each neighbour gives a predicted
// arrival (their time there plus the runner's gap to them before) and the median of the nearest few is used.
// A grace is added before the absence counts as a miss, because a runner who bonks can be far slower than their
// neighbours: it is CP_HEARD_GRACE_RATIO (50%) of the neighbours' own time over that stretch, so a long leg
// gets a long grace and a short one a short grace, never less than CP_HEARD_MIN_GRACE_SECS (about a Ping).
// If the others have arrived and the runner has not by then, it is likely the checkpoint was missed.
// With no neighbour recorded at the checkpoint yet, the runner's own times either side stand in (halfway
// between them, with the same ratio of that span as grace). Either way it never waits past the runner's next
// recorded time: once the checkpoint has been heard from after that they were certainly through it.
//
// doubtfulKeys() is the pure core (stops in course order -> the keys in doubt); doubtfulCps() gathers
// the runner's stops from the app's data and is what the slip data builder (js/splits-slip-data.js) calls.

export const CP_HEARD_GRACE_RATIO = 0.5;
export const CP_HEARD_MIN_GRACE_SECS = 120;
export const CP_NEIGHBOURS = 4; // how many runners nearest in time at the earlier point are used

const TOD = /^\d{2}:\d{2}:\d{2}/;
const secsOf = t => (typeof t === 'string' && TOD.test(t) ? timeToSeconds(t) : null);

function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// stops: [{ key, cp, tod, candidate }] in course order, start and finish included as stops with cp null and
// never candidates; tod is time of day in seconds or null; candidate marks a stop with no crossing that the
// runner went on past (or finished beyond). heard: { '<cp>': seconds } the newest line held per checkpoint.
// neighbourFor(prev, stop): { predicted, leg } in seconds from the runner's time neighbours (see above), or
// null when none has been recorded at the stop. Returns the keys of the stops still in doubt.
export function doubtfulKeys(stops, heard, neighbourFor = () => null, ratio = CP_HEARD_GRACE_RATIO, minGrace = CP_HEARD_MIN_GRACE_SECS) {
  const out = [];
  stops.forEach((s, i) => {
    if (!s.candidate) return;
    let prev = null, next = null;
    for (let j = i - 1; j >= 0 && !prev; j--) if (stops[j].tod != null) prev = stops[j];
    for (let j = i + 1; j < stops.length && !next; j++) if (stops[j].tod != null) next = stops[j];
    let required = null; // how far the checkpoint's phones must have been heard from to prove the miss
    const nb = prev ? neighbourFor(prev, s) : null;
    if (nb) {
      required = nb.predicted + Math.max(minGrace, ratio * nb.leg);
      if (next) required = Math.min(required, Math.max(next.tod, nb.predicted)); // through it by their next recorded time
    } else if (prev && next) {
      const span = next.tod - prev.tod; // no neighbour at the stop yet: halfway between their own times either side
      required = Math.min(prev.tod + span / 2 + Math.max(minGrace, ratio * span), Math.max(next.tod, prev.tod));
    } else if (prev || next) {
      required = (prev || next).tod + minGrace; // all that is known: they were by here no later than this
    }
    const newest = heard[s.cp];
    if (required == null || newest == null || newest < required) out.push(s.key);
  });
  return out;
}

// The keys (the slip's checkpoint keys: a CP number, or 'cp#visit' on a defined course) of the checkpoints
// to print as ??? for this bib. finished: whether the runner has a finish; startTod / finishTod: their
// 'HH:MM:SS' start and finish times of day when known. An empty Set when nothing is in doubt.
export function doubtfulCps(bib, { finished = false, startTod = '', finishTod = '' } = {}) {
  const entry = getEntry(bib);
  if (!entry) return new Set();
  const course = entry.course || COURSE.SENIORS;
  const heardTod = getCpHeard();
  const heard = {};
  for (const cp of Object.keys(heardTod)) { const v = secsOf(heardTod[cp]); if (v != null) heard[cp] = v; }

  const sameCourse = row => ciEq(getEntry(+row.bibNumber)?.course || COURSE.SENIORS, course);
  const mine = state.mobileCheckpoints.find(r => +r.bibNumber === +bib) || null;
  const todOf = (row, cp) => secsOf(row?.cpTimesOfDay?.[cp]);

  const slots = courseSlots(bib, finished);
  let mid;
  if (slots) {
    mid = Object.entries(slots).map(([key, s]) => ({
      key, cp: String(key).split('#')[0], visit: +(String(key).split('#')[1] || 1),
      tod: secsOf(s.tod), candidate: s.status === 'missing' && !!s.grantable,
    }));
  } else {
    // No course definition: the checkpoints this course's other runners have been seen at, in number order.
    // Candidate: none for this runner and they went on past it (or finished).
    const others = state.mobileCheckpoints.filter(r => +r.bibNumber !== +bib && sameCourse(r));
    const numbers = [...new Set(others.flatMap(r => Object.keys(r.cpTimes || {})))].map(Number).sort((a, b) => a - b);
    const mineTimes = mine?.cpTimes || {};
    const maxReached = Math.max(-1, ...Object.keys(mineTimes).map(Number));
    mid = numbers.map(n => ({
      key: n, cp: String(n), visit: 1, tod: todOf(mine, n),
      candidate: mineTimes[n] === undefined && (finished || n < maxReached),
    }));
  }

  const stops = [
    { key: 'start', cp: null, tod: secsOf(startTod), candidate: false },
    ...mid,
    { key: 'finish', cp: null, tod: finished ? secsOf(finishTod) : null, candidate: false },
  ];

  // The runner's time neighbours at `stop`: other runners on the course recorded at both the checkpoint the
  // runner was last at (prev) and `stop`, the CP_NEIGHBOURS nearest in time to the runner at prev. Each says
  // where the runner should be if the gap between them held: their time at stop plus the runner's lead or lag
  // to them at prev. Returns the median of that and of their time over the leg. null for a stretch that starts
  // at the start or the finish, or a repeat visit (the neighbours' first-visit times aren't comparable), or
  // when nobody comparable has been recorded at the stop.
  const neighbourFor = (prev, stop) => {
    if (prev.cp == null || stop.visit !== 1 || prev.visit !== 1) return null;
    const near = [];
    for (const r of state.mobileCheckpoints) {
      if (+r.bibNumber === +bib || !sameCourse(r)) continue;
      const a = todOf(r, prev.cp), b = todOf(r, stop.cp);
      if (a == null || b == null || b <= a) continue;
      near.push({ gap: Math.abs(a - prev.tod), predicted: b + (prev.tod - a), leg: b - a });
    }
    if (!near.length) return null;
    near.sort((x, y) => x.gap - y.gap);
    const use = near.slice(0, CP_NEIGHBOURS);
    return { predicted: median(use.map(n => n.predicted)), leg: median(use.map(n => n.leg)) };
  };

  return new Set(doubtfulKeys(stops, heard, neighbourFor).filter(k => k !== 'start' && k !== 'finish'));
}
