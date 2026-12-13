'use strict';

import { state } from '../state.js';
import { escHtml, timeToSeconds, secondsToTime } from '../utils.js';
import { fetchCssAll, reportPrintCssFailure, waitForImages, reportPrintImageFailure } from './preview.js';

// Printable handicap-race start slip: one runner's individual start clock-time, computed from
// their predicted time versus the event's handicap target (see computeHandicapStart), handed to
// them at registration. Printed straight to a hidden iframe's print() rather than preview.js's
// popup — see openStartSlipPreview's own comment — since live registration has no time for a
// popup dialog to be dismissed.

const SECONDS_PER_DAY = 86400;

/**
 * A runner's start offset depends only on their own predicted time and the event's target
 * time — never on any other entrant — so this can be computed and printed the moment a single
 * entry is saved, with no "generate all starts" batch step.
 *
 * Returns the start clock time: the offset (handicapTargetTime − predictedTime) added to
 * event.startTime, as a time-of-day, for a human to read against a clock/watch at the start line.
 */
export function computeHandicapStart(entry) {
  const offsetSecs = timeToSeconds(state.event.handicapTargetTime) - timeToSeconds(entry.predictedTime);
  const clockSecs  = (timeToSeconds(state.event.startTime) + offsetSecs + SECONDS_PER_DAY) % SECONDS_PER_DAY;
  return secondsToTime(clockSecs);
}

export function buildStartSlipHTML(entry) {
  const startClockTime = computeHandicapStart(entry);
  const event = state.event;

  return `
    <div class="hss-slip">
      <div class="hss-header">
        <div class="hss-title">${escHtml(event.name || 'Handicap Race')}</div>
        <div class="hss-date">${escHtml(event.date || '')}</div>
      </div>
      <div class="hss-row"><span class="hss-lbl">Bib</span><span class="hss-val hss-bib">${escHtml(entry.bibNumber)}</span></div>
      <div class="hss-row"><span class="hss-lbl">Name</span><span class="hss-val">${escHtml(entry.name)}</span></div>
      <div class="hss-row"><span class="hss-lbl">Predicted</span><span class="hss-val">${escHtml(entry.predictedTime)}</span></div>
      <div class="hss-row hss-row-big"><span class="hss-lbl">START TIME</span><span class="hss-val hss-start-time">${escHtml(startClockTime)}</span></div>
      <div class="hss-footer">No watches permitted.</div>
    </div>
  `;
}

const WIDTH_MM = 80;

// The thermal printer has a real ~3mm unprintable margin on the physical right edge of the
// paper. .hss-val's values are right-aligned (unlike the prize list's left-aligned table, which
// never puts ink that close to the edge and so never hit this), so they need an actual buffer
// past that unprintable zone, not just padding equal to it — 3mm of padding alone put the
// right-aligned text exactly on the boundary, with nothing to absorb any overshoot.
const RIGHT_EDGE_MM = 6;

// Printed via a hidden iframe (not preview.js's openPopup, which opens a visible new window) —
// during live registration there's no time for a popup to flash up and be dismissed, so this
// goes straight to print() with nothing for the registration desk to interact with beyond
// whatever the browser's own print dialog itself requires. See ToDo.MD/plan notes: a fully
// silent, no-dialog print needs the browser launched with a silent-printing flag (e.g. Chrome's
// --kiosk-printing) — that's a one-time race-day browser/OS setup, not something this code can do.
// (A right-edge print-margin bug was once chased by switching this to openPopup() instead —
// see ToDo.MD; that made things worse, a leftover window needing a manual close, and didn't even
// fix the margin. Reverted — the actual fix was RIGHT_EDGE_MM above, not the print mechanism.)
export function openStartSlipPreview(entry) {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  const cleanup = () => iframe.remove();

  const doc  = iframe.contentDocument;
  const head = doc.head;

  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  head.appendChild(meta);

  // The stylesheet is fetched by this page and injected as text, not linked: a script-created
  // iframe isn't controlled by the service worker, so a <link> inside it fails offline (see
  // preview.js's header). The <style> is added now, to keep its place ahead of the one below.
  const cssStyle = doc.createElement('style');
  head.appendChild(cssStyle);
  const cssLoaded = fetchCssAll(['js/forms/handicap-start-slip.css']).then(({ texts, failed }) => {
    cssStyle.textContent = texts[0];
    reportPrintCssFailure(failed);
    return waitForImages(doc).then(reportPrintImageFailure);
  });

  const style = doc.createElement('style');
  style.textContent = `
    @page { size: ${WIDTH_MM}mm auto; margin: 0; }
    .hss-slip { width: ${WIDTH_MM}mm; padding: 3mm ${RIGHT_EDGE_MM}mm 3mm 1mm; box-sizing: border-box; }
  `;
  head.appendChild(style);

  doc.body.className = 'print-preview';
  doc.body.innerHTML = buildStartSlipHTML(entry);

  cssLoaded.then(() => {
    iframe.contentWindow.addEventListener('afterprint', cleanup);
    setTimeout(cleanup, 5000); // fallback in case afterprint doesn't fire
    iframe.contentWindow.print();
  });
}
