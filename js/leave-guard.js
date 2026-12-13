'use strict';

// Decides whether leaving the current view needs a "really leave?" confirmation, and which one. Kept
// free of the DOM so the rules can be tested; js/app.js asks it before every navigation and shows
// the matching dialog. Two views have something to lose:
//   - Datasets: signed in but no dataset picked/created yet, so leaving drops the sign-in.
//   - Event Settings: fields edited (or a logo chosen/removed) but not saved with Save Event Settings.
// Moving between the tabs inside one view is not leaving it, and the Datasets warning wins when both
// apply (only one view is ever current, so in practice they never do).

// Returns 'datafile', 'event', or null for no warning.
export function leaveWarning({ currentView, targetView, loginUnconfirmed = false, eventDirty = false }) {
  if (targetView === currentView) return null;
  if (currentView === 'datafile' && loginUnconfirmed) return 'datafile';
  if (currentView === 'event' && eventDirty) return 'event';
  return null;
}
