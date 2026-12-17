'use strict';

// REGIONS: keyboard access to scrolling lists, and a key to jump between the page's regions.
//   - Scroll stops: a `.table-scroll` list that actually overflows is made one Tab stop (tabindex 0), so the
//     browser's own scroll keys work on it (Up/Down, PageUp/PageDown, Home/End, Space, Left/Right for a wide
//     table). Without this a list whose rows hold buttons can never be focused, because a scroller is only
//     keyboard-focusable when it has no focusable children. A list that does not overflow adds no stop. One
//     ResizeObserver per list watches the box and its table, so it follows rows arriving and the list being
//     shown. css/app.css gives a focused list the same slim outline as every other focused thing.
//   - F6 / Shift+F6 jump to the next / previous region, wrapping, from anywhere (including inside a data-entry
//     form, whose own Tab loop otherwise traps focus, and inside a long list whose row buttons Tab would walk
//     through one by one). Regions, in on-screen order: the app header (its first button), the menu (its open link), the tab bar (its open tab),
//     the page's own controls (the first control of the page that is not in a form or list), then each
//     data-entry form (`*-form-fields`, to its first field) and each scrolling list (the list itself).
// js/arrow-nav.js owns the menu and tab-bar Tab stops; js/tab-wrap.js keeps Tab inside the region it is in
// (so F6 is also how the keyboard gets from the page to the menu or the header).

import { CONTROL_SELECTOR, isTabbable } from './arrow-nav.js';

// Index of the next region from `current` (-1 when focus is in none), stepping +1 or -1 and wrapping.
export function nextRegionIndex(count, current, step) {
  if (count <= 0) return -1;
  if (current < 0) return step > 0 ? 0 : count - 1;
  return (((current + step) % count) + count) % count;
}

const SCROLLERS = '.table-scroll';

function markScroller(el) {
  const overflows = el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
  if (overflows) {
    el.tabIndex = 0;
    el.setAttribute('role', 'region');
  } else {
    el.removeAttribute('tabindex');
    el.removeAttribute('role');
  }
}

function watchScrollers() {
  const observer = new ResizeObserver(entries => {
    for (const entry of entries) {
      const scroller = entry.target.closest(SCROLLERS);
      if (scroller) markScroller(scroller);
    }
  });
  for (const el of document.querySelectorAll(SCROLLERS)) {
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    markScroller(el);
  }
}

const shown = el => el.getClientRects().length > 0;
const firstTabbable = (root, skip = () => false) =>
  [...root.querySelectorAll(CONTROL_SELECTOR)].find(el => isTabbable(el) && !skip(el)) ?? null;

// The regions of the open page, in order, each { contains(el), target() }.
function currentRegions() {
  const regions = [];
  const header = document.querySelector('.app-header');
  const headerControl = header ? firstTabbable(header) : null;
  if (headerControl) regions.push({ contains: el => header.contains(el), target: () => headerControl });
  const sidebar = document.querySelector('.app-sidebar');
  const links = [...document.querySelectorAll('.app-sidebar nav a')];
  if (sidebar && links.length) {
    regions.push({ contains: el => sidebar.contains(el), target: () => links.find(a => a.classList.contains('active')) ?? links[0] });
  }
  const view = document.querySelector('.view:not([hidden])');
  if (!view) return regions;

  const bar = view.querySelector('.tab-bar');
  if (bar && shown(bar)) {
    regions.push({ contains: el => bar.contains(el), target: () => bar.querySelector('button.active:not([hidden])') ?? bar.querySelector('button:not([hidden])') });
  }
  const panes = [...view.querySelectorAll(`[id$="-form-fields"], ${SCROLLERS}[tabindex="0"]`)].filter(shown);
  const inPane = el => panes.some(p => p.contains(el));
  const scope = view.querySelector('.tab-panel.active') ?? view;
  const pageControl = firstTabbable(scope, el => inPane(el) || el.closest('.tab-bar') || el.classList.contains('btn-help'));
  if (pageControl) {
    regions.push({ contains: el => view.contains(el) && !inPane(el) && !(bar && bar.contains(el)), target: () => pageControl });
  }
  for (const pane of panes) {
    regions.push({ contains: el => pane.contains(el), target: () => pane.matches(SCROLLERS) ? pane : (firstTabbable(pane) ?? pane) });
  }
  return regions;
}

// Which region holds `el`: the most specific one (a form or list, then the tab bar, then the menu, then the
// page's own controls), or -1.
function regionIndexOf(regions, el) {
  for (let i = regions.length - 1; i >= 0; i--) if (regions[i].contains(el)) return i;
  return -1;
}

function onKeydown(e) {
  if (e.key !== 'F6' || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
  if (document.querySelector('.modal-backdrop, .choice-dialog-overlay, .name-typeahead:not([hidden])')) return;
  const regions = currentRegions();
  if (!regions.length) return;
  e.preventDefault(); // otherwise the browser takes F6 for its own address bar
  const next = nextRegionIndex(regions.length, regionIndexOf(regions, document.activeElement), e.shiftKey ? -1 : 1);
  regions[next]?.target()?.focus();
}

export function wireRegions() {
  watchScrollers();
  document.addEventListener('keydown', onKeydown);
}
