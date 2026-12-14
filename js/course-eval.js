'use strict';

// Judges one runner against a parsed course definition (js/course-def.js): which checkpoint positions they
// passed, which they missed, whether that disqualifies them, and how much of their time doesn't count.
// Pure arithmetic over plain data - js/course-bib.js gathers a runner's data from the app state.
//
// visits: { [cp]: [{ ord, secs, tod }] } - every crossing the runner has at each checkpoint, earliest first.
//   ord   a number that orders crossings in time (seconds into the day), compared across checkpoints
//   secs  the elapsed time to that crossing in seconds with every correction applied, or null if unknown
//   tod   its time of day 'HH:MM:SS', for display
//
// The runner must pass each checkpoint position in course order, each after the one before: position k is
// matched to the earliest unused crossing at that checkpoint no earlier than the previous match. So
// s-cp1-cp2-cp3-cp2-f needs a crossing at cp2, then one at cp3, then a second, later one at cp2; touching cp2
// twice without cp3 between misses cp3. A position the operator has granted (the Progress tab's Grant
// button, for a genuine mis-recording at the checkpoint) counts as passed without a time, and doesn't move
// the "no earlier than" mark. Each matched position also carries `excludedBefore`: the excluded seconds
// accumulated by the time that checkpoint is reached, so its cumulative time can be shown net of them.
//
// Time that doesn't count: a number written on a leg of the course (cp2-2-cp3) excludes up to that many
// minutes of that leg - the smaller of the allowance and the leg's actual time - from the runner's total, the
// way SI Timing's "excluded leg with a maximum" does. A leg whose far end is missing, granted, or has no known
// time has no leg time to exclude, so excludes nothing.

/**
 * @param {object} parsed   a parseCourse() result with ok && !empty
 * @param {object} visits   see above
 * @param {object} [opts]
 * @param {Set<string>} [opts.granted]    position keys ('cp#visit') the operator has granted
 * @param {number}      [opts.startSecs]  elapsed seconds at this runner's start (0 unless they started late/early)
 * @param {number|null}[opts.finishSecs]  elapsed seconds at the finish, or null if unknown
 * @returns {{ positions: object[], missing: object[], dsq: boolean, reason: string, excludedSecs: number }}
 */
export function evaluateCourse(parsed, visits, { granted = new Set(), startSecs = 0, finishSecs = null } = {}) {
  const positions = matchPositions(parsed.positions, visits || {}, granted);

  const missing = positions.filter(p => p.status === 'missing').map(p => p.position);

  // The time each node was reached, where known (a granted/missing checkpoint has none).
  const reached = parsed.nodes.map(n => {
    if (n.type === 's') return startSecs;
    if (n.type === 'f') return finishSecs;
    const p = positions[n.position.index];
    return p.status === 'ok' ? p.secs : null;
  });
  let excludedSecs = 0;
  parsed.nodes.forEach((n, i) => {
    if (n.allowanceMin && i > 0) {
      const from = reached[i - 1], to = reached[i];
      if (from != null && to != null) excludedSecs += Math.min(n.allowanceMin * 60, Math.max(0, to - from));
    }
    if (n.type === 'cp') positions[n.position.index].excludedBefore = excludedSecs; // time not counted up to here
  });

  return {
    positions,
    missing,
    dsq: missing.length > 0,
    reason: missing.length ? `Missed ${missing.map(p => p.label).join(', ')}` : '',
    excludedSecs,
  };
}

// Chooses which crossing (if any) each position takes. A plain left-to-right "earliest crossing that is late
// enough" can be led astray when a visit went unrecorded: the one crossing a runner does have at a repeated
// checkpoint would be given to its FIRST visit, leaving everything after it unmatched. So this searches the
// (small) set of assignments for the one with the fewest missing positions, then the fewest granted ones
// (a real crossing is preferred to a grant), trying the earliest crossing first so an ordinary run is the
// first solution found. A runner with an absurd number of crossings falls back to the plain greedy walk.
const SEARCH_LIMIT = 60;
const SEARCH_BUDGET = 20000; // recursion steps; the best found so far stands if a pathological runner exhausts it

function matchPositions(plist, visits, granted) {
  const total = Object.values(visits).reduce((n, l) => n + l.length, 0);
  const cur = [];
  let best = null;
  let steps = 0;

  function rec(i, after, used, missing, grants) {
    if (best && ++steps > SEARCH_BUDGET) return;
    if (i === plist.length) {
      if (!best || missing < best.missing || (missing === best.missing && grants < best.grants)) best = { missing, grants, picks: cur.slice() };
      return;
    }
    if (best && missing > best.missing) return;
    const position = plist[i];
    const list = visits[position.cp] || [];
    const taken = used.get(position.cp) || new Set();
    let tried = false;
    for (let k = 0; k < list.length; k++) {
      if (taken.has(k) || list[k].ord < after) continue;
      tried = true;
      taken.add(k); used.set(position.cp, taken);
      cur[i] = { status: 'ok', crossing: list[k] };
      rec(i + 1, list[k].ord, used, missing, grants);
      taken.delete(k);
      if (total > SEARCH_LIMIT) return; // greedy only
    }
    if (granted.has(position.key)) {
      cur[i] = { status: 'granted' };
      rec(i + 1, after, used, missing, grants + 1);
    } else if (!tried || total <= SEARCH_LIMIT) {
      cur[i] = { status: 'missing' };
      rec(i + 1, after, used, missing + 1, grants);
    }
  }
  rec(0, -Infinity, new Map(), 0, 0);

  return plist.map((position, i) => {
    const pick = best.picks[i];
    if (pick.status === 'ok') return { position, status: 'ok', tod: pick.crossing.tod || '', secs: pick.crossing.secs ?? null };
    return { position, status: pick.status, tod: '', secs: null };
  });
}
