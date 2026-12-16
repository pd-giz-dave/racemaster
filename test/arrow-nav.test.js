'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextTabIndex, keepsNativeUp } from '../js/arrow-nav.js';

// js/arrow-nav.js: the pure parts of the arrow-key navigation (which tab is next, which controls keep
// their own Up key). The DOM wiring is checked in a browser.

describe('arrow-nav.js:nextTabIndex', () => {
  it('steps to the next and previous tab', () => {
    assert.equal(nextTabIndex([true, true, true, true], 1, 1), 2);
    assert.equal(nextTabIndex([true, true, true, true], 2, -1), 1);
  });

  it('wraps from the last tab to the first and from the first to the last', () => {
    assert.equal(nextTabIndex([true, true, true], 2, 1), 0);
    assert.equal(nextTabIndex([true, true, true], 0, -1), 2);
  });

  it('skips hidden tabs, including across the wrap', () => {
    const v = [true, true, false, false, true];
    assert.equal(nextTabIndex(v, 1, 1), 4);
    assert.equal(nextTabIndex(v, 4, 1), 0);
    assert.equal(nextTabIndex(v, 0, -1), 4);
    assert.equal(nextTabIndex(v, 4, -1), 1);
  });

  it('stays put when no other tab is showing', () => {
    assert.equal(nextTabIndex([true], 0, 1), 0);
    assert.equal(nextTabIndex([false, true, false], 1, 1), 1);
    assert.equal(nextTabIndex([false, true, false], 1, -1), 1);
  });
});

describe('arrow-nav.js:keepsNativeUp', () => {
  it('keeps Up for drop-downs and multi-line boxes', () => {
    assert.equal(keepsNativeUp('SELECT', undefined, false), true);
    assert.equal(keepsNativeUp('select', undefined, false), true);
    assert.equal(keepsNativeUp('TEXTAREA', 'textarea', false), true);
  });

  it('keeps Up for number, date, time, range and radio inputs', () => {
    for (const type of ['number', 'date', 'time', 'datetime-local', 'month', 'week', 'range', 'radio']) {
      assert.equal(keepsNativeUp('INPUT', type, false), true, type);
    }
    assert.equal(keepsNativeUp('INPUT', 'NUMBER', false), true);
  });

  it('keeps Up for editable regions', () => {
    assert.equal(keepsNativeUp('DIV', undefined, true), true);
  });

  it('lets Up leave plain text boxes, checkboxes and buttons', () => {
    for (const type of ['text', 'search', 'email', 'url', 'tel', 'password', 'checkbox', 'file']) {
      assert.equal(keepsNativeUp('INPUT', type, false), false, type);
    }
    assert.equal(keepsNativeUp('BUTTON', 'submit', false), false);
    assert.equal(keepsNativeUp('A', undefined, false), false);
  });
});
