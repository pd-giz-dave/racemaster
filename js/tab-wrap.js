'use strict';

// TAB STAYS WHERE YOU ARE: Tab and Shift+Tab cycle within the region the keyboard is in and never walk out of
// it, so Tab from the last control of a page comes back to that page's first control, not round the whole app
// into the header (and Shift+Tab off the first goes to the last). The regions are: the app header, the menu,
// the open page (its fields, its tab bar and its lists) and, while one is open, the topmost dialog (choice and
// input dialogs, the Mobile Files modals). F6 / Shift+F6 (js/regions.js) are the way between regions. One
// delegated document keydown listener (wireTabWrap, registered once from js/app.js) does the wrapping; every
// other Tab press is left to the browser, and a press another handler already dealt with (the data-entry
// forms' own focus traps) is left alone. The menu and each tab bar are single Tab stops (js/arrow-nav.js), so
// "first" and "last" here are the first and last of those stops. A control outside all of these regions falls
// back to cycling the whole document, so Tab can still never reach the browser's own toolbar.

import { CONTROL_SELECTOR, isTabbable } from './arrow-nav.js';

// First / last tabbable control in root, scanning from the matching end so it stops early on a big page.
function edgeTabbable(root, fromEnd) {
  const all = root.querySelectorAll(CONTROL_SELECTOR);
  if (fromEnd) {
    for (let i = all.length - 1; i >= 0; i--) if (isTabbable(all[i])) return all[i];
  } else {
    for (const el of all) if (isTabbable(el)) return el;
  }
  return null;
}

export function wireTabWrap() {
  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    const t = e.target;
    if (!(t instanceof Element)) return;

    const dialogs = document.querySelectorAll('.modal-backdrop, .choice-dialog-overlay');
    const dialog = dialogs.length ? dialogs[dialogs.length - 1] : null;
    if (dialog && !dialog.contains(t)) return; // focus is behind the dialog: not ours to move
    const root = dialog ?? t.closest('.app-header, .app-sidebar, .view') ?? document;

    if (t !== edgeTabbable(root, !e.shiftKey)) return;
    e.preventDefault();
    edgeTabbable(root, e.shiftKey)?.focus();
  });
}
