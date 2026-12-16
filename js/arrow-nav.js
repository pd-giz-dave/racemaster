'use strict';

// ARROW-KEY NAVIGATION: lets the whole app be driven from the keyboard without Tabbing through
// every control. One delegated document keydown listener (wireArrowNav) covers every tab bar and
// page, so no view needs any wiring. The rules, by where focus is:
//   - On a tab button: Left/Right move focus to the previous/next visible tab button (wrapping;
//     nothing opens), Down enters the focused tab (clicks it, then focuses the first usable control
//     in its panel), Up goes to the menu.
//   - On a control in a page: Up goes to the active tab button of the tab bar it sits under, or to
//     the menu when the page has no tabs. Left/Right/Down are never touched, so entry fields keep
//     their caret movement.
//   - Up is left alone in controls that use it themselves (select, textarea, number/date/time/range
//     inputs, radio groups, contenteditable), when a modifier key is held, when another handler
//     already dealt with the key (the typeahead lists), while a typeahead list or a dialog is open.
// isTabbable/firstControl are also used by js/tab-wrap.js, which keeps Tab inside the app.
// js/app.js adds the last link (Right on a menu link opens that page and calls enterPage), uses
// focusMenu for Escape, and calls returnToPage when a "really leave?" prompt is cancelled. Tab order, the form focus traps and each view's own tab handler are untouched.

const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

// Input types whose own Up/Down (or arrow cycling) behaviour must keep working.
const NATIVE_UP_TYPES = new Set(['number', 'date', 'time', 'datetime-local', 'month', 'week', 'range', 'radio']);

export const CONTROL_SELECTOR = 'input:not([type=hidden]), select, textarea, button, a[href], summary, [tabindex]';

// Index of the next visible tab from `current`, stepping +1 or -1 and wrapping; `current` itself when
// no other tab is visible. `visible` is one boolean per tab button.
export function nextTabIndex(visible, current, step) {
  const n = visible.length;
  for (let i = 1; i < n; i++) {
    const idx = (((current + step * i) % n) + n) % n;
    if (visible[idx]) return idx;
  }
  return current;
}

// True when the element uses the Up key itself, so it must not be taken to mean "leave the control".
export function keepsNativeUp(tagName, type, isContentEditable) {
  if (isContentEditable) return true;
  const tag = String(tagName || '').toUpperCase();
  if (tag === 'SELECT' || tag === 'TEXTAREA') return true;
  return tag === 'INPUT' && NATIVE_UP_TYPES.has(String(type || '').toLowerCase());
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

// First control inside root that can take focus right now. The per-view "?" help button is skipped:
// landing on it would be no use to anyone.
export function firstControl(root) {
  if (!root) return null;
  return [...root.querySelectorAll(CONTROL_SELECTOR)].find(el => isTabbable(el) && !el.classList.contains('btn-help')) ?? null;
}

// The tab button to land on for a bar: the active one, else the first one that is showing.
function activeTab(bar) {
  return bar.querySelector('button.active:not([hidden])') ?? bar.querySelector('button:not([hidden])');
}

// Moves focus to the active sidebar link. openDrawer: on a narrow screen the menu is a slide-out
// drawer (the hamburger button is showing), so open it or the link would be focused off-screen.
export function focusMenu(openDrawer = false) {
  if (openDrawer) {
    const toggle = document.getElementById('btn-nav-toggle');
    if (toggle && toggle.offsetParent !== null) document.querySelector('.app-shell')?.classList.add('nav-open');
  }
  const sidebar = document.querySelector('.app-sidebar');
  (sidebar?.querySelector('a[data-view].active') ?? sidebar?.querySelector('a[data-view]'))?.focus();
}

// Moves focus into a page that has just been opened from the menu: left alone when the view already
// focused one of its own fields (entries, helpers, finishers do), else the tab bar's active tab, else
// the first usable control.
export function enterPage(viewEl) {
  if (!viewEl) return;
  const active = document.activeElement;
  const main = document.querySelector('.app-main');
  if (main && active && active !== main && main.contains(active)) return;
  const bar = viewEl.querySelector('.tab-bar');
  (bar ? activeTab(bar) : firstControl(viewEl))?.focus();
}

// The last control focused inside a page, kept so that cancelling a "really leave?" prompt can put the
// user back exactly where they were (see returnToPage).
let lastPageControl = null;

// Puts focus back in the page after a navigation was cancelled: the control that last had it, else
// wherever enterPage would start.
export function returnToPage(viewEl) {
  const el = lastPageControl;
  if (el && viewEl?.contains(el) && el.isConnected && isTabbable(el)) { el.focus(); return; }
  enterPage(viewEl);
}

function onTabButton(e, btn) {
  const bar = btn.closest('.tab-bar');
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const tabs = [...bar.querySelectorAll('button')];
    const next = nextTabIndex(tabs.map(b => !b.hidden), tabs.indexOf(btn), e.key === 'ArrowRight' ? 1 : -1);
    e.preventDefault();
    tabs[next].focus();
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    btn.click(); // the view's own tab handler switches the panel, exactly as for a mouse click
    firstControl(btn.closest('.view')?.querySelector('.tab-panel.active'))?.focus();
  } else {
    e.preventDefault();
    focusMenu(true);
  }
}

export function wireArrowNav() {
  document.addEventListener('focusin', e => {
    const t = e.target;
    if (t instanceof Element && t.closest('.app-main .view') && !t.closest('.modal-backdrop, .choice-dialog-overlay')) lastPageControl = t;
  });
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !ARROWS.has(e.key)) return;
    // Same overlays Escape yields to, plus an open typeahead list (Up must not walk out of a half-typed name).
    if (document.querySelector('.modal-backdrop, .choice-dialog-overlay, .name-typeahead:not([hidden])')) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.matches('.tab-bar button')) { onTabButton(e, t); return; }
    if (e.key !== 'ArrowUp' || !t.closest('.app-main .view')) return;
    if (keepsNativeUp(t.tagName, t.type, t.isContentEditable)) return;
    e.preventDefault();
    const bar = t.closest('.tab-panel') ? t.closest('.view').querySelector('.tab-bar') : null;
    const tab = bar ? activeTab(bar) : null;
    if (tab) tab.focus(); else focusMenu(true);
  });
}
