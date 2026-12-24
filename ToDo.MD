# Done

## Handicap race mode

Each runner predicts their own finish time; starts are staggered (based on
predicted time vs a common elapsed target) so that, if predictions were
perfect, everyone would finish together. Winner = first across the line.
Runners are DSQ'd if actual time deviates from prediction by more than a
configurable %. Opt-in via a single `isHandicap` event flag — must not
affect normal races. Full plan: `/home/dave/.claude/plans/i-would-like-to-swirling-castle.md`.

- [x] `js/schema.js`: `createEntry.predictedTime`; `createEvent.isHandicap`,
      `handicapTargetTime` (elapsed), `handicapDsqThreshold` (%)
- [x] Event settings UI (`js/views/event.js`, `index.html`): Handicap race
      checkbox + target time + DSQ threshold fields, shown/hidden on toggle
- [x] Digital entry form (`index.html`, `js/views/entries.js`): predicted-time
      input wired into fillFormForEdit/resetEntryForm/submitEntryForm/prepareEntry
- [x] Printed paper entry form (`js/forms/entry-form.js`): blank Predicted
      Time box appended to the Full Name row, gated on `isHandicap`, for both
      blank and pre-filled (Pre-Entries) forms
- [x] Start slip (new `js/forms/handicap-start-slip.js` +
      `handicap-start-slip.css`): per-entry elapsed-offset + clock-time
      calc, 80mm-thermal printable (reuse `prize-list.js`'s narrow/`@page`
      pattern), "Print Start Slip" button on entry add AND edit
- [x] `js/results.js`: handicap sort key = raw crossing time (f.time /
      getSIFinishTime, not adjustedFinishTime); deviationPct + dsq fields;
      buildPrizes() excludes dsq
- [x] Results display (`js/forms/results-html.js`, `js/strings.js`):
      conditional predicted/deviation/DSQ columns, kept in sync between
      in-app table and published-page `seniorsSection()`
- [x] Bump version (`index.html` header button), add `whats-new` entry, update
      relevant per-view help text in `js/strings.js`

Implemented and verified end-to-end (v0.0.24-alpha): unit tests added in
test/schema.test.js, test/entries.test.js, test/results.test.js (763 total,
all passing); manually exercised in a browser against a scratch dataset -
registered entries with predicted times, printed paper form + entries table,
recorded staggered starts/finishes via Finishers, confirmed Results & Prize
List places by crossing order with DSQ correctly flagged and excluded from
prizes, and confirmed toggling the event flag off restores normal behaviour.
Found and fixed one bug along the way: `.form-grid`'s CSS `display: grid`
was overriding the `hidden` attribute (browsers' own `[hidden]` UA rule loses
to an author stylesheet of equal specificity) — fixed via `.form-grid:not([hidden])`.

### Tweaks required due to testing

- [x] pairs and handicap are mutually exclusive, so change the event settings form
      such that there is a race mode card with 3 options: solo, pairs and handicap
- [x] use a named constant not 86400 in handicap-start-slip.js as that is more readable
- [x] make the predicted time field on the entry form not dependent on the race mode
      (otherwise I'd need to hold stock of 2 types of entry forms, the field can be ignored
      when not relevant), also the gap is the wrong side of the prompt, it should be
      gap --> prompt --> underline, its currently prompt --> gap --> underline, also
      add a dim grey hint over the underline of "hh:mm:ss" as to the expected format
- [x] in handicap-start-slip.js drop the esc(s) function and put the || '' bit in escHtml
      and use that instead
- [x] the start slip printing needs to be fully automatic from the entry form, if a
      preview pops up that must be interacted with, it's a non-starter as it will delay
      the registration process too much, if it cannot be made fully automatic due to
      browser limitations, then an alternative scheme must be proposed
- [x] drop the handicapTargetTime and associated offset time on the start slip, it adds
      no value and is confusing

Implemented (v0.0.25-alpha): Race Mode card replaces the separate Has-pairs/Handicap
checkboxes with one mutually-exclusive solo/pairs/handicap radio group (schema fields
unchanged — `hasPairs`/`isHandicap` are still independent booleans, just derived from the
one radio on save). The printed entry form's Predicted Time box is now unconditional (any
race mode), with the gap moved before its label and a dim-grey "hh:mm:ss" hint. `escHtml`
(js/utils.js) now folds in its own `|| ''` guard; handicap-start-slip.js's local `esc()`
wrapper is gone. Registering a handicap entry now prints its start slip immediately via a
hidden iframe (no popup window, no button click) — the "Print Start Slip" button remains
for manual reprints after an edit. A fully silent (no OS print dialog) race day still needs
the browser launched with a silent-printing flag (e.g. Chrome's `--kiosk-printing`) — that's
a one-time race-day browser/OS setup note, not something the app's code can control. The
start slip no longer shows the target-time-derived "Offset" row — just Bib, Name, Predicted,
and the big START TIME. `npm test` — 763/763 passing throughout; manually verified in a
browser against a scratch dataset (Race Mode toggle, predicted-time field + hint on a
non-handicap form, automatic start-slip print on Register, reprint button on Edit).

### More testing tweaks required

- [x] need instructions somewhere discoverable that describes how to get the browser into kiosk mode for auto printing
- [x] print start slip when editing an entry should read update and print start slip and do that
- [x] drop the late notification on the start slip, its not useful
- [x] add a column on the entries list for the predicted time
- [x] when the race is a handicap, an entry without a predicted time should still show the update and print start slip and do that
- [x] allow usual convention on entering target handicap time (like male/female records) - h m s or m s
- [x] all dirty forms (entries, helpers, et al) should be reset when a new race is setup and clear previous event is checked
- [x] echo target time and DSQ threshold on hone page when in handicap mode, just under the race mode line
- [x] when in handicap mode do not show the top n average, nor the %ldrs and behind columns in the results

### Yet more test tweaks

- [x] in a handicap race replace the time column in the prize list with their % deviation from predicted
- [x] in a handicap race, include a trailing section in the prize list that shows the DSQ's

Implemented (v0.0.26-alpha): the actual `--kiosk-printing` launch commands for Windows/macOS/Linux
(including how to still get the app-like window via `--app=`, since the installed PWA shortcut
itself can't take extra flags) now live on a new dedicated static page, "Auto Printing", under a
new "Help" nav section below Data — `PAGES['auto-printing']` in `js/strings.js`, rendered into a
new `<div class="view" id="view-auto-printing">` by the existing `wireStaticPages()` mechanism
(`js/help.js`), no dispatch code needed. The Entries page help panel now just links to it
(`<a data-view="auto-printing">`); the real content was moved there, not duplicated, and expanded
into a proper guided walkthrough: a critical caveat (the silent-printing flag is silently ignored
if the browser is already running at all — a separate `--user-data-dir` profile forces a genuinely
new instance and remembers its own default printer between launches), step-by-step one-time setup
instructions, race-day launch commands per OS for Chrome-family browsers (also noting Brave/
Edge/Chromium share the same flags), a Firefox section (different flags, no `--app` equivalent,
silent printing via `about:config`'s `print.always_print_silent` instead of a flag), and a note
that Safari isn't supported at all. Predicted Time is now a
required field for a handicap race, and is also sanity-checked against the event's Target Time —
rejected if it's faster than half, or slower than three times, the target, catching a likely
mistyped time (`prepareEntry()` in `js/entries.js`, shared by Register, Insert and Update, e.g.
"Predicted Time is required for a Handicap Race" / "Predicted Time must be between 00:12:30 and
01:15:00 for a target of 00:25:00") — so the submit button can unconditionally relabel to
"Register and Print Start Slip" (or "Insert and Print Start Slip" when inserting a missed entry)
as a reliable visual reminder to the entry
clerk that it's about to happen, never a maybe. Registering/inserting — by clicking the button or
just pressing Enter — always registers and immediately prints the slip. Editing an existing entry
shows two buttons: a plain "Update" (saves only) and "Update and Re-print Start Slip" (saves
through the normal Update path, then prints the freshly saved entry, so a just-typed predicted
time is never printed stale) — both always present for a handicap race (an older entry predating
the race being switched to Handicap mode may still lack one, hence Update enforcing the same
requirement going forward); either leaves the form reset and ready for the next entry exactly
like a plain Update. The start slip no longer shows a "check this entry" late warning
(`computeHandicapStart()` now just returns the start time
directly). The Entries list has an always-present Predicted column (blank outside handicap
races). Target Time's label/placeholder now read HH:MM:SS to match the male/female record
fields — it already silently accepted both `M:S` and `H:M:S` via the same duration-mode
`normaliseTime()`, so this was a discoverability fix only. "Clear previous event" now also
resets any dirty, unsubmitted Entries/Helpers/Finishers forms. The Home page echoes Target Time
and DSQ Threshold under Race Mode for a handicap event. The Results page (in-app and published)
no longer shows the "Top N average" note, nor the %Ldrs/Behind columns, for a handicap race — they
rank by raw elapsed time, which is meaningless once starts are staggered; `TABLES['results-senior']`
split into a standard-only `results-senior-standard` (%Ldrs/Behind) alongside the existing
handicap-only `results-senior-handicap` (Predicted/Dev%/DSQ), shown instead, not alongside.
`npm test` — 772/772 passing throughout; manually verified via a standalone script exercising
`buildSeniorsBodyHTML()` in both modes.

Implemented (v0.0.28-alpha): for a handicap race, the Prize List (both the in-app Prizes tab and
the printed/published page) now shows each row's **Dev %** in its 4th column instead of a finish
time (`buildPrizes()`'s `makeRow()` now carries `deviationPct` through onto every prize row;
`js/forms/prize-list.js`'s `buildPrizeRowsHTML`/`buildPrizeListHTML` and a new
`TABLES['prizes-handicap']` in `js/strings.js` swap the column/header when `isHandicap`). A new
`buildDsqPrizeRows()` in `js/results.js` collects every DSQ'd finisher (juniors before seniors,
matching the main prize list's own section order, then by crossing position) into a trailing
**Disqualified** section — returned as a new, separate `dsqPrizeRows` key from `formatResults()`
so `buildPrizes()`'s existing "DSQ'd runners don't win prizes" behaviour (and the test asserting
it) is untouched; both Prize List surfaces append it after the normal prize sections and gate
their "nothing to show" checks on the combined length. `npm test` — 775/775 passing throughout
(3 new tests in `test/results.test.js` covering `deviationPct` on ordinary prize rows, an empty
`dsqPrizeRows` when nobody's disqualified, and junior-before-senior DSQ ordering).

### Start slip print overflow (found after real-world kiosk-printing use)

- [x] the start slip layout overflows the right paper edge and gets truncated (a genuine ~3mm
      forced margin on the physical print, not a browser-rendering/overflow issue) — fix it the
      way the prize list print already gets right

Two attempts so far, both real-world-tested by the user and insufficient:

1. CSS only — `.hss-row`'s flex layout let a long value force the row wider than the label,
   since flex items default to `min-width: auto`. Fixed to mirror `prize-list.css`'s own
   narrow-print cells (label `flex-shrink: 0`, value `min-width: 0` +
   `overflow:hidden;white-space:nowrap;text-overflow:ellipsis`) — this is still in place as a
   content-overflow safety net (`js/forms/handicap-start-slip.css`), but did NOT fix the real
   margin problem: it's a forced print-time margin, not a content-overflow/rendering issue.
2. Switched the print mechanism from a hidden `<iframe>` + `iframe.contentWindow.print()` to
   `preview.js`'s `openPopup()` (a real popup window + `win.print()`), on the theory that Chrome's
   print pipeline doesn't honour `@page{margin:0}` the same way for an iframe under
   `--kiosk-printing`, since the prize list (which uses `openPopup()`) never showed the problem.
   **Reverted** — real-world tested and made things worse: the margin bug was NOT fixed, and it
   introduced a regression, a popup window left on screen needing a manual close (`win.print()`
   via a real window does not auto-close the window afterwards) — unacceptable during live,
   back-to-back registration. `js/forms/handicap-start-slip.js` is back to the hidden-iframe
   approach.

A byte-for-byte comparison against `prize-list.css` found the actual difference: the prize list's
narrow table sets no `text-align` on its cells (browser default: left), so a typical value's text
never reaches anywhere near the physical right edge even though the table box itself spans the
full content width — any clipping there is invisible blank space. The start slip's `.hss-val {
text-align: right; }` does the opposite on purpose (values line up on the right) — every value,
especially the big START TIME figure, sits with its rightmost character exactly at the edge of
the padded content box. That box's padding (`3mm 3mm 3mm 1mm`) was sized to exactly match the
user's own measured ~3mm unprintable margin, i.e. zero buffer — any overshoot at all would clip.

3. **Fixed (v0.0.27-alpha), confirmed on the real printer.** `js/forms/handicap-start-slip.js`
   adds a named `RIGHT_EDGE_MM = 6` (was a bare `3mm`) used for `.hss-slip`'s right padding only —
   doubles the margin so right-aligned text clears the known ~3mm unprintable zone with an actual
   buffer, rather than landing exactly on its boundary. Left/top/bottom padding unchanged. If a
   future printer needs more clearance, raise `RIGHT_EDGE_MM` rather than re-trying attempts 1 or 2
   above (both real-world-tested and ruled out).

## Add test suite

- [x] JS logic
- [x] server logic

## Re-test BT stuff wrt auto progress update

- [x] make sure BT pulls of progress behave same as a server pull (update server, propagate to phones)

## Mobile-app changes to reflect through to Mobile Files processing

- [x] allow for device files only having a modestart setup record when updating progress,
      this is required so the web-app can adopt the phones before they have recorded anything
- [x] allow for the location changing in a device file (it means the marshall has moved),
- [x] do not count lines with a blank or n/a bib number as a bib line
- [x] do not count lines with a blank or n/a split time as a split line
- [x] if the modestart record is 'bibs' (ie. bib number is n/a) and there are no bib lines show a bib count of 0
- [x] if the modestart record is 'time' (ie. split time is n/a) and there are no splits show a split count of 0
- [x] when a race has been reset in a device file, the latest modestart record is still valid wrt the location and mode
- [x] drop the 'Setup' record from the device file, its no longer created, there will always be a modestart record

## Random tweaks

- [x] the segment view in the web-app has columns for both time and bibs, but nowadays there is
  only ever 1 mode per segment, so rationalise the view for this, eg:
  Location: <...> Mode: <...>
  Split# Action Bib/Split When Note
  ...
- [x] progress view on the mobile files page is showing elapsed times for start and finish, they should be time-of-day
- [x] when a mobile file is completely reset (all the way back to the beginning) device view shows a blank location
      but has retained the mode, that should be blank too, also the device list should show unknown in the where
      column and both bibs and time columns should be blank as its mode is also now unknown

## Noticed issues

- [x] the mobile/owner/race folder created should follow the same convention the mobile app uses when creating its
      initial 'arbitrary' race label, ie. mobile/owner/race-<yy-mm-dd>,
      the _adoptions.meta.json file should use that race label
- [x] the date in the race label used above should be the race date as set in event settings, not todays date
- [x] rename _adoptions.meta.json to adoptions.json and add it to the exclusion list alongside progress.json
- [x] remove the bib_allocations.json exclusion, it is no longer generated

## Tweaks noted when doing a handicap race

- [x] The hh:mm:ss prompt hint on the entry forms is far too dark, it is almost the same as normal text
- [x] Some print formatting, e.g. type size on the handicap start ticket, gets lost when there is no internet connection
- [x] Add a start time column to the entries list after the predicted time column, that reflects the start time on their start ticket
- [x] When entering a predicted time in the entry form if a single number is entered assume it is minutes and allow for >60, adjust the hint text to mm or mm:ss

## Add a new timing method

Racemaster-mobile is being updated to use bluetooth beacons to record runners at CPs and the finish.
This will completely automate CP tracking, finishers and race results; potentially replacing the SI dibber system.
To that end:

- [x] The racemaster-mobile app will provide a facility to read the battery status and power off the beacons as part
      of its post race housekeeping. This will produce a report of a list of beacons so processed that records the
      beacon number and its battery staus and the date/time the beacon was powered off
  - [x] This app must be able to read that report, either from the server, or via the bluetooth link, or both
    - [x] Add a button on the Mobile Files page to initiate that read from the BT connected phone if there is one
    - [x] The mobile app will put the file on the server in the mobile/owner/race folder as beacons.json in a
          similar manner to the device.json files when it has internet access - superseded by putting it in the
          device file
  - [x] The report must be processed such that:
    - [x] this app can verify every beacon issued has been returned and highlight missing ones
    - [x] update the battery level, last used date, and total hours in the beacons data page
    - [x] total hours to be an accumulation of each race usage which is to be calculated as the time between 2 hours 
          before the race started and the power-off time reported from the mobile app
    - [x] battery level will be a % (0-100), a battery below a certain threshold must be highlighted
  - [x] The results of that processing should be summarised in a "Beacons" tab on the Mobile Files page and it must be
        persisted as part of the dataset
- [x] Add a new timing method - Beacons
- [x] Add a new data page - Beacons - this is to be persisted in the same manner as the Dibbers page
- [x] Add a field to the progress.json - beaconNum - populated from the entries Beacon field (see below)
- [x] When timing is 'Beacon' the Dibber field in the entries form becomes "Beacon" - no becomes "Fob" always
- [x] The beacon number is allocated to entries in an analogous manner to dibber numbers:
  - [x] The Beacon data page defines the beacons available and their status
    - [x] The columns on that page will be: Number, Owner, Date Acquired, Total Hours, Battery Level, Last Used, Lost, Notes, Actions
    - [x] Actions will be Edit, Del from here
    - [x] Page header will be as Dibbers - (?), Beacons, count
    - [x] Page actions will be as Dibbers - Add, import, export, merge, clear
- [x] the CP and finish records received from the mobile app, or read from the server, is unaffected
- [x] the beacons tab should list issued beacons even before a report is read (similar to the progress tab), the
      initial status should show as 'issued', the other columns should be pre-filled from the beacons page pending
      a real update from beacon status report
- [x] beacons.json's powerOffBatch now carries closeCount (how many times racemaster-mobile
      recorded that beacon being closed this race, e.g. re-presented after an early close) through
      end to end — mobile app wire format, the server route's field whitelist, and the Beacons tab,
      which shows "Returned (closed ×N)" for N>1, mirroring the phone's own "closed ×N" wording
- [x] racemaster-mobile: a beacon-close report push that fails (offline, logged out, server error)
      no longer disappears silently — unpushed closes are tracked (BeaconCloseEntity.pushedAt) and
      retried automatically every 15s while any are pending, with a "N not yet synced" indicator
      on the Close Beacons screen
- [x] racemaster-mobile's newer Close/Count device recording modes (a dedicated phone presenting
      each beacon in turn — Close reads battery then powers off, Count only logs it seen) are now
      consumed: a 'Close'/'CountSeen' row (and its own ModeStart/'Close'|'Count' marker) is
      classified into its own segment rather than silently falling into Bibs and getting dropped;
      Count's forced "Start" location no longer gets swept into the Bibs-mode early-starters
      bucket. Update Progress now also extracts beacon close/count data (matched by beacon
      number, not bib, since bibNumber may be null) into state.mobileBeaconOps, stamped onto the
      Progress tab's own rows as beaconClosedAt/beaconBatteryPercent/beaconCountedAt and sent on
      to the phone in progress.json
- [x] add a line to the progress.json that indicates the timing method of the race
- [x] allow for multiple devices reporting the same thing, e.g. 2 count phones recording CountSeen
      (already handled generically for Close/Count by mergeLatestByBeacon() in
      js/mobile-files-progress.js — latest-timestamp wins per beacon, closeCount summed across
      devices; added a test locking in the same behaviour for two Count-mode devices)
- [x] note a beacon has been counted in the progress.json file instead of saying "Not seen yet"

## Mobile app discovery

- [x] Implement a subnet scan for the nearby mobile app phones, user supplies the subnet prefix and IP range
(defaulted to a specific 'unusual' subnet - eg. 192.168.77.x/24 and a small range, eg 100..120). Add any
discoveries to the devices list. This discovery scan is a button on the mobile files page and replaces the
Connect to Phone (WiFi)... buttons. Any phone discovered is prep'd for the current race and the web-app
prep'd to connect to it when its device line is selected. The web-app must be able to connect to any number
of phones at once.

- [x] This is relying on a WiFi dongle being plugged into the laptop via usb and that dongle being configured
to use the 'unusual' subnet and limited IP range (that match the scanning defaults). The scan button on
mobile files page should open a dialog that explains all this so the user knows how to setup the dongle.
That dialog should also prompt for the subnet mask and ip range with a scan and cancel option. It should
echo the ip being scanned and the discoveries (in a list) as it goes. When the scan is complete and confirmed
it should populate/update the device list with what it found. So running the scan multiple times should be
idempotent. A manual means of extending the discovered list should be available before the scan is confirmed.

## Tweaks/Bugs

- [x] Beacons tab's own "Read Beacons Report" button/action removed — redundant now that Update
      Progress applies this race's own Close-mode data straight from the selected device files:
      js/mobile-files-progress.js's applyComputedResults() calls js/mobile-beacons.js's new
      computeBeaconCatalogueUpdates/applyBeaconCatalogueUpdates directly (closeByBeacon's own
      closedAt/batteryPercent, idempotent per beacon per race the same way the old report-driven
      version was). The Beacons tab (js/views/mobile-files-beacons.js) just reads state.
      beaconReports/state.beacons now, with nothing left to trigger by hand. The old bespoke
      beacons.json endpoint/apiReadBeaconsReport/pullBeaconsReportFromConnectedPhone are left in
      place server-side, unused — a separate cleanup decision.
- [x] beacons page not updating with progress results - total hours — fixed by the above: battery
      level, last-used date and accumulated total hours on the Beacons catalogue (state.beacons)
      are now written directly by Update Progress, not left waiting on a report that was never
      being read any more.
- [x] viewing device file was getting muddled wrt close and count entries — the Devices tab's own
      "View" action is now split by location AND mode: js/mobile-files-devices.js's new
      deviceViewOptions() returns one option per distinct (location, mode) combination actually
      present (e.g. a device sharing one "Start" location across Bibs/Close/Count sessions with
      no Reset between them shows 3 separate options: "Bibs (empty)", "Close", "Count" — location
      only joins the label once it genuinely varies across the options), and
      js/views/mobile-files.js's viewDeviceRow() prompts with these whenever there's more than
      one, always handing showDeviceModal() lines already narrowed to exactly one combination.
      These are options on the view selector, not sub-sections within one modal — the modal itself
      (js/views/mobile-files-devices.js) stays a single plain table, same as before any of this
      Close/Count-mode work existed.
- [x] Raw device view now collapses a run of 2+ consecutive Ping heartbeat rows into one summary
      row — "<from line> - <to line>" in the line number column, "<from time> - <to time>" in the
      timestamp column — via js/mobile-files-devices.js's new collapsePingRuns(), used by
      js/views/mobile-files-devices.js's showRawModal(). The per-mode views
      (showDeviceModal()) now lead every row with its own line number too, so a row shown there
      can be manually matched back to its own line in the Raw view for diagnostic purposes.
- [x] Progress tab on the mobile files page should have separate columns for "Counted" and "Closed",
      counted before the start column, closed after the finish column, use these instead of annotating
      the fob column — **done**: js/strings.js's 'mobile-progress' table gained 'counted' (before
      'start') and 'closed' (after 'finishTime') columns; js/views/mobile-files-progress.js's
      renderMobileProgressTable() now renders Fob as the bare number again, Counted from
      row.beaconCountedAt's own device time-of-day, and Closed from row.beaconClosedAt (+ battery
      %), falling back to the older fobReturned 'missing'/'returned' text (still red while missing)
      only when there's no beaconClosedAt of its own.
- [x] beacons tab add an "As At" column between status and battery that reflects the time of last
      status change — **done**: js/strings.js's 'mobile-beacons' table gained an 'asAt' column
      between 'status' and 'batteryLevel'; js/views/mobile-files-beacons.js's buildBeaconRows() now
      reads each beacon's own closedAt straight off computeBeaconCatalogueUpdates()'s own
      appliedCloseAt map (mobile-beacons.js) — the one per-beacon status-change timestamp this
      report actually carries — and renders it via formatStoredTimestamp(), blank for a beacon still
      missing or merely issued (neither has had a status change to time yet).
- [x] progress tab not showing Counted when the device file has CountSeen records — **done**:
      js/mobile-files-progress.js's validateAndCompute() checked closeSegment/countSegment with an
      if/continue each, so a device repurposed mid-race (Count mode for the pre-start headcount,
      then relocated into Close mode afterwards, same physical phone/file) had both segments
      non-empty at once, but the Close check ran first and `continue`d before the Count check ever
      ran — silently dropping that device's countByBeacon entirely. Now checks both independently,
      only `continue`ing once both have had their chance.
- [x] on the Progress tab, when there is no count record for a beacon-timed entry the Counted
      column should highlight "not seen" — **done**: js/mobile-files-progress.js's
      buildProgressRows() now sets a new `beaconCountNotSeen` flag whenever a beacon-timed entry's
      own beacon has no countedAt in state.mobileBeaconOps, but ONLY once Count mode has genuinely
      run this race at all (some other beacon in mobileBeaconOps does have a countedAt) — a race
      that never used Count mode doesn't flag every beacon-timed entry for a check that was simply
      never attempted. js/views/mobile-files-progress.js's Counted column renders this the same
      color:var(--danger) way Closed/the Beacons/Dibbers pages already flag "needs attention".
      beaconCountNotSeen is display-only — js/progress-sync.js's buildPayloadForCourse() strips it
      before pushing to the phone, same footing as fobReturned/fobNumber/invalid/conflict.
- [x] need a way to manually return a beacon via an action on the beacons tab (to allow for the case
      where a runner went home with it and returned it some time later after the race was all over)
      that button should open a form to allow the last used date/time (default to now) and battery
      level to be entered, it should auto calculate the hours and update the total on the beacons
      page just as if report had been received from a phone — **done**: Mobile Files Beacons tab
      gained a Return button per row (js/views/mobile-files-beacons.js), opening an inline panel
      (date/time defaulting to now, battery defaulting to the beacon's last known reading) that
      calls js/mobile-beacons.js's new `applyManualBeaconReturn()` — the same battery/lastUsed/
      totalHours math a real Close report gets (computeBeaconCatalogueUpdates's own raceStartMs()-
      based hoursDelta), without touching state.beaconReports (a whole-race snapshot keyed by every
      other beacon too — see that function's own doc for why overwriting it here would be wrong).
- [x] beacons tap should show a status of "On-course" if its been counted, and as at reflects when
      — **done**: folded into the status/asAt work below — the tab now reads status/asAt straight
      off the catalogue (state.beacons[].status/asAt) rather than re-deriving its own, so this and
      the next item share one source of truth.
- [x] beacons page should have status and as at columns, status should be 'issued' when it has been
      allocated, 'on-course' when it has been counted and 'returned' when it has been closed, those
      states can cross race boundaries, and should be editable via the edit action — **done**:
      schema.js's createBeacon() gained `status`/`asAt`. js/mobile-beacons.js's new
      `computeBeaconStatusUpdates()`/`applyBeaconStatusUpdates()` derive them from the same
      closeByBeacon/countByBeacon maps Update Progress already extracts (priority returned >
      on-course > issued), called from js/mobile-files-progress.js's applyComputedResults() every
      run. A beacon untouched by this race's own live data (not issued, not counted, not closed)
      is left out of the update entirely, which is what lets status/asAt cross race boundaries
      rather than resetting every time a new race starts. Both the standalone Beacons page
      (js/views/beacons.js) and the Mobile Files Beacons tab now render these straight off the
      catalogue. The Beacons page's own Edit form gained a Status dropdown — changing it by hand
      stamps asAt to now, for a status change noticed some other way than Update Progress.
- [x] when a new race is setup (i.e. clear previous event is checked) using beacons timing the operator
      should be warned if any beacons are still in an 'issued' or 'on-course' state — **done**:
      js/views/event.js's saveEventForm() adds a line to the existing clear-previous confirmation
      dialog listing any beacon still marked issued/on-course. Checked against the catalogue's own
      persisted status, not issuedBeaconNumbers() — that needs state.entries, which this same
      clear is about to wipe, so order no longer matters.
- [x] on the beacons page when a beacon is edited the total hours field should only show 1 dp —
      **done**: js/views/beacons.js's fillBeaconFormForEdit() now formats totalHours with
      `.toFixed(1)` when populating the Edit form (it already accumulates as a float via
      +=hoursDelta, routinely landing on screen as something like 3.7333333333333334 without this).
- [x] progress tab is not being updated by checkpoint passes — **done**: two compounding bugs in
      a device repurposed mid-race (same physical phone/file, e.g. Count mode for the pre-start
      headcount, then relocated to run CP1 afterwards). (1) js/mobile-files-devices.js's
      `rowFamily()` had no case for `CountComplete`/`CountStopped` (racemaster-mobile's own
      Count-only markers, both null bibNumber/splitTime like `CountSeen`/`CloseReopened` before
      them), so they fell into the Bibs family's own default and stranded a phantom "Pen" (or
      whatever the old Count location was) segment alongside the device's real CP segment —
      `resolveLocationKey('Pen')` returning null then made `validateAndCompute()` reject the
      ENTIRE selected batch with "location 'Pen' isn't recognised", silently blocking every
      other selected device's progress too, not just this one's. (2) even with that fixed,
      `validateAndCompute()`'s own per-device loop still unconditionally `continue`d past the
      location-bucketing step whenever the device's (per-family, not per-device) countSegment/
      closeSegment was non-empty at all — true forever once a device has ANY never-explicitly-
      Reset Count/Close visit in its history, even long after it's moved on to genuine CP/Bibs
      work — so the device's real CP passes were silently dropped with no error at all. Now only
      skips the location loop when there's truly no Bibs/Time segment to bucket (a dedicated,
      location-less Close/Count phone); a device with both now gets its beacon data recorded
      AND its CP/Finish/Start segments bucketed normally.
- [x] when auto update progress is checked, show an indication that its happening, e.g. as at and
      a count — **done**: index.html gained a `#mf-auto-progress-status` span next to the
      checkbox; js/views/mobile-files-progress.js's new `updateAutoProgressStatus()` stamps it
      "As at HH:MM:SS — N record(s)" from `maybeAutoUpdateProgress()` every time that actually
      runs (gated on the checkbox being enabled, not on whether anything was new this tick), so an
      operator watching it can tell the background poll is genuinely still alive even on a quiet
      check. `syncAutoProgressCheckbox()` hides it again the moment the checkbox isn't ticked
      (unticked, or locked back down after a failed run), same as every other state that
      control already reflects.
- [x] when a page opens it should be fully scrolled left - e.g. Beacons page partially obscures the 
      add beacon form due to the actions column being off screen
- [x] allow for CountEjected in the device file and remove counted from progress when seen
- [x] allow for reset within a count segment and remove counted from progress when seen
- [x] allow for a location of 'Pen' or 'Close' when selecting device file for updating progress
- [x] show the timestamp on device lines when they are viewed, next to the line# column
- [x] the gender options are now only male and female, the old pair categorisation is now redundant as pairs are now
      formally recognised, its still manifested in the peoples page edit on the gender column, that column drop down
      should be the same as the entries and helpers gender drop-down (do not repeat yourself, re-factor all 3)
- [x] is there a way for the browser to detect all the nearby phones that could be connected to via the dongle wifi —
      no: browsers have no local-network/mDNS device-discovery API (old W3C proposals never shipped, Chrome's mdns
      API is Chrome-Apps-only); Chrome's Local Network Access permission only gates a fetch to an already-known IP,
      it doesn't enumerate devices. Closest approximations are a brute-force subnet scan or extending the BLE
      picker (mule-ble.js) to carry a phone's WiFi address — neither is real discovery. Leaving manual entry as-is.
- [x] change the bluetooth column in the mobile phones devices list to "Via" and have it echo where the last seen came
      from (WiFi, Server or Bluetooth), the current last pulled date/time is redundant as it is shown in the last seen
      column
- [x] review the code looking for risks/bugs/redundances/re-factoring opportunities (DRY - do not repeat yourself)
      alternative architectures, alternative code structures, et al
- [x] remove all the bluetooth stuff, its been superseded by the more universal WiFi connection
- [x] add event and sponsor images and boiler-plate text to the published results
      (see also "Race details to mimic SI wrt course CPs")
      put the event logo and the organisation name as header text in the results,
      put the boiler-plate text below the results,
      put the sponsor logos side by side at the foot of the results,
      these images and text must live with the results page so they stick should future events change them
- [x] server/service-worker.js should be caching everything, so working offline is identical to working online,
      check this is so, there is evidence some files are sometimes being missed (unknown context)
      could it be that the nested folder css files are being missed in the pre-cache, the field evidence is that
      the formatting of printed documents did not happen until the app was on-line,
      this turned out to be due to popups and iframes not being connected to the service worker, so all resource
      requests always went straight to the network, fixed by injecting them into the popup/iframe
- [x] add event and sponsor images to the handicap races start-slips - is it worth it? - no
- [x] the web-app requires popups to be enabled, can we detect and complain if they are not
- [x] the entire mobile directory (2.6mb) is being fetched few seconds, it should only pull races within the skip
      races older than window, and then only deltas
- [x] the status fetch is also grabbing too much
- [x] the "... pinging every 2s..." element of the scanned phones status lines on the mobile files page is redundant,
      remove it
- [x] make the unexpected disappearance of any mobile file wifi link noisy and sticky
- [x] add a disconnect action against any wifi connected device
- [x] when a finish bib record is recorded as 'ignore' there will still be a time at the associated split,
      so when entering times the form should not skip 'ignore' entries, treat them like any other time entry
- [x] on the finishers page, when Del is selected on a line and the line has a time the del option should have
      check-box to set delete the bib(s) or just the time element(s), default to just time, when there
      is no time (i.e blank, '-' is a time), default to bib
- [x] add flags to the event settings printing tab to turn off the icons and boiler-plate text, when the flags
      are set, the corresponding item is not printed on slips nor added to the results published
- [x] add course present feedback on the home page if a course is set in events settings
- [x] in event settings printing tab, add link text for the logos and organisation name to turn each into a link
      in the published results, the link text to be also shown in light text underneath the logos and org name
- [x] when a bib is closed a missed CP is only meaningful if that CP has had regular updates in the web-app
      or the server, so no data could just mean the CP is out of touch, so give the runner the benefit of
      doubt and show their split against that CP as ???, this means their splits printout may be out of sync
      with the final results when all CP data has arrived, it may be possible to deduce a miss by looking at
      predicted times of runners around them, if their time neighbours have been recorded and those recordings
      have made it back to the web-app it probably means they missed the CP, add a text line to the splits
      printout that explains this risk

## GDPR compliance

- [x] The information in the pre-entries list must never be public. It stays in the race JSON file, but the server
      only ever returns it to the race's owner or an admin (readDatasetForViewer in server/datasets.js); anyone else,
      including other users of a public race, gets the race without it. (A separate -preentries.json file was
      tried and dropped: stripping on read gives the same access rule without it.)
- [x] a dataset copy by anyone other than the owner or an admin does not carry the pre-entries (the copy is read
      with the same rule); the owner copying their own race, or an admin, keeps them
- [x] no migration of legacy races is needed, the rule applies to every existing race as soon as it is deployed

## Add a new timing method

Racemaster-mobile is being updated to use bluetooth beacons to record runners at CPs and the finish.
This will completely automate CP tracking, finishers and race results; potentially replacing the SI dibber system.
To that end:

- [x] when no time mode device is selected on the Mobile Files page, appropriate times must be extracted from the
      bibs mode devices instead (when using beacons there will usually be no time mode phone in use)
- [x] if a beacon is recorded as closed but has no finish scan, interpret that as a DNF
- [x] need a way to print splits for runners as the beacon is closed to mimic what SI Timing does,
      we can assume the close mode phone is linked to the web-app over wifi when beacons are closed,
      the splits print needs to be auto printed on the 8cm wide thermal printer like the handicap start
      slips are, the printed slips need to include (in vertical order):
  - [x] an event logo image (already in event settings page - image cached for off-line use)
  - [ ] the organisation name next to the event logo (similar to the results layout)
  - [x] the event name and date
  - [x] the runners name, bib number, beacon number, club and category
  - [x] their finish elapsed time (with all corrections applied)
  - [x] their time-of-day start time and finish time
  - [x] for each checkpoint visited the elapsed time to that CP, the leg time (time from previous checkpoint)
  - [x] their position (so far) overall and in-category along with the (so far) leading time overall and in-category
  - [x] some boiler-plate text (another event settings field - already there)
  - [x] up to 2 sponsor logo images side by side (more event settings fields - already there)
- [ ] add a means to manually 'count' a beacon from the progress tab (to allow for a late starter turning
      up after the count station had been re-deployed)
- [x] allow for the splits printing to be done even when no beacons are in use but CP times have been recorded
      (manually in bibs mode on the phones - they still come back to the web-app in exactly the same way), to that
      end provide a 'close' facility at the top of the progress tab that takes a bib number scrolls the list to that
      bib (as the number is entered - so the operator gets real-time feedback), and offers 3 options:
        close the bib if it is not closed already
        re-print the splits if its already closed
        unclose it if its currently closed
      there should also be a check-box to enable/disable the splits printing, that check-box should also be
      honoured when a beacon is closed via the mobile-app
- [x] when using beacon timing there is no time mode phone at the start nor the finish, all timing
      comes from the bibs mode phones timestamps
- [x] if no explicit start time is recorded for a runner, use the appropriate mass start time for the course,
      this may be recorded explicitly by a start mode phone or fallback to the event settings start time
- [x] show the explicit or implied start time in the start column on the progress tab, priority is explicit
      bib start, explicit mass start, event settings start

## Race details to mimic SI wrt course CPs

- [x] in event settings add a section that lists CP numbers that must be passed and in what order,
      add it under the race mode card in the mode and prizes tab, it needs a text paragraph to describe
      the syntax with an example (see below)
- [x] if the list is empty CP records are optional and purely for safety purposes
- [x] if the list is populated those CP numbers are compulsory and a runner missing one is disqualified
      and flagged as such in the results (see below for how to define the course)
- [x] such disqualifications still appear in the splits tab on the results page but marked as DSQ
- [x] on the progress tab of the mobile files page where a record has no CP time recorded for a compulsory
      CP add a button in that 'slot' - "Grant" - that when selected considers that runner to have passed that
      CP, this is intended to correct genuine mis-recordings at the CP, such corrections must be preserved
      across "Update progress" actions, the rest of the system must react as if there was a time there
      (ie. they may no longer be considered as a DSQ), such manual grants should also be revocable
- [x] the progress tab should show columns for all CPs on the course when a course is defined even when there
      is no data yet (so grant can be applied), the columns should reflect every CP defined for the course
      in the order defined including repeat visits (use CPn(#) syntax for repeated CPs)
- [x] a course with repeated CPs means the course has an out and back section, the runner must pass each CP
      in the order in the course definition, so a course of s-cp1-cp2-cp3-cp2-f means the runner must visit
      cp1 then cp2 then cp3 then cp2 again then the finish, the columns on the progress tab should reflect this,
      so the bibs mode in the mobile app needs to allow for seeing the same runner again and record both times
      for reporting back to the web-app, this means the mobile-app bibs mode needs to be more lenient with
      seeing the same runner more than once (simpler than the phone being aware of the course definition) 

## Some issues with the Trigs race

- [x] some CP's are visited twice (railway bridge and road crossing there)
- [x] need to mimic SI's ability to have a time allowance between CP's (that road crossing),
      mimic the SI system: that has a leg excluded from total time flag plus a maximum excluded time allowance
- [x] want a simple text string course definition rather than a complex form, with simple syntax, eg:
      course: "s-cp1-cp2-2-cp3-cp4-cp3-2-cp2-cp5-f"
      this means start to cp1 to cp2 to cp3, with up to 2 minutes excluded, to cp4 back to cp3 back to cp2, with
      up to 2 minutes excluded, to cp5 to finish
      (the excluded time is to model road crossings where runners may have to wait for a gap in the traffic)
- [x] a course must be able to visit a CP more than once as long as there has been a visit to some other CP in 
      between (eg 1->2->1 is valid but 1->1 is not)
- [x] the course definition must be validated before event settings are allowed to be saved

## Navigation

- [x] use left/right arrow keys to move along tab buttons, up/down within a page to get to/from tab buttons,
      up/down keys must still operate as normal within a drop-down field, left/right keys must still operate
      as normal within entry fields, tab key to move between fields, the objective is to be able to go anywhere
      using just the keyboard

# To Do

## GDPR compliance

- [ ] decide whether pre-entries should also be removed from the race file at rest (rsync pulls, backups), and
      whether the entries, people and helpers tables of a public race should be hidden from other users too

## Add test suite

- [ ] view logic?

## Add importing results from other sources?

- [ ] CSV file - make SI Results a generic CSV import as long as the file has required columns (in any order)

## Security improvement

- [ ] introduce a 2-tier log-in system: web-app and mobile,
- [ ] a user created in the web-app also creates a mobile user with
      that name but with a "-mobile" suffix
- [ ] the mobile user must have a password but it must be different to its web-app user
- [ ] when a web-app user logs in and its corresponding mobile user does not exist the
      user must be prompted to supply that password and the mobile user created with that password
- [ ] the mobile users show in the user list in admin mode
- [ ] an admin may delete any mobile user, including self (just triggers its re-generation)
- [ ] allow the admin user to create other web-app users and their mobile version and their passwords
- [ ] provide a means for users to change their password and their mobile one too
- [ ] an admin user can change any password
- [ ] the mobile password must be different to the web-app and its constraint must always be applied (a-zA-Z0-9)

## Using same clock for both juniors and seniors

In this context the phones see bibs for both senior and junior courses.
We need a way to do this and still create junior results separately.
Use an event setting of 'shared stopwatch' for juniors timing.
When set the race id becomes racename-mixed-date and the progress record contains all bibs.

## Re-write the help

Claude's version is too verbose.
Needs re-structuring so people will actually read it and understand it.

## Tweaks/bugs


## Navigation


## Add a new timing method

- [ ] test all the course and SI split printing stuff, both with and without beacons, use the Trigs setup
      as a test case to test the 2-minute allowance

## Fast same-mode peer sync between phones (multiple Count/multiple Finish phones)

racemaster-mobile is adding a BLE-only feature (plan: `/home/dave/.claude/plans/i-would-now-like-shimmering-planet.md`
on that machine) letting several phones running the *same* mode for the *same* race (e.g. several
Count phones covering a start pen, several Bibs/Finish phones at the finish) converge on shared
state fast while in close proximity, by pulling full history rows from each other over an
accelerated Mule Mode connection rather than this server relaying between them.

- Nothing here needs to change for the phone-to-phone protocol itself (a new `groupRaceId`/
  `locationCode` pair added to the BLE scan-response payload, `ADVERTISING_FORMAT_VERSION` bumped
  3→4): `js/mule-ble.js` never decodes that payload and structurally can't — `requestDevice()`'s
  native picker doesn't expose scan-response/advertisement data to the page at all (see that
  file's own "Known-device memory" doc). The web app keeps working exactly as it does today,
  filtering by service UUID and reading `DeviceInfo` only after a real GATT connect.
- Each phone still pushes its own rows to this server exactly as before — the new peer-merge is a
  phone-local, on-screen-only convenience (a new `PeerSeenRecordEntity` table, never synced here)
  so an operator mid-race can see what a nearby same-mode phone has already recorded, not a new
  data path to this server.
- [ ] **Future, once the mobile side's cross-device dedup lands (not built yet):** when two phones
      both report the same beacon/bib (e.g. two Finish phones both catching bib 42), the mobile app
      picks a default canonical record (earliest timestamp) for its own display, but the
      *results*-facing canonical pick — which of two phones' rows actually counts for `progress.json`/
      results when both reach this server — needs an equivalent decision here, paired with that
      mobile change when it's ready. Not an immediate action item; flagging ahead of time only.
- [ ] when there are 2 bib and/or time mode phones at the finish (they will peer-sync in the mobile
      app) and they disagree with each other when seen in the web-app a resolution system is required,
      is it possible? there are unresolvable scenarios, eg. two bibs close in time could be a photo
      finish or one bib mistyped, but the bib mode phones record times and if there is only 1 time mode
      recording in close time proximity then its a mistype, else a photo finish, hmmm is that doable?
      another scenario: a phone went down and was re-started resulting in a gap in recording, peer-sync
      ought to resolve that?
- [ ] just rely on peer-sync and let the mobile side resolve conflicts?
- [ ] when there are multiple phones at a CP, the same bib on both phones close together in time should
      be logged as the earlier sighting, when a bib is on one phone but not the others assume that it
      was just missed by the other, so counts as a valid sighting
      
