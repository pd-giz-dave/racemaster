'use strict';

import { buildProgressRows } from './mobile-files-progress.js';
import { currentDatasetContext } from './mobile-files-shared.js';
import { closedState, closeBib, uncloseBib, isSlipPrinted, markSlipPrinted } from './progress-adjust.js';
import { printSplitsSlip } from './forms/splits-slip.js';

// When a runner's splits slip is printed (ToDo.MD "need a way to print splits for runners as the beacon is
// closed"), kept apart from the slip itself (js/forms/splits-slip.js) and from the Progress tab's DOM.
//
// A runner is "closed" when the Close phone has closed their beacon, or the operator has closed their bib
// at the Progress tab's Close box (progress-adjust.js closedState). Each close prints one slip, and
// remembers it has (state.progressAdjust 'printed', keyed on that particular close), so Update Progress
// rebuilding everything, or a page reload, never prints it twice; closing a bib again after un-closing it
// is a new close and prints again. The "Print splits" checkbox says whether this browser prints at all: it
// is per browser (the one wired to the thermal printer) and per dataset, and off by default, so only the
// machine that should print does. Switching it on never prints the past - everything already closed is
// marked printed first - because a flood of old slips on the thermal roll helps nobody; the Close box's
// Re-print is how to print one on request. The checkbox is honoured for both kinds of close.

const KEY = 'racemaster-print-splits';

export function isPrintSplitsEnabled() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    return !!saved && saved.context === currentDatasetContext() && !!saved.enabled;
  } catch { return false; }
}

function closedRows() {
  return buildProgressRows().filter(r => r.closedState?.closed);
}

export async function setPrintSplitsEnabled(on) {
  if (on) {
    for (const r of closedRows()) await markSlipPrinted(r.bibNumber, r.closedState.key); // never print the past
  }
  try { localStorage.setItem(KEY, JSON.stringify({ context: currentDatasetContext(), enabled: !!on })); } catch { /* best effort */ }
}

// One run at a time: a second request while printing just asks the running one to look again when it is done.
let running = null;
let again = false;

/**
 * Prints the slip for every closed runner whose close hasn't been printed yet, oldest close first; resolves
 * how many were printed. Does nothing when printing is switched off. `printer` is for tests.
 */
export function printPendingSlips(printer = printSplitsSlip) {
  if (!isPrintSplitsEnabled()) return Promise.resolve(0);
  if (running) { again = true; return running; }
  running = (async () => {
    let printed = 0;
    do {
      again = false;
      const pending = closedRows()
        .filter(r => !isSlipPrinted(r.bibNumber, r.closedState.key))
        .sort((a, b) => a.closedState.at.localeCompare(b.closedState.at) || a.bibNumber - b.bibNumber);
      for (const r of pending) {
        // Marked before printing: a printer fault is one missed slip (Re-print fixes it), never a loop.
        await markSlipPrinted(r.bibNumber, r.closedState.key);
        try { if (await printer(r.bibNumber)) printed++; } catch (e) { console.warn('[splits] slip print failed for bib', r.bibNumber, e); }
      }
    } while (again);
    return printed;
  })().finally(() => { running = null; });
  return running;
}

// The Close box's view of one bib: whether it exists, and whether/how it is closed.
export function describeBib(bib) {
  const row = buildProgressRows().find(r => r.bibNumber === +bib);
  if (!row || row.invalid) return { exists: false };
  return { exists: true, row, closed: row.closedState.closed, source: row.closedState.source, at: row.closedState.at };
}

/** Close box: close the bib if it isn't closed (printing its slip if printing is on). */
export async function closeBibAndPrint(bib, printer) {
  if (describeBib(bib).closed) return;
  await closeBib(bib);
  await printPendingSlips(printer);
}

/** Close box: take a close back (a manual one, or the Close phone's, until it records a different one). */
export async function uncloseBibNow(bib) {
  const d = describeBib(bib);
  if (!d.exists || !d.closed) return;
  await uncloseBib(bib, d.row.beaconClosedAt || '');
}

/** Close box: print the slip again, whatever the checkbox says (the operator asked for it). */
export async function reprintSlip(bib, printer = printSplitsSlip) {
  if (!describeBib(bib).closed) return false;
  return printer(+bib);
}
