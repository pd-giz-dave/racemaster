'use strict';

// js/leave-guard.js: which "really leave?" warning (if any) applies when navigating between views.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { leaveWarning } from '../js/leave-guard.js';

describe('leaveWarning', () => {
  it('warns about unsaved Event Settings edits when leaving for another view', () => {
    assert.equal(leaveWarning({ currentView: 'event', targetView: 'home', eventDirty: true }), 'event');
    assert.equal(leaveWarning({ currentView: 'event', targetView: 'entries', eventDirty: true }), 'event');
  });

  it('does not warn when Event Settings has no unsaved edits', () => {
    assert.equal(leaveWarning({ currentView: 'event', targetView: 'home', eventDirty: false }), null);
  });

  it('does not warn about Event Settings edits from any other view', () => {
    assert.equal(leaveWarning({ currentView: 'entries', targetView: 'home', eventDirty: true }), null);
  });

  it('does not warn when "navigating" to the view already showing', () => {
    assert.equal(leaveWarning({ currentView: 'event', targetView: 'event', eventDirty: true }), null);
    assert.equal(leaveWarning({ currentView: 'datafile', targetView: 'datafile', loginUnconfirmed: true }), null);
  });

  it('keeps the existing Datasets warning for an unconfirmed login', () => {
    assert.equal(leaveWarning({ currentView: 'datafile', targetView: 'home', loginUnconfirmed: true }), 'datafile');
    assert.equal(leaveWarning({ currentView: 'datafile', targetView: 'home', loginUnconfirmed: false }), null);
  });

  it('ignores an unconfirmed login when the current view is not Datasets', () => {
    assert.equal(leaveWarning({ currentView: 'event', targetView: 'home', loginUnconfirmed: true }), null);
  });

  it('defaults to no warning', () => {
    assert.equal(leaveWarning({ currentView: 'event', targetView: 'home' }), null);
  });
});
