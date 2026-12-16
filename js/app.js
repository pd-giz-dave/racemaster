'use strict';

import { state, loadAll, DATASET_LOADED_EVENT } from './state.js';
import { restoreDirectory, getSession, isStandalone } from './storage.js';
import { updateDataFileButton, startServerPing, startUpdateCheck, startConflictWatch, startPrecacheCheck } from './connect.js';
import { startPresenceWatch } from './presence.js';
import { startProgressSync } from './progress-sync.js';
import { wireDatasets, renderDatasets, hasUnconfirmedLogin } from './views/datasets.js';
import { showBusy } from './utils.js';
import { showStatus, updateBannerEventName, updateDatalistNames, updateDatalistClubs, updateDatalistRoles, showConfirmDialog, wireDateInputs } from './ui.js';

import { renderHome }       from './views/home.js';
import { renderEvent, wireEvent, hasUnsavedEventChanges } from './views/event.js';
import { leaveWarning } from './leave-guard.js';
import { wireArrowNav, focusMenu, enterPage, returnToPage } from './arrow-nav.js';
import { wireTabWrap } from './tab-wrap.js';
import { renderEntries, wireEntries, resetEntryForm } from './views/entries.js';
import { renderHelpers, wireHelpers, resetHelperForm } from './views/helpers.js';
import { renderFinishers, wireFinishers, resetFinisherForm } from './views/finishers.js';
import { buildFinishNumbersMap } from './finishers.js';
import { clearSelectedKeys } from './mobile-files-shared.js';
import { renderResults, wireResults }       from './views/results.js';
import { renderPreEntries, wirePreEntries } from './views/pre-entries.js';
import { renderSafety, wireSafety }           from './views/safety.js';
import { renderPeople, wirePeople }         from './views/people.js';
import { renderClubs, wireClubs }         from './views/clubs.js';
import { renderRoles, wireRoles }           from './views/roles.js';
import { renderDibbers, wireDibbers }       from './views/dibbers.js';
import { renderBeacons, wireBeacons }       from './views/beacons.js';
import { renderCategories, wireCategories } from './views/categories.js';
import { renderForms, wireForms }           from './views/forms.js';
import { renderSIResults, wireSIResults }   from './views/si-results.js';
import { renderMobileFiles, wireMobileFiles } from './views/mobile-files.js';
import { wireLinkAlertBanner } from './views/link-alert-banner.js';
import { wireViewHelp, wireTooltips, wireStaticPages } from './help.js';
import { wireAppDownloadLink } from './views/app-download-dialog.js';
import { installServerHideInterceptor } from './server-hide.js';
import { installServerLogInterceptor } from './connection-log.js';
import { installZoomLock } from './zoom-lock.js';
import { startTabIcon } from './tab-icon.js';
import { getLinkStates } from './phone-wifi-connect.js';
import { popupBlockedStatus } from './popup-guard.js';

// ============================================================
// Application entry point: init() connects/loads the active dataset, wires every views/*.js
// render+wire pair plus nav (menu clicks, Escape-to-Home, the menu's arrow keys, js/arrow-nav.js's
// arrow-key movement between tabs and pages, and js/tab-wrap.js keeping Tab inside the app), and
// starts the background watchers (connect.js's server ping/update/conflict checks, presence.js,
// progress-sync.js) that can touch the UI outside any user action.
// currentView is the one source of truth for "what's on screen", so a background event like
// racemaster-progress-updated knows what to re-render without the view itself being asked.
// ============================================================

let currentView = 'home';

export async function init() {
  installServerHideInterceptor();
  // After the hide interceptor, so a request it rejects is still traced as the failure it is.
  installServerLogInterceptor();
  installZoomLock();
  startTabIcon(getLinkStates); // keeps a background tab from being discarded, and shows phone-link health
  showBusy('Loading…');

  async function connectAndLoad() {
    const session = getSession();
    showBusy('Loading…');
    try {
      const reachedServer = await restoreDirectory();
      await loadAll();
      updateBannerEventName(state.event.name);
      startPresenceWatch(session?.dataset || null);
      startProgressSync();
      if (session && !reachedServer) {
        // restoreDirectory() degrades to the local cache rather than hard-failing when the
        // server can't be reached, so the load itself still succeeds — but showing the normal
        // "connected" message here would hide that this might be a stale, previously-synced copy.
        showStatus(`Server unreachable — showing the last cached copy of ${session.dataset}.`, true);
      } else if (session) {
        showStatus(`${session.dataset}: ${state.event.name || 'no event set'}`);
      } else {
        showStatus(state.event.name ? `Standalone: ${state.event.name}` : 'Standalone mode — no server sync');
      }
    } catch (e) {
      showStatus('Error loading data: ' + e.message, true);
    }
    try {
      updateDataFileButton();
      renderAll();
      showView('home');
    } catch (e) {
      // A rendering exception here (e.g. unexpected data shape) must never leave
      // the busy overlay stuck forever — surface it and still clear the spinner.
      console.error('Render failed:', e);
      showStatus('Error rendering data: ' + e.message, true);
    }
    showBusy('');
    setTimeout(focusSidebar, 0);
  }

  wireViewHelp();
  wireTooltips();
  wireAppDownloadLink();
  // Raised by js/forms/preview.js when a print stylesheet couldn't be fetched (see its header).
  window.addEventListener('rm:print-css-failed', e => showStatus(
    `Print styling couldn't be loaded (${e.detail.failed.join(', ')}) — the printout may be unformatted. ` +
    `Reload the page while online and try again.`, true));
  // Raised by js/popup-guard.js when a browser refuses to open a window (printing, published results).
  window.addEventListener('rm:popup-blocked', e => showStatus(popupBlockedStatus(e.detail?.what), true));
  window.addEventListener('rm:print-image-failed', e => showStatus(
    `A picture couldn't be loaded for printing (${e.detail.failed.join(', ')}) — it is missing from the printout. ` +
    `Check the logo on Event Settings.`, true));
  wireStaticPages();
  startServerPing();
  startUpdateCheck();
  startPrecacheCheck();
  startConflictWatch();
  window.addEventListener('racemaster-dirty-change', updateDataFileButton);
  // Progress can change in the background — the new server poll, a Bluetooth auto-pull,
  // Update Progress run from any of the three places that can trigger it — while the operator
  // is looking at any page that reads state.mobileProgress/state.mobileCheckpoints live (Home,
  // Safety Check, Results & Prize List — see applyComputedResults()'s own doc in
  // mobile-files-progress.js). Re-render all three unconditionally (same pattern renderAll()
  // below already uses for Home/Safety after a full data reload), plus whatever view is actually
  // showing right now in case it's a fourth page with its own dependency on this state (e.g.
  // Event Settings' "Mobile Progress" count) — cheap and safe to call redundantly, same as
  // renderAll() already relies on.
  window.addEventListener('racemaster-progress-updated', () => {
    renderHome();
    renderSafety();
    renderResults();
    renderView(currentView);
  });
  // A dataset load (connect, switch, import) does at least what New Race Setup's "Clear previous event"
  // does for the session, so nothing of the race just replaced lingers: half-typed text in the entry,
  // helper and finisher forms, and the Mobile Files ticked for it, are dropped, and the finisher lookup
  // is rebuilt for the new finishers. (The rest of that action wipes or rewrites the race's own data
  // and its server progress logs; a load must never do that, the loaded dataset brings its own.)
  // The first load of a page start is left alone beyond the lookup: the forms are already blank, and
  // the ticked files persisted for this dataset are restored (and context-checked) later, so
  // clearing them here would lose them on every reload.
  let datasetLoads = 0;
  window.addEventListener(DATASET_LOADED_EVENT, () => {
    buildFinishNumbersMap();
    if (datasetLoads++ === 0) return;
    resetEntryForm();
    resetHelperForm();
    resetFinisherForm();
    clearSelectedKeys();
  });
  wireDatasets(connectAndLoad);
  wireNav();
  wireArrowNav();
  wireTabWrap();
  wireEvents();

  if (!getSession() && !isStandalone()) {
    showView('datafile');
    showBusy('');
    return;
  }

  await connectAndLoad();
}

// ---- Navigation ----

function focusSidebar() {
  focusMenu();
}

function closeNavDrawer() {
  document.querySelector('.app-shell')?.classList.remove('nav-open');
}

function wireNavToggle() {
  const shell = document.querySelector('.app-shell');
  document.getElementById('btn-nav-toggle')
    ?.addEventListener('click', () => shell?.classList.toggle('nav-open'));
  document.getElementById('nav-backdrop')
    ?.addEventListener('click', closeNavDrawer);
  document.querySelector('.app-sidebar')
    ?.addEventListener('click', e => { if (e.target.matches('a[data-view]')) closeNavDrawer(); });
}

// Which "really leave?" warning, if any, applies to going to targetView right now — see
// js/leave-guard.js. 'datafile': leaving would silently drop an in-progress login (handleLogin()
// succeeds before a dataset is picked/created, and only picking/creating one actually persists the
// session — see datasets.js's hasUnconfirmedLogin doc). 'event': unsaved Event Settings edits.
function pendingLeaveWarning(targetView) {
  return leaveWarning({
    currentView, targetView,
    loginUnconfirmed: hasUnconfirmedLogin(),
    eventDirty: hasUnsavedEventChanges(),
  });
}

// Resolves true if it's fine to go to targetView (no warning applies, or the operator confirmed).
function confirmLeave(targetView) {
  const warning = pendingLeaveWarning(targetView);
  if (warning === 'datafile') {
    return showConfirmDialog(
      'You’re signed in but haven’t picked or created a dataset yet — leaving now means you will NOT be signed in (the same as choosing "Continue without signing in"). Leave anyway?',
      'Leave', true
    );
  }
  if (warning === 'event') {
    return showConfirmDialog(
      'You have unsaved changes on Event Settings. Discard them and leave?',
      'Discard', true, true
    );
  }
  return Promise.resolve(true);
}

function wireNav() {
  wireNavToggle();
  document.querySelectorAll('[data-view]').forEach(el => {
    el.addEventListener('click', async e => {
      e.preventDefault();
      const byKeyboard = e.detail === 0; // Enter/Space on a focused link; a mouse click has detail >= 1
      if (!await confirmLeave(el.dataset.view)) {
        // Cancelled: a keyboard user is put back in the page they were on, not left at the top of the app.
        if (byKeyboard) returnToPage(document.getElementById(`view-${currentView}`));
        return;
      }
      showView(el.dataset.view);
    });
  });
  window.addEventListener('rm:navigate', async e => {
    if (!await confirmLeave(e.detail)) return;
    showView(e.detail);
  });

  // Closing/refreshing/navigating away from the tab entirely is the same silent-drop risk —
  // the browser's own native confirmation is all that's allowed here (custom text is ignored
  // by every modern browser), but it's still the right guard for this case.
  window.addEventListener('beforeunload', e => {
    if (!hasUnconfirmedLogin() && !(currentView === 'event' && hasUnsavedEventChanges())) return;
    e.preventDefault();
    e.returnValue = '';
  });

  // Arrow-key navigation within the sidebar: Up/Down between links; Right opens the focused link's
  // page (same leave-warnings as a click) and moves focus into it — see js/arrow-nav.js.
  const sidebar = document.querySelector('.app-sidebar');
  if (sidebar) {
    sidebar.addEventListener('keydown', async e => {
      if (e.key === 'ArrowRight' && !(e.ctrlKey || e.altKey || e.metaKey || e.shiftKey)) {
        const view = document.activeElement?.closest?.('a[data-view]')?.dataset.view;
        if (!view) return;
        e.preventDefault();
        if (!await confirmLeave(view)) { returnToPage(document.getElementById(`view-${currentView}`)); return; }
        if (view !== currentView) showView(view); // already showing: just move in, don't reset a half-typed form
        closeNavDrawer();
        setTimeout(() => enterPage(document.getElementById(`view-${view}`)), 0);
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const links = [...sidebar.querySelectorAll('a[data-view]')];
      const idx = links.indexOf(document.activeElement);
      if (idx < 0) return;
      e.preventDefault();
      const next = e.key === 'ArrowDown'
        ? links[Math.min(idx + 1, links.length - 1)]
        : links[Math.max(idx - 1, 0)];
      next?.focus();
    });
  }

  // Escape: navigate to home; confirm first if the current view contains input fields (or,
  // on the Datasets view specifically, if leaving now would silently drop an in-progress login)
  document.addEventListener('keydown', async e => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.name-typeahead:not([hidden])')) return;
    // A modal/dialog overlay (choice/input dialogs in ui.js, the device/raw/progress-file
    // modals in mobile-files-devices.js/mobile-files-all.js) has its own Escape handler that
    // just closes itself — this listener predates any of those (registered once at app init),
    // so without this check it would also fire on the same keypress and navigate Home right
    // underneath the modal that's only meant to be closing.
    if (document.querySelector('.modal-backdrop, .choice-dialog-overlay')) return;
    e.preventDefault();
    if (pendingLeaveWarning('home')) {
      if (!await confirmLeave('home')) return;
    } else {
      const viewEl = document.getElementById(`view-${currentView}`);
      const hasInputs = !!viewEl?.querySelector('input');
      if (hasInputs && !await showConfirmDialog('Leave this view and go to Home?', 'Leave')) return;
    }
    showView('home');
    setTimeout(focusSidebar, 0);
  });
}

export function showView(viewName) {
  currentView = viewName;
  document.querySelectorAll('.view').forEach(v => {
    v.hidden = v.id !== `view-${viewName}`;
  });
  document.querySelectorAll('[data-view]').forEach(el => {
    el.classList.toggle('active', el.dataset.view === viewName);
  });
  renderView(viewName);
  // ToDo.MD: "when a page opens it should be fully scrolled left" — a wide table (.table-scroll's
  // own overflow-x, e.g. Beacons' Actions column) leaves .app-main itself scrolled right from
  // whichever view was open before. Several renderView() cases (Beacons included) already queue
  // their own setTimeout(0) that scrollIntoView()s a table row and/or focus()es a form field —
  // either can trigger the browser's own horizontal auto-scroll, so resetting scrollLeft here,
  // synchronously, was simply overridden a tick later (confirmed in the field: landed "centre
  // scrolled", between the two). Queuing this in its own later setTimeout(0) instead means it
  // always runs after whichever one a view's own case already queued (same-delay timeouts run in
  // scheduling order) and gets the last word.
  setTimeout(() => document.querySelector('.app-main')?.scrollTo({ left: 0 }), 0);
}

// ---- Render dispatcher ----

export function renderAll() {
  renderHome();
  renderSafety();
  updateDatalistNames();
  updateDatalistClubs();
  updateDatalistRoles();
}

function renderView(v) {
  switch (v) {
    case 'home':         renderHome();         break;
    case 'event':        renderEvent();        break;
    case 'entries':
      renderEntries();
      setTimeout(() => {
        document.querySelector('#entries-tbody tr:last-child')?.scrollIntoView({ block: 'nearest' });
        (state.event.hasPairs
          ? document.getElementById('entry-form-type')
          : document.getElementById('entry-form-peno')
        )?.focus();
      }, 0);
      break;
    case 'helpers':
      renderHelpers();
      setTimeout(() => {
        document.querySelector('#helpers-tbody tr:last-child')?.scrollIntoView({ block: 'nearest' });
        document.getElementById('helper-form-name')?.focus();
      }, 0);
      break;
    case 'finishers':
      renderFinishers();
      setTimeout(() => {
        if (document.getElementById('finisher-mode')?.value !== 'time') {
          document.querySelector('#finishers-tbody tr:last-child')?.scrollIntoView({ block: 'nearest' });
        }
        document.getElementById('finisher-bib')?.focus();
      }, 0);
      break;
    case 'results':      renderResults();      break;
    case 'pre-entries':  renderPreEntries();   break;
    case 'safety':       renderSafety();       break;
    case 'people':
      renderPeople();
      setTimeout(() => document.getElementById('people-filter')?.focus(), 0);
      break;
    case 'clubs':        renderClubs();        break;
    case 'roles':        renderRoles();        break;
    case 'dibbers':
      renderDibbers();
      setTimeout(() => {
        document.querySelector('#dibbers-tbody tr:last-child')?.scrollIntoView({ block: 'nearest' });
        document.getElementById('dibber-form-long')?.focus();
      }, 0);
      break;
    case 'beacons':
      renderBeacons();
      setTimeout(() => {
        document.querySelector('#beacons-tbody tr:last-child')?.scrollIntoView({ block: 'nearest' });
        document.getElementById('beacon-form-acquired')?.focus();
      }, 0);
      break;
    case 'categories':   renderCategories();   break;
    case 'forms':        renderForms();        break;
    case 'si-results':   renderSIResults();    break;
    case 'datafile':     renderDatasets(); break;
    case 'mobile-files': renderMobileFiles(); break;
  }
}

// ---- Event wiring (orchestration) ----

function wireEvents() {
  wireEvent();
  wireEntries();
  wireHelpers();
  wireFinishers();
  wireResults();

  wireSafety();
  wirePreEntries();
  wirePeople();
  wireClubs();
  wireRoles();
  wireDibbers();
  wireBeacons();
  wireCategories();
  wireForms();
  wireSIResults();
  wireMobileFiles();
  wireLinkAlertBanner();
  wireDateInputs();
}

// Boot
document.addEventListener('DOMContentLoaded', init);