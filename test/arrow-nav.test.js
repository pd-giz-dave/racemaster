'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextTabIndex } from '../js/arrow-nav.js';

// js/arrow-nav.js: the pure part of the keyboard navigation (which tab is next). The DOM wiring is checked
// in a browser.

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
