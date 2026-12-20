'use strict';

// js/views/helpers.js:ambiguousRoleMatches — typed role text that is only the start of more than one existing role
// may be unfinished, so the Helpers form asks before turning it into a new role.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { installWindowMock } from './helpers/mock-browser.js';

// helpers.js pulls in ui.js, which attaches a document listener at load: give it a stub, then import.
installWindowMock();
globalThis.document ??= { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
const { ambiguousRoleMatches } = await import('../js/views/helpers.js');

const roles = [{ role: 'Marshal' }, { role: 'Marshal Lead' }, { role: 'Timekeeper' }, { role: 'Start Marshal' }];

describe('ambiguousRoleMatches', () => {
  it('returns every role the text is the start of, when that is more than one', () => {
    assert.deepEqual(ambiguousRoleMatches('Mars', roles), ['Marshal', 'Marshal Lead']);
    assert.deepEqual(ambiguousRoleMatches('mar', roles), ['Marshal', 'Marshal Lead']);
  });
  it('is empty for text that is exactly an existing role, even if it also starts another', () => {
    assert.deepEqual(ambiguousRoleMatches('Marshal', roles), []);
    assert.deepEqual(ambiguousRoleMatches('marshal lead', roles), []);
  });
  it('is empty for a prefix of only one role, or of none (a brand new role)', () => {
    assert.deepEqual(ambiguousRoleMatches('Time', roles), []);
    assert.deepEqual(ambiguousRoleMatches('Parking', roles), []);
  });
  it('matches only from the start of a role name, not the middle', () => {
    assert.deepEqual(ambiguousRoleMatches('Lead', roles), []);
  });
  it('is empty for blank text or no roles', () => {
    assert.deepEqual(ambiguousRoleMatches('  ', roles), []);
    assert.deepEqual(ambiguousRoleMatches('Mars', []), []);
  });
});
