'use strict';

// ----------------------------------------------------------------
// All user-visible text strings for the UI. This file holds TOOLTIPS and re-exports the rest,
// so every caller keeps importing from './strings.js'; edit the matching file to change the text:
// TOOLTIPS: element id → tooltip string (shown on hover)            — here
// HELP:     view id   → HTML shown in the collapsible help panel    — strings-help.js
// PAGES:    page id   → HTML shown in static help pages (About,
//           Auto-printing, What's New)                              — strings-pages.js
// TABLES:   table id  → array of { id, label, title } column defs   — strings-tables.js
// ----------------------------------------------------------------

export { HELP }   from './strings-help.js';
export { PAGES }  from './strings-pages.js';
export { TABLES } from './strings-tables.js';

export const TOOLTIPS = {
  // Header
  'btn-nav-toggle':              'Open / close the navigation menu',
  'btn-app-about':               'About RaceMaster',
  'btn-app-whats-new':           "What's new in this version",
  'link-download-app':           'Download the RaceMaster Mobile Android app (explains how first)',
  'ev-logo-file':                'Picture of the event logo for printed slips. It is shrunk and kept in colour (black & white only when printed on the thermal printer), and saved with the event (press Save Event Settings)',
  'ev-sponsor-file':             'Picture of the first sponsor logo for printed slips. It is shrunk and kept in colour (black & white only when printed on the thermal printer), and saved with the event (press Save Event Settings)',
  'ev-sponsor2-file':            'Picture of the second sponsor logo for printed slips. It is shrunk and kept in colour (black & white only when printed on the thermal printer), and saved with the event (press Save Event Settings)',
  'ev-boilerplate':              'Text printed on splits and results, e.g. a thank-you or where results will be published. A blank line starts a new line; nothing else is formatted',
  'ev-course-def':               'Optional. The checkpoints Seniors must visit, e.g. s-cp1-cp2-2-cp3-f: s start, cp1.. the checkpoints in order, f finish, a number = most minutes of that leg that do not count. Missing one disqualifies. Empty = checkpoints optional',
  'ev-junior-course-def':        'Optional. The checkpoints Juniors must visit, same format as the Seniors course, e.g. s-cp1-cp2-f. Empty = checkpoints optional',
  'btn-ev-logo-remove':          'Remove the event logo (takes effect when you save)',
  'btn-ev-sponsor-remove':       'Remove sponsor logo 1 (takes effect when you save)',
  'btn-ev-sponsor2-remove':      'Remove sponsor logo 2 (takes effect when you save)',
  'btn-app-update':              'A new version of RaceMaster is available — click to apply it',
  'btn-app-check-update':        'Check for a new version of RaceMaster now (it also checks by itself every hour and when you return to this tab)',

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
  'ev-clear-previous':           'Tick before saving to wipe all entries, pre-entries, finisher and results data, start fresh for a new race, and start this race\'s progress log afresh on the server so Mobile Files shows it active immediately — no separate Activate Race step needed',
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
  'entry-form-name2':               "Second runner's full name (pairs race) — type to search the people database",
  'entry-form-dob2':                "Second runner's date of birth (DD/MM/YY)",
  'entry-form-gender2':             "Second runner's gender",
  'entry-form-club2':               "Second runner's running club",
  'entry-form-fra2':                "Second runner's FRA registration number",
  'entry-form-category':         'Age category — leave as auto to determine from date of birth and gender',
  'entry-form-course':           'Race course — leave as auto to determine from age category',
  'entry-form-predicted':        'Predicted elapsed finish time — required for a Handicap Race; rejected if it is faster than half, or slower than 3x, the Target Time. A bare number (e.g. 75) is read as minutes',
  'btn-submit-entry':            'Register this competitor and add them to the entry list',
  'btn-reset-entry':             'Clear the form ready to register the next competitor (auto on register)',
  'btn-cancel-edit':             'Cancel editing and return to the entry list',
  'btn-print-start-slip':           "Handicap races: print this runner's start slip again (while editing, save the changes first and then print)",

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
  'btn-remove-old-people':          "Remove everyone who hasn't raced or helped since a date you choose — shows how many first and asks before removing; cannot be undone",
  'btn-remove-selected-people':     'Delete the people whose box is ticked in the list — asks first; cannot be undone',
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
  'btn-add-role-chip':              'Add the role typed here to this helper (typing a comma does the same)',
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
  'dibbers-merge-ds-select':        'Dataset to merge dibbers from',
  'dibber-form-short':              'Short code used during registration (the number the entry form allocates)',
  'dibber-form-long':               'Long code — the full SI card number SI Timing knows this dibber by, used when exporting entries',
  'dibber-form-owner':              'Who owns this card',
  'dibber-form-lost':               'Date this dibber was lost (DD/MM/YY) — lost dibbers are excluded from allocation',
  'dibber-form-notes':              'Additional notes',
  'btn-reset-dibber-form':          'Clear the form',
  'btn-cancel-edit-dibber':         'Cancel editing and go back to adding a new dibber',

  // Beacons
  'btn-add-beacon':              'Add this beacon to the catalogue',
  'btn-import-beacons':          'Import beacon records from a CSV file',
  'btn-export-beacons':          'Export beacon records as a CSV file',
  'btn-merge-beacons':           'Merge beacon records from another dataset or JSON backup file',
  'btn-do-merge-ds-beacons':     'Merge beacons from the selected dataset into this one',
  'btn-merge-from-file-beacons': 'Merge beacons from a JSON file exported from another dataset',
  'btn-cancel-merge-beacons':    'Cancel the merge operation',
  'btn-clear-beacons':           'Delete all beacon records - cannot be undone',
  'beacons-merge-ds-select':        'Dataset to merge beacons from',
  'beacon-form-number':             'Beacon number',
  'beacon-form-owner':              'Who owns this beacon',
  'beacon-form-acquired':           'Date this beacon was acquired (DD/MM/YY)',
  'beacon-form-status':             'Issued once allocated to an entry, On-course once a Count-mode device has confirmed it, Returned once closed — normally kept up to date by Update Progress, so only change it to correct a mistake',
  'beacon-form-asat':               'Date of the current status (DD/MM/YY) — blank for Issued',
  'beacon-form-uses':               'Number of race registrations this beacon has been allocated to',
  'beacon-form-hours':              'Accumulated hours in use across every race',
  'beacon-form-battery':            'Battery level (%) as of the last Update Progress run',
  'beacon-form-lastused':           'Date this beacon was last used (DD/MM/YY)',
  'beacon-form-lost':               'Date this beacon was lost (DD/MM/YY) — lost beacons are excluded from allocation',
  'beacon-form-notes':              'Additional notes',
  'btn-reset-beacon-form':          'Clear the form',
  'btn-cancel-edit-beacon':         'Cancel editing and go back to adding a new beacon',

  // Categories
  'btn-add-category':            'Add a new row to the custom categories',
  'btn-load-fra-preset':         'Copy the built-in FRA categories into the custom list (replaces any existing custom categories)',
  'btn-load-wfra-preset':        'Copy the built-in WFRA categories into the custom list (replaces any existing custom categories)',
  'btn-import-categories-csv':   'Import custom categories from a CSV file (replaces any existing custom categories)',
  'btn-export-categories-csv':   'Export custom categories to a CSV file',
  'btn-clear-categories':        'Delete all custom categories',

  // Mobile Files
  'btn-refresh-mobile-files':    'Reload mobile files from the server and from anything pulled locally from a phone — and pull every phone connected over WiFi right now',
  'btn-scan-phones':             "Find phones on a WiFi dongle plugged into this laptop by scanning a range of addresses on its subnet (192.168.77.x by default), and add them to the Devices list. Tick a phone's row to connect to it — any number at once — and untick it to disconnect; a ticked phone that isn't connected connects on your next click on the page. The dialog explains how to set the dongle up.",
  'btn-update-progress':         'Rebuild the results, progress and safety check pages from the selected device file(s)',
  'btn-clear-progress':          'Undo the effects of any progress gathered via Update Progress',
  'mobile-beacon-threshold':     'Battery level (%) below which a beacon is highlighted as needing attention',
  'btn-connection-logging':       'Log routine connection activity (server requests, phone WiFi connects/pulls and the phone scan) to the browser console — off by default; a genuine WiFi connect/pull failure is always logged regardless',

  // Data file / auth
  'df-username':                 'Your RaceMaster username — use only letters, numbers and hyphens',
  'df-password':                 'Your RaceMaster password — use anything; the server keeps only a salted hash of it, never the password itself',
  'df-confirm-password':         "Retype the password above — only checked when creating an account; pasting here is blocked so a copy-paste slip can't sail through unnoticed",
  'df-btn-login':                'Sign in to your RaceMaster account',
  'df-btn-create-account':       'Create a new RaceMaster account',
  'df-btn-standalone':           'Use RaceMaster without a server — data is stored locally in this browser only',
  'df-relogin-password':            'Your RaceMaster password — your login has expired, so enter it to sign in again',
  'df-btn-relogin':                 'Sign in again with the password above',
  'df-lock-zoom':                'Block accidental zooming on this device (keyboard, mouse wheel, pinch) — saved in this browser only, not in the dataset',
  'btn-toggle-server-hidden':       'Hide Server pretends the server is completely unreachable, as it is out on the course with no signal; Unhide Server goes back to using it',
  'df-save-as-name':             'Name for the new dataset',
  'df-btn-do-save-as':           'Save the current data as a new dataset with this name (useful as a record post-race)',
  'df-new-dataset-name':         'Name for the new dataset — use only letters, numbers and hyphens',
  'df-btn-create-dataset':       'Create a new empty dataset',
  'df-btn-logout':               'Sign out of your RaceMaster account',
  'df-new-user-name':            'Username for the new account — use only letters, numbers and hyphens',
  'df-new-user-password':        'Password for the new account',
  'df-new-user-password-confirm': "Retype the password above — pasting here is blocked so a copy-paste slip can't sail through unnoticed",
  'df-btn-add-user':             'Create this account directly, without them signing themself up',
};
