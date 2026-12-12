'use strict';

// The manual "check for updates" behind the small ↻ button beside the version in the title bar
// (wired in js/connect.js). The app already looks for a new deploy by itself (hourly, and when a
// long-idle tab is shown again); this is the same service-worker update, run on demand, that
// reports what it found. A new version is not applied here: finding one hands over to the
// existing flow (index.html's registration code raises 'sw-update-ready', which shows the
// "Update available" button) and the user still chooses when to reload.
//
// checkForUpdate() takes its service-worker registration lookup and timers as parameters so the
// logic runs under node tests; connect.js passes the real ones. It never throws. Outcomes:
//   'current'     no newer version
//   'found'       a newer version is installing or waiting (waiting is returned when it is ready)
//   'error'       the check itself failed (typically offline)
//   'unsupported' no service worker here (unsupported browser, or the dev-mode build that
//                 unregisters it), so there is nothing to check

export const INSTALL_WAIT_MS = 20_000; // how long to wait for a found version to finish installing

export async function checkForUpdate({
  getRegistration, installWaitMs = INSTALL_WAIT_MS,
  setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (t) => clearTimeout(t),
}) {
  let reg;
  try { reg = await getRegistration(); } catch { return { outcome: 'error' }; }
  if (!reg) return { outcome: 'unsupported' };
  try { await reg.update(); } catch { return { outcome: 'error' }; }

  if (reg.installing) await installed(reg.installing, installWaitMs, setTimer, clearTimer);
  if (reg.waiting) return { outcome: 'found', waiting: reg.waiting };
  return { outcome: reg.installing ? 'found' : 'current', waiting: null };
}

// Resolves when [worker] has finished installing (or failed, or [ms] has passed).
function installed(worker, ms, setTimer, clearTimer) {
  return new Promise((resolve) => {
    if (worker.state !== 'installing') { resolve(); return; }
    const timer = setTimer(done, ms);
    function done() { clearTimer(timer); worker.removeEventListener('statechange', onChange); resolve(); }
    function onChange() { if (worker.state !== 'installing') done(); }
    worker.addEventListener('statechange', onChange);
  });
}

// What the button shows and says for each outcome. [version] is the displayed app version and
// [time] the check's clock time, both only used in the tooltip.
export function describeUpdateCheck(outcome, version, time) {
  switch (outcome) {
    case 'current':     return { glyph: '✓', text: `Up to date${version ? ` — ${version}` : ''} (checked ${time})` };
    case 'found':       return { glyph: '!', text: 'A new version is ready — use the Update available button in the title bar' };
    case 'error':       return { glyph: '✕', text: `Couldn't check for updates (offline?) — tried at ${time}` };
    default:            return { glyph: '–', text: 'Updates are not checked in this mode (no service worker here)' };
  }
}
