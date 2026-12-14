'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { parseCourse } from '../js/course-def.js';
import { evaluateCourse } from '../js/course-eval.js';

// js/course-eval.js: matching a runner's checkpoint crossings to a course definition, DSQ, and the
// excluded time.

const at = (secs, tod = '') => ({ ord: secs, secs, tod: tod || `t${secs}` });
const TRIGS = parseCourse('s-cp1-cp2-2-cp3-cp4-cp3-2-cp2-cp5-f');

// A runner who passes every position, with a 90s wait at each of the two allowance legs.
function fullRun() {
  return {
    1: [at(600)], 2: [at(1200), at(3000)], 3: [at(1290), at(2400)], 4: [at(1800)], 5: [at(3600)],
  };
}

describe('course-eval.js: evaluateCourse', () => {
  it('passes a runner who visits every position in order, matching repeat visits to the right crossing', () => {
    const r = evaluateCourse(TRIGS, fullRun(), { finishSecs: 4000 });
    assert.equal(r.dsq, false);
    assert.deepEqual(r.positions.map(p => p.status), Array(7).fill('ok'));
    assert.deepEqual(r.positions.map(p => p.secs), [600, 1200, 1290, 1800, 2400, 3000, 3600]);
  });

  it('a missed checkpoint is a DSQ, naming it', () => {
    const v = fullRun();
    v[4] = [];
    const r = evaluateCourse(TRIGS, v, { finishSecs: 4000 });
    assert.equal(r.dsq, true);
    assert.equal(r.reason, 'Missed CP4');
    assert.deepEqual(r.missing.map(p => p.label), ['CP4']);
  });

  it('a repeat visit that never happened is missed, naming which visit', () => {
    const v = fullRun();
    v[2] = [at(1200)]; // never came back through cp2
    const r = evaluateCourse(TRIGS, v, { finishSecs: 4000 });
    assert.equal(r.reason, 'Missed CP2(2)');
  });

  it('crossings out of order do not count: each match has to come after the one before', () => {
    // cp3 seen only BEFORE cp2 (the runner went 1,3,2,...): cp3(1) is missing.
    const v = { 1: [at(600)], 2: [at(1500)], 3: [at(1200)], 4: [], 5: [at(3600)] };
    const r = evaluateCourse(parseCourse('s-cp1-cp2-cp3-f'), v);
    assert.deepEqual(r.missing.map(p => p.label), ['CP3']);
  });

  it('s-cp1-cp2-cp3-cp2-f needs a second, later cp2 after cp3', () => {
    const course = parseCourse('s-cp1-cp2-cp3-cp2-f');
    const ok = evaluateCourse(course, { 1: [at(100)], 2: [at(200), at(400)], 3: [at(300)] });
    assert.equal(ok.dsq, false);
    // two cp2 sightings but cp3 only between them is what's required; both before cp3 misses cp3 and the repeat
    const bad = evaluateCourse(course, { 1: [at(100)], 2: [at(200), at(250)], 3: [at(300)] });
    assert.deepEqual(bad.missing.map(p => p.label), ['CP2(2)']);
  });

  it('a granted position counts as passed, and the missing flag clears', () => {
    const v = fullRun();
    v[4] = [];
    const r = evaluateCourse(TRIGS, v, { granted: new Set(['4#1']), finishSecs: 4000 });
    assert.equal(r.dsq, false);
    assert.equal(r.positions[3].status, 'granted');
  });

  it('a grant does not stop a later crossing being matched', () => {
    const v = fullRun();
    v[3] = [at(2400)]; // cp3 first visit unrecorded
    const r = evaluateCourse(TRIGS, v, { granted: new Set(['3#1']), finishSecs: 4000 });
    assert.equal(r.dsq, false);
    assert.equal(r.positions[4].secs, 2400); // cp3(2) still matched to its own crossing
  });

  it('a granted position is only used where it is needed: a real crossing wins', () => {
    const r = evaluateCourse(TRIGS, fullRun(), { granted: new Set(['4#1']), finishSecs: 4000 });
    assert.equal(r.positions[3].status, 'ok');
  });

  describe('excluded time', () => {
    it('excludes the smaller of the allowance and the actual leg time, per allowance leg', () => {
      // cp2->cp3 leg 90s (< 2 min allowance): 90s. cp3(2)->cp2(2) leg 600s (> 2 min): 120s.
      const r = evaluateCourse(TRIGS, fullRun(), { finishSecs: 4000 });
      assert.equal(r.excludedSecs, 90 + 120);
    });

    it('excludes nothing when the leg\'s far end is missing or has no time', () => {
      const v = fullRun();
      v[3] = [at(2400)]; // cp3(1) missing: cp2->cp3 leg has no time
      const r = evaluateCourse(TRIGS, v, { finishSecs: 4000 });
      assert.equal(r.excludedSecs, 120);
    });

    it('excludes nothing for a crossing whose elapsed time is unknown', () => {
      const v = fullRun();
      v[3] = [{ ord: 1290, secs: null, tod: 'x' }, at(2400)];
      assert.equal(evaluateCourse(TRIGS, v, { finishSecs: 4000 }).excludedSecs, 120);
    });

    it('allowances beside the start and finish use the start and finish times', () => {
      const course = parseCourse('s-2-cp1-3-f');
      const r = evaluateCourse(course, { 1: [at(300)] }, { startSecs: 0, finishSecs: 400 });
      assert.equal(r.excludedSecs, 120 + 100); // 300s leg capped at 120, 100s leg under its 180 cap
    });

    it('a negative or zero leg excludes nothing', () => {
      const r = evaluateCourse(parseCourse('s-cp1-5-cp2-f'), { 1: [at(500)], 2: [at(500)] });
      assert.equal(r.excludedSecs, 0);
    });
  });

  it('with no crossings at all every position is missing', () => {
    const r = evaluateCourse(TRIGS, {});
    assert.equal(r.missing.length, 7);
    assert.equal(r.dsq, true);
  });
});
