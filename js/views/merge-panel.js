'use strict';

// The "Merge" panel shared by the People, Beacons and Dibbers pages: merge another list's rows
// into this one, taken either from a JSON file or from another dataset the user can read. The
// three pages differ only in which DOM ids they use, which key of the JSON/dataset holds the rows
// (`people`, `beacons`, `dibbers`) and how a row is merged in, so that is all a caller supplies
// (see wireMergePanel()'s own parameters); everything else — the status line, the dataset
// picker, error handling — lives here once instead of being copied per page.

import { on, pickFile } from '../ui.js';
import { escHtml } from '../utils.js';
import { getSession, apiListDatasets, apiReadDataset } from '../storage.js';

// Wires one page's merge panel.
//   panelId/statusId/dsRowId/dsSelectId — the panel, its status line, the dataset picker's row
//                                         and its <select>
//   buttons   — { open, cancel, fromFile, doDataset } element ids to hook up
//   rowsKey   — where the rows live in an exported JSON file / dataset ('beacons', ...)
//   apply     — async (rows) => ({ added, updated }), merges them into the page's own list
export function wireMergePanel({ panelId, statusId, dsRowId, dsSelectId, buttons, rowsKey, apply }) {
  const setStatus = (msg, isError = false) => {
    const el = document.getElementById(statusId);
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? 'var(--danger)' : 'var(--success,#1a6e3c)';
  };
  const done = ({ added, updated }) => setStatus(`Done: ${added} added, ${updated} updated.`);

  async function mergeFromFile() {
    const text = await pickFile('.json');
    if (!text) return;
    let data;
    try { data = JSON.parse(text); } catch { setStatus('Not valid JSON.', true); return; }
    if (!Array.isArray(data?.[rowsKey])) { setStatus(`JSON file has no ${rowsKey} array.`, true); return; }
    setStatus('Merging…');
    done(await apply(data[rowsKey]));
  }

  async function mergeFromDataset(path) {
    const session = getSession();
    if (!session) { setStatus('Not signed in.', true); return; }
    setStatus('Fetching…');
    try {
      const [owner, fullName] = path.split('/');
      const data = await apiReadDataset(session.token, owner, fullName);
      if (!Array.isArray(data?.[rowsKey])) { setStatus(`No ${rowsKey} in that dataset.`, true); return; }
      done(await apply(data[rowsKey]));
    } catch (e) {
      setStatus('Error: ' + e.message, true);
    }
  }

  function openPanel() {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    panel.hidden = false;
    setStatus('');

    const session = getSession();
    const dsRow = document.getElementById(dsRowId);
    if (!dsRow) return;
    if (!session) { dsRow.hidden = true; return; }

    dsRow.hidden = false;
    const sel = document.getElementById(dsSelectId);
    sel.innerHTML = '<option value="">Loading…</option>';
    sel.disabled = true;

    apiListDatasets(session.token).then(datasets => {
      const opts = datasets
        .filter(d => `${d.owner}/${d.fullName}` !== session.dataset)
        .map(d => `<option value="${escHtml(d.owner)}/${escHtml(d.fullName)}">${escHtml(d.name)} (${escHtml(d.owner)})</option>`);
      sel.innerHTML = '<option value="">— select dataset —</option>' + opts.join('');
      sel.disabled = false;
    }).catch(() => {
      sel.innerHTML = '<option value="">Could not load datasets</option>';
      sel.disabled = true;
    });
  }

  on(buttons.open,     'click', openPanel);
  on(buttons.cancel,   'click', () => { document.getElementById(panelId).hidden = true; });
  on(buttons.fromFile, 'click', mergeFromFile);
  on(buttons.doDataset, 'click', () => {
    const path = document.getElementById(dsSelectId)?.value;
    if (!path) { setStatus('Select a dataset first.', true); return; }
    mergeFromDataset(path);
  });
}
