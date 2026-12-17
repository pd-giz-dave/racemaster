'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { parseCourse, positionKey, courseSummary, COURSE_SYNTAX_EXAMPLE } from '../js/course-def.js';

// js/course-def.js: the text course definition, e.g. s-cp1-cp2-2-cp3-cp4-cp3-2-cp2-cp5-f.

describe('course-def.js: parseCourse', () => {
  it('an empty definition is valid and means no course is defined', () => {
    for (const t of ['', '   ', null, undefined]) {
      const r = parseCourse(t);
      assert.deepEqual([r.ok, r.empty, r.positions.length], [true, true, 0]);
    }
  });

  it('parses the Trigs example: order, visits and the minutes excluded on each leg', () => {
    const r = parseCourse(COURSE_SYNTAX_EXAMPLE);
    assert.equal(r.ok, true);
    assert.deepEqual(r.nodes.map(n => n.type === 'cp' ? `cp${n.cp}` : n.type), ['s', 'cp1', 'cp2', 'cp3', 'cp4', 'cp3', 'cp2', 'cp5', 'f']);
    // minutes written between two steps belong to the leg that arrives at the second one
    assert.deepEqual(r.nodes.map(n => n.allowanceMin), [0, 0, 0, 2, 0, 0, 2, 0, 0]);
    assert.deepEqual(r.positions.map(p => p.label), ['CP1', 'CP2(1)', 'CP3(1)', 'CP4', 'CP3(2)', 'CP2(2)', 'CP5']);
    assert.deepEqual(r.positions.map(p => p.key), ['1#1', '2#1', '3#1', '4#1', '3#2', '2#2', '5#1']);
    assert.deepEqual(r.positions.map(p => [p.cp, p.visit, p.of]), [[1, 1, 1], [2, 1, 2], [3, 1, 2], [4, 1, 1], [3, 2, 2], [2, 2, 2], [5, 1, 1]]);
  });

  it('ignores case and spaces around the dashes', () => {
    const r = parseCourse(' S - CP1 - cp2 - F ');
    assert.equal(r.ok, true);
    assert.deepEqual(r.positions.map(p => p.label), ['CP1', 'CP2']);
  });

  it('a checkpoint visited once is labelled plainly, one visited again carries a visit number on every visit', () => {
    const r = parseCourse('s-cp1-cp2-cp3-cp2-f');
    assert.deepEqual(r.positions.map(p => p.label), ['CP1', 'CP2(1)', 'CP3', 'CP2(2)']);
  });

  it('allows a checkpoint again after another one, but not straight after itself', () => {
    assert.equal(parseCourse('s-cp1-cp2-cp1-f').ok, true);
    const direct = parseCourse('s-cp1-cp1-f');
    assert.equal(direct.ok, false);
    assert.match(direct.error, /CP1 can't follow itself/);
    assert.equal(parseCourse('s-cp1-3-cp1-f').ok, false); // minutes in between don't count as another checkpoint
  });

  it('a course with no checkpoints is valid', () => {
    const r = parseCourse('s-f');
    assert.deepEqual([r.ok, r.empty, r.positions.length], [true, false, 0]);
  });

  it('must start with s and end with f', () => {
    assert.match(parseCourse('cp1-cp2-f').error, /start with s/);
    assert.match(parseCourse('s-cp1-cp2').error, /end with f/);
  });

  it('s and f only at the ends', () => {
    assert.match(parseCourse('s-cp1-s-f').error, /start\) can only be the first/);
    assert.match(parseCourse('s-f-cp1-f').error, /finish\) can only be the last/);
  });

  it('rejects empty steps and unknown tokens, naming the token', () => {
    assert.match(parseCourse('s--cp1-f').error, /empty step/);
    assert.match(parseCourse('-s-cp1-f').error, /empty step/);
    assert.match(parseCourse('s-cp1-f-').error, /empty step/);
    assert.match(parseCourse('s-x2-f').error, /"x2" isn't understood/);
    assert.match(parseCourse('s-cp-f').error, /"cp" isn't understood/);
    assert.match(parseCourse('s-cp1.5-f').error, /isn't understood/);
    assert.match(parseCourse('s-cp0-f').error, /start at 1/);
  });

  it('minutes must sit between two steps, be a sensible whole number, and not be doubled up', () => {
    assert.match(parseCourse('2-s-cp1-f').error, /between two steps/);
    assert.match(parseCourse('s-cp1-2').error, /between two steps/);
    assert.match(parseCourse('s-cp1-2-3-cp2-f').error, /two numbers/);
    assert.match(parseCourse('s-cp1-0-cp2-f').error, /between 1 and/);
    assert.match(parseCourse('s-cp1-1000-cp2-f').error, /between 1 and/);
    assert.match(parseCourse('s-cp1-2.5-cp2-f').error, /isn't understood/);
  });

  it('minutes next to the start or finish are allowed', () => {
    const r = parseCourse('s-2-cp1-3-f');
    assert.equal(r.ok, true);
    assert.deepEqual(r.nodes.map(n => n.allowanceMin), [0, 2, 3]);
  });

  it('positionKey builds the same id as the parser', () => {
    assert.equal(positionKey(3, 2), '3#2');
    assert.equal(positionKey('3'), '3#1');
  });
});

describe('course-def.js: courseSummary', () => {
  it('is empty when no course is set', () => {
    for (const t of ['', '   ', null, undefined]) assert.equal(courseSummary(t), '');
  });

  it('says how many checkpoints a valid course asks for', () => {
    assert.equal(courseSummary('s-cp1-cp2-f'), 's-cp1-cp2-f (2 checkpoints)');
    assert.equal(courseSummary(' s-cp4-f '), 's-cp4-f (1 checkpoint)');
    assert.equal(courseSummary('s-f'), 's-f (no checkpoints)');
  });

  it('counts every visit of a checkpoint passed more than once', () => {
    assert.equal(courseSummary(COURSE_SYNTAX_EXAMPLE), `${COURSE_SYNTAX_EXAMPLE} (7 checkpoints)`);
  });

  it('flags a stored course that no longer parses', () => {
    assert.equal(courseSummary('s-cp1-cp1-f'), 's-cp1-cp1-f (not valid)');
  });
});
