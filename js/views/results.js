'use strict';

import { formatResults, computeAvgTop10, getSplitsRows } from '../results.js';
import { getCategoryProgress } from '../safety.js';
import { autoUpdateProgress } from './mobile-files.js';
import { state, saveEvent } from '../state.js';
import { on, showStatus, wireTabBar, showChoiceDialog, showInputDialog, sanitise, renderThead, renderTable, tableColumns } from '../ui.js';
import { escHtml } from '../utils.js';
import { TABLES } from '../strings.js';
import { openPrizeListPreview } from '../forms/index.js';
import { downloadCSV } from '../storage.js';
import { CSV } from '../csv-schema.js';
import { publishResultsHTML, makePublishedUrl, buildSeniorsBodyHTML, buildJuniorsBodyHTML, buildPairsBodyHTML, buildHelpersBodyHTML, buildSplitsColumns, buildSplitsBodyHTML } from '../forms/results-html.js';
import { buildPrizeRowsHTML } from '../forms/prize-list.js';
import { openWindow } from '../popup-guard.js';

// Results tab — computes/renders the senior/junior/pairs results tables, prize list and splits,
// built from formatResults()/getSplitsRows() in the pure results.js module one level down
// (confusingly, the same basename as this file). Opening this view first silently re-runs Mobile
// Files' own Update Progress (autoUpdateProgress(), imported from mobile-files.js) so results
// stay current without an extra network call when nothing's changed.

let _seniors      = [];
let _juniors      = [];
let _prizes       = [];
let _pairsResults = [];
let _splitsRows   = [];
let _maxSplits    = 0;
let _cpNumbers    = [];
let _cpLabels     = {};

export async function renderResults() {
  // Silently re-runs Mobile Files' own Update Progress using whatever file selection was last
  // used for this event, but only when there's proof something genuinely changed since (see
  // autoUpdateProgress()'s own doc in mobile-files.js) — a no-op, no-network-call in the common
  // case (nothing new), so this doesn't turn opening this page into a background stall.
  await autoUpdateProgress();

  const { warnings, seniors, juniors, prizes, dsqPrizeRows, pairsResults, helpersReport } = formatResults();
  _seniors      = seniors;
  _juniors      = juniors;
  _prizes       = prizes;
  _pairsResults = pairsResults;

  renderConflictWarnings(warnings);
  renderResultsTable('results-senior-tbody', seniors);
  renderJuniorsTable('results-junior-tbody', juniors);
  renderProgressTable();

  // Pairs tab — visible only when there are pair entries
  const pairsBtn = document.getElementById('results-tab-pairs-btn');
  if (pairsBtn) pairsBtn.hidden = pairsResults.length === 0;
  renderThead('results-pairs-tbody', TABLES['results-pairs']);
  const pairsTbody = document.getElementById('results-pairs-tbody');
  if (pairsTbody) pairsTbody.innerHTML = buildPairsBodyHTML(pairsResults);

  // Splits tab — visible when SI results carry split times, or mobile checkpoint data exists
  const { maxSplits, cpNumbers, cpLabels, rows: splitsRows } = getSplitsRows(seniors, juniors);
  _splitsRows = splitsRows;
  _maxSplits  = maxSplits;
  _cpNumbers  = cpNumbers;
  _cpLabels   = cpLabels;
  renderSplitsTable(splitsRows, maxSplits, cpNumbers, cpLabels);

  const printBtn = document.getElementById('btn-print-prize-list');
  if (printBtn) printBtn.disabled = prizes.length === 0 && dsqPrizeRows.length === 0;

  const summary = document.getElementById('results-senior-summary');
  if (summary) {
    // %Ldrs/Behind (and this note about them) aren't shown for a Handicap race — see
    // TABLES['results-senior-standard'] in strings.js for why.
    let avgPart = '';
    if (!state.event.isHandicap) {
      const avg = computeAvgTop10(seniors);
      const n   = Math.min(seniors.filter(r => r.position < 9999).length, 10);
      avgPart = avg ? `Top ${n} average: ${avg} = 100% — %Ldrs shows each finisher's time relative to this average` : '';
    }
    const recordPart = seniors.some(r => r.recordBreaker) ? 'R = course record' : '';
    summary.innerHTML = [avgPart, recordPart].filter(Boolean).join('<br>');
  }
  renderPrizes(prizes, dsqPrizeRows);
  renderHelpersReport(helpersReport);
  updateResultsButtons();
  return warnings;
}

// A bib clash between SI results, the stopwatch/manual Finishers list, and Mobile Files' Update
// Progress (formatResults()'s own resolveFinishSources() — see results.js) is resolved
// automatically (SI wins, then stopwatch, then mobile) rather than blocking anything, but it's
// worth the race director actually seeing — a stray mobile pull or a duplicate SI import could
// otherwise silently override the intended time. Persistent (not the usual 10s showStatus() toast)
// since it stays true until the underlying data conflict is actually fixed. Safety Check shows
// the exact same list via safety.js's own getBibConflictWarnings() — the one thing both pages
// need to agree on, so it's computed once here in results.js, not re-derived in either view.
function renderConflictWarnings(warnings) {
  const el = document.getElementById('results-conflict-warnings');
  if (!el) return;
  el.hidden = warnings.length === 0;
  if (warnings.length) {
    el.innerHTML = `<strong>Bib number conflict${warnings.length === 1 ? '' : 's'}:</strong><br>`
      + warnings.map(escHtml).join('<br>');
  }
}

function renderProgressTable() {
  renderTable('results-progress-tbody', tableColumns(TABLES['results-progress'], {
    category:    r => escHtml(r.category),
    entries:     r => String(r.entries),
    finished:    r => r.finished    ? String(r.finished)    : '',
    outstanding: r => r.outstanding ? String(r.outstanding) : '',
    dnf:         r => r.dnf         ? String(r.dnf)         : '',
  }), getCategoryProgress());
}

export function renderResultsTable(tbodyId, results) {
  const cols = state.event.isHandicap
    ? [...TABLES['results-senior'], ...TABLES['results-senior-handicap']]
    : [...TABLES['results-senior'], ...TABLES['results-senior-standard']];
  renderThead(tbodyId, cols);
  const tbody = document.getElementById(tbodyId);
  if (tbody) tbody.innerHTML = buildSeniorsBodyHTML(results);
}

export function renderJuniorsTable(tbodyId, results) {
  renderThead(tbodyId, TABLES['results-junior']);
  const tbody = document.getElementById(tbodyId);
  if (tbody) tbody.innerHTML = buildJuniorsBodyHTML(results);
}

function renderSplitsTable(rows, maxSplits, cpNumbers = [], cpLabels = {}) {
  const splitsBtn = document.getElementById('results-tab-splits-btn');
  if (splitsBtn) splitsBtn.hidden = maxSplits === 0 && cpNumbers.length === 0;
  if (!maxSplits && !cpNumbers.length) return;

  renderThead('results-splits-tbody', buildSplitsColumns(maxSplits, cpNumbers, cpLabels));
  const tbody = document.getElementById('results-splits-tbody');
  if (tbody) tbody.innerHTML = buildSplitsBodyHTML(rows, maxSplits, cpNumbers);
}

export function renderPrizes(prizes, dsqPrizeRows = [], tbodyId = 'prizes-tbody') {
  renderThead(tbodyId, state.event.isHandicap ? TABLES['prizes-handicap'] : TABLES.prizes);
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;
  const allPrizes = [...prizes, ...dsqPrizeRows];
  const hint = document.getElementById('prizes-hint');
  if (hint) hint.innerHTML = allPrizes.length
    ? `R = course record<span style="margin-left:2em">J = junior</span><span style="margin-left:2em">* = multi winner</span>`
    : '';
  tbody.innerHTML = buildPrizeRowsHTML(allPrizes);
}

export function renderHelpersReport(helpersReport) {
  renderThead('results-helpers-tbody', TABLES['results-helpers']);
  const tbody = document.getElementById('results-helpers-tbody');
  if (tbody) tbody.innerHTML = buildHelpersBodyHTML(helpersReport);
}

async function printPrizeList() {
  const choice = await showChoiceDialog('Select paper size for prize list:', [
    { label: 'A4 (210 mm)',             value: '210'    },
    { label: 'Thermal receipt (80 mm)', value: '80'     },
    { label: 'Custom width…',           value: 'custom' },
  ]);
  if (!choice) return;

  let widthMm;
  if (choice === 'custom') {
    const raw = await showInputDialog('Enter paper width in mm:', { defaultValue: '80', placeholder: 'e.g. 80 for thermal, 210 for A4' });
    if (!raw) return;
    widthMm = parseFloat(raw);
    if (!(widthMm > 0)) { showStatus('Invalid paper width.', true); return; }
  } else {
    widthMm = parseFloat(choice);
  }

  openPrizeListPreview(widthMm);
}

function activeResultsTab() {
  return document.querySelector('#results-tab-bar [data-results-tab].active')?.dataset.resultsTab;
}

function updateResultsButtons() {
  const exportBtn  = document.getElementById('btn-export-results-csv');
  const publishBtn = document.getElementById('btn-publish-results');
  const tab = activeResultsTab();

  const seniors = _seniors;
  const juniors = _juniors;

  let exportDisabled;
  if (tab === 'senior')      exportDisabled = seniors.length === 0;
  else if (tab === 'junior') exportDisabled = juniors.length === 0;
  else if (tab === 'pairs')  exportDisabled = _pairsResults.length === 0;
  else if (tab === 'splits') exportDisabled = _splitsRows.length === 0;
  else                       exportDisabled = true;

  const hasAnyResults = seniors.length > 0 || juniors.length > 0;

  if (exportBtn)  exportBtn.disabled  = exportDisabled;
  if (publishBtn) publishBtn.disabled = !hasAnyResults;
  void updateShowPublishedButton();
}

function exportResultsCSV() {
  const eventName = sanitise(state.event.name || 'event');
  const tab = activeResultsTab();
  if (tab === 'junior') {
    downloadCSV(`${eventName}-results-juniors.csv`, _juniors, CSV.results.juniors);
  } else if (tab === 'pairs') {
    const rows = _pairsResults.map(r => {
      const c2   = r.partner?.club;
      const club = c2 && c2 !== r.club ? `${r.club || ''} / ${c2}` : (r.club || '');
      const pg   = r.pairGender || '';
      return { ...r, partnerName: r.partner?.name || '', club, category: pg ? `${r.category || ''} ${pg}`.trim() : (r.category || '') };
    });
    downloadCSV(`${eventName}-results-pairs.csv`, rows, CSV.results.pairs);
  } else if (tab === 'splits') {
    // Split count varies by event (however many controls the SI course had, or how many
    // mobile checkpoints were used), so the column list is built here rather than in the
    // static CSV_SCHEMA — one cumulative/delta pair per SI control, one plain time per mobile
    // checkpoint (no leg-delta concept), flattened out of each row's splits/cpTimes.
    const fields = ['position', 'bibNumber', 'name', 'club', 'category'];
    for (let i = 1; i <= _maxSplits; i++) fields.push(`split${i}Cumulative`, `split${i}Delta`);
    const cpCol = n => typeof n === 'string' ? `${_cpLabels[n] || n}Time` : `cp${n}Time`; // course positions: CP2(1)Time
    for (const n of _cpNumbers) fields.push(cpCol(n));
    fields.push('finishCumulative', 'finishDelta');
    const rows = _splitsRows.map(r => {
      const flat = { position: r.position, bibNumber: r.bibNumber, name: r.name, club: r.club, category: r.category };
      r.splits.forEach((s, i) => {
        flat[`split${i + 1}Cumulative`] = s.cumulative;
        flat[`split${i + 1}Delta`]      = s.delta;
      });
      for (const n of _cpNumbers) flat[cpCol(n)] = r.cpTimes?.[n] || '';
      flat.finishCumulative = r.finishTime.cumulative;
      flat.finishDelta      = r.finishTime.delta;
      return flat;
    });
    downloadCSV(`${eventName}-results-splits.csv`, rows, fields);
  } else {
    downloadCSV(`${eventName}-results-seniors.csv`, _seniors, CSV.results.seniors);
  }
}

async function updateShowPublishedButton() {
  const btn   = document.getElementById('btn-show-embed-code');
  const field = document.getElementById('published-url-field');
  const wrap  = field?.closest('.published-url-wrap');
  const full  = `${window.location.origin}${makePublishedUrl()}`;
  try {
    const res = await fetch(makePublishedUrl(), { method: 'HEAD' });
    const ok  = res.ok;
    if (btn)  btn.disabled = !ok;
    if (field) field.value = ok ? full : '';
    if (wrap)  wrap.hidden = !ok;
  } catch {
    if (btn)  btn.disabled = true;
    if (field) field.value = '';
    if (wrap)  wrap.hidden = true;
  }
}

function showPublished() {
  if (!openWindow(`${window.location.origin}${makePublishedUrl()}`, '_blank', undefined, 'open the published results')) return;
  showStatus('Opened in new tab.');
}

async function publishResults() {
  const notes = await showInputDialog(
    'Notes to appear as a paragraph before the results on the published page (optional):',
    { defaultValue: state.event.notes || '', multiline: true, placeholder: 'e.g. course changes, sponsor thanks, weather notes…' }
  );
  if (notes === null) return;
  if (notes !== (state.event.notes || '')) {
    state.event.notes = notes;
    await saveEvent();
  }

  showStatus('Publishing…');
  try {
    await publishResultsHTML();
  } catch (err) {
    showStatus(err.message, true);
    return;
  }
  const full = `${window.location.origin}${makePublishedUrl()}`;
  if (openWindow(full, '_blank', undefined, 'open the published results')) showStatus('Published — opened in new tab.');
  else showStatus('Published — but the results page could not be opened (pop-ups blocked); use Show published.', true);
  void updateShowPublishedButton();
}

export function wireResults() {
  on('btn-print-prize-list',    'click', printPrizeList);
  on('btn-export-results-csv',  'click', exportResultsCSV);
  on('btn-publish-results',     'click', publishResults);
  on('btn-show-embed-code',     'click', showPublished);
  document.getElementById('published-url-field')?.addEventListener('click', async () => {
    const field = document.getElementById('published-url-field');
    if (!field?.value) return;
    try {
      await navigator.clipboard.writeText(field.value);
      showStatus('URL copied to clipboard.');
    } catch {
      field.select();
    }
  });
  wireTabBar('results-tab-bar', 'tab-results-', 'data-results-tab');
  document.getElementById('results-tab-bar')?.addEventListener('click', updateResultsButtons);
}