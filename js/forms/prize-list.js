'use strict';

import { state } from '../state.js';
import { today } from '../utils.js';
import { formatResults } from '../results.js';
import { openPopup } from './preview.js';
import { boilerplateHTML } from '../print-text.js';
import { brandBoilerplate } from '../results-branding.js';

// Printable prize list built from results.js's formatResults() prize data — a wide table variant
// for A4 and a narrow variant (openPrizeListPreview's isNarrow) sized to a receipt-width thermal
// printer for handing out at presentations. Dev%/time column switches on event.isHandicap, the
// same convention as results-html.js's own seniors table.

function esc(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

const OVERALL_SECTIONS = new Set(['Senior Overall', 'Senior Female Overall', 'Senior Male Overall']);

export function buildPrizeRowsHTML(prizes) {
  const handicap = !!state.event.isHandicap;
  const rows = [];
  let currentSection = null, currentCategory = null;
  for (const p of prizes) {
    if (p.section !== currentSection) {
      currentSection = p.section; currentCategory = null;
      rows.push(`<tr class="prize-section-row"><td colspan="5">${esc(p.section)}</td></tr>`);
    } else if (p.category !== currentCategory) {
      rows.push(`<tr class="prize-cat-sep"><td colspan="5"></td></tr>`);
    }
    currentCategory = p.category;
    const suffix   = p.isJunior ? ' J' : (p.recordBreaker ? ' R' : '');
    const col4     = handicap
      ? (p.deviationPct !== '' && p.deviationPct !== undefined ? `${p.deviationPct}%` : '') + suffix
      : esc(p.time || '') + suffix;
    const showStar = p.multiWinner && !OVERALL_SECTIONS.has(p.section);
    const name     = (showStar ? '* ' : '') + esc(p.name || '');
    rows.push(`<tr>
      <td>${p.position || ''}</td>
      <td>${esc(p.entryCategory || '')}</td>
      <td>${p.inCatPos || ''}</td>
      <td>${col4}</td>
      <td class="prize-name-cell">${name}</td>
    </tr>`);
  }
  return rows.join('');
}

function buildPrizeListHTML(isNarrow) {
  const c         = isNarrow ? 'pln' : 'pl';
  const pageClass = isNarrow ? 'prize-list-narrow' : 'prize-list-page';
  const tblClass  = isNarrow ? 'pln-table' : 'prize-table';
  const { prizes, dsqPrizeRows } = formatResults();
  const allPrizes = [...prizes, ...dsqPrizeRows];
  const event      = state.event;
  const handicap   = !!event.isHandicap;

  let html = `<div class="${isNarrow ? pageClass : `print-page ${pageClass}`}">`;
  html += `<div class="${c}-header">
    <div class="${c}-title">${event.name || 'Race'} — Prize List</div>
    <div class="${c}-date">${event.date || ''}</div>
  </div>`;

  if (!allPrizes.length) {
    html += `<p>No prizes generated yet.</p>`;
  } else {
    html += `<p class="${c}-hint">${handicap ? 'Dev %' : 'Time'} suffix: R = course record &nbsp; J = junior &nbsp; </br> Name prefix: * = multi cat winner</p>`;
    html += `<table class="${tblClass}"><thead><tr>
      <th>Pos</th><th>Cat</th><th>IC</th><th>${handicap ? 'Dev %' : 'Time'}</th><th>Name</th>
    </tr></thead><tbody>`;
    html += buildPrizeRowsHTML(allPrizes);
    html += `</tbody></table>`;
  }

  html += boilerplateHTML(brandBoilerplate(event), `${c}-boilerplate`);
  html += `<div class="${c}-footer">${today()}</div>`;
  html += `</div>`;
  return html;
}

export function openPrizeListPreview(widthMm) {
  const isNarrow  = widthMm < 120;
  const narrowCSS = isNarrow
    ? `@page { size: ${widthMm}mm auto; margin: 0; }
       .prize-list-narrow { width: ${widthMm}mm; padding: 3mm 3mm 3mm 1mm; box-sizing: border-box; }`
    : `@page { size: ${widthMm}mm auto; margin: 0; }
       .print-page { width: ${widthMm}mm; padding: 8mm; box-sizing: border-box; min-height: auto; }`;
  openPopup({
    title:    'Prize List',
    cssLinks: isNarrow ? ['js/forms/prize-list.css'] : ['css/print.css', 'js/forms/prize-list.css'],
    inlineCSS: narrowCSS,
    html: buildPrizeListHTML(isNarrow),
  });
}