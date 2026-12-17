'use strict';

// TAB STAYS INSIDE THE APP: without this, Tab from the last control on the page walks off the end of the
// document into the browser's own toolbar (and Shift+Tab off the start does the same), which is a dead end
// for someone driving the app from the keyboard. One delegated document keydown listener (wireTabWrap,
// registered once from js/app.js) closes the loop instead:
//   - Tab on the last tabbable control in the app goes to the first; Shift+Tab on the first goes to the last.
//   - While a dialog is open (choice/input dialogs, the Mobile Files modals) Tab cycles within it.
// Every other Tab press is left to the browser, and a press another handler already dealt with (the
// data-entry forms' own focus traps) is left alone. The menu and tab bars are single Tab stops (see
// js/arrow-nav.js), so "first" and "last" here are the first and last of those stops, not every link.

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
    const root = dialog ?? document;

    if (t !== edgeTabbable(root, !e.shiftKey)) return;
    e.preventDefault();
    edgeTabbable(root, e.shiftKey)?.focus();
  });
}
