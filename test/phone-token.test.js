'use strict';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { phoneTokenFor, PHONE_TOKEN_SALT } from '../js/phone-token.js';

describe('phone-token.js:phoneTokenFor', () => {
  // The same vector is asserted by racemaster-mobile's LocalPairingTokenTest — if either side's
  // salt or algorithm changes, one of the two tests fails instead of every phone being locked out.
  it('derives the shared test vector: first 32 hex of SHA-256("<salt>:<name>")', async () => {
    assert.equal(PHONE_TOKEN_SALT, 'rm-phone-link/v1/fell-race-dongle');
    assert.equal(await phoneTokenFor('Pixel 7'), '01a9c0e0bd0f9d029352eb97cdb29e51');
  });

  it('is 32 lowercase hex characters, stable per name, and different for a different name', async () => {
    const a = await phoneTokenFor('Finish');
    assert.match(a, /^[0-9a-f]{32}$/);
    assert.equal(await phoneTokenFor('Finish'), a);
    assert.notEqual(await phoneTokenFor('Finish 2'), a);
  });

  it('copes with non-ASCII names (UTF-8 bytes, as the phone hashes them)', async () => {
    assert.match(await phoneTokenFor('Björk’s phone'), /^[0-9a-f]{32}$/);
  });
});
