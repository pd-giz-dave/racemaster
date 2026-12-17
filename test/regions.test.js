'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextRegionIndex } from '../js/regions.js';

// js/regions.js: the pure part of the F6 "next region" key (which region comes next). The DOM parts, the
// scrolling-list Tab stops and the region list itself, are checked in a browser.

describe('regions.js:nextRegionIndex', () => {
  it('steps forward and back through the regions', () => {
    assert.equal(nextRegionIndex(4, 1, 1), 2);
    assert.equal(nextRegionIndex(4, 2, -1), 1);
  });

  it('wraps at both ends', () => {
    assert.equal(nextRegionIndex(4, 3, 1), 0);
    assert.equal(nextRegionIndex(4, 0, -1), 3);
  });

  it('starts at the first region going forward and the last going back when focus is in none', () => {
    assert.equal(nextRegionIndex(3, -1, 1), 0);
    assert.equal(nextRegionIndex(3, -1, -1), 2);
  });

  it('stays on a lone region and reports none when there are none', () => {
    assert.equal(nextRegionIndex(1, 0, 1), 0);
    assert.equal(nextRegionIndex(1, 0, -1), 0);
    assert.equal(nextRegionIndex(0, -1, 1), -1);
  });
});
