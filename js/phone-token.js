'use strict';

// The pairing token a phone's local server expects, derived from the phone's device name so the web
// app can compute it with no prompt (ToDo.MD "Mobile app discovery": a scan finds a phone by its
// name, and the token follows from that). First 32 hex characters of SHA-256(salt + ":" + name).
// The salt is deliberately obscure rather than secret — anyone who reads this file or the phone app
// can derive any phone's token, which is accepted for a closed dongle network: it only has to stop a
// casual eavesdropper, not a determined attacker. racemaster-mobile's LocalPairingToken.kt holds
// the same salt and algorithm; test/phone-token.test.js and its Kotlin twin assert the same vector,
// so a change to either side fails a test rather than silently locking every phone out.

export const PHONE_TOKEN_SALT = 'rm-phone-link/v1/fell-race-dongle';

export async function phoneTokenFor(deviceName) {
  const bytes = new TextEncoder().encode(`${PHONE_TOKEN_SALT}:${deviceName}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
