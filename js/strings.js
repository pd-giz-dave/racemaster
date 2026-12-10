'use strict';

// ----------------------------------------------------------------
// All user-visible text strings for the UI.
// Edit this file to change button tooltips, page help text, and
// table column names and order.
// TOOLTIPS: element id → tooltip string (shown on hover)
// HELP:     view id   → HTML shown in the collapsible help panel
// PAGES:    page id   → HTML shown in static help pages
// TABLES:   table id  → array of { id, label, title } column defs
//   id    — stable identifier used by call sites to wire render fns;
//            never change this
//   label — column header text shown in the UI; safe to rename
//   title — tooltip shown on the column header
// ----------------------------------------------------------------

export const TOOLTIPS = {
  // Header
  'btn-nav-toggle':              'Open / close the navigation menu',
  'btn-app-about':               'About RaceMaster',
  'btn-app-whats-new':           "What's new in this version",
  'btn-app-update':              'A new version of RaceMaster is available — click to apply it',

  // Datasets view
  'btn-export-state':            'Export all event data as a JSON backup file',
  'btn-import-state':            'Import event data from a JSON backup file',

  // Event settings
  'ev-name':                     'The name of the race event',
  'ev-date':                     'The date of the race',
  'ev-distance':                 'Race distance in kilometres',
  'ev-categories':               'Age category scheme — FRA uses 5-year bands, WFRA uses 10-year bands',
  'ev-first-bib':                'Bib numbers are assigned sequentially starting from this number',
  'ev-first-dibber':             'Fob numbers (SI dibber short codes, or beacon numbers) are allocated starting from this number',
  'ev-race-mode-solo':           'Standard race — one entrant per bib',
  'ev-race-mode-pairs':          'The race includes pairs (two competitors sharing a single bib and/or dibber)',
  'ev-race-mode-handicap':       'Handicap race — staggered starts from predicted finish times, DSQ on deviation',
  'ev-handicap-target':          'Target elapsed time for the race (gun to finish) — predicted times are staggered against this so everyone who runs to prediction finishes together',
  'ev-handicap-dsq':             'Maximum % deviation between predicted and actual time before a runner is disqualified',
  'ev-start-time':               'Expected mass start time for seniors (info only, the actual time is recorded in the finishers list)',
  'ev-entry-limit':              'Maximum number of senior entries allowed (0 = no limit)',
  'ev-timing-method':            'How senior finish times are recorded — Stopwatch (manual entry), Dibbers (SportIdent), Beacons (Bluetooth, recorded via the mobile app like Stopwatch), or None',
  'ev-male-record':              'Current male course record — used to highlight new records in the results',
  'ev-female-record':            'Current female course record — used to highlight new records in the results',
  'ev-junior-start-time':        'Expected mass start time for juniors (info only, the actual time is recorded in the finishers list)',
  'ev-junior-limit-n':           'Maximum number of junior entries (0 = no limit)',
  'ev-junior-timing':            'Timing method for juniors — same options as seniors',
  'ev-junior-limit':             'Competitors at or below this age category are treated as juniors (auto during registration)',
  'ev-prize-overall':            'Number of overall prizes (e.g. 3 = 1st, 2nd, 3rd place overall)',
  'ev-prize-per-cat':            'Number of prizes awarded per senior age category',
  'ev-prize-junior-cat':         'Number of prizes awarded per junior age category',
  'ev-organisation':             'Name of the organising club or body — appears on printed forms',
  'ev-clear-previous':           'Tick before saving to wipe all entries, pre-entries, finisher and results data, start fresh for a new race, and refresh this race\'s progress.json on the server so Mobile Files shows it active immediately — no separate Activate Race step needed',
  'btn-save-event':              'Save all event settings',

  // Pre-entries
  'btn-import-si-entries':       'Import a pre-entry CSV file from SportIdent or EntryCentral or anything that provides entry-number, name, gender and date-of-birth columns',
  'btn-clear-pre-entries':       'Clear all pre-entries',

  // Paperwork
  'btn-print-entry-form':          'Print blank entry forms for (solo) competitors to fill in at registration',
  'btn-print-pre-entry-forms':     'Print entry forms pre-filled with pre-entry details — load pre-entries first',
  'btn-print-pairs-entry-forms':            'Print blank pairs entry forms with two entrant sections and two signature lines',
  'btn-print-pre-entry-pairs-entry-forms':  'Print pairs entry forms pre-filled with pre-entry details — load pre-entries first',
  'btn-print-helpers-list':        'Print a blank helpers list for the RO to record names and roles on race day',
  'btn-print-finish-senior':     'Print a blank senior finish sheet for recording finish order',
  'btn-print-finish-junior':     'Print a blank junior finish sheet for recording finish order',
  'btn-print-number-matrix':     'Print a 2D grid showing all bib numbers for cross-checking at CPs',
  'bib-first':                   'First bib number to print — must be between 1 and 999',
  'bib-count':                   'Number of bibs to print — first + count must not exceed 999',
  'btn-print-bibs':              'Print race bibs 2-up on A4; guillotine the stack to produce two sorted A5 piles',

  // Entries
  'btn-export-entries-si':       'Export the entry list as a CSV for importing into the SI Timing system (for when using dibbers)',
  'btn-clear-all-entries':       'Delete all entries — cannot be undone',
  'entry-form-type':             'Solo entry or pair (two competitors sharing one bib and dibber); type - for solo or = for pair',
  'entry-form-peno':             'Pre-entry reference number — auto-fills details from the pre-entries list; or just type a name',
  'entry-form-bib':              'Bib number — assigned automatically in sequence; edit to override',
  'entry-form-dibber':           'Fob number — SI card (dibber) short code or beacon number, whichever this course uses — assigned automatically in sequence; edit to override',
  'entry-form-name':             "Competitor's full name — type to search the people database",
  'entry-form-dob':              'Date of birth (DD/MM/YY) — used to determine age category',
  'entry-form-gender':           'Gender — used to determine age category',
  'entry-form-club':             "Competitor's running club",
  'entry-form-fra':              'FRA (Fell Runners Association) registration number',
  'entry-form-category':         'Age category — leave as auto to determine from date of birth and gender',
  'entry-form-course':           'Race course — leave as auto to determine from age category',
  'entry-form-predicted':        'Predicted elapsed finish time — required for a Handicap Race; rejected if it is faster than half, or slower than 3x, the Target Time. A bare number (e.g. 75) is read as minutes',
  'btn-submit-entry':            'Register this competitor and add them to the entry list',
  'btn-reset-entry':             'Clear the form ready to register the next competitor (auto on register)',
  'btn-cancel-edit':             'Cancel editing and return to the entry list',

  // Helpers
  'btn-clear-all-helpers':       'Delete all helper records — cannot be undone',
  'helper-form-name':            "Helper's full name",
  'helper-form-gender':          'Gender',
  'helper-form-dob':             'Date of birth (DD/MM/YY) - optional',
  'helper-form-club':            'Running club - optional',
  'helper-form-role':            "Helper's role — e.g. Timekeeper, Marshal, Registration",
  'helper-form-role-desc':       'Description of the role — filled automatically for known roles',
  'btn-submit-helper':           'Add this helper to the list',
  'btn-reset-helper':            'Clear the form',
  'btn-cancel-helper-edit':      'Cancel editing',

  // Finishers
  'btn-clear-all-finishers':     'Delete all finisher records — cannot be undone',
  'finisher-mode':               'Bibs mode: enter bib numbers as competitors finish; Time mode: enter times against already-recorded bibs',
  'finisher-line':               'Current position in the finish order (read-only)',
  'finisher-bib':                'Race (bib) number of the finisher, or a special code (DNF etc.)',
  'finisher-prev-time':          'Time recorded for the previous finisher (read-only)',
  'finisher-time':               'Finish time or elapsed time — enter as ss, mm:ss or hh:mm:ss; use - to skip, any separator works, e.g. space',
  'finisher-is-finish':          'Record this as a normal finish',
  'finisher-is-start':           'Record this as an individual start time (for competitors who started early or late)',
  'finisher-is-retire':          'Record this competitor as a retiree / did not finish (DNF)',
  'btn-submit-finisher':         'Record this finisher - the form auto resets ready for the next record',
  'btn-cancel-finisher-edit':    'Cancel editing',

  // SI Results
  'btn-import-si-results':       'Import an SI Timing (processable) results CSV file to load finish times when using dibbers',
  'btn-clear-si-results':        'Delete all imported SI results — cannot be undone',

  // Results
  'btn-print-prize-list':        'Print the prize list for the presentation',
  'btn-export-results-csv':      'Export results as a CSV spreadsheet for publication or DIY manipulation',
  'btn-publish-results':         'Publish results online',
  'btn-show-embed-code':         'Open the published results page in a new tab',
  'published-url-field':        'Click to copy this URL to the clipboard',

  // People
  'people-filter':               'Filter the people list by name or club',
  'people-show-banned':          'Show competitors who are currently banned from competition',
  'btn-show-all-people':         'Clear the filter and show all people',
  'btn-export-people':           'Export the people database as a CSV file',
  'btn-import-people':           'Import people records from a CSV file',
  'btn-merge-people':            'Merge people records from another dataset or JSON backup file',
  'btn-find-dupes':              'Find possible duplicate people records based on name similarity',
  'btn-clear-people':            'Delete all people records — cannot be undone',
  'btn-close-dupes':             'Close the duplicates panel',
  'people-merge-ds-select':      'Dataset to merge people from',
  'btn-do-merge-ds':             'Merge people from the selected dataset into this one',
  'btn-merge-from-file':         'Merge people from a JSON file exported from another dataset',
  'btn-cancel-merge':            'Cancel the merge operation',

  // Clubs
  'btn-merge-clubs':             'Merge the selected clubs into a single club',
  'btn-find-dupe-clubs':         'Find possible duplicate club names',
  'clubs-merge-name':            'Name to merge the selected clubs into — can be an existing club or a new name',
  'btn-do-merge-clubs':          'Perform the merge',
  'btn-cancel-merge-clubs':      'Cancel',
  'btn-close-dupe-clubs':        'Close the duplicate clubs panel',

  // Roles
  'btn-add-role':                'Add a new helper role',
  'btn-export-roles':            'Export roles as a CSV file',
  'btn-import-roles':            'Import roles from a CSV file',
  'btn-reset-roles':             'Restore the built-in default roles',
  'btn-clear-roles':             'Delete all roles - cannot be undone',

  // Dibbers
  'btn-add-dibber':              'Add a dibber (SI card) record manually',
  'btn-import-dibbers':          'Import dibber records from a CSV file',
  'btn-export-dibbers':          'Export dibber records as a CSV file',
  'btn-merge-dibbers':           'Merge dibber records from another dataset or JSON backup file',
  'btn-do-merge-ds-dibbers':     'Merge dibbers from the selected dataset into this one',
  'btn-merge-from-file-dibbers': 'Merge dibbers from a JSON file exported from another dataset',
  'btn-cancel-merge-dibbers':    'Cancel the merge operation',
  'btn-clear-dibbers':           'Delete all dibber records - cannot be undone',

  // Beacons
  'btn-add-beacon':              'Add this beacon to the catalogue',
  'btn-import-beacons':          'Import beacon records from a CSV file',
  'btn-export-beacons':          'Export beacon records as a CSV file',
  'btn-merge-beacons':           'Merge beacon records from another dataset or JSON backup file',
  'btn-do-merge-ds-beacons':     'Merge beacons from the selected dataset into this one',
  'btn-merge-from-file-beacons': 'Merge beacons from a JSON file exported from another dataset',
  'btn-cancel-merge-beacons':    'Cancel the merge operation',
  'btn-clear-beacons':           'Delete all beacon records - cannot be undone',

  // Categories
  'btn-add-category':            'Add a new row to the custom categories',
  'btn-load-fra-preset':         'Copy the built-in FRA categories into the custom list (replaces any existing custom categories)',
  'btn-load-wfra-preset':        'Copy the built-in WFRA categories into the custom list (replaces any existing custom categories)',
  'btn-import-categories-csv':   'Import custom categories from a CSV file (replaces any existing custom categories)',
  'btn-export-categories-csv':   'Export custom categories to a CSV file',
  'btn-clear-categories':        'Delete all custom categories',

  // Mobile Files
  'btn-refresh-mobile-files':    'Reload mobile files from the server and from anything pulled locally over Bluetooth or WiFi',
  'btn-connect-phone':           "Connect to a nearby phone running the RaceMaster mobile app over Bluetooth and pull its history — no network needed. Offers a direct reconnect for a phone connected to before; otherwise confirms the phone's name before connecting and rejects anything not running the app. Pushes straight to the server if reachable, otherwise saves locally to push later.",
  'btn-update-progress':         'Rebuild the results, progress and safety check pages from the selected device file(s)',
  'btn-clear-progress':          'Undo the effects of any progress gathered via Update Progress',
  'mobile-beacon-threshold':     'Battery level (%) below which a beacon is highlighted as needing attention',
  'btn-connection-logging':       'Log routine connection activity (server requests, phone WiFi and Bluetooth connects/pulls) to the browser console — off by default; a genuine Bluetooth or WiFi connect/pull failure is always logged regardless',

  // Data file / auth
  'df-username':                 'Your RaceMaster username — use only letters, numbers and hyphens',
  'df-password':                 'Your RaceMaster password — use anything, its encrypted on the server',
  'df-confirm-password':         "Retype the password above — only checked when creating an account; pasting here is blocked so a copy-paste slip can't sail through unnoticed",
  'df-btn-login':                'Sign in to your RaceMaster account',
  'df-btn-create-account':       'Create a new RaceMaster account',
  'df-btn-standalone':           'Use RaceMaster without a server — data is stored locally in this browser only',
  'df-lock-zoom':                'Block accidental zooming on this device (keyboard, mouse wheel, pinch) — saved in this browser only, not in the dataset',
  'df-btn-connect-push':         'Push pending local data changes to the server and connect to this dataset',
  'df-btn-connect-discard':      'Discard local changes and connect to this dataset from the server',
  'df-btn-connect-cancel':       'Cancel',
  'df-copy-name':                'Name for the new copy of this dataset',
  'df-btn-do-copy':              'Create the copy',
  'df-btn-cancel-copy':          'Cancel',
  'df-save-as-name':             'Name for the new dataset',
  'df-btn-do-save-as':           'Save the current data as a new dataset with this name (useful as a record post-race)',
  'df-btn-cancel-save-as':       'Cancel',
  'df-new-dataset-name':         'Name for the new dataset — use only letters, numbers and hyphens',
  'df-btn-create-dataset':       'Create a new empty dataset',
  'df-btn-save-as':              'Save the current data as a new dataset with a different name',
  'df-btn-logout':               'Sign out of your RaceMaster account',
  'df-new-user-name':            'Username for the new account — use only letters, numbers and hyphens',
  'df-new-user-password':        'Password for the new account',
  'df-new-user-password-confirm': "Retype the password above — pasting here is blocked so a copy-paste slip can't sail through unnoticed",
  'df-btn-add-user':             'Create this account directly, without them signing themself up',
};

export const HELP = {
  'view-home': `
    <p>The <strong>Home</strong> page shows a summary of the current event. Before you can do anything, 
        open <strong>Datasets</strong> page to log-in and select an existing event file or create a new one.</p>
    <p>Follow the <strong>Getting Started</strong> steps in order — they cover the typical workflow from setup through to results.</p>
    <p>It is recommended you create a <strong>master</strong> dataset to use as a template for all events,
        then after the race is over and all results published save it as a new dataset with a name that reflects the name and date of the event.
        That way your people database will accumulate and make future registrations easier.</p>
  `,
  'view-event': `
    <p>Set up the race details before printing paperwork or registering competitors.</p> 
    <p>The <strong>distance</strong> is used to split entrants into juniors or seniors according the FRA distance rules for juniors.</p>
    <p>The <strong>category scheme</strong> (FRA 5-year or WFRA 10-year) controls which age bands are used for results and prizes.</p>
    <p>The <strong>timing method</strong> determines how finishers are recorded.</p> 
    <p>All fields can be updated at any point. However, be wary of the <strong>Clear previous event</strong> checkbox, 
        which will reset all data and settings ready for a new event. 
        Use this once as you setup for a new race to clear all previous event specific data — it also unticks any
        Mobile Files device files, resets the previous race's beacon state (warning first if a beacon is still issued
        or on course), and activates the new race on the server straight away.</p>
   <p>The <strong>Race Mode</strong> card picks exactly one of three mutually exclusive modes:</p>
   <p><strong>Solo</strong> is the standard one-entrant-per-bib race.</p>
   <p><strong>Pairs</strong> is two people racing together under the same bib (and dibber) number.
        In Shropshire an example pairs race is the <strong>Time Trial</strong> held each year in November.</p>
   <p><strong>Handicap</strong> turns this event into a staggered-start handicap:
        each runner predicts their own finish time, and starts are staggered — based on the
        <strong>Target Time</strong> you set here, an elapsed duration measured from the normal
        <strong>Start Time</strong> above — so that a perfectly accurate field would all finish
        together. The winner is simply whoever crosses the line first. A runner is disqualified
        (kept in the results and listed in their own Disqualified section of the prize list, but
        excluded from winning a prize) if their actual time deviates from their prediction by
        more than the <strong>DSQ Threshold</strong> percentage. See the Entries and
        Results &amp; Prize List pages' own help for how predictions, start slips and the DSQ
        column work.</p>
  `,
  'view-pre-entries': `
    <p>Import a pre-entry list from a CSV file. Pre-entered competitors can have their details pre-printed on entry forms from the <strong>Paperwork</strong> page.</p>
    <p>Pre-entries can be imported from any source that provides the minimum information required for entries, 
        the minimum is: entrant number, first name, last name, gender and date of birth (SI Entries and Entry Central, at least, meet this requirement).</p>
  `,
  'view-forms': `
    <p>The <strong>Paperwork</strong> page provides facilities to print all the pre-race paperwork.</p>
    <p>Use <strong>Print Blank Entry Forms</strong> to generate one A4 page containing two entry forms, 
        print that as many times as required then guillotine into A5 sheets with one form per sheet.
        These are for solo races. Use <strong>Print Blank Pairs Entry Forms</strong> for pairs races.</p>
    <p>Use <strong>Print Pre-Entry Forms</strong> to generate multiple A4 pages with filled in entry forms, one for each pre-entry.
        They are generated two per A4 page in alphabetical order of surname in such a way that guillotining the whole 
        printed stack into A5 sheets maintains the order when the two half stacks are combined.
        These are for solo races. Use <strong>Print Pre-Entry Pairs Entry Forms</strong> for pairs races.</p>
    <p>The blank entry forms and the pre-filled ones have identical format and comply with FRA guidelines for both senior and junior races.</p>
    <p>Every entry form (solo, pairs or handicap) has a <strong>Predicted Time</strong> box next
        to the Full Name line — always blank, even on a pre-filled pre-entry form. It's only
        relevant for a <strong>Handicap Race</strong> (Event Settings), where the runner writes
        their own predicted finish time there by hand at registration; it can simply be ignored
        for any other race mode, so there's no need to stock separate forms per mode.</p>
    <p>Use <strong>Print Helpers List</strong> to print a form intended to be given to the RO to record the names and roles of helpers. 
        They can be later registered as helpers for the race and thereby acknowledged in the results.</p>    
    <p>The <strong>Finish Sheets</strong> report is intended to be given to finish funnel marshals to record bib numbers as entrants cross the finish line.
        This is not necessary if dibber timing is being used but is useful as a backup (should SI Timing fail).
        The senior and junior sheets are identical, just a different number of pages created to cover the entry limits.</p>
    <p>The <strong>Number Matrix</strong> report is intended to be given to an on-course marshalls to check off runners as they pass a CP. 
        Bib numbers are always allocated sequentially, so this makes it easy to check for missing runners.</p>
    <p>The <strong>Print Bibs</strong> button allows you to print two A5 landscape numbers per A4 sheet, for use when the RO forgets to get bibs.</p>
  `,
  'view-entries': `
    <p>Add competitors as they register on race day. 
        Bib and dibber numbers are assigned automatically starting from the <strong>first bib number</strong> and <strong>first dibber number</strong>
        as set in Event Settings. Dibbers are only assigned if dibbers are being used for the course. 
        The course (Seniors or Juniors) is auto assigned according to the entrant category. The category is auto calculated from gender and date of birth.</p>
    <p>The form is designed to be used with a keyboard for very fast entry, typing a pre-entry number will auto-fill the rest of the form, 
        typing a name that has been seen before will do the same, then just pressing return (or enter) will add the entry. 
        The form will auto reset for the next entry.</p>
    <p>Use <strong>Export to SI</strong> to create a CSV file in a format that can be imported into SI Timing. This is only relevant when using dibber timing.</p>
    <p><strong>Clear All</strong> removes every entry and should only be used to start over.</p>
    <p>If you have enabled pairs in the event settings, this form will show a <strong>Type</strong> field that is either <strong>- Solo</strong> or <strong>= Pair</strong>.
        Typing '-' or '=' will change the selection.</p>
    <p>In all cases, when starting a new entry, typing a number or a name will do the appropriate thing, no need to tab to a specific field.</p>
    <p>For a <strong>Handicap Race</strong> (enabled in Event Settings), a <strong>Predicted Time</strong>
        field appears and is required — the runner's own predicted elapsed finish time, which they write
        on their paper entry form (a blank box next to the Full Name line) and you type in here; the entry
        is rejected without it. It's also sanity-checked against the event's <strong>Target
        Time</strong> (Event Settings) — faster than half, or slower than three times, the target
        is rejected as a likely mistyped time, e.g. minutes entered where seconds were meant.
        The main button changes to <strong>Register and Print Start Slip</strong>
        (or <strong>Insert and Print Start Slip</strong> when inserting a missed entry) — always, as a
        visual reminder to the entry clerk that it's about to happen — and committing the form, by
        clicking it or just pressing Enter, registers the entry and immediately prints that runner's
        start slip, sized for an 8cm thermal receipt printer, with no extra click. While editing an
        existing entry, two buttons are shown: <strong>Update</strong> (saves only) and <strong>Update
        and Re-print Start Slip</strong> (saves, then prints), e.g. for a reprint after a misfeed or a
        corrected prediction.</p>
    <p>The one remaining click is the browser's own print-confirmation dialog — see the
        <a href="#" data-view="auto-printing">Auto Printing</a> help page (sidebar, under Help)
        for how to set up silent, dialog-free printing on the race-day laptop.</p>
  `,
  'view-helpers': `
    <p>Record officials, marshals and volunteers. Helpers can appear in the results report as an acknowledgement of their contribution to the event.</p>
    <p>As with entries, typing a name that has been seen before will autofill the rest of the form.</p>
    <p>Assign a <strong>role</strong> to each helper (e.g. Timekeeper, Marshal) so the report shows who did what. Roles are managed on the Roles page.</p>
  `,
  'view-finishers': `
    <p>When timing is via a stopwatch, record finishing positions and times. This is done in two stages: first record bib numbers in finishing order, 
        then in a subsequent pass assign their finishing times. The <strong>mode</strong> field determines which stage is being recorded.
        In <strong>Bibs</strong> mode fill the <strong>Race / Bib No.</strong> field and press return. 
        That bib is then recorded along with its clock split number (which auto increments), the form then resets ready for the next bib number.
        In <strong>Time</strong> mode enter the time the entrant (or pair) crossed the finish line. 
        In this mode, on pressing return, the form auto moves to the next record that has not got a time.</p>
    <p>In <strong>Bibs</strong> mode there are special codes that can be entered in the <strong>Race / Bib No.</strong> field.
        Click on the <strong>Race/Bib No.</strong> field to see the list along with a brief description of each.</p> 
    <p>One particular special code is always present as Bib No. 0 - <strong>Clock</strong>: This specifes the time reference for all other times.
        If a stopwatch is being used in a conventional way the time associated with this record is 0. 
        If the stopwatch was started late (after runners had already started) the time specifies how late (up to an hour).
        If the stopwatch is being used in <strong>time-of-day</strong> mode the time specifies the time of day the stopwatch was started. 
        All later times are then interpreted as time-of-day rather than split times.</p>    
    <p><div>
        This form, like entries, is very keyboard-centric.
        In particular, when <strong>entering a time</strong>, it can be done by:
        <ul style="margin-left:2em">
            <li>entering 3 numbers: hours and minutes and seconds with anything in between (space is easiest),</li>
            <li>or by 2 numbers: minutes then seconds, in this case the hours is inherited from the previous time,</li> 
            <li>or by 1 number: seconds, in this case the hours and minutes are inherited from the previous time.</li>
        </ul>
    </div></p>
    <p>If an entrant started early or late, record their individual start time by entering their BIb No and 
        checking the <strong>This is a start event</strong> option before pressing return. 
        This adds a special record where its time will be interpreted as the time the entrant actually started. 
        A subsequent finish record is also required, their elapsed time is then calculated as the difference.</p>
     <p>An entrant can also be marked as <strong>DNF</strong> (did not finish) by entering their Bib No and 
        checking the <strong>This is a retiree</strong> option before pressing return. 
        This adds a special record that indicates the entrant has finished but is excluded from the results (except as a DNF).
        These records do not get a split number.</p>
  `,
  'view-safety': `
    <p>In the <strong>Outstanding</strong> tab, shows all entrants who have <strong>not yet been recorded as finishers or retired</strong> —
        plus any bib a phone or the stopwatch has actually recorded (a checkpoint sighting, a Start, anything) that doesn't
        match anyone in Entries at all, highlighted the same way as the other tabs (see below): whoever recorded splits
        under that bib is genuinely out on the course, registered correctly or not, and this app has a duty of care to
        keep tracking them until they're accounted for rather than letting a typo make them invisible.
        Use this at the end of the race to confirm that everyone is accounted for.</p>
    <p>When the list is empty, all entrants have either finished or been marked as DNF. Use the other tabs to get more specific lists.</p>
    <p>The <strong>Race start</strong> / <strong>Time now</strong> line above the tabs is there to judge how long ago
        someone was actually last seen. <strong>Last CP</strong> (Outstanding tabs), <strong>Start time</strong>
        (Early Starters) and <strong>When</strong> (Retirees/DNFs, below) are all shown as an actual time-of-day, not
        elapsed race time. Wherever the sighting came from a phone pulled via Mobile Files, that's the phone's own
        clock reading for it, used directly — not race start plus elapsed, which would be thrown off by any gap
        between the phone's own Start row and the race's actual official start. Only a stopwatch/manually-entered
        record (no phone reading of its own) falls back to converting its elapsed time against the race start, and
        falls back once more to showing that elapsed value raw if there's no race start time to convert against
        either. An entrant with no checkpoint sighting yet but a known early/late start shows
        <strong>Start @&hellip;</strong> in Last CP instead of a blank — that start is itself the last place we
        know they were.</p>
    <p>The <strong>Retirees / DNFs</strong> tab shows <strong>Where</strong> (Finish, or a checkpoint — CPn —
        for a mobile-recorded retire) each retirement was actually recorded, alongside <strong>When</strong> as
        described above. Both are blank when there's genuinely nothing to show — a manual retirement with no time
        given, or one that only came from SI results, which carries no location or time of its own.</p>
    <p>A row highlighted in the <strong>Outstanding</strong>, <strong>Retirees / DNFs</strong>, <strong>Finished</strong>
        or <strong>Early Starters</strong> tabs means a phone recorded that bib but it doesn't match anyone currently
        in Entries —
        a typo on the device, or someone genuinely not yet entered. It's shown here anyway (a real sighting is
        worth knowing about for safety purposes) rather than silently dropped, and it's ignored on the Results &amp;
        Prize List page until the bib is corrected or added.</p>
    <p>A yellow banner above the tabs lists any bib recorded by more than one source — SI Results, the
        stopwatch/manual Finishers list, and Mobile Files' Update Progress — including one source saying Finish
        while another says retired/DNF for the same bib, not just two sources disagreeing on the time. One source
        is used (SI, then Finishers, then Mobile Files) and the others are ignored, so this bib appears in exactly
        one of the Finishers/Retirees tabs below, never both; see the Results &amp; Prize List page's own help for
        why that order, and its own copy of the same banner. An early/late start recorded by both the stopwatch/
        manual Finishers list and Mobile Files for the same bib is flagged the same way — there's no SI side to a
        Start record, so it's just those two, stopwatch taking priority — even when they happen to agree on the
        time, since a bib genuinely shouldn't be independently timed twice with nobody the wiser.</p>
  `,
  'view-si-results': `
    <p>Import finish times from an SI Timing (processable) results export. The import matches competitors by bib number. 
        Unmatched records and other errors can be seen in the <strong>Issues</strong> tab.</p>
    <p>Run this <strong>before</strong> to populate the <strong>Results & Prize List</strong> page. 
        You can re-import if more data arrives later.</p>
  `,
  'view-results': `
    <p>Results, prizes and helpers are calculated automatically when you open this page, across
        seven tabs: <strong>Progress</strong>, <strong>Prizes</strong>, <strong>Seniors</strong>,
        <strong>Juniors</strong>, <strong>Pairs</strong> (only present for a pairs race),
        <strong>Splits</strong> (only present once SI results carry split times, or Mobile Files'
        own Progress tab has checkpoint data) and <strong>Helpers</strong>. Opening this page also
        silently re-runs Mobile Files' Update Progress in the background, using whatever file
        selection was last used there, but only when something has actually changed since.</p>
    <p><strong>Progress</strong> is shown first — one row per age category, in age order, with
        how many entrants in that category have <strong>Finished</strong> (retirees excluded)
        and how many are still <strong>Outstanding</strong> (neither finished nor retired). Use
        it to judge when it's safe to do the prize presentation.</p>
    <p>On the <strong>Seniors</strong> tab (outside a Handicap Race), <strong>%Ldrs</strong> shows
        each finisher's time as a percentage of the top 10 finishers' average (that average =
        100%); <strong>R</strong> next to a time marks a course record, shown only when one's
        actually been broken.</p>
    <p>For a <strong>Handicap Race</strong> (Event Settings), the Seniors tab places finishers by
        literal order of crossing the line rather than elapsed time — staggered starts mean elapsed
        time no longer reflects who actually arrived first — so the <strong>%Ldrs</strong> and
        <strong>Behind</strong> columns (and the "Top N average" note above the table) are hidden,
        since both rank by raw elapsed time, and adds <strong>Predicted</strong>, <strong>Dev
        %</strong> (deviation between actual and predicted time) and <strong>DSQ</strong> columns
        instead. A disqualified runner (deviation beyond the event's DSQ threshold) keeps their
        finishing position, highlighted on the row; on the Prizes tab (and the printed Prize
        List) they're excluded from winning a prize but listed in a trailing
        <strong>Disqualified</strong> section, and both show each runner's <strong>Dev %</strong>
        in place of a time.</p>
    <p>A bib can be recorded by more than one source — SI Results, the stopwatch/manual Finishers
        list, and Mobile Files' Update Progress — and those sources can disagree, either about the
        time (two say Finish, with different times) or about whether the bib finished at all (one
        says Finish, another says retired/DNF). Either way, one source is used and the others are
        ignored, in this order: <strong>SI Results</strong> first, then the <strong>Finishers</strong>
        list, then <strong>Mobile Files</strong> — SI is treated as the most authoritative since it's
        a dedicated timing system's own export. A yellow banner above the tabs lists every such clash
        actually found, so it's never silently resolved with nobody the wiser; the same list also
        appears on the Safety Check page, and its Finished/Retirees tabs reflect the same resolved
        outcome (a bib is never shown as both). The same banner also lists a bib whose early/late
        Start was recorded by both the Finishers list and Mobile Files (no SI side to a Start record,
        so just those two) — not something this page itself shows, but worth surfacing here too since
        it's the same shared banner.</p>
    <p>Use <strong>Export CSV</strong> to save the current tab's data as a spreadsheet for ad-hoc
        manipulation — available on the <strong>Seniors</strong>, <strong>Juniors</strong>,
        <strong>Pairs</strong> and <strong>Splits</strong> tabs. Use <strong>Print Prize List</strong>
        to print overall and category winners for the presentation.</p>
    <p>Use <strong>Publish Results</strong> to publish results as a HTML page that can be linked to from your website.
        You'll first be prompted for optional <strong>notes</strong> — pre-filled with whatever you set last
        time — which appear as a paragraph before the results on the published page; cancelling this dialog
        cancels the publish. Notes are saved with the event and carry over to the next publish, but are only
        ever seen or edited here (they don't appear on the Event Settings page).
        The URL generated can be copied to the clipboard and pasted into a browser for direct viewing.
        Use the <strong>Show Published</strong> button to open the published URL.</p>
  `,
  'view-people': `
    <p>The master database of competitors. Records here can be persisted between events so names, 
        clubs and other relevant information accumulate to facilitate auto-complete during entry registration. 
        You can search, add and edit people directly on this page.</p>
    <p>People are also added automatically when a new name is entered during race-day registration.</p>
    <p>Use <strong>Find Duplicates</strong> to identify likely duplicated records and merge them —
        it asks whether to match <strong>Fuzzy</strong> (also catches near-misses, like a typo'd
        letter) or <strong>Exact</strong> (names identical once case and punctuation are
        ignored, nothing more).</p>
    <p>Use <strong>Merge...</strong> to merge people from another dataset into the list here.</p>
  `,
  'view-clubs': `
    <p>The master list of clubs used for auto-complete during entry. 
        Clubs are extracted from the people list, you can also manage them here.</p>
  `,
  'view-dibbers': `
    <p>Records the dibbers available for allocation during race-day registration.
        The short-code is used during registration and mapped to its corresponding long code when exporting entries to SI Timing.</p>
    <p>If the <strong>Lost</strong> column has a date, it indicates the dibber is no longer available and will not be allocated.
        Type it as <strong>DD/MM/YY</strong>, like any other date field in the app, or pick one with the calendar button.</p>
    <p>Use the <strong>Add Dibber</strong> form to register a new dibber — it defaults Owner and Notes from the
        last one added, and suggests the next short code and long code, so pressing Enter (or Add Dibber)
        repeatedly adds a whole batch quickly.</p>
    <p>Use <strong>Import CSV</strong> to import a dibber list, new short codes are added, existing ones are updated.
        The CSV must include at least columns of "Short Code" and "Long Code".</p>
  `,
  'view-beacons': `
    <p>Records the Bluetooth beacons available for allocation during race-day registration, when a course's
        Timing Method (Event Settings) is set to <strong>Beacons</strong>. Allocated the same way as dibbers —
        numbers are assigned in sequence starting from the event's First Fob Number.</p>
    <p>If the <strong>Lost</strong> column has a date, it indicates the beacon is no longer available and will
        not be allocated. <strong>Date Acquired</strong>, <strong>Last Used</strong> and <strong>Lost</strong>
        can all be typed as <strong>DD/MM/YY</strong>, like any other date field in the app, or picked with the
        calendar button.</p>
    <p><strong>Uses</strong> counts how many race registrations this beacon has been allocated to.
        <strong>Last Used</strong> is set the moment a beacon is allocated to an entry, before any housekeeping
        report is read. <strong>Battery Level</strong> and <strong>Total Hours</strong> (and a refreshed
        <strong>Last Used</strong>) are then updated automatically from the Mobile Files page's Beacons tab once
        a race's post-race housekeeping report is read — a battery level below the low battery
        threshold, set on the Mobile Files page's Beacons tab, is highlighted.</p>
    <p>Use the <strong>Add Beacon</strong> form to register a new beacon — it defaults Owner, Date Acquired and
        Notes from the last one added and suggests the next number, so pressing Enter (or Add Beacon) repeatedly
        adds a whole batch quickly.</p>
    <p>Use <strong>Import CSV</strong> to import a beacon list, new numbers are added, existing ones are updated.
        The CSV must include at least a "Number" column.</p>
  `,
  'view-categories': `
    <p>The <strong>FRA</strong> (5-year age groups) and <strong>WFRA</strong> (10-year age groups)
        tabs show the built-in schemes (read-only). Select either scheme in Event Settings to use it.</p>
    <p>Use the <strong>Custom</strong> tab to define your own categories — load a preset as a starting
        point, then edit freely. Select <em>Custom</em> in Event Settings to activate your custom list.</p>
  `,
  'view-roles': `
    <p>The list of helper roles (e.g. Timekeeper, Start Marshal, Registration).
        Assign roles when recording helpers on the Helpers page so the helpers report shows who did what.</p>
    <p>Add roles here before recording helpers, or type them directly into the helpers form, or load the <strong>Built-in</strong> roles.</p>
  `,
  'view-datafile': `
    <p>Datasets are stored on the RaceMaster server. Each dataset holds <em>all</em> the data for one
        event — entries, finishers, results, categories, everything — as one self-contained unit. You'll
        normally create one dataset per event (or copy last year's as a starting point) rather than
        reusing a single dataset across multiple races.</p>
    <p>Changes save automatically to the server a couple of seconds after each edit (the title bar shows a <strong>*</strong> while
        some are still unsent); if the connection drops, the save is retried every few seconds until it gets through, and a slow or
        lost reply is never mistaken for someone else's edit. If the server genuinely holds a newer copy, <strong>⚠ conflict</strong>
        appears in the title bar and you're offered <strong>Show differences</strong> once — click <strong>⚠ conflict</strong> to reopen
        it later. It compares your copy with the server's, showing the first rows only in each (with a count of any more), then lets you
        <strong>Reload (discard my changes)</strong> or <strong>Overwrite server</strong>.</p>

    <p>The page has up to four cards, depending on whether you're signed in:</p>
    <p><strong>Account</strong> (top-left) — sign in, create a free account, or
        <strong>Continue without signing in</strong> to work purely locally with no server at all
        (use <strong>Export</strong>/<strong>Import</strong>, top of the page, to save/restore a local
        JSON snapshot in that mode). Creating an account asks for the password twice —
        <strong>Confirm password</strong> has to be retyped by hand, pasting into it is deliberately
        blocked, so a copy-paste slip can't sail through both fields unnoticed. Every password field
        has a small eye icon to reveal what you typed. Admin accounts get an extra
        <strong>Users</strong> section here listing every account, with per-user buttons to
        grant/revoke admin and delete accounts, plus an <strong>Add user</strong> form (same
        double-entry password check) to create one directly without them signing themself up.</p>
    <p><strong>Field-Use Testing</strong> — a <strong>Hide Server</strong> toggle that simulates the
        server being completely unreachable, exactly as it would be out on the course with no
        signal. Use it to check that offline behaviour (cached data, the local sync queue, connecting
        while offline) works the way you expect, without needing to actually lose signal.</p>
    <p><strong>Your Datasets</strong> — every dataset you own, plus every <em>public</em> dataset
        anyone has created (private datasets are only visible to their owner and admins). Your own
        rows are shaded differently from other users' public ones so the two are easy to tell apart
        at a glance. Click any column header to sort by it (click again to reverse); it defaults to
        <strong>Date</strong>, newest event first. Each row shows:</p>
    <ul style="margin:0 0 12px 1.2em">
      <li>a <strong>Private</strong>/<strong>Public</strong> badge, with a <strong>→ public</strong>/
          <strong>→ private</strong> button (owners/admins only) to flip it — public means any other
          signed-in user can see and Copy it, private means only you (and admins) can. A dataset can't
          be both at once under the same name, so flipping is blocked if the other visibility is
          already taken by that name;</li>
      <li><strong>(orphaned)</strong> next to the owner if that account no longer exists;</li>
      <li>a green <strong>Connected ✕</strong> badge instead of a Connect button on whichever dataset
          is currently active — click it to disconnect.</li>
    </ul>
    <p>Creating datasets:</p>
    <ul style="margin:0 0 12px 1.2em">
      <li><strong>New dataset</strong> — create a genuinely empty dataset from scratch.</li>
      <li><strong>Save As</strong> — the mirror image of Copy: takes whatever you
          currently have <em>open right now</em> — including any local edits not yet synced to the
          server — and saves it as a brand-new dataset. Use this to snapshot the current state of
          your work under a new name (e.g. keeping a copy of each year's results).</li>
    </ul>
    <p>A name can only be used by one visibility at a time per account — you can't have both a
        private and a public dataset with the same name, so creating, copying, or renaming into a
        name already taken by the other visibility is rejected.</p>
    <p>Which of the action buttons you want depends on what you're trying to do:</p>
    <ul style="margin:0 0 12px 1.2em">
      <li><strong>Connect</strong> — make an existing dataset the active one, replacing whatever's
          currently loaded. If you have unsaved local changes it asks whether to push them to the
          server first or discard them before connecting.</li>
      <li><strong>Rename</strong> (owners/admins only) — change a dataset's name in place, keeping its
          visibility, owner, and all its data. If it's the one currently connected, you stay connected
          under the new name.</li>
      <li><strong>Copy</strong> — duplicate <em>any</em> dataset you can see (yours or someone else's
          public one) into a new dataset, under a new name, without touching what's currently
          connected. Normally lands in your own account; admins get an extra <strong>as user</strong>
          dropdown to redirect the copy into any existing user's account instead, and can copy a
          private dataset they don't own (everyone else can only copy their own private datasets, or
          anyone's public one). Use this to start a new event from an existing template, hand a
          template to another user, or grab a copy of a public dataset to work from.</li>
      <li><strong>Delete</strong> (owners/admins only) — permanently removes a dataset and everything
          in it. If it's the one currently connected, you're disconnected first.</li>
    </ul>
    <p>Connect/Rename/Copy each open their confirmation right below the row you clicked, rather than
        at the bottom of the page, so a long dataset list never needs scrolling to see or act on them.
        If a Rename or Copy is rejected — e.g. the name's already taken, or that name already exists
        as the other visibility — the form stays open with what you typed still in it and the error
        shown above it, so you can just fix the name and try again rather than starting the whole form
        over.</p>
    <p>When not signed in you'll see just the login panel: sign in to an existing account, create a
        new one (free, no catches), or select <strong>Continue without signing in</strong> to skip
        accounts entirely and work purely locally via Export/Import.</p>
  `,
  'view-mobile-files': `
    <p>Lists the timing data uploaded from the <strong>RaceMaster Mobile</strong> Android app, split across three tabs:
        <strong>Devices</strong> (one row per physical phone), <strong>Progress</strong> (see below), and
        <strong>All Files</strong> (see below). You see your own uploads; admins see everyone's.</p>
    <p>Each device's file interleaves two independent record types: <strong>Bibs</strong> (bib-number entries, from Bibs or Checkpoint mode)
        and <strong>Time</strong> (stopwatch splits, from Time mode). The counts shown are only what's currently <em>visible</em> —
        the entries since that device's own last Reset — the same view the phone's own screen would show; a device's own setup/session-start
        marker never counts as a bib or a split itself. What a blank vs. a literal <strong>0</strong> means is deliberately different: a phone
        that's been set up or had a mode chosen, but has recorded nothing of that type yet, shows <strong>0</strong> — it's genuinely expected,
        just not here yet. Blank means that type was never in play on this device at all (e.g. a Time-mode phone's own Bibs column). A phone
        that's only just been adopted, with neither mode chosen yet, shows blank on both until one is. A device reset all the way back
        to the beginning (no mode/location currently in play at all any more) goes back to that same blank state too, with <strong>Where</strong>
        reading <strong>Unknown</strong> until a fresh mode/location is set.</p>
    <p>If a marshal relocates mid-race, the same device row will list more than one <strong>Where</strong> value — that's expected, not
        an error: relocating stays the same file, marked by a move you can undo if it was a mistake. <strong>View</strong> shows just
        one location's own entries — if the device has recorded at more than one, you'll be asked which before it opens.
        <strong>Raw</strong> always shows the whole file, every location included, unfiltered — it's a debugging aid.</p>
    <p><strong>Last Seen</strong> is the time of the newest line in the device's own history — every phone writes a
        Ping heartbeat when it has nothing else to record, so this stays current for as long as the phone itself is
        alive, and goes stale when it isn't, even if a Mule is still relaying its old data. <strong>Last Update</strong>
        is the newest genuine entry (Pings don't count), across every line on the device, not just what's currently
        visible. <strong>Via</strong> says where Last Seen came from — <em>Bluetooth</em> or <em>WiFi</em> when this browser
        pulled the device's newest line over that link (direct from the phone, or relayed by the connected Mule),
        <em>Server</em> when it reached the server some other way.</p>
    <p><strong>Adopting a phone.</strong> A phone set up without the real race name (it defaults to
        <em>unknown-yy-mm-dd</em>) is brought into the current race by ticking its row. Ticking a row whose race isn't
        one of this event's own (derived from Event Settings' name and date, one per course in use — you're asked which
        course when there's more than one) adopts it: the adoption is written to the server next to that phone's file,
        and delivered over Bluetooth when connected. The phone picks it up over the server within about 30 seconds, or
        via a Mule that can see it, and renames its race to match; until it does, the row shows <strong>→ race</strong>,
        and it already counts as part of that race for Update Progress. Once the phone's data arrives under the real race,
        its old file is removed and the tick moves across with it. Unticking an adopted row that hasn't renamed yet
        cancels the adoption. If this browser can't reach the server, the adoption is kept here and sent when it can —
        and a Mule that can reach the server records it on this browser's behalf.</p>
    <p>A race deleted on the phone itself disappears from here too — the phone replaces it with a deletion marker that
        reaches the server (and every Mule) like any other data, and the server then refuses any older copy a Mule may
        still be holding, so it can't reappear.</p>
    <p><strong>Started At</strong>, shown the same dd/mm/yy hh:mm format as Last Seen/Last Update, is when this
        device most recently went active — its latest ModeStart marker (written the moment Bibs/Checkpoint or Time
        mode is actually chosen) — so at a glance you can confirm every station is actually set up and running, not
        just that a file exists for it.</p>
    <p><strong>View</strong> shows the Bibs and Time entries side by side, aligned by split number, with the location
        and each entry's time-of-day, for whichever location was chosen (or the device's only one, if there's just one).
        <strong>Raw</strong> shows every field of every line exactly as stored, with nothing filtered or folded —
        useful for troubleshooting. Deleting a device's file is done from the <strong>All Files</strong> tab now (see below),
        not here.</p>
    <p>This event's race(s) are activated automatically — there's no button to press. Ticking
        <strong>Clear previous event</strong> in Event Settings and saving creates a fresh, empty progress file on
        the server for the new race the moment it's set up, so mobile phones' own setup-time server scan can find
        and rank it right away — touches only this event's own race(s), derived the same way the automatic progress
        push is, so it can never reach a past or unrelated event's race by mistake. Which course(s) that means comes
        entirely from <strong>Event Settings</strong>, never from who's actually registered: Seniors always counts,
        and Juniors only exists as a course of its own once a junior age limit is actually set there — with no limit
        set, there's only one course, and every entry runs it regardless of its own age category. This happens
        before registration opens and before Update Progress has ever been run — unlike the background push that
        otherwise keeps progress.json up to date (which deliberately never creates one from nothing, so an idle
        dataset never leaves a stray file behind), Clear Previous Event explicitly creates one. The status line
        below the buttons shows, for each course in use, whether it's currently <strong>active</strong> (a progress
        file exists on the server with a timestamp inside the "Skip races older than" window, shown in dd/mm/yy
        HH:MM), <strong>pending</strong> (this browser can't currently reach the server to confirm either way — see
        the header's own online/offline indicator), or <strong>not active</strong>. It's persistent, not a
        10-second toast, and updates on every refresh, since what matters is the server's own current state.</p>
    <p>Use <strong>Refresh</strong> to reload the list from the server and from anything already pulled locally over Bluetooth.</p>
    <p><strong>Connect to Phone (bluetooth)...</strong> pulls a device's history directly over Bluetooth from a nearby phone running RaceMaster Mobile —
        no network needed, for use out on the course. The browser's own device picker can't show a meaningful name, so the first time you
        connect to a given phone you're asked to confirm its own name before anything is pulled — a device not running RaceMaster Mobile at
        all is rejected outright. A phone you've connected to before is instead offered directly as <strong>Reconnect to &lt;name&gt;</strong>,
        skipping the anonymous picker entirely (Chrome/Edge only — other browsers always use the picker). If the server is reachable the
        pull is then pushed straight there;
        otherwise it's kept in this browser as <strong>pending upload</strong> until you push it (or discard it) once you're back in signal.
        Once connected, the button becomes <strong>Disconnect from &lt;device&gt;</strong> to end the session, and two status lines next to it
        track the background auto-poll: <strong>Auto-polling every Ns</strong> also shows how many polls have been made since this connection
        was made, and <strong>— polling…</strong> appended while one is actually in flight; once you disconnect it switches to
        <strong>Disconnected from &lt;device&gt; after N polls</strong>, still showing that same count (and naming the phone, as a reminder
        of which one to reconnect to) rather than clearing it, right up until the next connection actually succeeds. <strong>Last poll HH:MM:SS</strong> below it shows how many new records came back on the last one, across how many
        device files, and (for a Mule relaying other phones' data) how many devices it's currently relaying — updated on every poll, even one
        that found nothing new, so it stays visible proof the connection is still alive. A poll that finds only Ping heartbeats counts as
        <em>nothing new</em> (they're still synced, so Last Seen stays current). Kept on separate lines deliberately: the poll-result
        line's own length varies with what it's reporting, so tacking the in-flight indicator onto it made the whole status area jump every
        time a poll started or finished.
        Tick <strong>Connection logging</strong> to also log routine connection activity to the browser console — every request to the
        server (<code>[server]</code>), every call to a WiFi-connected phone and its connect/poll/progress-delivery steps
        (<code>[wifi]</code>), and every Bluetooth connect/pull step (<code>[mule-ble]</code>). Off by default, useful
        when troubleshooting a connection problem of any kind; the setting is remembered across visits to this page. (Formerly
        <strong>Bluetooth logging</strong> — a setting you already had ticked carries over.) A genuine Bluetooth or WiFi connect or pull
        failure is always logged to the console regardless of this setting; a failed server request is only logged with it ticked, since
        an unreachable server is normal out on the course.</p>
    <p><strong>Connect to Phone (WiFi)…</strong> does the same job over WiFi — for a phone reachable on the same network (e.g. via a
        WiFi dongle), or a browser with no Web Bluetooth. Phones you've connected to before are remembered by name and offered as a pick list
        with <strong>Reconnect</strong>/<strong>Forget</strong> for each, plus <strong>Connect to a different phone…</strong> to enter its
        address, port (8787 by default) and token by hand. Once connected the button becomes <strong>Disconnect (&lt;name&gt;)</strong>, or
        <strong>⚠ &lt;name&gt; not responding — Disconnect?</strong> if a ping gets no answer. It pings and pulls on a timer — the same <strong>Poll server every (seconds)</strong> setting used for the server check
        (below), not the Bluetooth phone's own recommended period — with the same two status lines (<strong>Pinging every Ns — N pings</strong>, then <strong>Last seen HH:MM:SS</strong>
        with what came back; after disconnecting, <strong>Disconnected from &lt;name&gt; after N pings</strong> stays as a reminder). Data
        pulled goes to the server, or is kept as <strong>pending upload</strong> if it's unreachable, exactly as for Bluetooth; it also
        syncs phones a Mule is relaying, delivers Progress to them, and tells the connected phone which race is loaded here.
        <strong>Connection logging</strong> (above) covers it too.</p>
    <p><strong>Skip races older than (days)</strong> stops the app asking a connected phone for a race it's relaying on another device's
        behalf once it's this old (judged by the date baked into the end of its own race label) — no BLE pull request is sent for it at all.
        The same cutoff also hides a race that old from this page entirely once it's the server's own copy — the Devices
        and Progress tabs simply act as if it doesn't exist. Neither ever applies to a race that's still genuinely active: a device's own
        currently-recorded race is never skipped over Bluetooth, and a race fetched from the server stays visible as long as any of its
        devices has a recent entry, even with an old label — a multi-day event's label is set once on day one and never changes, so age
        alone can't tell "still running" apart from "abandoned". Defaults to 2 days and is remembered across visits. This shadows the same
        facility in the RaceMaster Mobile app itself, which stops relaying (though never stops recording) a race once it's this old.</p>
    <p>Tick one or more files and use <strong>Update Progress</strong> to rebuild the Finishers list and the Progress tab
        below together. A <strong>Finish</strong> location file (typically one bibs file and one time file, paired up by
        split number, though a single file with both is fine too) is <strong>not required</strong> — a race may genuinely
        have no phone at Finish yet, if a marshal hasn't relocated there — so a selection of checkpoint files alone still
        works, computing everything it can from them (see below). When a Finish file is selected it's still the
        authoritative finish time: a bib with no matching split is still added, just left untimed, while any split with
        no matching bib is simply ignored (the bibs will catch up on a later sync), and if a bib was already added
        untimed by an earlier run, a later run supplying the missing time fills it in rather than duplicating the
        record. The old finishers list and all checkpoint data are cleared before each run, so it's always a full rebuild
        rather than a merge. Rejected if the selected files aren't all from the same race, if that race isn't one of this
        event's own (an adopted device excepted), if a selected file is empty
        (nothing in its current segment), or if more than one file resolves to the same location (Finish or a checkpoint)
        at once. A bib number that isn't in Entries is <strong>not</strong> rejected — it's added to the Progress tab
        below (and the Safety Check page) highlighted, since a phone genuinely recorded it, but it's left out of Results
        &amp; Prize List until the bib is corrected or added there. A row is highlighted for a different reason when its
        bib is recorded differently by more than one source (SI Results, the stopwatch/manual Finishers list, and Mobile
        Files) — see Results &amp; Prize List's own help for the priority order and the conflict banner shown there and
        on Safety Check.</p>
    <p>You can also tick any number of <strong>checkpoint</strong> location files (any location containing a number, e.g.
        "CP1", "Checkpoint 2"), alongside the Finish file(s) or on their own. The Progress tab below always shows each
        checkpoint's own <strong>raw device time-of-day</strong> for that bib — the phone's own clock reading, straight
        off the file, whether or not a Finish file exists — rather than a computed elapsed time, so it's never wrong,
        just not yet converted. That conversion is the Results &amp; Prize List page's Splits tab's own job: it
        prefers a real elapsed time (that bib's own crossing timestamp minus the Finish location's stopwatch Start
        time) when a Finish file exists to anchor it, and otherwise falls back to that same crossing time-of-day minus
        Event Settings' own scheduled start time for the bib's course — an approximation of an approximation, but
        still more useful than nothing until a Finish file eventually exists. Checkpoint mode has no stopwatch of its
        own, so even the real elapsed figure is necessarily an approximation and, unlike FinishTime, is
        <strong>not</strong> corrected for an individual early/late start or a clock offset until that same Splits-tab
        conversion. A checkpoint sighting for a bib with no matching Entry is still shown, flagged, everywhere it's
        relevant — the Progress tab, and now the Safety Check page's own Outstanding tab too, not just its "Last CP"
        hint — since a duty of care to track whoever recorded it doesn't depend on their bib being registered
        correctly.</p>
    <p>Opening the Results &amp; Prize List page automatically re-runs Update Progress in the background using whatever
        selection was last ticked here, but only when something has actually changed since (new data pulled from a phone) —
        it never silently re-runs otherwise, so it can't quietly discard a manual Finishers-page edit with no visible sign.</p>
    <p>Tick <strong>Auto-update progress</strong> to also re-run it right here, the moment a ticked file's data
        changes from any source — a Bluetooth pull (whether from the background auto-poll or a manual Connect/Refresh),
        Refresh, Push, Discard, or the background server poll described below — rather than only when the Results page
        happens to be opened next. Ticking it on also runs one check immediately, the same as a manual Refresh
        would, so it catches up right away on anything that happened while it was off instead of waiting for the
        next change. Starts disabled: it only unlocks once Update Progress has been run manually, at
        least once, successfully, for the connected dataset — proof the setup here (categories, entries, and so on) is
        actually correct for it, before anything is allowed to recompute unattended. There's only ever one such unlock
        remembered at a time, for whichever dataset earned it most recently — connecting to a different dataset starts
        locked again, and switching back to an earlier one doesn't restore it either, even if it was unlocked before;
        run Update Progress there again to re-earn it. Its own on/off state is remembered the same way. Re-locked
        immediately by any failed attempt (manual or automatic — e.g. a selected file suddenly empty, or two files now
        resolving to the same location; an unattended run that's started failing shouldn't just keep silently failing
        again on every future change with nobody watching) or by
        <strong>Clear Progress</strong> below (deleting the computed data undermines the same trust a failed attempt
        would). A manual failure shows the same error it always did; an automatic one is logged to the browser console
        rather than shown, since nothing here is a direct response to a user action. Same safeguard as the Results-page
        auto-refresh above either way: only runs when something's actually new for a ticked file, never
        unconditionally.</p>
    <p>Independently of Auto-update progress, the app also asks the server every <strong>Poll server every
        (seconds)</strong> — remembered the same way, defaults to 30, minimum 1 — whether anything's changed on
        the Devices, Progress or All Files tabs, so a WiFi sync or another admin's upload shows up here too, not just
        something done in this browser. That check is deliberately cheap: it costs each device file one timestamp
        comparison server-side, not a transfer of its actual data, so most ticks (nothing new) cost almost nothing —
        only when the timestamps disagree does it go on to pull the real data, the same as a manual Refresh would.
        Auto-update progress only decides whether that refresh also recomputes Progress unattended — it always keeps
        the tables themselves current, ticked or not.</p>
    <p>Use <strong>Clear Progress</strong> to delete the finishers list and all checkpoint data without selecting or
        recomputing anything — this also clears their effects everywhere else that reads them, e.g. Safety Check's
        finished/outstanding counts and "Last CP" hint — and re-locks Auto-update progress above, the same as a
        failed Update Progress attempt would.</p>
    <p>The <strong>Progress</strong> tab shows one row for every entry — BibNumber, Name, Category, Course, Start (an
        explicit individual start time, if this bib had a recorded early/late start), FinishTime (the raw, unadjusted
        value — the adjusted race time is on Results &amp; Prize List, not here), and one column per checkpoint actually
        selected — pre-populated straight from this dataset's own Entries the moment a bib exists, with no button to
        press and no need for a mobile file to have been synced yet: this is what lets a phone in Bibs or Checkpoint
        mode know which bib belongs to which course before registration has even closed. Start/FinishTime/checkpoint
        columns then fill in from the most recent <strong>Update Progress</strong> run, same as before. Sorted by bib
        number, not position — this tab has no notion of finishing position, only Results &amp; Prize List does. A bib
        seen only at a checkpoint, with no finish yet, still gets its own row with a blank FinishTime — that's the
        safety-relevant case.</p>
    <p>This table is also published as <code>progress.json</code>, split by course — one file alongside each
        course's own device files, each carrying only that course's own rows. A course's race folder is named
        <em>&lt;event&gt;-&lt;course&gt;-yy-mm-dd</em> from the Event Settings name and date — the name a phone uses when it
        picks this race from its own server scan, or when it's adopted into it. Kept up to date within a couple of seconds
        of any relevant edit (an Entries change, or an Update/Clear Progress run). The file is public and needs no
        sign-in to fetch, so it deliberately carries only bib number, name, course, category, and timing data —
        never anything else from an entry (no DOB, club, or contact details).</p>
    <p>A phone doesn't need to wait for that file to be fetched some other way — it can ask for this same Progress
        data itself, two ways. Whenever the Mobile Files page is <strong>connected to a phone</strong> (Mule Mode),
        the web app now delivers its own already-loaded Progress data to that phone over the same Bluetooth
        connection it's already using, no extra round trip — but only when that phone's own race matches the one
        loaded here; a phone tracking a different race is never sent anything, and one that already has the current
        copy is skipped too, so this costs nothing once everyone's caught up. A phone with its own network access can
        also fetch it directly from the server (authenticated, the same way its other syncing already is), checking
        regularly without needing a Bluetooth connection to this page at all — again for free once it's already
        up to date, by first saying which copy it already has and getting back a tiny "nothing's changed" reply
        instead of the full list.</p>
    <p>The <strong>All Files</strong> tab lists every file actually stored on the server for you (or, if admin, everyone) —
        every device file <em>and</em> each race's <code>progress.json</code> — regardless of "Skip races older
        than". This is the one place <strong>Delete</strong> lives now; it's gone from the Devices tab. A file whose race
        label is older than "Skip races older than" and that specific file has no recent activity of its own (a device
        with no recent line, or a progress file that hasn't been regenerated recently) is highlighted rather than
        hidden — this is judged per file, not per race, so it can disagree with a race still being visible elsewhere on
        this page: an old-labelled race with one still-active phone stays visible on Devices, but another, genuinely
        abandoned phone in that same race is still flagged here for review.</p>
    <p>Rows are sorted newest first by each file's own last activity — a device's newest recorded entry, or when the
        progress file was last generated — not by race, so the genuinely oldest files across every race sink to
        the bottom together regardless of which race they belong to. A stale row also offers <strong>Delete from
        here</strong>, alongside its ordinary Delete: this removes that row <em>and</em> every other stale row below it
        in this same newest-first order, skipping over any fresh row it happens to pass rather than stopping at it — a
        quick way to clear out a whole trailing run of old junk in one go. One confirmation lists every file it's about
        to remove before anything is deleted.</p>
  `,
};

export const PAGES = {
  about: `
    <p>RaceMaster is an offline-first web application for managing fell running race day operations.
       Once loaded it works without an internet connection and syncs automatically when the server is reachable.</p>
    <h3>Features</h3>
    <ul>
      <li><strong>Pre-entries</strong> — import from SportIdent / EntryCentral CSV, print pre-filled entry forms</li>
      <li><strong>Registration</strong> — on-the-day entry with automatic bib and SI card (dibber) assignment
          and export to the SI Timing app (SI licence required)</li>
      <li><strong>Finishers</strong> — stopwatch time entry, or via the <strong>RaceMaster Mobile companion app</strong>
          (see below) or import results from the SI Timing app (SI licence required)</li>
      <li><strong>Results</strong> — automatic category placing and prize list, a Splits tab with adjusted finish
          times, live per-category progress tracking to judge when it's safe to do the prize presentation, CSV
          export, web publish with optional sticky notes shown as a paragraph on the published page</li>
      <li><strong>Safety Check</strong> — live outstanding / early-starter / retiree tabs with real time-of-day
          (not just elapsed race time), a no-show pre-entry list, and a "Last CP" hint sourced from mobile
          checkpoint data</li>
      <li><strong>RaceMaster Mobile companion app</strong> — a separate Android app records Time, Bibs, or
          Checkpoint splits on phones out on the course. The <em>Mobile Files</em> page is where that data lands.</li>
      <li><strong>Beacons</strong> — Bluetooth beacons carried by runners let the RaceMaster Mobile companion app
          detect checkpoint and finish passes automatically; the <em>Beacons</em> page tracks each beacon's status.</li>
      <li><strong>Reference data</strong> — a persistent People database of runner history across events, plus
          Clubs, Categories, and SI Dibbers management, all reused dataset to dataset</li>
      <li><strong>Helpers</strong> — record volunteer names, roles, and contribution history</li>
      <li><strong>Paperwork</strong> — printable entry forms, finish sheets, number matrix, and A5 race bibs</li>
      <li><strong>Multi-user &amp; multi-device</strong> — separate logins per organiser, with conflict detection
          when two sessions edit the same dataset simultaneously; an admin can manage other users' accounts and
          copy a dataset into someone else's account</li>
      <li><strong>Mobile-friendly</strong> — a collapsing menu, frozen table columns, and responsive layouts make
          the web app itself usable on a phone in the field, not just at a laptop</li>
    </ul>
    <h3>Data storage</h3>
    <p>All data is held in JSON files on the server and cached in the browser, so the app keeps working through a
       lost connection and syncs back up once it's reachable again. Use <em>Datasets</em> to back up, restore, copy,
       or switch between events.</p>
    <h3>Feedback &amp; issues</h3>
    <p>Report problems or suggestions to the race organiser for the event.</p>
    <h3>Source code</h3>
    <p>RaceMaster is open source. The repository is at
       <a href="https://github.com/pd-giz-dave/racemaster" target="_blank" rel="noopener">github.com/pd-giz-dave/racemaster</a>,
       and the RaceMaster Mobile companion app (also open source) at
       <a href="https://github.com/pd-giz-dave/racemaster-mobile" target="_blank" rel="noopener">github.com/pd-giz-dave/racemaster-mobile</a> —
       a debug build is available from the <em>Download APK</em> link in this app's own sidebar (this will need to be side-loaded).</p>
  `,

  'auto-printing': `
    <p>Registering a Handicap Race entry (or editing one, via <strong>Update and Re-print Start
        Slip</strong>) prints that runner's start slip immediately — but the browser's own
        print-confirmation dialog is still one click the app can't remove on its own. The fix is a
        dedicated browser profile for the race-day laptop, launched with a silent-printing flag.
        Set it up once, well before race day.</p>

    <h3>One-time setup: a dedicated race-day profile</h3>
    <p>A silent-printing flag only takes effect if it starts a genuinely new browser instance — if
        that browser is already running at all (even a different window, or one left open from
        earlier), Chrome/Brave/Edge hand the request off to that existing session and silently
        ignore every flag on the new one, including <code>--kiosk-printing</code>. A separate
        profile folder (<code>--user-data-dir</code>) forces a new instance every time, and that
        profile also remembers its own default printer between launches — set it up once:</p>
    <ol>
      <li>Pick a folder for the profile, e.g. <code>~/.racemaster-kiosk</code> (macOS/Linux) or
          <code>C:\\racemaster-kiosk</code> (Windows) — anywhere different from your normal
          profile.</li>
      <li>Launch the browser once pointed at that folder, <strong>without</strong> the
          <code>--kiosk-printing</code> flag, e.g.
          <code>chrome --user-data-dir=~/.racemaster-kiosk --no-first-run</code>.</li>
      <li>In that window, print anything and choose the thermal printer — this sets it as that
          profile's remembered default printer. Also check the <strong>operating system's</strong>
          own default printer is the thermal one too, as a fallback for if the profile ever starts
          fresh.</li>
      <li>Close the window. The profile is now ready to reuse every race day — repeat the launch
          command below instead of using the installed RaceMaster icon (the installed shortcut
          can't be given extra flags).</li>
    </ol>

    <h3>Race day: launch with silent printing</h3>
    <p>Reuse the same profile folder, now adding <code>--kiosk-printing</code> and
        <code>--app=</code> (which opens RaceMaster in its own app-like window, no browser
        chrome):</p>
    <ul>
      <li><strong>Windows:</strong> <code>chrome.exe --user-data-dir="C:\\racemaster-kiosk" --no-first-run --kiosk-printing --app=https://&lt;your-racemaster-url&gt;</code></li>
      <li><strong>macOS:</strong> <code>open -na "Google Chrome" --args --user-data-dir="$HOME/.racemaster-kiosk" --no-first-run --kiosk-printing --app=https://&lt;your-racemaster-url&gt;</code>
          — the <code>-n</code> flag is required to force a new instance; a plain
          <code>open -a</code> (or double-clicking the app) reuses whatever's already running,
          same problem as on the other platforms.</li>
      <li><strong>Linux:</strong> <code>google-chrome --user-data-dir=~/.racemaster-kiosk --no-first-run --kiosk-printing --app=https://&lt;your-racemaster-url&gt;</code></li>
    </ul>
    <p>The same flags work for Brave, Microsoft Edge and Chromium — swap in <code>brave</code>,
        <code>msedge</code> or <code>chromium</code> for the binary name.</p>
    <p><strong>Caveat:</strong> even with <code>--kiosk-printing</code>, Chrome (and Brave/Edge/
        Chromium) still briefly flashes its print-preview pane on screen before auto-confirming
        it — no click is needed either way, so registration itself is never blocked, but it is a
        visible flash each time. There used to be a way to suppress even that (combining
        <code>--kiosk-printing</code> with <code>--disable-print-preview</code>), but current
        Chrome versions no longer allow that combination. Firefox's silent printing (below) works
        differently and may not flash at all, but that hasn't been confirmed on real hardware.</p>

    <h3>Firefox</h3>
    <p>Possible, but with different flags and no exact equivalent of <code>--app</code>'s
        chromeless window:</p>
    <ul>
      <li>Create the profile once:
          <code>firefox -CreateProfile "racemaster-kiosk ~/.racemaster-kiosk"</code></li>
      <li>Launch it:
          <code>firefox --new-instance --profile ~/.racemaster-kiosk --kiosk https://&lt;your-racemaster-url&gt;</code>
          — <code>--kiosk</code> gives a fullscreen window rather than an app-style one.</li>
      <li>There's no command-line flag for silent printing. In that profile, open
          <code>about:config</code> and set <code>print.always_print_silent</code> to
          <code>true</code> — it will then print to the profile's default printer with no
          dialog.</li>
    </ul>
    <p>On Windows use <code>firefox.exe</code>; on macOS use
        <code>/Applications/Firefox.app/Contents/MacOS/firefox</code> — same flags either way.</p>

    <h3>Safari</h3>
    <p>Not supported — Safari has no command-line flags for a separate profile, an app-style
        window, or silent printing. If you're on a Mac, use Chrome, Brave, Edge or Firefox
        instead.</p>
  `,

  'whats-new': `
    <h3>v0.0.31-alpha - current version</h3>
    <ul>
      <li><strong>Connect to a phone over WiFi</strong> — a new <strong>Connect to Phone (WiFi)…</strong> button
          (the Bluetooth one is now <strong>Connect to Phone (bluetooth)…</strong>) for a phone reachable over a
          WiFi dongle or a browser with no Web Bluetooth. Phones you've connected to are remembered by name, with
          Reconnect/Forget for each. It pulls on a timer like Bluetooth does, with the same persistent
          "is it still alive" status lines, a not-responding warning on the button, and a
          <em>Disconnected from &lt;phone&gt; after N pings</em> reminder once it ends. Phones that only a Mule can
          see (relayed over Bluetooth) now sync over WiFi too, and the web app tells the connected phone which
          race it has loaded</li>
      <li>Progress now reaches phones that are only reachable through a Mule, over WiFi and Bluetooth, sent as
          changes since the last delivery rather than the whole race each time. The Bluetooth logging toggle is
          now <strong>Connection logging</strong> and also traces WiFi and server requests</li>
      <li>A phone's <strong>Ping</strong> heartbeats no longer count as new data — a poll that only finds
          heartbeats no longer reports "N new records", pops a toast or redraws the page, though Last Seen
          still keeps up</li>
      <li>The Devices tab's <strong>Bluetooth</strong> column is now <strong>Via</strong> — where Last Seen came
          from: Bluetooth, WiFi or Server</li>
      <li><strong>Starting a new race</strong> is simpler: ticking <strong>Clear Previous Event</strong> now also
          wipes any stale progress file for the new race and activates it straight away, so the
          <strong>Activate Race</strong> button is gone. It also clears any ticked device files and the previous
          race's beacon state, and warns first if a beacon is still issued or on course. Update Progress refuses
          device files that don't belong to the current race, and Entries won't auto-issue a beacon that's still
          out</li>
      <li>The Beacons tab no longer offers <strong>Return</strong> for a beacon that's already returned</li>
      <li>The Home page's <strong>Senior/Junior finishers</strong> counts now include finishers from SI results
          and phones, not just the manual finishers list — a Dibbers race used to show 1 instead of 140</li>
      <li><strong>Flaky connection fixes.</strong> A lone user could still be told their data was out of sync
          when saves overlapped on a slow link, or a save that appeared to time out landed late. Saves now go
          one at a time, edits typed while a save is in flight are never marked as saved, a rejected save that
          turns out to be your own earlier one is quietly retried, and a failed save is retried automatically
          after 10 seconds. The conflict screen is faster too: one notification however many saves failed,
          a "Comparing with the server…" message, a timeout, and only the first 25 differing rows per table</li>
      <li><strong>People</strong> — Find Duplicates asks for <strong>Fuzzy</strong> or <strong>Exact</strong>
          matching first; the edit row's Banned Until/Last Seen columns line up again and its Gender dropdown is
          Male/Female like Entries and Helpers. Pressing Tab in a name field now keeps an auto-filled
          completion, as Enter does</li>
    </ul>
    <h3>v0.0.30-alpha</h3>
    <ul>
      <li><strong>Count</strong> and <strong>Close</strong> beacon-recording modes (racemaster-mobile's
          pre-start headcount and post-race battery/close reads) are now fully supported end to
          end — Update Progress reads beacon sightings/ejections/closes from any number of
          selected devices at once, correctly merging them by whichever device's own reading is
          genuinely most recent, and a mistaken eject that's reversed now correctly needs a fresh
          sighting afterwards before the beacon counts as seen again, rather than counting itself</li>
      <li>The Progress tab has new <strong>Counted</strong> and <strong>Closed</strong> columns, and
          the Beacons page/Mobile Files Beacons tab now track each beacon's own persistent
          <strong>issued/on-course/returned</strong> status and <strong>As At</strong> time, with a
          manual-return action for one that turns up after a race is over</li>
      <li>Mobile Files <strong>Devices</strong>/<strong>All Files</strong> — more than one device can
          now be selected at the same location (not just the Pen); the <strong>Where</strong> and
          <strong>Bibs</strong> columns show one line per location, aligned; a device flags itself
          <strong>Offline</strong> after 3 minutes of silence; the device View modal shows a full
          date and time (not just a time) next to each line; and — reflecting racemaster-mobile's
          own amalgamation of Bibs/Count/Close into just two modes — a Count/Close device's view is
          now offered as a single "Count"/"Close" option instead of a separate, always-empty
          "Bibs" one</li>
      <li>The active-race banner on Mobile Files now shows each course's own bibs-issued count</li>
      <li>Fixed the Devices tab's red/green status flickering between two phones both recording the
          same thing, and a device repurposed mid-race (e.g. a pre-start headcount phone relocated
          to run a checkpoint) no longer has its later checkpoint passes silently dropped</li>
      <li>A device re-adopted during repeated test-race restarts no longer silently re-selects its
          new row for Update Progress — a dismissible banner above the Mobile Files tab bar
          explains when this happens instead</li>
      <li><strong>Entries</strong>/<strong>Helpers</strong> — the Date of Birth field no longer has a
          calendar-icon button crowding Gender's own dropdown down to truncating its text;
          Helpers' Date of Birth/Gender row now matches Entries' own order; and the Entries page's
          Type field tooltip now mentions its <strong>-</strong>/<strong>=</strong> shortcut keys</li>
      <li>The Datasets page's Field-Use Testing/This Device/New dataset cards now pack two-deep
          beside the taller Account card instead of each dropping onto its own mostly-empty row</li>
      <li>Fixed a save-conflict dialog that could wrongly appear even with only one person using the
          system over a patchy connection — a save whose confirmation was lost in transit is no
          longer mistaken for a real conflict with someone else's work</li>
      <li>What's New's older version sections now collapse out of the way, leaving only the
          current one open</li>
    </ul>
    <h3>v0.0.29-alpha</h3>
    <ul>
      <li>Added a new <strong>Beacons</strong> timing method, alongside Dibbers and Stopwatch — a
          <strong>Beacons</strong> catalogue page tracks each beacon's owner, dates acquired/last
          used/lost, accumulated hours and battery level, with a configurable low-battery
          highlight threshold on the Mobile Files page's Beacons tab; entries allocate from
          whichever pool (Dibbers or
          Beacons) the course's timing method uses through a single, shared <strong>Fob
          Num</strong> field (renamed from <strong>Dibber Num</strong> on every entry form); a
          post-race beacons housekeeping report can be read from the Mobile Files page's new
          <strong>Beacons</strong> tab, flagging any beacon that was issued but never returned</li>
      <li>The Mobile Files <strong>Progress</strong> tab now shows each entrant's allocated fob
          number, highlighting any that hasn't been returned yet</li>
      <li><strong>Date Acquired</strong>, <strong>Last Used</strong> and <strong>Lost</strong> on
          the Beacons and Dibbers pages can now be typed as <strong>DD/MM/YY</strong>, like every
          other date field in the app, and have a calendar button to pick one instead — the
          calendar popup itself no longer stretches to the full width of the page</li>
      <li>The Beacons page has a new <strong>Uses</strong> column, incremented each time a beacon
          is newly allocated to a race registration (not on a re-save of the same allocation)</li>
      <li>Beacons and Dibbers are now added and edited through the same form instead of editing a
          row in place — clicking <strong>Edit</strong> fills the form straight in (with no
          confirmation prompt), while the <strong>Add Beacon</strong> form keeps adding, defaulting
          Owner, Date Acquired and Notes from the last one added, and the <strong>Add Dibber</strong>
          form does the same for Long Code, Owner and Notes — so a whole batch can be entered by
          just pressing Enter repeatedly. Selecting either page, and after every successful Add,
          now puts the cursor straight into the next field to fill in (Date Acquired for Beacons,
          Long Code for Dibbers)</li>
      <li>The Notes field on the Beacons and Dibbers forms is now a multi-line box, so a long
          pasted note wraps instead of scrolling off the side</li>
      <li><strong>Usability tweaks</strong> — editing an entry or helper, and inserting an entry,
          no longer need a confirmation step; the Mobile Files <strong>All Files</strong> tab's
          progress file view now shows each entrant's Fob number too; a tooltip now also shows
          when hovering a field's label, not just the control itself; and in any pop-up, Escape
          now only closes the pop-up (it no longer also tries to leave for Home), its Close button
          sits on the title line, and its title and column headers stay visible while scrolling a
          long list</li>
      <li><strong>Save conflict details</strong> — when a save is rejected because the server has
          a newer copy, you can now see the differences before deciding: the conflict dialog (or
          clicking <strong>⚠ conflict</strong> in the title bar) shows your version number against
          the server's and, table by table, the rows only in your copy and only on the server.
          From there choose <strong>Reload</strong> (discard your unsynced changes) or
          <strong>Overwrite server</strong> (replace the server's copy with yours), each with a
          confirmation explaining what will be lost</li>
      <li><strong>Lock zoom</strong> — a new <strong>This Device</strong> setting on the Datasets
          page stops the page zooming by accident (Ctrl +/−, Ctrl + mouse wheel, touchpad or
          touchscreen pinch); Ctrl+0 still resets to 100%. Set per browser, not per dataset</li>
      <li><strong>Finishers</strong> — fixed the last time entered in Times mode being wrongly
          recorded against the next bib after the page switched itself back to Bibs mode; and
          editing a line no longer asks for confirmation</li>
    </ul>
    <h3>v0.0.28-alpha</h3>
    <ul>
      <li>In a <strong>Handicap Race</strong>, the Prizes tab and printed Prize List now show each
          winner's <strong>Dev %</strong> instead of their finish time, and add a trailing
          <strong>Disqualified</strong> section listing every runner excluded from prize
          contention, in the same format (their own Dev % in place of a time)</li>
    </ul>
    <h3>v0.0.27-alpha</h3>
    <ul>
      <li>The printed <strong>Handicap start slip</strong> no longer gets its right-aligned
          values (Bib, Predicted, and the big START TIME) cut off by the thermal printer's
          unprintable right-edge margin — the slip's right padding now gives them a real buffer
          clear of it</li>
    </ul>
    <h3>v0.0.26-alpha</h3>
    <ul>
      <li><strong>Predicted Time</strong> is now a required field for a <strong>Handicap
          Race</strong> — and is rejected if it's faster than half, or slower than three times,
          the event's <strong>Target Time</strong>, catching a likely mistyped time — so the
          submit button can reliably relabel to <strong>Register and Print Start Slip</strong>
          (or <strong>Insert and Print Start Slip</strong>) as a visual reminder to the entry
          clerk that it's about to happen — registering or inserting always prints that runner's
          start slip immediately, whether by clicking the button or just pressing Enter</li>
      <li>Editing an existing entry now shows two buttons — a plain <strong>Update</strong> and
          <strong>Update and Re-print Start Slip</strong> — so saving an edit and reprinting the
          slip are separate, explicit actions</li>
      <li>The start slip no longer shows a "check this entry" late warning</li>
      <li>The Entries list now has a <strong>Predicted</strong> column, blank outside handicap races</li>
      <li><strong>Target Time</strong>'s label now reads HH:MM:SS, matching the male/female record
          fields — it already accepted both <code>M:S</code> and <code>H:M:S</code></li>
      <li><strong>Clear previous event</strong> now also resets any dirty, unsubmitted Entries/Helpers/
          Finishers forms</li>
      <li>The Home page now echoes <strong>Target Time</strong> and <strong>DSQ Threshold</strong> under
          Race Mode for a handicap event</li>
      <li>Silent (<strong>--kiosk-printing</strong>) printing setup now has its own
          <strong>Auto Printing</strong> page, under a new <strong>Help</strong> section in the
          sidebar — the Entries page help now just links to it</li>
      <li>The Results page no longer shows the <strong>Top N average</strong> note or the
          <strong>%Ldrs</strong>/<strong>Behind</strong> columns for a handicap race — they rank by
          raw elapsed time, which no longer reflects arrival order once starts are staggered</li>
    </ul>
    <h3>v0.0.25-alpha</h3>
    <ul>
      <li>Event Settings now has a single <strong>Race Mode</strong> card (Solo / Pairs / Handicap)
          instead of two separate checkboxes — the two are mutually exclusive, so this makes an
          event's mode unambiguous</li>
      <li>The <strong>Predicted Time</strong> box on printed entry forms now appears on every entry
          form regardless of race mode (previously only on a Handicap Race), so there's no need to
          stock separate forms per race — it's simply left blank/unused outside a handicap race.
          It now also shows a dim "hh:mm:ss" format hint</li>
      <li>Registering a <strong>Handicap Race</strong> entry now prints that runner's start slip
          immediately and automatically — no button to click, no preview window. The
          <strong>Print Start Slip</strong> button remains for a manual reprint, e.g. after editing
          an entry or a paper misfeed. The slip itself no longer shows the target-time/offset row,
          just the predicted time and the start clock-time</li>
    </ul>
    <h3>v0.0.24-alpha</h3>
    <ul>
      <li>New <strong>Handicap Race</strong> mode (Event Settings → Handicap Race) — each runner
          predicts their own finish time and starts are staggered so that, if every prediction were
          perfect, everyone would cross the line together; the winner is simply whoever actually
          crosses first. Enter a runner's prediction on the Entries page (also added to the printed
          entry forms, as a blank box the runner fills in themselves at registration) and print their
          own start-offset slip straight away — no need to wait for the rest of the field — sized
          for an 8cm thermal receipt printer</li>
      <li>Results &amp; Prize List now places a handicap race by literal order of crossing the line
          rather than elapsed time, shows each finisher's predicted time and deviation %, and flags
          (without removing) anyone who deviated beyond the event's DSQ threshold — disqualified
          runners keep their finishing position but are excluded from the prize list</li>
    </ul>
    <h3>v0.0.23-alpha</h3>
    <ul>
      <li>The <strong>Datasets</strong> table now matches every other table in the app — click any
          column header to sort (it defaults to Date, newest event first)</li>
      <li>Datasets can now be <strong>renamed</strong> in place, without losing their data, visibility,
          or (if it's the one currently connected) the connection itself</li>
      <li>A dataset can no longer exist as both private and public under the same name — creating,
          copying, or renaming into a name already taken by the other visibility is now rejected with
          a clear error instead of silently allowed</li>
    </ul>
    <h3>v0.0.22-alpha</h3>
    <ul>
      <li>SI results import now accepts <strong>BibNumber</strong> as an alternative to <strong>RaceNumber</strong>
          for the bib column, and tolerates the bib value being bracketed by arbitrary text (e.g. <em>"Bib #123"</em>
          or <em>"(123)"</em>) rather than requiring it to be purely numeric — matching SI's latest export format</li>
      <li>The Splits tab now includes DNFs at the bottom of the list, instead of dropping them
          entirely — showing whatever's actually known: any controls they reached before retiring,
          and, for a DNF who still crossed the finish line (e.g. a mispunch — missed a control),
          the finish leg too, worked out from SI's own FinishTime and StartTime columns since
          RaceTime is left blank for a DNF</li>
    </ul>
    <h3>v0.0.21-alpha</h3>
    <ul>
      <li><strong>Adopting a phone</strong> into the current race is now just ticking its row on the Devices tab —
          e.g. a phone that came online as <em>unknown-26-09-25</em>. The adoption is recorded on the server
          (as well as delivered over Bluetooth), so a phone that only has WiFi picks it up too, and a Mule relays it
          to phones it can see. The row shows <strong>→ race</strong> until the phone renames itself; its old file is
          then tidied up automatically and the tick moves across with it. An adopted phone counts as part of its new
          race for Update Progress straight away, so ticking it alongside that race's phones no longer fails the
          "different races" check</li>
      <li>Race folders are named <em>&lt;event&gt;-&lt;course&gt;-yy-mm-dd</em> from the Event Settings date — the
          same convention the phones use for their own default name</li>
      <li>Progress now reliably reaches phones again, over Bluetooth and the server — the race label the web app
          looked for had drifted out of step with the phones' own</li>
      <li>A race deleted on a phone is now removed everywhere — here, on the server, and on every Mule — and a Mule
          still holding an older copy can no longer bring it back</li>
      <li><strong>Last Seen</strong> now comes from the phone's own newest line (kept current by its Ping
          heartbeat), so a phone that no longer exists no longer looks alive just because a Mule is still relaying
          it. <strong>Last Update</strong> ignores Pings. A new <strong>Bluetooth</strong> column shows when this
          browser last pulled each device, direct or via which Mule — the "is the Bluetooth link working" check</li>
      <li>Auto-update progress no longer re-saves the dataset (bumping its version) when nothing has actually
          changed — every phone's Ping used to trigger it</li>
      <li>Matches RaceMaster Mobile's Reset redesign (no more Stop; Reset walks back one segment at a time), and
          Mobile Files keeps its progress data through a page reload while offline</li>
    </ul>
    <h3>v0.0.20-alpha</h3>
    <ul>
      <li>Relocating mid-race is now a real, undoable event on the same device file, not a new one —
          matches the RaceMaster Mobile app's own new mid-race Relocate screen. The Devices tab shows
          one row per device again, with a <strong>Where</strong> column listing every location it's
          recorded at; <strong>View</strong> asks which one when there's more than one, and
          <strong>Raw</strong> always shows the whole file as a debugging aid</li>
      <li><strong>Update Progress</strong> no longer requires a Finish file — a checkpoint-only
          selection (a phone adopted before any phone has reached Finish yet) now computes everything
          it can from checkpoint data alone, rather than refusing outright</li>
      <li>The Progress tab's checkpoint columns now show each crossing's own raw device
          <strong>time-of-day</strong>, straight off the phone, instead of a computed elapsed time — the
          Results &amp; Prize List page's Splits tab is where an adjusted elapsed time is computed, now
          falling back to Event Settings' own scheduled start time for the bib's course when there's no
          Finish file yet to anchor against directly</li>
      <li>A bib recorded by a phone with no matching Entry now shows <strong>--entry missing--</strong>
          on the Progress tab instead of a blank name, and is included on Safety Check's own
          <strong>Outstanding</strong> tab, flagged, alongside the Finished/DNF/Early Starters tabs that
          already did this — someone recording splits under an unregistered or mistyped bib is still a
          person on the course</li>
    </ul>
    <h3>v0.0.19-alpha</h3>
    <ul>
      <li>Results &amp; Prize List and Safety Check now spot and warn about a <strong>bib number
          conflict</strong> — the same bib recorded differently by more than one source (SI Results,
          the stopwatch/manual Finishers list, and Mobile Files' Update Progress), whether that's two
          sources disagreeing on a finish time, one saying Finish while another says retired/DNF, or
          two sources both recording an early/late Start. One source is used and the rest ignored, in
          priority order — SI, then Finishers, then Mobile Files — and a yellow banner on both pages
          lists every clash actually found, so it's never resolved silently with nobody the wiser. The
          same conflicted bib is also flagged on Mobile Files' own Progress tab</li>
      <li>A mobile bib with no matching Entry is no longer rejected outright — the whole Update
          Progress run used to be blocked by a single bad bib, discarding every other valid record
          along with it. It's now added to the Progress tab and Safety Check, flagged, and left out of
          Results &amp; Prize List until the bib is corrected or added</li>
      <li>Fixed <strong>progress.json</strong> never actually reaching a phone that had already chosen
          a course — it was being pushed to a course-less race folder no phone ever uses once Start is
          pressed. Now pushed once per course, each to that course's own race folder</li>
      <li>The Devices tab's own background poll no longer silently does nothing unless Auto-update
          progress happens to be ticked — it now always keeps the Devices/Progress/All Files tables
          current while online, independent of that setting</li>
      <li>The header status dot now distinguishes a genuinely expired login from being offline, and the
          Datasets page offers a quick re-login that keeps the connected dataset, instead of requiring a
          full log out</li>
      <li>Added a <strong>Started At</strong> column to the Devices tab — the time of day a device most
          recently went active, so you can confirm every station is actually set up and running</li>
      <li><strong>Clear Progress</strong> now pushes the cleared state to the server immediately rather
          than waiting for the usual debounce; changing "Skip races older than" now auto-refreshes the
          page</li>
    </ul>
    <h3>v0.0.18-alpha</h3>
    <ul>
      <li>A phone can now fetch a race's <strong>Progress</strong> data straight from the server over
          WiFi — <code>GET /api/mobile/&lt;race label&gt;/progress</code>, authenticated the same way as its
          existing sync endpoints — instead of only ever seeing it via the web app's own Bluetooth
          connection. A phone that already has the latest copy can say so and get back a tiny
          "nothing's changed" reply instead of the full list, so checking regularly costs it almost
          nothing once it's caught up</li>
      <li>When the Mobile Files page is connected to a phone (Mule Mode), the web app now also delivers
          its own cached Progress data to that phone over the same Bluetooth connection — no extra
          round trip — whenever the connected phone's own race matches what's loaded here and it
          doesn't already have the current copy; a phone tracking a different race is never sent
          anything</li>
    </ul>
    <h3>v0.0.17-alpha</h3>
    <ul>
      <li><strong>Automate results update from mobiles</strong> — the Progress tab's data can now keep itself up to
          date on its own, from any source, without needing to be sat on Mobile Files:</li>
      <li>Tick the new <strong>Auto-update progress</strong> checkbox to have Update Progress re-run itself the
          moment a ticked file's data actually changes — a Bluetooth pull, Refresh, Push, Discard, or the new
          background server poll below — instead of only when the Results page happens to be opened next. It starts
          locked until you've run Update Progress here manually at least once successfully for the connected
          dataset, and re-locks itself on any failed attempt or on Clear Progress, so an unattended run can't keep
          silently failing with nobody watching</li>
      <li>New <strong>Poll server every (seconds)</strong> option (default 30, remembered like "Skip races older
          than") — while Auto-update progress is ticked, the app now also asks the server on this interval whether
          anything's changed (a WiFi sync, another admin's upload), not just what happened in this browser. The
          check itself is cheap — a timestamp comparison per device file, not a data transfer — so most ticks cost
          almost nothing</li>
      <li>"Skip races older than (days)" now also hides a race that old from the Mobile Files page entirely once
          it's the server's own copy, not just skipping its Bluetooth pull — still never hiding a race that's still
          genuinely active, regardless of how old its label is</li>
      <li>Whenever progress actually changes, Home, Safety Check, and Results &amp; Prize List all refresh
          themselves live to match — even if none of them is the page currently on screen</li>
      <li>The Progress tab now honours a retire recorded at a checkpoint, not just at Finish: it shows
          <strong>Retire</strong> in that checkpoint's column and <strong>DNF</strong> in the Finish column, the
          same as a Finish-line DNF — and flows through to Safety Check and Results the same way</li>
      <li>Fixed frozen (sticky) columns on tables like Entries, Helpers and Mobile Files sometimes ending up
          overlapping the column right after them if the browser window was resized narrower after the page had
          already rendered</li>
      <li>Tables across the app now size their columns to fit their actual content, instead of stretching every
          column to fill the full window width whenever there's more room than the data needs</li>
      <li>Mobile Files' <strong>Poll server every</strong>, <strong>Skip races older than</strong> and
          <strong>Bluetooth logging</strong> options now sit on their own row, each in a clearly bordered box,
          above the action buttons</li>
      <li>Ticking <strong>Auto-update progress</strong> now immediately checks for anything missed while it was
          off, instead of waiting for the next change to notice</li>
      <li><strong>Safety Check</strong> now shows real time-of-day instead of elapsed race time: <strong>Last
          CP</strong> (Outstanding tabs), <strong>Start Time</strong> (Early Starters), and the new
          <strong>Retirees / DNFs</strong> tab's <strong>Where</strong>/<strong>When</strong> columns — preferring
          the phone's own clock reading whenever a sighting came from a mobile pull, falling back to converting
          elapsed time against the race start otherwise. A <strong>Race start</strong> / <strong>Time now</strong>
          line above the tabs, ticking live, makes it easy to judge how long ago that actually was</li>
      <li>Bib Allocations now also includes each entrant's <strong>category</strong>; also fixed "Skip races older
          than" sometimes mishandling a web-app-generated bib-allocations race's own age</li>
      <li>Mobile Files' Devices and Bib Allocations tabs no longer repeat the race's date in the Race column —
          it's already shown right next to it in Race Date. Bib Allocations' <strong>Generated</strong> column
          and its View modal now show a readable date/time instead of a raw timestamp</li>
      <li>New <strong>All Files</strong> tab on Mobile Files — every device file and every race's bib-allocations
          file you own (or everyone's, if admin), regardless of "Skip races older than", each still viewable and
          now deletable from here — old ones are highlighted rather than hidden. <strong>Delete</strong> has moved
          here from the Devices tab, which no longer offers it. Rows sort newest first by their own last activity;
          a stale row also offers <strong>Delete from here</strong>, clearing it and every other stale row below it
          in one confirmed sweep</li>
      <li>The <strong>Bib Allocations</strong> tab is gone — the <strong>Progress</strong> tab now shows a row for
          every entry as soon as it's added (bib, name, course, category), kept live from Entries with no button to
          press, and Start/FinishTime/checkpoint columns still fill in from Update Progress exactly as before. The
          published file behind it is now <code>progress.json</code> (replacing <code>bib-allocations.json</code>),
          alongside that race's device files and shown on the <strong>All Files</strong> tab in its place</li>
    </ul>
    <h3>v0.0.16-alpha</h3>
    <ul>
      <li><strong>Mobile-friendly pass</strong> — this release is a sweep of the web app (not the published results
          pages) for use on a phone in the field, ahead of junior race results being checked that way:</li>
      <li>Fixed several layout bugs that only showed up on a narrow screen: the Home summary's Statistics/Event
          Details/Getting Started cards now stack instead of crushing Getting Started into an unreadable strip; a
          long paragraph on Event Settings no longer pushes the whole page into a horizontal scroll; tab bars
          (Results, Safety Check, SI Results, Categories) that didn't fit now scroll horizontally instead of
          overflowing the page</li>
      <li>Fixed a serious one: on a phone-height screen, the Entries/Helpers/Finishers table could shrink to zero
          height and disappear completely, with no way to scroll to it — the registration form alone was often
          taller than the space available for form + table together</li>
      <li>The header/title bar now scrolls horizontally on a phone instead of clipping — previously, on a narrow
          screen, the "Update available" button and online-status dot could scroll out of reach with no way back;
          the title text also now turns yellow whenever an update is ready, so that's visible without scrolling</li>
      <li>The Bib/Line/Num/Name/Dataset/Race/Location columns on Entries, Finishers, Helpers, People, Dibbers,
          Datasets, and Mobile Files (Devices and Bib Allocations tabs) now stay frozen in place while you scroll
          sideways to reach Actions or later columns, sized dynamically to fit their content rather than a fixed
          width — a short value takes up less room, a long one wraps rather than pushing other frozen columns off
          disproportionately</li>
      <li>Mobile Files Devices tab: Race and Location are now the first two columns (previously Owner/Race
          Date/Device came first), and Location is relabelled "Where" — together these leave more of a narrow
          screen free for the columns after them</li>
    </ul>
    <h3>v0.0.15-alpha</h3>
    <ul>
      <li>Datasets page: admins can now redirect a <strong>Copy</strong> into any existing user's account via an
          "as user" dropdown, instead of it always landing in their own — and can copy a private dataset they don't
          own, which the Copy button was already shown for but previously failed with "Cannot copy a private dataset
          you do not own". A rejected Copy (e.g. the name's already taken) now keeps the form open with what you
          typed still in it and the error shown above it, instead of collapsing to a bare error you had to dismiss
          and start the whole form over from</li>
      <li>Admins can add a new user account directly from the Users panel (username + password), without that
          person needing to sign themself up</li>
      <li>Creating an account, and the new Add User form, now ask for the password twice — pasting into the
          Confirm password field is deliberately blocked, so a copy-paste slip can't sail through both fields
          unnoticed. Every password field on the Datasets page now has a show/hide eye icon</li>
    </ul>
    <h3>v0.0.14-alpha</h3>
    <ul>
      <li>Mobile Files Devices list: added <strong>Last Seen</strong> and <strong>Last Update</strong> columns — Last
          Seen is when the server (or, for a pending Bluetooth-pulled file, this browser) last actually heard from a
          device, updated on every successful poll even one that finds nothing new; Last Update is that device's
          newest recorded entry, so the two can diverge (e.g. a phone still connected but with nothing new to send)</li>
      <li>Two status lines next to Connect/Disconnect now show live Bluetooth poll feedback: the auto-polling interval
          line shows "— polling…" while a pull is actually in flight, and a separate "Last poll HH:MM:SS" line below
          it shows how many new records came back and (for a Mule relaying other phones' data) how many devices it's
          relaying — kept on its own line, and otherwise untouched while a poll is running, so it stays visible for
          the whole gap until the next one actually completes instead of being blanked the instant a new one starts</li>
      <li>Fixed several causes of "Reconnect to &lt;phone&gt;" intermittently failing, found via real Bluetooth-logging
          field captures: a reconnect attempted too soon after a disconnect now waits for the previous link to actually
          finish closing before retrying (this needed real recovery time, not just a fixed short delay); the
          confirmation dialog now explains when a phone's Bluetooth address has visibly changed since last time
          (Android does this periodically) rather than silently replacing the stale "Reconnect to…" entry with no
          explanation</li>
      <li>Every Bluetooth log line (with Bluetooth logging ticked) now names the specific device it's about, including
          which origin device a relayed race belongs to and which Mule is relaying it — makes a field-captured log
          spanning several devices/reconnects far easier to read back and diagnose</li>
      <li><strong>Skip races older than (days)</strong> — new Mobile Files setting (default 2, shadowing the
          equivalent RaceMaster Mobile app setting) that stops asking a connected phone over Bluetooth for a race it's
          relaying on another device's behalf once it's this old, judged by the date in the race's own label; never
          skips a device's own currently-recorded race, and never skips a relayed race that's still genuinely gaining
          new data, so a multi-day event keeps syncing throughout regardless of how old its label gets</li>
    </ul>
    <h3>v0.0.13-alpha</h3>
    <ul>
      <li><strong>Bluetooth connection-lost warning</strong> — an unexpected drop (or a connection that's stopped
          responding, even if it still looks connected) now shows a persistent warning banner in the header, visible
          from any page, that only clears when you click "I know" or start a fresh Connect to Phone (bluetooth)...; a status message
          alone used to fade after a few seconds, easy to miss if you weren't looking right at that moment. The
          "Connect to Phone (bluetooth)..." button itself also now shows ⚠ when the connection has stopped responding, and a phone
          that dropped unexpectedly is no longer offered as a "Reconnect to…" shortcut next time — only a fresh pick
          is, since that's what's actually proven to work after a drop</li>
      <li>Helpers page: typing a role no longer auto-adds it the instant what you've typed uniquely matches one — it
          only commits on a comma or moving off the field, so quickly typing e.g. "MARSHAL" no longer also adds
          "HELPER" the moment "H" alone becomes unique</li>
      <li>Results &amp; Prize List Progress tab: added <strong>Entries</strong> (always shown, even before any
          finishers are recorded) and <strong>DNF</strong> columns, so Entries always equals Finished + Outstanding + DNF</li>
      <li>Pre-Entries table: click the Ref or Name column headers to sort (Ref numerically, Name by last name then
          first), for quickly looking someone up during an incident</li>
      <li>Fixed Bib Allocations being saved under whichever user pushed them rather than the dataset's actual owner —
          only mattered when someone other than the owner (e.g. an admin) was working on a dataset</li>
    </ul>
    <h3>v0.0.12-alpha</h3>
    <ul>
      <li><strong>Publish notes</strong> — clicking <strong>Publish Results</strong> now first prompts for an optional note,
          pre-filled with whatever was set last time; it appears as a paragraph before the results on the published page,
          and cancelling the dialog cancels the publish. The note is saved with the event and carries over to future
          publishes, but is only ever shown or edited from this dialog — it doesn't appear on the Event Settings page</li>
    </ul>
    <h3>v0.0.11-alpha</h3>
    <ul>
      <li><strong>Progress</strong> tab on Results &amp; Prize List — one row per age category, in age order, showing how many entrants have finished (retirees excluded) versus are still outstanding, to help judge when it's safe to do the prize presentation; now the first tab shown</li>
      <li>Reordered the Results tabs to Progress, Prizes, Seniors, Juniors, Pairs, Splits, Helpers</li>
      <li><strong>Export CSV</strong> now also works on the Pairs and Splits tabs (previously Seniors/Juniors only)</li>
      <li>The Seniors tab's "Top 10 average" note now explains that average is what <strong>%Ldrs</strong> is relative to (=100%); the "R = course record" hint only shows when a record has actually been broken, and sits on its own line</li>
      <li>Extended the Results and About pages' help text to cover all of the above; fixed the Results page's help text not word-wrapping (a stray CSS rule was forcing it onto one line, unlike every other page)</li>
      <li>Datasets page: Connect and Copy confirmations now appear inline next to the row you clicked instead of below the whole list, so a long dataset list never needs scrolling to see or act on them; "New dataset" and "Save As" moved to their own card, always visible rather than a button revealing a form with another button inside it; new dataset/save-as names are restricted to the same letters/numbers/hyphens as account names, and both forms clear themselves after a successful save</li>
      <li>Fixed "Connect" on the Datasets page silently pretending to succeed when the server was actually unreachable, and made every offline error on that page show consistently (title bar + bottom status bar, matching every other page) rather than only in a local corner of the page</li>
      <li>SI Results: "Clear All" now also clears the Issues tab, which previously kept showing stale entries from the last import</li>
      <li><strong>Bib Allocations</strong> tab on Mobile Files — automatically generates and publishes a per-race bib number / name / course list from the current Entries and Event (no button to press, kept up to date within a couple of seconds of any edit), so a phone in Bibs or Checkpoint mode can know which bib is on which course before registration has even closed; a "Send to Phone" action is present but not yet implemented, pending a matching change in the RaceMaster Mobile app</li>
    </ul>
    <h3>v0.0.9-alpha</h3>
    <ul>
      <li>Add <strong>Mobile Files</strong> page — lists timing data uploaded from the RaceMaster Mobile app, one row per phone, with the same Bibs/Time current-segment view the phone itself shows, plus a raw listing and delete</li>
      <li><strong>Connect to Phone (bluetooth)...</strong> — pull a phone's history directly over Bluetooth with no network needed, for use out on the course; confirms the phone's name before connecting and rejects anything not running RaceMaster Mobile; pushes to the server if reachable, otherwise queues locally until it is</li>
      <li><strong>Add to Finishers</strong> — transfer selected mobile files straight into the Finishers list as if entered manually, pairing bibs and time splits by split number; checks location, valid bib numbers, matching race, and no conflicting phones selected; safe to re-run without duplicating, and fills in a time later if the bibs arrived first</li>
      <li>Warn before leaving the Datasets page with a sign-in that hasn't been confirmed by picking or creating a dataset yet</li>
      <li>Add a "Hide Server" testing toggle to simulate the server being unreachable, for verifying offline/field behaviour</li>
    </ul>
    <h3>v0.0.8-alpha</h3>
    <ul>
      <li>Detect 2 browser tabs open on the same dataset and let user know</li>
      <li>Prevent data loss when conflicting sessions attempt to sync the same race to the server</li>
      <li>Add dibber merge facility (so can grab a dibber set from some previous race/backup)</li>
    </ul>
    <h3>v0.0.7-alpha</h3>
    <ul>
      <li>Resolve slow bib printing</li>
      <li>Allow new names that partially match an existing name when registering entrants and helpers</li>
    </ul>
    <h3>v0.0.6-alpha</h3>
    <ul>
      <li>Add link to all results on published results pages</li>
      <li>Provide for inserting a missed time when linking finish times to bibs</li>
    </ul>
    <h3>v0.0.5-alpha</h3>
    <ul>
      <li>Add server API to accept data from the Racemaster Mobile Android app</li>
    </ul>
    <h3>v0.0.4-alpha</h3>
    <ul>
      <li>Add a custom categories facility, with import/export capabilities</li>
      <li>Add multi-role assignment to helpers</li>
      <li>Add sort capability and management facilities on the people page</li>
    </ul>
    <h3>v0.0.3-alpha</h3>
    <ul>
      <li>Add consolidated results publishing with search and sort capabilities</li>
    </ul>
    <h3>v0.0.2-alpha</h3>
    <ul>
      <li>Add pairs capability</li>
      <li>UI improvements</li>
    </ul>
    <h3>v0.0.1-alpha</h3>
    <ul>
      <li><strong>About / What's New</strong> — this page and the ? button in the header</li>
      <li><strong>Optimistic locking</strong> — version counter detects simultaneous edits; header shows version and dirty indicator</li>
      <li><strong>Safety: No-shows tab</strong> — lists pre-entries that never checked in; highlights where a same-name on-day entry exists without a pre-entry link</li>
      <li><strong>Logic / view separation</strong> — pure data functions moved to <code>js/*.js</code> files, enabling unit testing without DOM</li>
      <li><strong>Server log rotation</strong> — persistent <code>server.log</code> with automatic rotation up to <code>server.log.9</code></li>
      <li><strong>Results publishing</strong> — publish results to a public web page directly from the app</li>
      <li><strong>Schema factories</strong> — <code>createEvent()</code>, <code>createPerson()</code> etc. as single source of truth for data shapes</li>
      <li><strong>CSV alias fallback</strong> — import columns map by alias; unknown columns fall back to the field name</li>
      <li><strong>Race bibs</strong> — SVG A5 bibs printed 2-up on A4, guillotine-sorted for easy stacking</li>
    </ul>
  `,
};

export const TABLES = {
  entries: [
    { id: 'bib',       label: 'Bib',       title: 'Race number', sticky: true },
    { id: 'name',      label: 'Name',      title: "Competitor's name", sticky: true, wrap: true },
    { id: 'club',      label: 'Club',      title: 'Running club' },
    { id: 'dob',       label: 'DoB',       title: 'Date of birth' },
    { id: 'cat',       label: 'Cat',       title: 'Age category' },
    { id: 'course',    label: 'Course',    title: 'Senior or junior course' },
    { id: 'dibber',    label: 'Fob',       title: 'SportIdent card short number, or beacon number, whichever this course uses' },
    { id: 'pre_no',    label: 'Pre-No',    title: 'Pre-entry reference number' },
    { id: 'predicted', label: 'Predicted', title: 'Predicted finish time (handicap races only; blank otherwise)' },
    { id: 'start',     label: 'Start',     title: 'Scheduled handicap start time (handicap races only; blank otherwise)' },
    { id: 'actions',   label: 'Actions',   title: 'Edit or delete this entry' },
  ],
  helpers: [
    { id: 'number',  label: '#',       title: 'Helper number', sticky: true },
    { id: 'name',    label: 'Name',    title: "Helper's name", sticky: true, wrap: true },
    { id: 'club',    label: 'Club',    title: 'Running club' },
    { id: 'role',    label: 'Role',    title: "Helper's role" },
    { id: 'actions', label: 'Actions', title: 'Edit or delete' },
  ],
  'pre-entries': [
    { id: 'ref',           label: 'Ref',           title: 'Pre-entry reference number' },
    { id: 'name',          label: 'Name',          title: "Competitor's name" },
    { id: 'gender',        label: 'G',             title: 'Gender' },
    { id: 'dob',           label: 'DoB',           title: 'Date of birth' },
    { id: 'club',          label: 'Club',          title: 'Running club' },
    { id: 'cat',           label: 'Cat',           title: 'Age category' },
    { id: 'fra',           label: 'FRA#',          title: 'FRA registration number' },
    { id: 'si_id',         label: 'SI ID',         title: 'SportIdent member number' },
    { id: 'eligibility',   label: 'Eligibility',   title: 'Race eligibility notes' },
    { id: 'email',         label: 'Email',         title: 'Email address' },
    { id: 'addr1',         label: 'Address 1',     title: 'Address line 1' },
    { id: 'addr2',         label: 'Address 2',     title: 'Address line 2' },
    { id: 'town',          label: 'Town',          title: 'Town' },
    { id: 'county',        label: 'County',        title: 'County' },
    { id: 'postcode',      label: 'Postcode',      title: 'Postcode' },
    { id: 'country',       label: 'Country',       title: 'Country' },
    { id: 'telephone',     label: 'Telephone',     title: 'Telephone number' },
    { id: 'mobile',        label: 'Mobile',        title: 'Mobile number' },
    { id: 'emerg_contact', label: 'Emerg. Contact', title: 'Emergency contact name' },
    { id: 'emerg_tel',     label: 'Emerg. Tel',    title: 'Emergency contact telephone' },
    { id: 'medical',       label: 'Medical',       title: 'Medical information' },
    { id: 'car_reg',       label: 'Car Reg',       title: 'Car registration' },
  ],
  finishers: [
    { id: 'line',    label: 'Line',    title: 'Stopwatch split number', sticky: true },
    { id: 'event',   label: 'Event',   title: 'Type of event (Finish, Start, Retire)' },
    { id: 'clock',   label: 'Clock',   title: 'Recorded time' },
    { id: 'bib',     label: 'Bib',     title: 'Race number' },
    { id: 'name',    label: 'Name',    title: "Competitor's name" },
    { id: 'cat',     label: 'Cat',     title: 'Age category' },
    { id: 'course',  label: 'Course',  title: 'Senior or junior course' },
    { id: 'actions', label: 'Actions', title: 'Edit or delete' },
  ],
  'safety-outstanding': [
    { id: 'bib',     label: 'Bib',     title: 'Race number' },
    { id: 'name',    label: 'Name',    title: "Competitor's name" },
    { id: 'course',  label: 'Course',  title: 'Senior or junior course' },
    { id: 'cat',     label: 'Cat',     title: 'Age category' },
    { id: 'lastCP',  label: 'Last CP', title: 'Most recent checkpoint sighting from Mobile Files, if any, as a time-of-day — approximate, not authoritative' },
    { id: 'actions', label: 'Actions', title: 'Mark as DNF or take action' },
  ],
  'safety-dnf': [
    { id: 'bib',     label: 'Bib',     title: 'Race number' },
    { id: 'name',    label: 'Name',    title: "Competitor's name" },
    { id: 'course',  label: 'Course',  title: 'Senior or junior course' },
    { id: 'cat',     label: 'Cat',     title: 'Age category' },
    { id: 'where',   label: 'Where',   title: 'Where the retirement was recorded — Finish, or a checkpoint (CPn) — blank if unknown (e.g. from SI results)' },
    { id: 'when',    label: 'When',    title: 'Time-of-day the retirement was recorded, blank if no time was captured for it' },
    { id: 'actions', label: 'Actions', title: 'Edit or delete' },
  ],
  'safety-finished': [
    { id: 'bib',    label: 'Bib',    title: 'Race number' },
    { id: 'name',   label: 'Name',   title: "Competitor's name" },
    { id: 'course', label: 'Course', title: 'Senior or junior course' },
    { id: 'cat',    label: 'Cat',    title: 'Age category' },
    { id: 'line',   label: 'Line',   title: 'Finishing split line number in the finishers list' },
    { id: 'time',   label: 'Time',   title: 'Finish time' },
  ],
  'safety-early': [
    { id: 'bib',        label: 'Bib',        title: 'Race number' },
    { id: 'name',       label: 'Name',       title: "Competitor's name" },
    { id: 'course',     label: 'Course',     title: 'Senior or junior course' },
    { id: 'cat',        label: 'Cat',        title: 'Age category' },
    { id: 'start_time', label: 'Start Time', title: 'Individual start time recorded for this competitor' },
  ],
  'safety-noshows': [
    { id: 'name',       label: 'Name',        title: 'Pre-entry name' },
    { id: 'dob',        label: 'DOB',         title: 'Date of birth from pre-entry' },
    { id: 'club',       label: 'Club',        title: "Competitor's club" },
    { id: 'cat',        label: 'Cat',         title: 'Age category from pre-entry' },
    { id: 'pre_no',     label: 'Pre-entry #', title: 'SI Entries participant number' },
    { id: 'on_day_bib', label: 'On-day bib',  title: 'Bib assigned if they entered on the day without linking to their pre-entry' },
  ],
  'results-progress': [
    { id: 'category',    label: 'Category',    title: 'Age category' },
    { id: 'entries',     label: 'Entries',     title: 'Total entrants in this category (bib assigned)', align: 'right' },
    { id: 'finished',    label: 'Finished',    title: 'Entrants in this category who have finished (retirees excluded)', align: 'right' },
    { id: 'outstanding', label: 'Outstanding', title: 'Entrants in this category not yet finished or retired', align: 'right' },
    { id: 'dnf',         label: 'DNF',         title: 'Entrants in this category who have retired or are otherwise accounted for without finishing', align: 'right' },
  ],
  'results-senior': [
    { id: 'pos',      label: 'Pos',     title: 'Overall finishing position' },
    { id: 'bib',      label: 'Bib',     title: 'Race number' },
    { id: 'in_cat',   label: 'In Cat',  title: 'Position within age category' },
    { id: 'name',     label: 'Name',    title: "Competitor's name" },
    { id: 'club',     label: 'Club',    title: 'Running club' },
    { id: 'cat',      label: 'Cat',     title: 'Age category' },
    { id: 'time',     label: 'Time',    title: 'Finish time (R = course record)' },
  ],
  // Not shown for a Handicap race — %Ldrs/Behind rank by raw elapsed time, which is meaningless
  // once starts are staggered (see results-senior-handicap below, shown instead).
  'results-senior-standard': [
    { id: 'pct_ldrs', label: '%Ldrs',   title: 'Finish time relative to the top 10 finishers’ average (that average = 100%)', align: 'right' },
    { id: 'behind',   label: 'Behind',  title: 'Time behind the leader' },
  ],
  'results-senior-handicap': [
    { id: 'predicted', label: 'Predicted', title: "Runner's own predicted finish time" },
    { id: 'deviation', label: 'Dev %',     title: 'Deviation between actual and predicted time, as a percentage of predicted', align: 'right' },
    { id: 'dsq',       label: 'DSQ',       title: "Disqualified — deviation exceeded the event's DSQ threshold" },
  ],
  'results-junior': [
    { id: 'bib',    label: 'Bib',    title: 'Race number' },
    { id: 'in_cat', label: 'In Cat', title: 'Position within age category' },
    { id: 'name',   label: 'Name',   title: "Competitor's name" },
    { id: 'club',   label: 'Club',   title: 'Running club' },
    { id: 'cat',    label: 'Cat',    title: 'Age category' },
    { id: 'time',   label: 'Time',   title: 'Finish time' },
  ],
  prizes: [
    { id: 'pos',    label: 'Pos',    title: 'Overall finishing position' },
    { id: 'cat',    label: 'Cat',    title: 'Age category' },
    { id: 'in_cat', label: 'In Cat', title: 'Position within age category' },
    { id: 'time',   label: 'Time',   title: 'Finish time (R = course record, J = junior)' },
    { id: 'name',   label: 'Name',   title: 'Competitor\'s name (* = winner in multiple categories)' },
  ],
  'prizes-handicap': [
    { id: 'pos',       label: 'Pos',    title: 'Overall finishing position' },
    { id: 'cat',       label: 'Cat',    title: 'Age category' },
    { id: 'in_cat',    label: 'In Cat', title: 'Position within age category' },
    { id: 'deviation', label: 'Dev %',  title: 'Deviation between actual and predicted time, as a percentage of predicted', align: 'right' },
    { id: 'name',      label: 'Name',   title: 'Competitor\'s name (* = winner in multiple categories)' },
  ],
  'results-helpers': [
    { id: 'role',       label: 'Role',       title: "Helper's role" },
    { id: 'name',       label: 'Name',       title: "Helper's name" },
    { id: 'club',       label: 'Club',       title: 'Running club' },
    { id: 'cat',        label: 'Cat',        title: 'Age category' },
    { id: 'last_raced', label: 'Last Raced', title: 'Date this person last competed in a race' },
  ],
  'results-pairs': [
    { id: 'pos',     label: 'Pos',      title: 'Overall finish position' },
    { id: 'bib',     label: 'Bib',      title: 'Race bib number' },
    { id: 'in_cat',  label: 'In Cat',   title: 'Position within pair category (Male/Female/Mixed, Junior/Senior)' },
    { id: 'person1', label: 'Person 1', title: 'First competitor' },
    { id: 'person2', label: 'Person 2', title: 'Second competitor' },
    { id: 'club',    label: 'Club',     title: 'Club(s)' },
    { id: 'cat',     label: 'Cat',      title: 'Pair category and gender' },
    { id: 'time',    label: 'Time',     title: 'Finish time' },
  ],
  // 'split' is a proforma — the number of splits varies by event, so it isn't a real
  // column. buildSplitsColumns() (forms/results-html.js) clones it once per split,
  // appending "_N" to id/label/title, and splices the clones in at this position.
  'results-splits': [
    { id: 'pos',         label: 'Pos',    title: 'Overall finishing position' },
    { id: 'bib',         label: 'Bib',    title: 'Race number' },
    { id: 'name',        label: 'Name',   title: "Competitor's name" },
    { id: 'club',        label: 'Club',   title: "Competitor's running club", class: 'col-club' },
    { id: 'cat',         label: 'Cat',    title: 'Age category' },
    { id: 'split',       label: 'CP',     title: 'Cumulative (upper) / leg (lower) time to control' },
    { id: 'finish_time', label: 'Finish', title: 'Total race time (upper) / last leg (lower) time to finish' },
  ],
  people: [
    { id: 'select',       label: '',             title: 'Select for bulk delete', sticky: true },
    { id: 'name',         label: 'Name',         title: "Person's name", sticky: true, wrap: true },
    { id: 'gender',       label: 'Gender',       title: 'Gender' },
    { id: 'dob',          label: 'DoB',          title: 'Date of birth' },
    { id: 'club',         label: 'Club',         title: 'Running club' },
    { id: 'fra',          label: 'FRA',          title: 'FRA registration number' },
    { id: 'last_seen',    label: 'Last Raced',   title: 'Date last registered in a race' },
    { id: 'seen',         label: 'Raced',        title: 'Number of times raced' },
    { id: 'last_helped',  label: 'Last Helped',  title: 'Date last recorded as a helper' },
    { id: 'helped',           label: 'Helped',    title: 'Number of times helped at events' },
    { id: 'last_seen_any',    label: 'Last Seen', title: 'Later of last raced and last helped — most recent contact with the club' },
    { id: 'banned_until', label: 'Banned Until', title: 'Banned from competition until this date' },
    { id: 'actions',      label: 'Actions',      title: 'Edit or delete' },
  ],
  clubs: [
    { id: 'select',    label: 'S',         title: 'Select for merge' },
    { id: 'name',      label: 'Name',      title: 'Club name' },
    { id: 'people',    label: 'People',    title: 'Number of people from this club' },
    { id: 'last_seen', label: 'Last Seen', title: 'Most recent race date for any club member' },
  ],
  roles: [
    { id: 'role',        label: 'Role',        title: 'Role name (e.g. Timekeeper, Marshal)' },
    { id: 'description', label: 'Description', title: 'Description of what this role involves' },
    { id: 'actions',     label: 'Actions',     title: 'Edit or delete' },
  ],
  categories: [
    { id: 'minAge',    label: 'MinAge',     title: 'Minimum age for this category' },
    { id: 'maleCat',   label: 'Male Cat',   title: 'Male category code (e.g. MSEN, M40)' },
    { id: 'femaleCat', label: 'Female Cat', title: 'Female category code (e.g. WSEN, W40)' },
    { id: 'ref',       label: 'Ref',        title: 'Age reference: EOY = end of race year, NOW = actual age on race date' },
    { id: 'maxDist',   label: 'MaxDist',    title: 'Maximum race distance (km) allowed for this category' },
    { id: 'actions',   label: 'Actions',    title: 'Edit or delete' },
  ],
  dibbers: [
    { id: 'short_code', label: 'Num', title: 'Short (3-digit) SI card number', sticky: true },
    { id: 'long_code',  label: 'Long Code',  title: 'Full SI card number' },
    { id: 'owner',      label: 'Owner',      title: 'Who owns this card' },
    { id: 'lost',       label: 'Lost',       title: 'Date this dibber was lost — lost dibbers are excluded from allocation' },
    { id: 'notes',      label: 'Notes',      title: 'Additional notes' },
    { id: 'actions',    label: 'Actions',    title: 'Edit or delete' },
  ],
  beacons: [
    { id: 'number',       label: 'Num',          title: 'Beacon number', sticky: true },
    { id: 'owner',        label: 'Owner',        title: 'Who owns this beacon' },
    { id: 'status',       label: 'Status',       title: '\'Issued\' once allocated to an entry, \'On-course\' once a Count-mode device has confirmed it since, \'Returned\' once closed (or manually returned here) — kept up to date by Update Progress, and can be corrected by hand via Edit. Carries across races until something changes it.' },
    { id: 'asAt',         label: 'As At',        title: 'Date of this beacon\'s current status — blank for \'Issued\', since allocation itself has no device event of its own' },
    { id: 'dateAcquired', label: 'Acquired',     title: 'Date this beacon was acquired' },
    { id: 'usageCount',   label: 'Uses',         title: 'Number of race registrations this beacon has been allocated to' },
    { id: 'totalHours',   label: 'Tot Hrs',      title: 'Accumulated hours in use across every race (2h before start to power-off)' },
    { id: 'batteryLevel', label: 'Battery%',     title: 'Battery level (%) as of its last housekeeping report — highlighted below the low battery threshold set on the Mobile Files page\'s Beacons tab' },
    { id: 'lastUsed',     label: 'Last Used',    title: 'Date this beacon was last used — set as soon as it\'s allocated to an entry, updated once a beacons housekeeping report confirms its power-off' },
    { id: 'lost',         label: 'Lost',         title: 'Date this beacon was lost — lost beacons are excluded from allocation' },
    { id: 'notes',        label: 'Notes',        title: 'Additional notes' },
    { id: 'actions',      label: 'Actions',      title: 'Edit or delete' },
  ],
  'mobile-files': [
    { id: 'select',    label: '',          title: 'Tick to include in Update Progress — ticking a phone whose race isn\'t this event\'s own also adopts it into this race (see Help)', sticky: true },
    { id: 'raceLabel', label: 'Race',      title: 'Race name (date suffix dropped — see Race Date; hover for the full race label as recorded on the phone)', sticky: true, wrap: true },
    { id: 'location',  label: 'Where',     title: 'Every course location this device has recorded at — more than one means it\'s relocated mid-race; View will ask which one to show', sticky: true, wrap: true, cap: 80 },
    { id: 'bibs',      label: 'Bibs',      title: 'Bib entries currently visible (since this device\'s last Reset) — "0" means expected but none yet, blank means this device has no bibs mode of its own' },
    { id: 'time',      label: 'Time',      title: 'Time splits currently visible (since this device\'s last Reset) — "0" means expected but none yet, blank means this device has no Time mode of its own' },
    { id: 'owner',     label: 'Owner',     title: 'Account this file was uploaded under (admins only)' },
    { id: 'raceDate',  label: 'Race Date', title: 'Race date parsed from the race label' },
    { id: 'device',    label: 'Device',    title: 'Physical phone that recorded this file — "→ race" means it\'s been adopted into that race and hasn\'t renamed itself yet' },
    { id: 'lastSeen',   label: 'Last Seen',   title: 'Time of the newest line in this device\'s own history (kept current by its Ping heartbeat) — not when a mule last relayed it' },
    { id: 'lastUpdate', label: 'Last Update', title: 'Timestamp of this device\'s newest recorded entry, across all lines (not just those currently visible)' },
    { id: 'via',        label: 'Via',       title: 'Where Last Seen came from — Bluetooth or WiFi if this browser pulled the device\'s newest line over that link (direct from the phone, or relayed by the connected mule), otherwise Server' },
    { id: 'startedAt', label: 'Started At', title: 'When this device most recently went active — its latest Start (Time mode) or Clock (Bibs/CP mode) marker' },
    { id: 'actions',   label: 'Actions',   title: 'View or view raw this file' },
  ],
  'mobile-progress': [
    { id: 'bibNumber',  label: 'Bib',    title: 'Race number' },
    { id: 'name',       label: 'Name',   title: "Competitor's name" },
    { id: 'course',     label: 'Course', title: 'Senior or junior course' },
    { id: 'category',   label: 'Cat',    title: 'Age category' },
    { id: 'fobNumber',  label: 'Fob',    title: 'Allocated dibber/beacon number' },
    { id: 'counted',    label: 'Counted', title: 'Time this beacon was counted into the pen pre-start by a Count-mode device, if any' },
    { id: 'start',      label: 'Start',  title: 'This bib\'s own raw device time-of-day for an explicit individual start, if any (early/late start) — not an elapsed time' },
    { id: 'finishTime', label: 'Finish', title: 'This bib\'s own raw device time-of-day for its finish, straight off the phone — not an elapsed time (see Results & Prize List for the adjusted race time), or literal "DNF"' },
    { id: 'closed',     label: 'Closed', title: 'Time (and battery %) this beacon was closed by a Close-mode device, or "not returned" if the beacons catalogue still shows it outstanding' },
    { id: 'cp',         label: 'CP',     title: 'This checkpoint\'s own raw device time-of-day for this bib, straight off the phone — not an elapsed time (see Results & Prize List\'s Splits tab for the adjusted elapsed figure), and not authoritative' },
  ],
  'mobile-beacons': [
    { id: 'number',       label: 'Beacon',  title: 'Beacon number', sticky: true },
    { id: 'status',       label: 'Status',  title: '\'On-course\' once a Count-mode device has confirmed it this race, \'Returned\' once closed, or \'Missing\' if still issued with neither — from the Beacons catalogue, kept up to date by Update Progress' },
    { id: 'asAt',         label: 'As At',   title: 'Date/time of this beacon\'s current status (counted or closed), from the Beacons catalogue — blank while still issued/missing, since neither has had a status change yet' },
    { id: 'batteryLevel', label: 'Battery', title: 'Battery level (%) as of the last Update Progress run — highlighted below the low battery threshold set here' },
    { id: 'lastUsed',     label: 'Last Used', title: 'Date this beacon was last used, from the Beacons catalogue' },
    { id: 'owner',        label: 'Owner',   title: 'Who owns this beacon, from the Beacons catalogue' },
    { id: 'actions',      label: 'Actions', title: 'Manually mark this beacon returned — e.g. a runner who went home with it and returned it after the race was over' },
  ],
  datasets: [
    { id: 'name',       label: 'Dataset',    title: 'Dataset name', sticky: true, wrap: true },
    { id: 'eventDate',  label: 'Date',       title: 'Event date' },
    { id: 'eventName',  label: 'Event',      title: 'Event name' },
    { id: 'owner',      label: 'Owner',      title: 'Dataset owner' },
    { id: 'visibility', label: 'Visibility', title: 'Private or public' },
    { id: 'actions',    label: 'Actions',    title: 'Connect, rename, copy, change visibility or delete' },
  ],
};
