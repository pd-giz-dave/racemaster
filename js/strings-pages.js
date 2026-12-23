'use strict';

// PAGES: page id -> HTML for the static pages (About, Auto-printing, What's New — the per-version
// changelog). Pure declarative text (no logic), split out of strings.js — which re-exports it, so
// `import { PAGES } from './strings.js'` is unchanged. A version bump edits the What's New block here.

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
    <h3>Keyboard navigation</h3>
    <p>The whole app works without a mouse, using the same few rules everywhere:</p>
    <ul>
      <li><strong>Tab and Shift+Tab</strong> move between the fields of the part of the app you are in, and wrap round at its
          ends. The parts are the page (its tab bar, fields and lists), the menu and the header at the top, so Tab on the
          last field of a page comes back to its first, and you never Tab out of the app. The menu and the tab bar are each
          a single stop, on the page or tab that is open. <kbd>F6</kbd> moves from one part to the next.</li>
      <li><strong>Arrow keys</strong> move among the items of a group: <kbd>Up</kbd>/<kbd>Down</kbd> in the menu,
          <kbd>Left</kbd>/<kbd>Right</kbd> along the tabs. They never leave the group, and inside a page they do their
          normal job (scroll a list, move the cursor, change a drop-down or number).</li>
      <li><strong>Enter or Space</strong> opens the focused menu link or tab, just like clicking it (including the "discard
          unsaved changes?" question). Moving with the arrows opens nothing.</li>
      <li><strong>Open and focused look different.</strong> The open page or tab is filled with colour; the one the keyboard
          is on has an outline. They can be different items.</li>
      <li><strong>Scrolling lists</strong> are one Tab stop each (when the list is long enough to scroll). With the list
          focused, <kbd>Up</kbd>/<kbd>Down</kbd>, <kbd>Page Up</kbd>/<kbd>Page Down</kbd>, <kbd>Home</kbd>/<kbd>End</kbd> and
          <kbd>Space</kbd> scroll it, and <kbd>Tab</kbd> or <kbd>Shift</kbd>+<kbd>Tab</kbd> move on, as with any field.</li>
      <li><strong>F6 and Shift+F6</strong> jump to the next or previous part of the app, from anywhere: the header, the menu,
          the tab bar, the page's own fields, then each entry form and each scrolling list, and round again. It is the
          way to get from a page to the menu, to skip a long list, or to leave an entry form for its list.</li>
      <li><strong>F1</strong> opens and closes the help for the page you are on; on opening, the cursor goes to its first
          topic.</li>
      <li><strong>Entry forms</strong> (Entries, Helpers, Finishers, Dibbers, Beacons) are the exception: the cursor goes to
          the first field when the page opens, <kbd>Tab</kbd> loops round the form, <kbd>Enter</kbd> adds the entry and
          <kbd>Esc</kbd> goes back to Home and the menu. <kbd>F6</kbd> gets you out to the list beside the form.</li>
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
       a debug build is available from the <em>Download Mobile App</em> link in this app's own sidebar. Use it on the phone itself, and allow side-loading (installing apps from outside Google Play) for the phone's browser first; the dialog explains how.</p>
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
    <h3>v0.0.54-alpha - current version</h3>
    <ul>
      <li><strong>The Progress tab's Start column is filled in.</strong> A runner shows their own recorded start, else the
          mass start a phone recorded for their course (Seniors, Juniors, Male or Female), else the start time in Event
          Settings, which is shown in grey because nothing was recorded. The splits slip prints the same start. In a
          Stopwatch race a recorded start is the Time phone's start plus the time it allocated to the split the Bibs phone
          marked. With no Time phone, a recorded mass start is also what elapsed times are counted from</li>
      <li><strong>SI results are only used for Dibbers courses.</strong> A course timed with a stopwatch or beacons now
          ignores any SI results in Results, the Splits tab and Safety Check (decided per course). The Progress tab and the
          splits slip never use them, as SI results only arrive after the event</li>
    </ul>
    <h3>v0.0.53-alpha</h3>
    <ul>
      <li><strong>Ticking a device no longer connects it.</strong> On the Devices list the tick box only selects a device
          for Update Progress. Every phone the scan has found has its own <strong>Connect</strong> button (shown whether
          or not it is ticked) and a connected one has <strong>Disconnect</strong>; those are the only way to link or drop a
          phone over WiFi. The "ticked but not connected" warning is gone, and connecting a phone no longer ticks its row.
          A phone with no data yet has a greyed-out tick box until its first data arrives</li>
    </ul>
    <h3>v0.0.52-alpha</h3>
    <ul>
      <li><strong>A phone's Offline mark now follows its own heartbeat interval.</strong> The phone app (new build) says how
          often it sends its heartbeat, and a device reads Offline after three of its own beats, never less than 3 minutes.
          A phone set to beat every 5 minutes to save mobile data no longer flickers Offline. Phones on older builds, or with
          the heartbeat off, keep the 3 minutes</li>
      <li><strong>A phone relayed by a Mule that was reset is pulled again.</strong> A device whose race was deleted and
          recreated under the same label was skipped as "older than the threshold" until its new race outgrew the old
          position, so it showed Offline and its rows never synced</li>
    </ul>
    <h3>v0.0.51-alpha</h3>
    <ul>
      <li><strong>Uploads of device histories, progress and beacon reports are compressed too</strong>, from this app and from
          the phone app (needs the new phone build). A phone talking to an older server falls back to sending them plain</li>
    </ul>
    <h3>v0.0.50-alpha</h3>
    <ul>
      <li><strong>Much less data goes to and from the server.</strong> Saving a change (a registration, say) now sends only
          the tables that changed instead of the whole race, so it is typically a few hundred bytes. Whatever is sent is
          compressed, and the server compresses what it sends back and the app's own files, so loading a race and installing
          an update are about five times smaller</li>
      <li>If a save can't be sent that way (a different race, a forced overwrite, or an older server) it quietly falls back to
          sending the whole race, as before. Nothing changes in how conflicts are detected</li>
    </ul>
    <h3>v0.0.49-alpha</h3>
    <ul>
      <li><strong>The Mobile Files page no longer connects phones for you when you click.</strong> After a page reload or an
          app update it used to connect every ticked phone the scan had found, one per click anywhere on the page. Now a
          warning beside the Scan button names the ticked phones that have no WiFi link, with a <strong>Dismiss</strong>
          button, and you press <strong>Connect</strong> on the rows you want</li>
    </ul>
    <h3>v0.0.48-alpha</h3>
    <ul>
      <li><strong>The Devices list's Via column shows only what is happening now.</strong> <em>WiFi</em> appears while this
          browser has a working link to the phone, a Mule's name while that Mule is connected and relaying the device, and
          <em>Server</em> when neither is true. A route leaves the list the moment it stops, so a Mule that no longer exists
          can't linger against a device</li>
      <li><strong>Last Seen shows a phone is alive whatever it is doing.</strong> A device in more than one race shows the
          newest line from any of them, so a phone that moved on from an old race still reads as alive, and a Mule connected
          over WiFi shows when this browser last heard from it even with no file of its own</li>
      <li><strong>A Mule connected over WiFi with no location of its own shows <em>Here</em></strong> in the Where column
          instead of <em>Unknown</em></li>
      <li>A phone's connection window shows the phone's name (needs the new phone build), so several can be told apart</li>
    </ul>
    <h3>v0.0.47-alpha</h3>
    <ul>
      <li><strong>Enter saves and Escape cancels a People row you are editing</strong> (and a club's member list too), so the
          Save and Cancel buttons, which can scroll out of sight in a narrow window, are not needed. Escape cancels the edit
          rather than taking you back to Home</li>
      <li><strong>The Helpers form checks a half-typed role.</strong> Role text that is only the start of more than one
          existing role (<em>RE</em> for Registration and Results, say) may be unfinished, so you are asked whether to add it
          as a new role. Cancel puts you back in the role field with the text still there, and stops the helper being saved</li>
    </ul>
    <h3>v0.0.46-alpha</h3>
    <ul>
      <li><strong>The Splits tab no longer repeats its checkpoint columns.</strong> A race's checkpoints come from the SI
          results or from the phones, never both, so when SI supplies the splits only the SI columns are shown (on screen, in the
          CSV and in the published results), and the phones' columns are not added after them</li>
      <li><strong>The Splits table copes with many checkpoints in a narrow window.</strong> The Club column keeps a sensible
          minimum width and wraps a long club name onto a second line instead of squeezing down to a single character, and the
          time columns scroll sideways. The published results scroll the same way</li>
    </ul>
    <h3>v0.0.45-alpha</h3>
    <ul>
      <li><strong>The Via column on the Devices list shows every route a device is reachable by.</strong> A phone whose newest
          line has come in both over WiFi and through a Mule now reads <em>WiFi, zingy-brook</em> instead of only the last one to
          deliver. A route drops off once another has delivered a newer line, and a device none of them have the newest line
          for still reads <em>Server</em></li>
    </ul>
    <h3>v0.0.44-alpha</h3>
    <ul>
      <li><strong>The splits slip no longer jumps to "missed" on a checkpoint that is just out of touch.</strong> A checkpoint a
          runner has no time at, though they went on past it, now prints as <em>???</em> with a line explaining why, until the
          phones at that checkpoint have been heard from after the moment the runner should have been there. That moment is
          worked out from the runners who reached the previous checkpoint at a similar time: if they have arrived and the runner
          has not, after a grace of half those runners' own time over the stretch (so a runner who has slowed badly gets the
          benefit of the doubt), the checkpoint was probably missed and is left off as before. A DSQ slip is unchanged. Pressing
          Re-print once the data is in gives the settled slip</li>
    </ul>
    <h3>v0.0.43-alpha</h3>
    <ul>
      <li><strong>A bib closed on a Close phone is heard at once.</strong> A phone connected over WiFi now tells this app the
          moment it records something, instead of waiting for the next poll, so the splits slip for a closed bib starts
          printing straight away. It stays that fast when runners queue up to hand their beacons back, and a
          backlog of hundreds of lines arrives in one go. <em>Needs the new RaceMaster Mobile build on the Close phone;</em> a
          phone with an older build is simply polled as before</li>
      <li><strong>It no longer waits for the server.</strong> What a phone sends is stored in this browser first and the slip
          printed from that; the copy on the server follows in the background. With no internet, or a server that is slow or
          hung, the slip prints just as quickly and the server copy is sent when it can be. The push to the server now gives
          up after 8 seconds instead of holding up the poll for that phone for as long as the browser cared to wait</li>
      <li><strong>Slips print a little sooner:</strong> the logos are converted for the thermal printer once and remembered,
          instead of for every slip</li>
    </ul>
    <h3>v0.0.42-alpha</h3>
    <ul>
      <li><strong>Retirees / DNFs shows where a runner was last seen.</strong> The <em>Where</em> and <em>When</em> columns now
          show the last checkpoint each runner was seen at and the time of that sighting, whether it came from a phone or
          from the SI results (the later of the two is used). A runner who retired at a checkpoint still shows that
          checkpoint, and one never seen at a checkpoint still shows Finish with the recorded time. A retiree who only
          appears in the SI results, but has controls there, no longer shows blank</li>
    </ul>
    <h3>v0.0.41-alpha</h3>
    <ul>
      <li><strong>SI results fill the Progress tab and the splits slip.</strong> Where SI results have been imported, a runner's
          Start, checkpoint and Finish times come from them wherever the phones recorded nothing (hover a time to see it is
          from SI). A phone's own time is never replaced. The same times are listed on the runner's splits slip, and an
          SI-only race gets its checkpoint columns from the SI results. SI numbers its controls in punch order, so control 1
          fills the runner's first checkpoint, control 2 the second, and so on</li>
      <li><strong>The Closed column shows a bib closed by hand.</strong> A bib closed with the Close bib box now shows its
          time marked (manual), and one taken back with Unclose shows nothing</li>
      <li><strong>The Close bib box is a plain digits box</strong>, with no up and down buttons, so a stray arrow key or the
          mouse wheel can't change the bib</li>
      <li><strong>The splits slip says it was generated by RaceMaster</strong>, like the foot of the published results</li>
      <li><strong>Tab stays where you are.</strong> Tab on the last control of a page now comes back to the page's first
          control instead of landing in the app header; <em>F6</em> moves between the page, menu and header</li>
    </ul>
    <h3>v0.0.40-alpha</h3>
    <ul>
      <li><strong>Keyboard navigation made simpler and the same everywhere.</strong> This replaces the v0.0.39 arrow-key
          rules. <em>Tab</em> and <em>Shift+Tab</em> move between
          the fields of the part of the app you are in (the page, the menu or the header) and wrap round within it, so Tab
          on the last field of a page comes back to its first instead of going on to the header. <em>F6</em> changes part.
          The menu and each tab bar are one Tab stop. Arrow keys move among a group's items
          (<em>Up</em>/<em>Down</em> in the menu, <em>Left</em>/<em>Right</em> along the tabs) and <em>Enter</em> or
          <em>Space</em> opens the focused one, exactly like a click. Inside a page the arrow keys are never taken, so
          lists scroll and text boxes behave as usual. Entry forms keep their own Tab loop. See the Keyboard navigation
          section of the About page</li>
      <li><strong>Scrolling lists can be reached from the keyboard, plus F6 and F1.</strong> A long list, such as the
          Mobile Files Progress bib list, is now a Tab stop, so the arrow, Page Up/Page Down, Home/End and Space keys
          scroll it. <em>F6</em> / <em>Shift+F6</em> jump between the parts of the app (header, menu, tab bar, page fields,
          entry form, each list), which is also the way out of an entry form to its list. <em>F1</em> opens and closes the current
          page's help</li>
      <li><strong>Open and focused tabs look different.</strong> The open tab and the open menu page are filled with
          colour, and the item the keyboard is on shows only an outline, so you can tell what is showing from where you are</li>
      <li><strong>Links on the logos and organisation name.</strong> On the Printing tab, each of the event logo, the
          organisation name and the two sponsor logos has a Link box. On the published results that logo or name becomes a
          link, with the address shown in light text underneath. Printed slips don't show them</li>
      <li><strong>Email addresses in the boiler-plate text become links</strong> on the published results (they open in a
          new tab); web addresses still do too</li>
      <li><strong>The Home page shows the course.</strong> If you set a course for Seniors and/or Juniors in Event Settings,
          Event Details lists it with the number of checkpoints it asks for</li>
    </ul>
    <h3>v0.0.39-alpha</h3>
    <ul>
      <li><strong>Keyboard navigation.</strong> You can now drive the whole app from the keyboard. In the menu <em>Right</em>
          opens the focused page and moves into it. On a tab bar <em>Left</em> and <em>Right</em> move along the tabs,
          <em>Down</em> opens the focused tab and moves into its first field, and <em>Up</em> goes back to the menu. In a
          page <em>Up</em> goes back to the tab bar (or the menu if the page has no tabs). Up and the other arrows keep
          their normal job inside drop-downs, multi-line boxes, number, date and time fields and radio buttons, and
          <em>Left</em>/<em>Right</em> still move the cursor in a text box. There is a Keyboard navigation section on the
          About page</li>
      <li><strong>Tab stays inside the app.</strong> <em>Tab</em> on the last field of a page or tab now goes back to the
          first field instead of walking off into the browser's toolbar, <em>Shift+Tab</em> on the very first control goes
          to the last, and inside a dialog <em>Tab</em> cycles between its buttons</li>
      <li><strong>Cancelling a dialog keeps your place.</strong> Closing a dialog now puts focus back where it was. Cancelling
          the "discard changes and leave?" prompt after choosing a page from the menu with the keyboard puts you back in the
          page you were on, instead of at the top of the app</li>
    </ul>
    <h3>v0.0.38-alpha</h3>
    <ul>
      <li><strong>Leave a logo or the boiler-plate text off.</strong> On the Event Settings Printing tab each picture (event
          logo, sponsor 1, sponsor 2) has a <em>Don't print</em> tick box beside its Remove button, and the boiler-plate
          text has one under its box. A ticked item is left off the splits slips, the prize list (text) and the published
          results, but stays saved so you can untick it again</li>
      <li><strong>Del on the Finishers page can clear just the time.</strong> A line with a time now defaults to clearing the
          time and keeping the bib, ready to be timed again; a tick box deletes the bib too. A line with no time still
          defaults to deleting it. <em>This and all below</em> works the same way</li>
      <li><strong>Ignore lines are timed like any other.</strong> An Ignore recorded in Bibs mode is no longer marked as
          skipped, so Time mode stops on it and asks for the time shown against that split (enter - to skip it). Lines
          already saved as skipped stay skipped; edit one to give it a time</li>
    </ul>
    <h3>v0.0.37-alpha</h3>
    <ul>
      <li><strong>Races can be timed from beacons alone.</strong> With no Time-mode phone, finish and checkpoint
          times are worked out from the Bibs-mode phones and the start time in Event Settings. A beacon closed with no
          finish recorded is a DNF</li>
      <li><strong>Splits slips.</strong> A new slip for the 8cm thermal printer: logo and organisation name, event, runner,
          finish time, start and finish times of day, each checkpoint with its leg, positions so far overall and in
          category with the leading times, your boiler-plate text and up to two sponsor logos. The Progress tab has a
          <em>Close bib</em> box (type a bib, the list scrolls to it; Close, Re-print or Unclose) and a <em>Print
          splits</em> tick that prints a slip as each runner is closed, by hand or by the Close phone. It never prints
          runners who were already closed when you ticked it</li>
      <li><strong>Count and Grant buttons.</strong> A runner's beacon can be counted by hand from the Progress tab,
          and a checkpoint a runner was missed at can be granted. Counts, closes and grants survive Update Progress</li>
      <li><strong>Course definitions.</strong> A new Course card (Event Settings, Mode, Course &amp; Prizes) takes the
          checkpoints a runner must visit, for example <code>s-cp1-cp2-2-cp3-cp4-cp3-2-cp2-cp5-f</code>, where a
          number is minutes of that leg that do not count. Missing a checkpoint disqualifies: shown as DSQ on the results
          (and published results), the Splits tab and the slip. Time excluded comes off the runner's time. A checkpoint
          passed twice is shown as CP2(1) and CP2(2), and the Progress and Splits tabs show a column for every one in
          course order. A checkpoint nobody has recorded anything at disqualifies nobody</li>
      <li><strong>Phone app needed for repeat checkpoints.</strong> Seeing the same runner at the same checkpoint twice
          needs the new RaceMaster Mobile build (it records a second sighting a minute after the first). Install it
          before a race with an out-and-back course; until then use Grant</li>
    </ul>
    <h3>v0.0.36-alpha</h3>
    <ul>
      <li><strong>Mobile Files refreshes are far lighter.</strong> The page used to download every race's whole
          listing, including each runner's progress row, on every refresh: over 70 KB for a single race of 200 runners
          with 10 checkpoints, and megabytes for a long one. It now asks only for races inside "Skip races older
          than", only the records added to each device file since it last had it, and a race's progress as a small
          summary that is sent as "unchanged" until it changes. A refresh with nothing new is a few hundred bytes. The
          full progress table is fetched when you press View on its All Files row, and the All Files tab has a new
          <em>Include files older than</em> tick for reviewing and deleting old files. Opening or reloading the page
          still downloads each recent device file once</li>
      <li><strong>A lost phone link is now loud.</strong> If a phone's WiFi connection closes, or it stops answering,
          a red banner appears across the top of every page with a sound, and stays until you dismiss it (it turns amber
          if the phone comes back). Disconnecting or unticking a phone yourself raises nothing</li>
      <li><strong>Disconnect button.</strong> Each WiFi-connected phone's row has a Disconnect button that drops the
          link and leaves the row ticked</li>
      <li><strong>Blocked pop-ups are reported.</strong> If the browser refuses a window for printing, a phone
          connection or published results, the app now says so and how to allow pop-ups, instead of failing quietly</li>
      <li>The scanned-phone lines no longer say "pinging every 2s"</li>
    </ul>
    <h3>v0.0.35-alpha</h3>
    <ul>
      <li><strong>Pre-entries are private.</strong> They hold people's names, dates of birth and emails, but any signed-in
          user could read them, and copy them, from a public race. Now only the race's owner and admins are ever sent
          them: anyone else who opens a public race sees an empty Pre-Entries list, and copying someone else's race
          leaves them behind (import them again in your copy if you need them). This covers every existing race at
          once, with nothing to migrate. Copying your own race, and Save As, keep them. The other tables of a public
          race (entries, people, helpers) are still readable by any signed-in user</li>
    </ul>
    <h3>v0.0.34-alpha</h3>
    <ul>
      <li><strong>Printing works offline.</strong> Printed forms (entry forms, bibs, the prize list, the handicap start
          slips and the rest) came out with no formatting if the app had no connection when you printed. The print
          window can't use the app's offline copy, so the page now hands it the styling directly. If a stylesheet
          still can't be loaded, a red message says so instead of printing an unformatted page without telling you</li>
      <li><strong>Event Settings is now four tabs:</strong> Race (details, Seniors, Juniors), Mode &amp; Prizes,
          Printing, and Save (New Race Setup and the Save button). It is still one form, so the single
          <strong>Save Event Settings</strong> button saves every tab; a problem on another tab brings that tab
          forward. Leaving the page with unsaved changes (or pressing Escape, or closing the browser tab) now asks
          whether to discard them</li>
      <li><strong>Logos and boiler-plate text.</strong> The new Printing tab holds the <strong>Organisation Name</strong>,
          an <strong>Event Logo</strong>, two <strong>Sponsor Logos</strong> side by side, and <strong>Boiler-plate
          Text</strong> (a blank line starts a new line, nothing else is formatted). Pictures are kept in colour inside
          the event, so they work offline and travel with the dataset; only the thermal printer will get a black and
          white copy. A logo saved while testing earlier builds was already black and white, so choose it again for
          colour</li>
      <li><strong>Published results carry the branding.</strong> The event logo and organisation name head the page, the
          boiler-plate text sits below the results (web addresses in it become links, email addresses stay plain
          text), and the sponsor logos sit side by side at the foot. They are written into each published page, so an
          old results page keeps the logos and text it was published with. The boiler-plate also prints on the prize
          list. The "Generated by" line now links RaceMaster to its GitHub page, with the GitHub mark</li>
      <li><strong>Loading a dataset starts clean.</strong> A setting the loaded dataset doesn't have (for example logos
          on an older race) used to keep the previous dataset's value on screen, and could be saved into it. Every
          setting now comes from the loaded dataset alone, and a load also drops half-typed text in the Entries,
          Helpers and Finishers forms and unticks the Mobile Files ticked for the previous dataset. If you loaded
          one dataset after another and saved, check the Printing tab of the second for stale logos or text</li>
      <li>The browser tab is no longer discarded when it sits in the background (that dropped every phone link
          overnight): the tab's icon is repainted every 20 seconds and carries a small status dot — none with no phone
          connected, green while every phone answers, red when one has gone quiet</li>
    </ul>
    <h3>v0.0.33-alpha</h3>
    <ul>
      <li><strong>Phones connect over WiFi only.</strong> Web Bluetooth is gone from the web app, so any browser will
          do. Everything it did now works over WiFi: pulling a phone's history, relaying devices a Mule is carrying,
          delivering Progress, adopting a phone into the race and skipping old races. <strong>The web app and the phone
          app go out as a pair</strong> — a phone running an older build can't be scanned (it doesn't give its name), and
          adopting a phone over WiFi needs the new build</li>
      <li><strong>Scan for phones (WiFi)…</strong> finds the phones on the dongle's WiFi in one go. Give it the dongle's
          <strong>Address</strong> (192.168.77.1 by default; only the first three numbers matter) and a range, and it
          tries each address in turn, listing phones as they answer. You can add or remove phones by hand, then
          <strong>Confirm</strong> puts them on the Devices tab and tells each one which race is loaded here. What you
          enter is remembered, with a <strong>Reset to defaults</strong> button. A small window shows what it is doing
          while it works — keep it open (minimised is fine). There is no token to type: a phone's pairing token comes
          from its name</li>
      <li>Tick any number of phones on the Devices tab to connect to all of them at once. A ticked phone that isn't
          connected yet (after a page reload or an app update, say) is not connected for you: a dismissable warning
          beside the Scan button names it, and you click <strong>Connect</strong> on the rows you want. Its row says whether it is <strong>WiFi connected</strong>,
          <strong>not responding</strong> or <strong>not connected</strong></li>
      <li>The Devices tab marks a phone that is acting as a Mule with a <strong>mule</strong> tag (with how many devices
          it is carrying, when known), and <strong>Via</strong> shows the Mule's own name for data it relayed. Via also
          now says WiFi when WiFi delivered the data — it used to say Server</li>
      <li><strong>Live updates.</strong> The server now tells the page the moment a phone's data, progress, beacons or an
          adoption changes, over a connection the page keeps open, so Mobile Files updates within about a second
          instead of waiting for the next poll. It costs almost nothing when idle. If the connection drops, or something
          in between blocks it, the page notices within about 35 seconds and falls back to polling, so nothing is
          missed. The online dot in the title bar follows it, the server ping is now every 5 minutes, and uploads that
          couldn't be sent are retried on their own timer</li>
      <li><strong>Poll servers every</strong> is now <strong>Poll phones every</strong>: it paces the pings to WiFi
          phones, and the server check only while the live connection is down (while it is up, that check runs as a
          two-minute backstop)</li>
      <li>A small <strong>↻</strong> beside the version in the title bar checks for a new version on demand — ✓ up to
          date, ! a new version is ready (use the Update available button), ✕ couldn't check. The app still checks by
          itself every hour</li>
      <li><strong>Help and tooltips.</strong> Long help pages, Mobile Files above all, are now a short introduction with
          collapsible headings. Mobile Files help now covers the Beacons tab, and the Pre-Entries, SI Results, People,
          Clubs, Roles, Categories, Safety Check (No-shows tab), Results (Splits tab), Datasets (Re-sign In, Lock zoom)
          and Beacons pages explain controls they had left out. Wrong or missing tooltips were fixed too: the Beacons
          tab's old "Missing" status, the password tooltip (it said "encrypted"; it is a salted hash), and the form
          fields on the Dibbers and Beacons pages</li>
      <li><strong>Download Mobile App.</strong> The sidebar link (formerly "Download APK") now opens a dialog first,
          explaining what the app is, that the download should be done on the phone itself, and that the phone must
          allow side-loading before it will install. Download or Cancel from there.</li>
    </ul>
    <h3>v0.0.32-alpha</h3>
    <ul>
      <li><strong>Security.</strong> The server used to hand out any file in its folder to anyone who asked —
          including the password file, signed-in session tokens, the log and every dataset, private ones too. It now
          serves only the app itself and published results. Passwords are stored salted with a slow hash (existing
          accounts are upgraded the next time they sign in), five wrong passwords in a row pause sign-in for a
          minute, session tokens are kept hashed, and oversized requests are refused. <strong>If this server has
          ever been reachable from outside your own network, change your passwords and sign in again.</strong></li>
      <li><strong>Splits</strong> (Results &amp; Prize List, the published results and the CSV export) has a
          <strong>Club</strong> column between Name and Cat. It is narrow and wraps long club names rather than
          stretching the table</li>
      <li><strong>Poll servers every</strong> now goes down to 1 second, and also sets how often a WiFi-connected
          phone is pinged (it used to be a fixed 2 seconds). Bluetooth phones still set their own pace.
          <strong>Note:</strong> the default is 30 seconds, so WiFi pings are slower than before until you lower it</li>
      <li><strong>Race progress is now a log.</strong> Instead of one file rewritten and re-sent whole, progress is
          an append-only log, so only what's new is sent to phones — over Bluetooth or WiFi, including phones only a
          Mule can reach, resuming where it left off after a dropped link — and it works with no server, catching
          up once it's back. A phone's backlog over WiFi is also pulled a page at a time</li>
      <li>Behind the scenes the largest source files were split into smaller ones and some duplicated code was
          merged (the Merge panel on People, Beacons and Dibbers is now shared); behaviour is unchanged</li>
    </ul>
    <h3>v0.0.31-alpha</h3>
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
      <li>New <strong>Poll servers every (seconds)</strong> option (default 30, remembered like "Skip races older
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
      <li>Mobile Files' <strong>Poll servers every</strong>, <strong>Skip races older than</strong> and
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
