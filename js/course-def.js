'use strict';

// The text course definition from Event Settings (ToDo.MD "Race details to mimic SI wrt course CPs" and
// "Some issues with the Trigs race"): one short string per course describing the checkpoints a runner
// must pass, in order, and any time that doesn't count. Pure parsing and validation, no state.
//
//   s-cp1-cp2-2-cp3-cp4-cp3-2-cp2-cp5-f
//
// Tokens are joined by '-', case and spaces are ignored:
//   s        the start (first token, only there)
//   f        the finish (last token, only there)
//   cpN      checkpoint N (a positive whole number)
//   N        a bare number: up to N minutes of the leg between the two checkpoints either side of it do not
//            count towards the runner's time (a road crossing, say - SI Timing's "leg excluded from total
//            time" with a maximum allowance). Written between two nodes: cp2-2-cp3 allows up to 2 minutes on
//            the leg from cp2 to cp3.
// A checkpoint may appear more than once (an out-and-back section) as long as another checkpoint comes in
// between: 1-2-1 is valid, 1-1 is not. A checkpoint nobody staffs is simply left out - nothing records it,
// so nothing can be required of it. An empty string means no course is defined: checkpoint records are
// optional and purely for safety, as before.
//
// parseCourse(text) returns
//   { ok: true,  empty: true,  nodes: [], positions: [] }                       for an empty definition
//   { ok: true,  empty: false, nodes, positions }
//   { ok: false, error }                                                        with a message naming the token
// nodes: every s / cp / f in order, each { type: 's'|'cp'|'f', cp?, allowanceMin } where allowanceMin is the
// number of minutes excluded on the leg that ARRIVES at this node (0 for none). positions: just the
// checkpoint nodes, each { cp, visit, of, key, label, index } - `visit` which time (1-based) this checkpoint
// is passed, `of` how many times it is passed in all, `key` 'cp#visit' (a stable column/grant id) and `label`
// 'CP2' for a checkpoint passed once, 'CP2(1)', 'CP2(2)' for one passed more than once.
// courseSummary(text) is the one-line description shown on the Home page.

const MAX_ALLOWANCE_MIN = 999;

export const COURSE_SYNTAX_EXAMPLE = 's-cp1-cp2-2-cp3-cp4-cp3-2-cp2-cp5-f';

function fail(error) { return { ok: false, error }; }

export function positionKey(cp, visit) { return `${+cp}#${+visit || 1}`; }

export function parseCourse(text) {
  const src = String(text ?? '').trim();
  if (!src) return { ok: true, empty: true, nodes: [], positions: [] };

  const raw = src.split('-').map(t => t.trim());
  if (raw.some(t => t === '')) return fail('There is an empty step: look for two dashes in a row, or a dash at either end.');

  const nodes = [];
  let pendingMin = 0;      // minutes written since the last node, waiting for the next one
  let pendingToken = '';
  for (let i = 0; i < raw.length; i++) {
    const tok = raw[i];
    const t = tok.toLowerCase();
    let node = null;
    if (t === 's') {
      if (i !== 0) return fail(`"${tok}" (the start) can only be the first step.`);
      node = { type: 's' };
    } else if (t === 'f') {
      if (i !== raw.length - 1) return fail(`"${tok}" (the finish) can only be the last step.`);
      node = { type: 'f' };
    } else if (/^cp\d+$/.test(t)) {
      const cp = +t.slice(2);
      if (cp < 1) return fail(`"${tok}": checkpoint numbers start at 1.`);
      node = { type: 'cp', cp };
    } else if (/^\d+$/.test(t)) {
      if (i === 0 || i === raw.length - 1) return fail(`"${tok}": a number of minutes has to sit between two steps.`);
      if (pendingToken) return fail(`"${pendingToken}-${tok}": two numbers of minutes in a row - one is enough.`);
      const min = +t;
      if (min < 1 || min > MAX_ALLOWANCE_MIN) return fail(`"${tok}": minutes excluded must be between 1 and ${MAX_ALLOWANCE_MIN}.`);
      pendingMin = min;
      pendingToken = tok;
      continue;
    } else {
      return fail(`"${tok}" isn't understood. Use s, f, cp1, cp2... and numbers of minutes, joined by dashes.`);
    }
    node.allowanceMin = pendingMin;
    pendingMin = 0; pendingToken = '';
    nodes.push(node);
  }
  if (nodes[0].type !== 's') return fail('A course must start with s.');
  if (nodes[nodes.length - 1].type !== 'f') return fail('A course must end with f.');

  // The same checkpoint straight after itself (cp1-cp1, or cp1-2-cp1 with minutes between) isn't a
  // second visit: another checkpoint has to be passed in between.
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    if (a.type === 'cp' && b.type === 'cp' && a.cp === b.cp) {
      return fail(`CP${a.cp} can't follow itself directly: another checkpoint has to be visited in between.`);
    }
  }

  const totals = new Map();
  for (const n of nodes) if (n.type === 'cp') totals.set(n.cp, (totals.get(n.cp) || 0) + 1);
  const seen = new Map();
  const positions = [];
  nodes.forEach((n, nodeIndex) => {
    if (n.type !== 'cp') return;
    const visit = (seen.get(n.cp) || 0) + 1;
    seen.set(n.cp, visit);
    const of = totals.get(n.cp);
    const position = { cp: n.cp, visit, of, key: positionKey(n.cp, visit), label: of > 1 ? `CP${n.cp}(${visit})` : `CP${n.cp}`, index: positions.length, nodeIndex };
    n.position = position;
    positions.push(position);
  });
  return { ok: true, empty: false, nodes, positions };
}

// One line saying what a course definition amounts to, for the Home page's Event Details: the text itself and
// how many checkpoint positions it asks for ("s-cp1-cp2-f (2 checkpoints)"), or '' when no course is set. A
// stored string that no longer parses (Save refuses those, so only an older dataset could hold one) is shown
// with a "not valid" note rather than hidden, so it isn't mistaken for a working course.
export function courseSummary(text) {
  const t = String(text ?? '').trim();
  if (!t) return '';
  const p = parseCourse(t);
  if (!p.ok) return `${t} (not valid)`;
  const n = p.positions.length;
  return `${t} (${n === 0 ? 'no checkpoints' : n === 1 ? '1 checkpoint' : `${n} checkpoints`})`;
}
