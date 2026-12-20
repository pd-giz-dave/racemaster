'use strict';

import { state }                           from '../state.js';
import { formatResults, computeAvgTop10, getSplitsRows } from '../results.js';
import { getEntryName } from '../entries.js';
import { getCategoryPriority }             from '../categories.js';
import { toISODate, escHtml }  from '../utils.js';
import { sanitise }            from '../ui.js';
import { TABLES }              from '../strings.js';
import { resultsHeaderHTML, resultsFooterHTML, generatedByHTML } from '../results-branding.js';
import { cpLabel } from '../course-bib.js';

// Shared row/column HTML builders for results tables, used both by the live app's on-screen
// results view and by publishResultsHTML() below, which renders the same markup into a
// standalone static page (served with publish.css/publish.js, this file's sibling in js/publish/)
// for publishing results with no server-side app running. Keeping one set of builders means the
// published page can never drift out of sync with what's shown on screen.

function wrap(title, body) {
  const org  = escHtml(state.event.organisation || '');
  const name = escHtml(state.event.name         || '');
  const date = escHtml(state.event.date         || '');
  const bannerEvent = [org ? `${org} — ${name}` : name, date].filter(Boolean).join(' · ');
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(title)}</title>
<link rel="icon" href="favicon.ico" type="image/x-icon" sizes="48x48">
<link rel="apple-touch-icon" href="icon-192.png">
<link rel="stylesheet" href="publish.css">
</head>
<body>
<header class="rm-banner">
  <img src="favicon.ico" class="rm-icon" alt="">
  <span class="rm-brand">RaceMaster</span>
  <span class="rm-event">${bannerEvent}</span>
  <a href="/results" class="rm-all-link">All Results</a>
</header>
<div class="re-page">
${resultsHeaderHTML(state.event)}
<div class="re-search-row"><input type="search" id="re-search" placeholder="Search results…" autocomplete="off"></div>
${body}
${resultsFooterHTML(state.event)}
${generatedByHTML(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}
</div>
<script src="publish.js"></script>
</body></html>`;
}


// ---- Shared tbody row builders (used by screen rendering and publish HTML) ----

// What an unplaced row (position 9999) shows in place of a position or time: DSQ for a runner the course
// definition disqualified (hover for why), otherwise DNF.
function unplacedHTML(r) {
  return r.courseDsq
    ? `<span class="results-dsq-badge" title="${escHtml(r.dsqReason || '')}">DSQ</span>`
    : 'DNF';
}

export function buildSeniorsBodyHTML(results) {
  const handicap = !!state.event.isHandicap;
  return results.map(r => {
    const pos  = r.position < 9999 ? r.position : unplacedHTML(r);
    const time = r.position < 9999 ? escHtml(r.time || '') + (r.recordBreaker ? ' R' : '') : '';
    // %Ldrs/Behind rank by raw elapsed time, meaningless once starts are staggered — shown
    // instead of (not alongside) the handicap-only Predicted/Dev%/DSQ cells below.
    const standardCells = !handicap
      ? `<td>${r.pctLdrs ? r.pctLdrs + '%' : ''}</td><td>${escHtml(r.behindTime||'')}</td>` : '';
    const handicapCells = handicap ? `
      <td>${escHtml(r.predictedTime || '')}</td>
      <td>${r.deviationPct !== '' && r.deviationPct !== undefined ? r.deviationPct + '%' : ''}</td>
      <td>${r.dsq ? '<span class="results-dsq-badge">DSQ</span>' : ''}</td>` : '';
    return `<tr${r.dsq ? ' class="results-dsq-row"' : ''}>
      <td>${pos}</td><td>${escHtml(r.bibNumber||'')}</td>
      <td>${escHtml(r.inCatPos||'')}</td>
      <td>${escHtml(getEntryName(r))}</td><td>${escHtml(r.club||'')}</td>
      <td>${escHtml(r.category||'')}</td><td>${time}</td>${standardCells}${handicapCells}</tr>`;
  }).join('');
}

export function buildJuniorsBodyHTML(results) {
  const groups = new Map();
  for (const r of results) {
    const cat = r.category || '';
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(r);
  }
  const sortedCats = [...groups.keys()].sort((a, b) => getCategoryPriority(a) - getCategoryPriority(b));
  for (const cat of sortedCats) {
    groups.get(cat).sort((a, b) => {
      if (a.position >= 9999 && b.position < 9999) return 1;
      if (a.position < 9999 && b.position >= 9999) return -1;
      return a.position - b.position;
    });
  }
  const rows = [];
  sortedCats.forEach((cat, i) => {
    if (i > 0) rows.push(`<tr class="results-cat-separator"><td colspan="6"></td></tr>`);
    for (const r of groups.get(cat)) {
      const time = r.position < 9999 ? escHtml(r.time || '') : unplacedHTML(r);
      rows.push(`<tr>
        <td>${escHtml(r.bibNumber||'')}</td>
        <td>${escHtml(r.inCatPos||'')}</td><td>${escHtml(getEntryName(r))}</td>
        <td>${escHtml(r.club||'')}</td><td>${escHtml(r.category||'')}</td>
        <td>${time}</td></tr>`);
    }
  });
  return rows.join('');
}

export function buildPairsBodyHTML(pairsResults) {
  return pairsResults.map(r => {
    const pos   = r.position < 9999 ? r.position : unplacedHTML(r);
    const time  = r.position < 9999 ? escHtml(r.time || '') : unplacedHTML(r);
    const club2 = r.partner?.club;
    const club  = club2 && club2 !== r.club ? `${r.club || ''} / ${club2}` : (r.club || '');
    const pg    = r.pairGender || '';
    const cat   = pg ? `${r.category || ''} ${pg}`.trim() : (r.category || '');
    return `<tr>
      <td>${pos}</td><td>${escHtml(r.bibNumber||'')}</td><td>${r.inCatPos||''}</td>
      <td>${escHtml(r.name||'')}</td><td>${escHtml(r.partner?.name||'')}</td>
      <td>${escHtml(club)}</td><td>${escHtml(cat)}</td><td>${time}</td></tr>`;
  }).join('');
}

export function buildHelpersBodyHTML(helpersReport) {
  return helpersReport.map(h => `<tr>
    <td>${escHtml(h.role||'')}</td><td>${escHtml(h.name||'')}</td>
    <td>${escHtml(h.club||'')}</td><td>${escHtml(h.cat||'')}</td>
    <td>${escHtml(h.lastRaced||'')}</td></tr>`).join('');
}

/** results-splits columns from strings.js, with the 'split' proforma cloned once per
 *  event split (id/label/title suffixed "_N") — shared by the on-screen table (via
 *  renderThead) and the published HTML (via buildSplitsHeadHTML below), so both stay
 *  in sync with a single set of labels. cpNumbers (from getSplitsRows()'s own return
 *  value) gives one CP*n* column per mobile checkpoint — a beacon event has maxSplits === 0 and
 *  cpNumbers doing all the work. A race's checkpoints come from SI or from beacons, never both, so
 *  when SI supplies the splits (maxSplits > 0) the beacon columns are not repeated after them. With
 *  a course defined the keys are course positions ('2#1') and cpLabels (also from getSplitsRows())
 *  names them CP2(1) etc. */
export function buildSplitsColumns(maxSplits, cpNumbers = [], cpLabels = {}) {
  if (maxSplits > 0) cpNumbers = [];
  const base      = TABLES['results-splits'];
  const idx       = base.findIndex(c => c.id === 'split');
  const proforma  = base[idx];
  const splitCols = Array.from({ length: maxSplits }, (_, i) => {
    const n = i + 1;
    return { id: `${proforma.id}_${n}`, label: `${proforma.label} ${n}`, title: `${proforma.title} ${n}` };
  });
  const cpCols = cpNumbers.map(n => ({
    id: `cp_${n}`,
    label: cpLabel(n, cpLabels),
    title: `Approximate elapsed time at ${cpLabel(n, cpLabels)} from Mobile Files — timestamp-based, not authoritative`,
  }));
  return [...base.slice(0, idx), ...splitCols, ...cpCols, ...base.slice(idx + 1)];
}

export function buildSplitsHeadHTML(maxSplits, cpNumbers = [], cpLabels = {}) {
  return '<tr>' + buildSplitsColumns(maxSplits, cpNumbers, cpLabels)
    .map(c => `<th${c.class ? ` class="${c.class}"` : ''}${c.title ? ` title="${escHtml(c.title)}"` : ''}>${escHtml(c.label)}</th>`).join('') + '</tr>';
}

// Cumulative time on top, leg time (since the previous control) below — same
// two-line pattern used elsewhere for pair rows (e.g. views/entries.js). Mobile checkpoint
// times have no leg-delta concept of their own, so a CP cell is always just passed
// { cumulative } — delta being falsy already renders as a plain single-line cell.
function splitCellHTML({ cumulative, delta } = {}) {
  const cum = escHtml(cumulative || '');
  return delta ? `${cum}<br><span style="color:var(--muted);font-size:0.85em">${escHtml(delta)}</span>` : cum;
}

// A row with no result position at all (status set by getSplitsRows() — seen at a checkpoint,
// never finished) shows why, rather than the raw sentinel position value used only for sorting.
function splitsPositionLabel(r) {
  if (r.status === 'dsq')         return 'DSQ';
  if (r.status === 'dnf')         return 'DNF';
  if (r.status === 'outstanding') return 'Out on course';
  return r.position;
}

export function buildSplitsBodyHTML(rows, maxSplits, cpNumbers = []) {
  if (maxSplits > 0) cpNumbers = []; // SI is the source: no beacon columns (see buildSplitsColumns)
  return rows.map(r => {
    const splitCells = Array.from({ length: maxSplits }, (_, i) => `<td class="col-time">${splitCellHTML(r.splits[i])}</td>`).join('');
    const cpCells = cpNumbers.map(n => `<td class="col-time">${splitCellHTML({ cumulative: r.cpTimes?.[n] || '' })}</td>`).join('');
    return `<tr><td>${escHtml(String(splitsPositionLabel(r)))}</td><td>${escHtml(r.bibNumber||'')}</td>
      <td>${escHtml(r.name||'')}</td><td class="col-club">${escHtml(r.club||'')}</td><td>${escHtml(r.category||'')}</td>${splitCells}${cpCells}
      <td class="col-time">${splitCellHTML(r.finishTime)}</td></tr>`;
  }).join('');
}

// ---- Publish section builders (wrap row HTML in full table markup) ----

function section(label, count, content) {
  return `<details class="re-section-details"><summary>${label} (${count})</summary>${content}</details>`;
}

function juniorsSection(juniors) {
  if (!juniors.length) return '';
  return section('Junior Results', juniors.length, `<table class="data-table re-sortable">
  <thead><tr><th>Bib</th><th>In Cat</th><th>Name</th><th>Club</th><th>Cat</th><th>Time</th></tr></thead>
  <tbody>${buildJuniorsBodyHTML(juniors)}</tbody>
</table>`);
}

function seniorsSection(seniors) {
  if (!seniors.length) return '';
  const handicap = !!state.event.isHandicap;
  // %Ldrs/Behind (and the note explaining them) aren't shown for a Handicap race — they rank by
  // raw elapsed time, meaningless once starts are staggered.
  let avgPart = '';
  if (!handicap) {
    const avg = computeAvgTop10(seniors);
    const n   = Math.min(seniors.filter(r => r.position < 9999).length, 10);
    avgPart = avg ? `Top ${n} average: ${avg} = 100% — %Ldrs shows each finisher's time relative to this average` : '';
  }
  const recordPart = seniors.some(r => r.recordBreaker) ? 'R = course record' : '';
  const note = [avgPart, recordPart].filter(Boolean).join('<br>');
  const summary = note ? `<p class="re-summary">${note}</p>` : '';
  const standardHead = !handicap ? '<th>%Ldrs</th><th>Behind</th>' : '';
  const handicapHead = handicap ? '<th>Predicted</th><th>Dev %</th><th>DSQ</th>' : '';
  return section('Senior Results', seniors.length, `${summary}<table class="data-table re-sortable">
  <thead><tr><th>Pos</th><th>Bib</th><th>In Cat</th><th>Name</th><th>Club</th><th>Cat</th><th>Time</th>${standardHead}${handicapHead}</tr></thead>
  <tbody>${buildSeniorsBodyHTML(seniors)}</tbody>
</table>`);
}

function pairsSection(pairsResults) {
  if (!pairsResults.length) return '';
  return section('Pairs Results', pairsResults.length, `<table class="data-table re-sortable">
  <thead><tr><th>Pos</th><th>Bib</th><th>In Cat</th><th>Name</th><th>Partner</th><th>Club</th><th>Cat</th><th>Time</th></tr></thead>
  <tbody>${buildPairsBodyHTML(pairsResults)}</tbody>
</table>`);
}

function helpersSection(helpersReport) {
  if (!helpersReport.length) return '';
  return section('Helpers', helpersReport.length, `<table class="data-table re-sortable">
  <thead><tr><th>Role</th><th>Name</th><th>Club</th><th>Cat</th><th>Last Raced</th></tr></thead>
  <tbody>${buildHelpersBodyHTML(helpersReport)}</tbody>
</table>`);
}

function splitsSection(splitsRows, maxSplits, cpNumbers = [], cpLabels = {}) {
  if ((!maxSplits && !cpNumbers.length) || !splitsRows.length) return '';
  return section('Splits', splitsRows.length, `<div class="re-table-scroll"><table class="data-table re-sortable">
  <thead>${buildSplitsHeadHTML(maxSplits, cpNumbers, cpLabels)}</thead>
  <tbody>${buildSplitsBodyHTML(splitsRows, maxSplits, cpNumbers)}</tbody>
</table></div>`);
}

const SECTIONS = {
  combined: ({ seniors, juniors, pairsResults, helpersReport, splitsRows, maxSplits, cpNumbers, cpLabels }) =>
    juniorsSection(juniors) + seniorsSection(seniors) + pairsSection(pairsResults) + helpersSection(helpersReport) + splitsSection(splitsRows, maxSplits, cpNumbers, cpLabels),
  juniors:  ({ juniors })         => juniorsSection(juniors),
  seniors:  ({ seniors })         => seniorsSection(seniors),
  helpers:  ({ helpersReport })   => helpersSection(helpersReport),
  pairs:    ({ pairsResults })    => pairsSection(pairsResults),
};

const TITLES = {
  combined: () => state.event.name || 'Results',
  juniors:  () => `${state.event.name || 'Results'} — Juniors`,
  seniors:  () => `${state.event.name || 'Results'} — Seniors`,
  helpers:  () => `${state.event.name || 'Results'} — Helpers`,
  pairs:    () => `${state.event.name || 'Results'} — Pairs`,
};

function makeFilename() {
  const name = sanitise(state.event.name || 'results');
  const date = toISODate(state.event.date || '');
  return date ? `${name}_${date}_results.html` : `${name}_results.html`;
}

export function makePublishedUrl() {
  return `/results/${makeFilename()}`;
}

export async function publishResultsHTML() {
  const data     = formatResults();
  const splits   = getSplitsRows(data.seniors, data.juniors);
  const filename = makeFilename();
  const notesHtml = state.event.notes?.trim()
    ? `<p class="re-notes">${escHtml(state.event.notes).replace(/\r\n/g, '\n').replace(/\n/g, '<br>')}</p>`
    : '';
  const html     = wrap(TITLES.combined(), notesHtml + SECTIONS.combined({ ...data, splitsRows: splits.rows, maxSplits: splits.maxSplits, cpNumbers: splits.cpNumbers, cpLabels: splits.cpLabels }));
  const token    = localStorage.getItem('racemaster-token');
  const res = await fetch('/api/publish-results', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
    body:    JSON.stringify({ filename, html, copy: [
      { src: 'js/publish/publish.css', name: 'publish.css' },
      { src: 'js/publish/publish.js',  name: 'publish.js'  },
      { src: 'favicon.ico',            name: 'favicon.ico'  },
      { src: 'icon-192.png',           name: 'icon-192.png' },
    ]}),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Server error ${res.status}`);
  }
  const { url } = await res.json();
  return url;
}