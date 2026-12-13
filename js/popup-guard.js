'use strict';

// Pop-up windows are how RaceMaster prints (forms open in their own window), talks to phones over WiFi
// (each phone's bridge window — see phone-bridge.js) and opens published results. A browser blocks
// them unless the site is allowed to open them, and there is no way to ask in advance whether it is:
// the only sign is that window.open() hands back null at the moment one is tried. So every place that
// opens a window goes through openWindow() here, which on a block says so — clearly, in red, once —
// instead of failing silently or with a generic error.

export const POPUP_BLOCKED_MESSAGE =
  'Pop-ups are blocked for this site. RaceMaster needs them to print, to reach phones over WiFi and to open published results. '
  + 'Allow pop-ups for this site (the icon at the right of the address bar, or the browser\'s site settings) and try again.';

// Tells the app a window could not be opened; js/app.js shows POPUP_BLOCKED_MESSAGE (with [what] — the
// thing being attempted — in front of it). Safe to call anywhere, including node tests.
export function reportPopupBlocked(what = '') {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent('rm:popup-blocked', { detail: { what } }));
}

// window.open() that complains when the browser refuses. Returns the window, or null if blocked.
// Must still be called straight from a click, as window.open() itself needs.
export function openWindow(url, target, features, what = '') {
  const win = window.open(url, target, features);
  if (!win) reportPopupBlocked(what);
  return win;
}

// The full text for the status line: what was being attempted, then the way out.
export function popupBlockedStatus(what = '') {
  return what ? `Could not ${what}. ${POPUP_BLOCKED_MESSAGE}` : POPUP_BLOCKED_MESSAGE;
}
