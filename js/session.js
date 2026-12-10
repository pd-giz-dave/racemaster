'use strict';

// The browser-side login state: the saved bearer token, which dataset is open, who is signed in
// (and whether they are an admin), and the standalone (no-server) flag. All of it is plain
// localStorage; nothing here talks to the server or touches the data cache. Split out of
// storage.js, which re-exports all of it, so existing `import ... from './storage.js'` callers
// are unchanged.

const TOKEN_KEY      = 'racemaster-token';      // localStorage: auth token
const DATASET_KEY    = 'racemaster-dataset';    // localStorage: current dataset name
const USERNAME_KEY   = 'racemaster-username';   // localStorage: logged-in username
const IS_ADMIN_KEY   = 'racemaster-isadmin';    // localStorage: admin flag
const STANDALONE_KEY = 'racemaster-standalone'; // localStorage: standalone mode flag

export function getSession() {
  const token   = localStorage.getItem(TOKEN_KEY);
  const dataset = localStorage.getItem(DATASET_KEY);
  if (!token || !dataset) return null;
  return { token, dataset };
}

export function setSession(token, dataset) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(DATASET_KEY, dataset);
  localStorage.removeItem(STANDALONE_KEY);
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(DATASET_KEY);
}

export function clearCredentials() {
  localStorage.removeItem(USERNAME_KEY);
  localStorage.removeItem(IS_ADMIN_KEY);
}

export function getUsername() { return localStorage.getItem(USERNAME_KEY) || ''; }
export function setUsername(u) { localStorage.setItem(USERNAME_KEY, u || ''); }
export function getIsAdmin()   { return localStorage.getItem(IS_ADMIN_KEY) === 'true'; }
export function setIsAdmin(v)  { localStorage.setItem(IS_ADMIN_KEY, v ? 'true' : 'false'); }

export function isStandalone() {
  return localStorage.getItem(STANDALONE_KEY) === 'true';
}

export function setStandalone(value) {
  if (value) localStorage.setItem(STANDALONE_KEY, 'true');
  else        localStorage.removeItem(STANDALONE_KEY);
}
