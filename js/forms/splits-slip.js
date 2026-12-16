'use strict';

import { state } from '../state.js';
import { escHtml } from '../utils.js';
import { imageTag, toThermalDataUrl } from '../image-prep.js';
import { boilerplateHTML } from '../print-text.js';
import { brandLogos, brandBoilerplate } from '../results-branding.js';
import { buildSplitsSlipData } from '../splits-slip-data.js';
import { printInHiddenFrame } from './preview.js';

// The splits slip: one runner's finish and checkpoint times on the 8cm thermal printer, printed as the
// runner is closed, like the slip SI Timing hands over (ToDo.MD "need a way to print splits for runners as
// the beacon is closed"). Top to bottom: event logo with the organisation name beside it, event name and
// date; the runner's name, bib, beacon, club and category; their finish elapsed time (every correction
// applied) and time-of-day start and finish; each checkpoint visited with the elapsed time and the leg;
// their position so far overall and in category with the leading times; the boiler-plate text; and up to
// two sponsor logos side by side. buildSplitsSlipHTML is a pure string builder over the data from
// js/splits-slip-data.js; printSplitsSlip does the printing through the same silent hidden-iframe route as
// the handicap start slip (preview.js printInHiddenFrame), with the logos reduced to black and white first
// because a thermal head prints only black or white (the stored pictures stay in colour). The event's
// "don't print the logos / boiler-plate text" flags leave those items off the slip.

const WIDTH_MM = 80;
// The thermal printer's unprintable strip on the right edge - see handicap-start-slip.js's RIGHT_EDGE_MM.
const RIGHT_EDGE_MM = 6;

const row = (label, value, cls = '') =>
  `<div class="ssl-row ${cls}"><span class="ssl-lbl">${escHtml(label)}</span><span class="ssl-val">${escHtml(value)}</span></div>`;

function positionBlock(d) {
  if (d.status !== 'finished') return '';
  return `<div class="ssl-block">
      ${row('Overall', `${d.positionOverall} of ${d.finishersOverall} so far`)}
      ${d.leaderOverall ? `<div class="ssl-note">Leading time ${escHtml(d.leaderOverall)}</div>` : ''}
      ${d.positionInCategory ? row(d.category || 'Category', `${d.positionInCategory} of ${d.finishersInCategory} so far`) : ''}
      ${d.positionInCategory && d.leaderInCategory ? `<div class="ssl-note">Leading time ${escHtml(d.leaderInCategory)}</div>` : ''}
    </div>`;
}

// images: { logo, sponsors: [dataUrl, ...] } - already thermal-ready, '' for none.
export function buildSplitsSlipHTML(d, images = { logo: '', sponsors: [] }) {
  const logo = imageTag(images.logo, 'ssl-logo', 'Event logo');
  const header = (logo || d.organisation)
    ? `<div class="ssl-brand">${logo}${d.organisation ? `<span class="ssl-org">${escHtml(d.organisation)}</span>` : ''}</div>` : '';
  const sponsors = (images.sponsors || []).map((s, i) => imageTag(s, 'ssl-sponsor', `Sponsor ${i + 1}`)).join('');
  const times = [d.startTimeOfDay && `Start ${d.startTimeOfDay}`, d.finishTimeOfDay && d.status === 'finished' && `Finish ${d.finishTimeOfDay}`]
    .filter(Boolean);

  const cpRows = d.cps.map(c => `<div class="ssl-cp"><span>${escHtml(c.label)}</span><span>${escHtml(c.elapsed)}</span><span>${escHtml(c.leg)}</span></div>`).join('');
  const cpTable = (d.cps.length || d.finishLeg)
    ? `<div class="ssl-cps">
        <div class="ssl-cp ssl-cp-head"><span>CP</span><span>Elapsed</span><span>Leg</span></div>
        ${cpRows}
        ${d.status === 'finished' ? `<div class="ssl-cp"><span>FINISH</span><span>${escHtml(d.finishElapsed)}</span><span>${escHtml(d.finishLeg)}</span></div>` : ''}
      </div>` : '';

  return `
    <div class="ssl-slip">
      ${header}
      <div class="ssl-header">
        <div class="ssl-title">${escHtml(d.eventName || 'Race')}</div>
        <div class="ssl-date">${escHtml(d.eventDate)}</div>
      </div>
      <div class="ssl-runner">
        <div class="ssl-name"><span class="ssl-bib">${escHtml(d.bibNumber)}</span> ${escHtml(d.name)}</div>
        <div class="ssl-meta">${escHtml([d.beaconNumber ? `Beacon ${d.beaconNumber}` : '', d.club, d.category].filter(Boolean).join(' · '))}</div>
      </div>
      <div class="ssl-big">${d.status === 'finished' ? escHtml(d.finishElapsed) : d.status === 'dsq' ? 'DSQ' : 'DNF'}</div>${d.status === 'dsq' && d.dsqReason ? `<div class="ssl-sub">${escHtml(d.dsqReason)}</div>` : ''}
      ${times.length ? `<div class="ssl-times">${times.map(escHtml).join(' &nbsp; ')}</div>` : ''}
      ${cpTable}
      ${positionBlock(d)}
      ${boilerplateHTML(brandBoilerplate(state.event), 'ssl-boilerplate')}
      ${sponsors ? `<div class="ssl-sponsors">${sponsors}</div>` : ''}
    </div>
  `;
}

// A stored picture reduced for the thermal printer; '' (and the slip prints without it) if it can't be decoded.
async function thermal(dataUrl) {
  try { return await toThermalDataUrl(dataUrl); } catch { return ''; }
}

// Builds and prints one runner's splits slip. Resolves false (nothing printed) for a bib that isn't an
// entry. Used for the automatic print on close, the Close box's Re-print, and nothing else.
export async function printSplitsSlip(bib) {
  const data = buildSplitsSlipData(bib);
  if (!data) return false;
  const brand = brandLogos(state.event); // honours the "don't print the logos" flag
  const [logo, s1, s2] = await Promise.all([brand.logo, ...brand.sponsors].map(src => (src ? thermal(src) : '')));
  await printInHiddenFrame({
    html: buildSplitsSlipHTML(data, { logo, sponsors: [s1, s2].filter(Boolean) }),
    cssHref: 'js/forms/splits-slip.css',
    pageCss: `
    @page { size: ${WIDTH_MM}mm auto; margin: 0; }
    .ssl-slip { width: ${WIDTH_MM}mm; padding: 3mm ${RIGHT_EDGE_MM}mm 3mm 1mm; box-sizing: border-box; }
  `,
  });
  return true;
}
