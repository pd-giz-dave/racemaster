'use strict';

// Devices tab — DOM rendering only. The actual segment-view/list-building logic lives in
// js/mobile-files-devices.js (no DOM at all); this file is the thin layer that turns those rows
// into table columns and the two view/raw modals. Pure rendering: nothing here ever calls back
// into mobile-files.js's renderMobileFiles(), so this stays a leaf mobile-files-progress.js
// can safely import from too, without risking a circular import back to the
// main file (see mobile-files.js's own doc on dependency injection for why that matters).
// Rows for phones found by the WiFi scan carry a link badge and a Connect / Disconnect button. The tick
// box only SELECTS a device (for Update Progress and adoption); reaching a phone over WiFi is done
// with its Connect button alone, whether or not the row is ticked.

import { getIsAdmin } from '../storage.js';
import { renderTable, tableColumns } from '../ui.js';
import { escHtml, formatElapsedSeconds } from '../utils.js';
import { TABLES } from '../strings.js';
import { sanitiseName } from '../mobile-stores.js';
import { rowKey, selectedKeys, muleNameFromVia, formatRaceDate, formatDateTime, formatStoredTimestamp, raceNameOf, byLineNumber, computeIncorporationStatus } from '../mobile-files-shared.js';
import { buildSegmentView, whenOf, locationSummary, formatCount, displayNote, flattenDevices, latestModeStart, collapsePingRuns, withLivePhones, muleDeviceNames, isHereMule } from '../mobile-files-devices.js';

// ToDo.MD's "Random tweaks": the segment view used to pair a Bibs-family row and a Time-family
// row side by side by splitNumber, because a device's current segment could genuinely hold both
// at once. It can't any more — a device's mode (Time vs Bibs/CP/Close/Count) is now declared
// once, explicitly, by its own ModeStart record (see mobile-files-devices.js's own rowFamily
// doc) — one shared "Bib/Split" column (showing whichever of bibNumber/splitTime this particular
// row actually carries), rather than two column groups mostly left blank.
//
// ToDo.MD ("viewing device file is getting muddled wrt close and count entries ... these should
// be options on the view selector not sub-sections within the view"): a device that's switched
// mode without an intervening Reset can genuinely have more than one of buildSegmentView()'s four
// segments open at once (see that function's own doc) — rather than ever merging more than one of
// them into this one modal, js/views/mobile-files.js's own viewDeviceRow() calls
// deviceViewOptions() (mobile-files-devices.js) first and always hands this modal lines already
// narrowed to exactly one (location, mode) combination, so this always renders a single plain
// table, same as before any of this Close/Count-mode work existed.
export function showDeviceModal(owner, raceLabel, deviceName, lines, fallbackMode) {
  const { timeSegment, bibsSegment, closeSegment, countSegment } = buildSegmentView(lines);
  const visibleRows = [...timeSegment, ...bibsSegment, ...closeSegment, ...countSegment].sort(byLineNumber);
  // Scoped to the same current segment Location/counts already are (see latestModeStart()'s own
  // doc) — a completely-reset device (every visit properly closed) correctly shows '—' here too,
  // not whatever mode used to apply before the reset (ToDo.MD: "device view shows a blank
  // location but has retained the mode, that should be blank too").
  //
  // [fallbackMode] (js/views/mobile-files.js's own viewDeviceRow(), passing deviceViewOptions()'s
  // own `chosen.mode`) — racemaster-mobile's own TODO.md "amalgamate Bibs, Count and Close modes"
  // means a genuine Count/Close-role device's ModeStart note is now always literally 'Bibs'
  // (AppMode only has TIME/BIBS — ~/racemaster-mobile's data/settings/AppMode.kt), so the record's
  // own note is no longer specific enough on its own: deviceViewOptions() merges that marker row
  // into the "Count"/"Close" option it belongs to (see its own doc), so `noteMode` below reads
  // back as the generic 'Bibs' even there. [fallbackMode] — the dropdown's own, more specific
  // notion of which option this actually is — wins whenever the two disagree this way. An
  // old-format file's own literal 'CP'/'Close'/'Count' note (predating this app update) is still
  // shown as-is otherwise, more specific than the generic FAMILY_LABELS string fallbackMode would
  // give for it. A completely-reset device (every visit properly closed) still correctly shows
  // '—' here (ToDo.MD: "device view shows a blank location but has retained the mode, that should
  // be blank too") — neither noteMode nor fallbackMode exist for it (see viewDeviceRow's own
  // no-options fallback, which passes no fallbackMode at all).
  const noteMode = latestModeStart(timeSegment, bibsSegment, closeSegment, countSegment)?.note;
  const mode = (noteMode === 'Bibs' && fallbackMode && fallbackMode !== 'Bibs') ? fallbackMode : (noteMode || fallbackMode || '—');

  // Line # leads every row (ToDo.MD: "in the per mode views include the line number as a leadin
  // column so they can be manually matched to the raw view for diagnostic purposes") — this
  // segment view folds/reorders/omits rows relative to the raw file (currentSegment()'s own
  // Reset-closing, Undo-folding, Location-boundary splitting — see mobile-files-devices.js's own
  // doc), so a row's lineNumber is the only thing that still ties it back to its own line in the
  // Raw modal once it's shown here. When (ToDo.MD: "show the timestamp on device lines when they
  // are viewed, next to the line# column") sits right beside it for the same reason — matching a
  // row to the Raw modal by line number alone still leaves the two side by side on screen to
  // sanity-check against that row's own raw timestamp column there, rather than having to scan
  // past Split #/Action/Bib first.
  const rows = visibleRows.map(r => `<tr>
      <td>${r.lineNumber ?? ''}</td>
      <td>${whenOf(r)}</td>
      <td>${r.splitNumber ?? ''}</td>
      <td>${escHtml(r.action)}</td>
      <td>${r.splitTime != null ? formatElapsedSeconds(r.splitTime) : escHtml(r.bibNumber ?? '')}</td>
      <td>${escHtml(displayNote(r.action, r.note) ?? '')}</td>
    </tr>`).join('');

  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.innerHTML = `
    <div class="modal-box" style="width:820px">
      <div class="modal-header">
        <h2>${escHtml(deviceName)} — ${escHtml(raceLabel)}${getIsAdmin() ? ` (${escHtml(owner)})` : ''}</h2>
        <button class="modal-close-x" id="mobile-file-modal-close" aria-label="Close" title="Close">&times;</button>
      </div>
      <p style="margin:0 0 12px;font-size:0.875rem">Location: ${locationSummary(visibleRows)} &nbsp; Mode: ${escHtml(mode)}</p>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr>
            <th>Line #</th><th>When</th><th>Split #</th><th>Action</th><th>Bib/Split</th><th>Note</th>
          </tr></thead>
          <tbody>${rows || '<tr><td colspan="6" style="color:var(--muted)">No entries in the current segment.</td></tr>'}</tbody>
        </table>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => document.body.removeChild(overlay);
  overlay.querySelector('#mobile-file-modal-close').addEventListener('click', close);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  const onKey = e => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
  document.addEventListener('keydown', onKey);
}

// Raw listing — every field of every line, unfiltered and unfolded, straight from the file (bar
// the Ping-collapsing — see collapsePingRuns()'s own doc in mobile-files-devices.js). Always
// called with a device's own `device.lines` (never `device.resolvedLines` — see
// flattenDevices()'s own doc in mobile-files-devices.js), so there's no other client-computed
// field here: whatever keys these lines actually carry are shown, exactly as stored.
export function showRawModal(owner, raceLabel, deviceName, lines) {
  const fields = [...new Set(lines.flatMap(r => Object.keys(r)))];
  // Field was renamed server-side from timestampMillis to timestamp (see server.js's coerce()) —
  // a file written before that rename still has the old key, so the collapsed summary row's own
  // synthetic timestamp field must match whichever one these particular lines actually carry.
  const tsField = fields.includes('timestamp') ? 'timestamp' : (fields.includes('timestampMillis') ? 'timestampMillis' : null);
  const sorted = [...lines].sort((a, b) => (a.lineNumber ?? 0) - (b.lineNumber ?? 0));
  const grouped = collapsePingRuns(sorted, tsField);
  const headerRow = fields.map(f => `<th>${escHtml(f)}</th>`).join('');
  const rows = grouped.map(r => `<tr>${fields.map(f => `<td>${escHtml(r[f] ?? '')}</td>`).join('')}</tr>`).join('');

  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.innerHTML = `
    <div class="modal-box" style="width:90vw;max-width:1100px">
      <div class="modal-header">
        <h2>${escHtml(deviceName)} — ${escHtml(raceLabel)}${getIsAdmin() ? ` (${escHtml(owner)})` : ''} — raw</h2>
        <button class="modal-close-x" id="mobile-file-modal-close" aria-label="Close" title="Close">&times;</button>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr>${headerRow}</tr></thead>
          <tbody>${rows || `<tr><td colspan="${fields.length}" style="color:var(--muted)">No lines in this file.</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => document.body.removeChild(overlay);
  overlay.querySelector('#mobile-file-modal-close').addEventListener('click', close);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  const onKey = e => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
  document.addEventListener('keydown', onKey);
}

// "→ <real race>" once the row has been adopted (js/mobile-files-adoption.js), until the phone
// renames and its old row goes away.
function adoptedSuffix(target) {
  return target ? ` <span style="font-size:0.75rem;color:var(--muted)">→ ${escHtml(target)}</span>` : '';
}

// The WiFi link state of a row whose device is a phone the scan has found (ToDo.MD "Mobile app
// discovery"): the Connect / Disconnect buttons make and drop the link, and this says how that is going.
function phoneBadge(r) {
  const p = r.phone;
  if (!p) return '';
  const tip = `title="WiFi phone at ${escHtml(p.address)} — use the row's Connect and Disconnect buttons"`;
  const style = 'style="font-size:0.7rem;margin-left:4px;';
  if (p.connecting) return ` <span ${tip} ${style}color:var(--muted)">connecting…</span>`;
  if (p.connected && p.issue) return ` <span ${tip} ${style}color:var(--danger)">⚠ WiFi not responding</span>`;
  if (p.connected) return ` <span ${tip} ${style}color:var(--success)">● WiFi connected</span>`;
  return ` <span ${tip} ${style}color:var(--muted)">○ WiFi, not connected</span>`;
}

// Marks a phone that is acting as a Mule — one that carried other phones' data to this browser (their
// Via says "Mule <its name>"), or whose WiFi link shows it has no race of its own or is relaying others.
function muleBadge(r) {
  if (!muleNames.has(sanitiseName(r.device.name))) return '';
  const n = r.phone?.relayCount || 0;
  const tip = `title="This phone is acting as a Mule: it relays other phones' data${n ? ` (carrying ${n} device${n === 1 ? '' : 's'} now)` : ''}. Rows whose data it brought in show its name in the Via column."`;
  return ` <span ${tip} style="font-size:0.7rem;background:var(--accent);color:#fff;border-radius:4px;padding:0 4px;margin-left:4px">mule${n ? ` · ${n}` : ''}</span>`;
}

// A phone with a live WiFi link offers a way to drop just that link. Whether the row is ticked is
// unaffected: the tick is only a selection, the link is made and dropped with these two buttons.
function disconnectButton(r) {
  return r.phone?.connected ? '<button class="btn-sm" data-action="disconnect-phone" title="Drop the WiFi link to this phone. The row\'s tick (its selection) is not changed; press Connect to link it again.">Disconnect</button>' : '';
}

// A phone the scan found (so its WiFi address is known) that has no link yet offers the way to make
// one — opening the link's window needs a click, so it cannot be done for the operator. It is offered
// whether or not the row is ticked: connecting and selecting are independent.
function connectButton(r) {
  const p = r.phone;
  return p && !p.connected && !p.connecting
    ? '<button class="btn-sm" data-action="connect-phone" title="Open a WiFi link to this phone (its address is known from the scan). Keep the window it opens; closing it disconnects the phone.">Connect</button>' : '';
}

function buildColumns(isAdminUser) {
  return tableColumns(TABLES['mobile-files'], {
    // A placeholder row (a scanned phone with no file yet) has nothing to select until it pushes data.
    select:    r => r.phoneOnly
      ? `<input type="checkbox" class="mobile-file-select" data-idx="${r.idx}" aria-label="Select ${escHtml(r.device.name)}" title="No data from this phone yet, so there is nothing to select" disabled>`
      : `<input type="checkbox" class="mobile-file-select" data-idx="${r.idx}" aria-label="Select ${escHtml(r.device.name)}"${selectedKeys.has(rowKey(r)) ? ' checked' : ''}>`,
    owner:     isAdminUser ? r => escHtml(r.owner) : undefined,
    // Date suffix dropped from the visible text — it's redundant with the Race Date column
    // right next to it — but kept in the title tooltip, the full raceLabel is still the exact
    // identifier this row's own file paths/API calls use under the hood.
    raceLabel: r => `<span title="${escHtml(r.raceLabel)}">${escHtml(raceNameOf(r.raceLabel))}</span>`,
    raceDate:  r => formatRaceDate(r.raceDate),
    device:    r => escHtml(r.device.name) + adoptedSuffix(r.adoptedInto) + (r.pending
      ? ' <span style="font-size:0.7rem;background:var(--accent);color:#fff;border-radius:4px;padding:0 4px">pending upload</span>'
      : '') + muleBadge(r) + phoneBadge(r),
    // 'Unknown' (not the View modal's own '—') once every visit's been properly closed — a
    // completely reset device (ToDo.MD: "the device list should show unknown in the where
    // column"), distinct from the View modal's own blank-dash convention for the same state. One
    // line per location (ToDo.MD: "bibs column ... aligned with the where column - 1 line per
    // location") rather than a single comma-joined line — index-aligned with the Bibs column's
    // own per-location breakdown just below, so a relocated device's Where/Bibs rows read as
    // matching pairs rather than requiring a mental cross-reference against one joined string.
    // A Mule connected over WiFi with no location of its own reads 'Here' (isHereMule()).
    location:  r => r.locations.length
      ? r.locations.map(loc => `<div>${escHtml(loc)}</div>`).join('')
      : isHereMule(r) ? 'Here' : '<span style="color:var(--muted)">Unknown</span>',
    // Per-location breakdown (bibsByLocation, js/mobile-files-devices.js's own flattenDevices()),
    // one line per entry in `locations` — falls back to a single bibsVisible line only when there
    // are no resolved locations at all (degraded data with no location recorded anywhere), same
    // "no location-narrowing possible" degradation the location column's own 'Unknown' case above
    // already uses, so the two columns always carry the same number of lines, aligned.
    bibs:      r => (r.locations.length ? r.bibsByLocation : [r.bibsVisible])
      .map(n => `<div>${formatCount(n, r.bibsExpected)}</div>`).join(''),
    time:      r => formatCount(r.timeVisible, r.timeExpected),
    // ToDo.MD: "devices tab ... should indicate a device has gone off-line if it does not see
    // regular pings" — r.offline (js/mobile-files-devices.js's isDeviceOffline(), via
    // flattenDevices()) flags it; shown as a danger-colored badge right next to the timestamp
    // that's actually stale, not a separate column, and not a row-wide highlight — that red
    // background is already spoken for by incorporationStatus (renderRaceList()'s own rowAttrs
    // below), a different, more important signal this shouldn't compete with.
    lastSeen:   r => formatDateTime(r.lastSeen) + (r.offline ? ' <span style="color:var(--danger)">Offline</span>' : ''),
    // Data a Mule carried shows just the Mule's own name (stored as "Mule <name>", which the mule mark
    // beside that phone's own row is matched on); escaped because the name is device-supplied.
    via:        r => (r.viaChannels ?? [r.via]).map(ch => escHtml(muleNameFromVia(ch) ?? ch)).join(', '),
    lastUpdate: r => formatStoredTimestamp(r.lastUpdate),
    startedAt: r => formatStoredTimestamp(r.startedAt),
    actions:   r => r.phoneOnly ? connectButton(r) + disconnectButton(r) : (r.pending ? `
      <button class="btn-sm" data-action="view">View</button>
      <button class="btn-sm" data-action="raw">Raw</button>
      <button class="btn-sm btn-save" data-action="push">Push</button>
      <button class="btn-sm btn-delete" data-action="discard">Discard</button>` : `
      <button class="btn-sm" data-action="view">View</button>
      <button class="btn-sm" data-action="raw">Raw</button>`) + connectButton(r) + disconnectButton(r),
  });
}

// Live-bound (reassigned here, not just mutated) — mobile-files.js's own wiring reads this
// directly by index for its Devices-tab click/change listeners, and mobile-files-progress.js's
// getSelectedRows() reads it too, both via a plain `import { currentRows } from
// './mobile-files-devices.js'`, which ES modules keep live across the reassignment below.
export let currentRows = [];

// Remembered purely so repaintIncorporationStatus() below can rebuild the same columns without
// a caller having to pass isAdminUser back in — it never changes between a renderRaceList() call
// and the repaint that follows it.
let lastIsAdminUser = false;

function paintRaceList() {
  renderTable('mobile-files-tbody', buildColumns(lastIsAdminUser), currentRows, {
    rowAttrs: r => ({
      'data-idx': r.idx,
      class: r.incorporationStatus === 'outstanding' ? 'row-outstanding'
        : r.incorporationStatus === 'incorporated' ? 'row-incorporated'
        : '',
    }),
  });
}

// The rows flattenDevices() made from the last render's races, before the scan's phones are
// overlaid — kept so a change to a phone's link state can repaint without re-flattening every
// device file (cheap, unlike flattenDevices(), so it can follow every link change).
let baseRows = [];
// { phones, links, owner } — see withLivePhones(); set by setLivePhones(), read by every render so
// a render triggered from anywhere (Bluetooth pull, server poll) keeps the phone rows.
let livePhones = { phones: [], links: [], owner: '' };

let muleNames = new Set(); // sanitised names of the devices acting as Mules — see muleDeviceNames()

function overlayLivePhones() {
  currentRows = withLivePhones(baseRows, livePhones.phones, livePhones.links, livePhones.owner);
  muleNames = muleDeviceNames(currentRows);
}

export function renderRaceList(races, isAdminUser) {
  lastIsAdminUser = isAdminUser;
  baseRows = flattenDevices(races);
  overlayLivePhones();
  paintRaceList();
}

// Called by mobile-files.js whenever the scan's known phones or a phone's link state changes.
export function setLivePhones(info, repaint = true) {
  livePhones = info;
  overlayLivePhones();
  if (repaint) paintRaceList();
}

// ToDo.MD: "when there are 2 phones recording CountSeen their colours in the devices list
// alternate between red and green, this is confusing". Cause: a device's row only ever turns
// green via setLastSyncedLineNumber(), called from applyComputedResults() — but
// autoUpdateProgress()/maybeAutoUpdateProgress() (js/views/mobile-files-progress.js) only
// re-render the Progress table afterwards, not this one, so a row stays whatever colour the last
// *unrelated* poll render happened to catch it at until the next full renderMobileFiles() comes
// along. Two Count-mode phones both logging CountSeen at their own unsynchronized moments means
// there's essentially always exactly one of them "outstanding since last incorporation" at any
// given poll tick, so which one looks red keeps changing from tick to tick even though neither
// device is actually behind in any way that matters. Recomputing + repainting right here, called
// immediately after applyComputedResults() actually advances the bookkeeping, closes that gap
// without a server round-trip (nothing server-side changed, only the local last-synced map).
export function repaintIncorporationStatus() {
  if (!currentRows.length) return;
  for (const r of currentRows) if (!r.phoneOnly) r.incorporationStatus = computeIncorporationStatus(r);
  paintRaceList();
}
