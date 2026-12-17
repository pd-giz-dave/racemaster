'use strict';

// KEYBOARD NAVIGATION: one scheme, the same as the mouse. The app is a few regions: the header, the menu
// and the open page (which holds its tab bar, when it has one). The rules:
//   1. Tab / Shift+Tab move between the fields of the region you are in and wrap at its ends, never leaving
//      it (js/tab-wrap.js); F6 / Shift+F6 change region (js/regions.js). The menu and each tab bar are ONE
//      Tab stop, the open item (a "roving tabindex", kept in step here by syncStops), so Tab never crawls
//      through every link or tab.
//   2. Arrow keys move focus among the items of a group and never out of it: Up/Down in the menu,
//      Left/Right on a tab bar (hidden tabs skipped, both wrap). Inside a page the arrows are never taken
//      (lists scroll, text boxes move the caret, drop-downs and number fields behave as usual).
//   3. Enter or Space is a click: it opens the focused menu link or tab exactly as the mouse would, with the
//      same prompts. Moving focus opens nothing, so the open item and the focused item can differ; css/app.css
//      shows open as colour and focused as an outline.
// Data-entry forms (see wireFormFocusTrap in js/ui.js) are the one exception and keep their own Tab loop.
// On a narrow screen, where the menu is a slide-out drawer, keyboard focus entering the menu opens it and
// focus going elsewhere closes it, so the menu's Tab stop is never off-screen.
// isTabbable/CONTROL_SELECTOR are shared with js/tab-wrap.js; js/app.js uses focusMenu for Escape.

export const CONTROL_SELECTOR = 'input:not([type=hidden]), select, textarea, button, a[href], summary, [tabindex]';

// Index of the next visible item from `current`, stepping +1 or -1 and wrapping; `current` itself when no
// other item is visible. `visible` is one boolean per item.
export function nextTabIndex(visible, current, step) {
  const n = visible.length;
  for (let i = 1; i < n; i++) {
    const idx = (((current + step * i) % n) + n) % n;
    if (visible[idx]) return idx;
  }
  return current;
}

// Can this element take focus from the Tab key right now: enabled, not tabindex -1, actually shown, and
// for a radio only the one the browser stops on (the ticked one, else the first of an untouched group).
export function isTabbable(el) {
  if (el.disabled || el.tabIndex < 0) return false;
  if (el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden') return false;
  if (el.type === 'radio' && el.name) {
    const group = [...(el.form ?? document).querySelectorAll('input[type=radio]')].filter(r => r.name === el.name);
    return group.some(r => r.checked) ? el.checked : el === group[0];
  }
  return true;
}

const MENU_LINKS = '.app-sidebar nav a';

// Moves focus to the open menu link (Home when the open page has none, e.g. About).
export function focusMenu() {
  const links = [...document.querySelectorAll(MENU_LINKS)];
  (links.find(a => a.classList.contains('active')) ?? links[0])?.focus();
}

// Makes `open` the group's only Tab stop; every other item stays reachable with the arrow keys.
function setStop(items, open) {
  for (const el of items) el.tabIndex = el === open ? 0 : -1;
}

function syncStops() {
  const links = [...document.querySelectorAll(MENU_LINKS)];
  setStop(links, links.find(a => a.classList.contains('active')) ?? links[0]);
  for (const bar of document.querySelectorAll('.tab-bar')) {
    const tabs = [...bar.querySelectorAll('button')];
    setStop(tabs, tabs.find(b => b.classList.contains('active') && !b.hidden) ?? tabs.find(b => !b.hidden));
  }
}

// Keeps the Tab stops on whichever item is open, however it was opened (mouse, Enter, or code): one
// observer per group watching for the open/hidden state to change, coalesced to one sync per burst.
function watchStops() {
  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; syncStops(); });
  });
  for (const group of document.querySelectorAll('.app-sidebar nav, .tab-bar')) {
    observer.observe(group, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  }
  syncStops();
}

function onKeydown(e) {
  if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const across = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
  const down = e.key === 'ArrowUp' || e.key === 'ArrowDown';
  if (!across && !down) return;
  // Same overlays Escape yields to, plus an open typeahead list.
  if (document.querySelector('.modal-backdrop, .choice-dialog-overlay, .name-typeahead:not([hidden])')) return;
  const t = e.target;
  if (!(t instanceof Element)) return;
  let items;
  if (down && t.matches(MENU_LINKS)) items = [...document.querySelectorAll(MENU_LINKS)];
  else if (across && t.matches('.tab-bar button')) items = [...t.closest('.tab-bar').querySelectorAll('button')];
  else return;
  const forward = e.key === 'ArrowDown' || e.key === 'ArrowRight';
  e.preventDefault();
  items[nextTabIndex(items.map(el => !el.hidden), items.indexOf(t), forward ? 1 : -1)].focus();
}

// Narrow screen: keyboard focus entering the slide-out menu opens it; focus moving to anything else
// (except the hamburger button, which toggles it itself) closes it.
function wireDrawerFocus() {
  const shell = document.querySelector('.app-shell');
  const sidebar = document.querySelector('.app-sidebar');
  const toggle = document.getElementById('btn-nav-toggle');
  if (!shell || !sidebar || !toggle) return;
  document.addEventListener('focusin', e => {
    if (toggle.offsetParent === null) return; // wide screen: the menu is always showing
    const t = e.target;
    if (sidebar.contains(t)) { if (t.matches(':focus-visible')) shell.classList.add('nav-open'); }
    else if (t !== toggle) shell.classList.remove('nav-open');
  });
}

export function wireArrowNav() {
  watchStops();
  document.addEventListener('keydown', onKeydown);
  wireDrawerFocus();
}
