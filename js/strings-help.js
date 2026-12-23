'use strict';

// HELP: view id -> HTML shown in that page's collapsible help panel. Pure declarative text (no
// logic), split out of strings.js — which re-exports it, so `import { HELP } from './strings.js'`
// is unchanged. Edit here to change a page's help text.
//
// A page with more than a few paragraphs is a short always-visible intro followed by collapsed
// <details><summary>…</summary>…</details> sections, one per topic (styled by css/app.css's
// ".view-help details"), so a long page reads as a list of headings rather than a wall of text.
// Use <strong> for the label of a control, tab or column named in the text, so it stands out.

export const HELP = {
  'view-home': `
    <p>The <strong>Home</strong> page shows a summary of the current event. Before you can do anything, 
        open <strong>Datasets</strong> page to log-in and select an existing event file or create a new one.</p>
    <p>Follow the <strong>Getting Started</strong> steps in order — they cover the typical workflow from setup through to results.</p>
    <p><strong>Event Details</strong> repeats the main Event Settings. If you defined a course for Seniors and/or Juniors
        (the Course card on the <strong>Mode, Course &amp; Prizes</strong> tab) it appears here as <strong>Senior course</strong>
        / <strong>Junior course</strong> with the number of checkpoints it asks for; no line means no course is set.</p>
    <p>It is recommended you create a <strong>master</strong> dataset to use as a template for all events,
        then after the race is over and all results published save it as a new dataset with a name that reflects the name and date of the event.
        That way your people database will accumulate and make future registrations easier.</p>
  `,
  'view-event': `
    <p>Set up the race details before printing paperwork or registering competitors.</p>
    <p>The <strong>distance</strong> is used to split entrants into juniors or seniors according the FRA distance rules for juniors.</p>
    <p>The <strong>category scheme</strong> (FRA 5-year or WFRA 10-year) controls which age bands are used for results and prizes.</p>
    <p>The <strong>timing method</strong> determines how finishers are recorded.</p>
    <p>The settings are on four tabs: <strong>Race</strong> (race details, seniors and juniors), <strong>Mode, Course &amp; Prizes</strong>
        (race mode, the optional course definition of compulsory checkpoints, and prize depths), <strong>Printing</strong> (organisation name, logos and boiler-plate text) and
        <strong>Save</strong>. Every field on every tab is saved together by the one <strong>Save Event Settings</strong> button
        on the Save tab, so remember to finish there. If a field has a problem, the tab holding it is brought to the front. Leaving the page with unsaved changes (or
        pressing Escape) asks you to confirm discarding them.</p>
    <p>All fields can be updated at any point. Be wary of the <strong>Clear previous event</strong> checkbox
        (on the Save tab), which resets all data and settings.</p>
    <details><summary>Clear previous event</summary>
      <p>Ticking <strong>Clear previous event</strong> and saving resets all data and settings ready for a new event.
        Use it once as you set up for a new race to clear all previous event specific data — it also unticks any
        Mobile Files device files, resets the previous race's beacon state (warning first if a beacon is still issued
        or on course), and activates the new race on the server straight away.</p>
    </details>
    <details><summary>Course definition (compulsory checkpoints, repeat visits, excluded time)</summary>
      <p>The <strong>Course</strong> card on the Mode, Course &amp; Prizes tab is optional. Leave it empty and checkpoint
        records stay what they always were, a safety record that nothing is judged against. Fill it in (one box per course:
        Seniors, and Juniors when the event has them) and a runner who finishes without a recorded visit to every
        checkpoint in it is <strong>disqualified</strong>: shown as DSQ on Results &amp; Prize List (and the published
        results), left out of the positions and prizes, and marked DSQ on the Splits tab and their splits slip.</p>
      <p>Write the route as steps joined by dashes, in the order a runner goes: <code>s</code> the start, <code>cp1</code>,
        <code>cp2</code>&hellip; the checkpoints, <code>f</code> the finish. Upper or lower case, spaces are ignored. A
        <strong>number between two steps</strong> is the most minutes of that leg that do not count towards the runner's
        time, for a road crossing or railway bridge: <code>cp2-2-cp3</code> takes up to 2 minutes of the cp2 to cp3 leg
        off a runner's time (less if the leg took less). A checkpoint can be visited <strong>more than once</strong> as long as another one comes
        between (<code>cp3-cp4-cp3</code> is fine, <code>cp3-cp3</code> is not). A checkpoint nobody records, a railway
        crossing, say, is simply left out. Example: <code>s-cp1-cp2-2-cp3-cp4-cp3-2-cp2-cp5-f</code>.</p>
      <p>The box checks what you type and says what is wrong (and where); Save is refused until it is right. The
        Progress and Splits tabs then show one column for every checkpoint <em>visit</em> in course order, whether or
        not anything has been recorded, a checkpoint visited twice labelled <strong>CP2(1)</strong> and
        <strong>CP2(2)</strong>. A runner's crossings are matched to those columns in order, each after the one before.
        A checkpoint no phone has recorded anything at yet disqualifies nobody, and the Results page warns that nothing
        has been recorded there.</p>
      <p>Seeing a runner a second time at a checkpoint needs the phone to record it: the phone treats a second sighting of
        the same bib at the same checkpoint more than a minute or so after the first as a new visit.</p>
    </details>
    <details><summary>Printing tab: organisation, logos and boiler-plate text</summary>
      <p>The <strong>Organisation Name</strong> (the club or body running the race), next to the Event Logo, appears on the
        printed forms and the published results. On the published results page the event logo and organisation name
        form the header above the results, the boiler-plate text sits below them and the sponsor logos are side by side
        at the foot. Web addresses in the boiler-plate text (starting http://, https:// or www.) become clickable links there, and so do email
        addresses (they open the reader's email program, or their web mail in a new tab). They are written into that page when you publish, so a published page keeps the logos and text it
        was published with even if a later event changes these settings.</p>
      <p>Each of the event logo, the organisation name and the two sponsor logos has a <strong>Link</strong> box under it.
        Type a web address there (<code>www.example.org</code> or <code>https://example.org/page</code>) and, on the published
        results, that logo or name becomes a clickable link to it, with the address also shown in light text underneath. Leave the box empty for no link.
        Only web addresses work: an email address or anything else is ignored (a note under the box says so), and a
        link is only shown with its picture, so one on a logo set to <em>Don't print</em> is left out. Links are for the published
        page; printed slips don't show them.</p>
      <p>The <strong>Printing</strong> tab holds three pictures for printed slips: the <strong>Event Logo</strong> and two
        sponsor logos, <strong>Sponsor Logo 1</strong> and <strong>Sponsor Logo 2</strong>, shown side by side (use one or
        both). Choose a picture file for each; it is shown below the button once it has been prepared. <strong>Remove</strong> clears it. Like every other field here, a new, changed or removed picture only
        takes effect when you press <strong>Save Event Settings</strong>.</p>
      <p>A picture is shrunk to fit the slip width and flattened onto white (so transparency can't turn black), and is
        kept in <strong>colour</strong>: the published results show it as it is. Only the thermal printer needs black
        and white, so a copy is turned to black and white, with its contrast stretched, at the moment it is printed
        there. A plain, high-contrast logo works best on the thermal printer. It is kept inside the event
        data, not fetched when printing, so it prints with no connection and goes with the dataset to another laptop.
        A picture saved before this change was already black and white; choose it again to get the colour back.
        Because the whole dataset is re-sent on every save, a picture that can't be made small enough (about 66 KB) is
        refused. If a picture can't be loaded when printing, a red message says so and the slip prints without it.</p>
      <p>Each picture has its own <strong>Don't print</strong> tick box beside its Remove button, and the boiler-plate text has one under its box. A ticked item is left
        off everything printed or published: the splits slips, the published results and (for the text) the prize list. The picture or text stays saved, so
        unticking brings it straight back, which is handy for dropping one sponsor from a slip without deleting it. All start unticked. The organisation name is not affected.</p>
      <p><strong>Boiler-plate Text</strong> is free text for things like a thank-you or where results will be published. It
        is printed at the foot of the prize list and the published results (and on the splits slips once they exist). It is
        plain text, with no formatting except that a blank line starts a new line, so a line break on its own just runs the text
        together. Anything like &lt; or &amp; prints exactly as typed.</p>
    </details>
    <details><summary>Race Mode: Solo, Pairs or Handicap</summary>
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
    </details>
  `,
  'view-pre-entries': `
    <p>Import a pre-entry list from a CSV file. Pre-entered competitors can have their details pre-printed on entry forms from the <strong>Paperwork</strong> page.</p>
    <p>Pre-entries can be imported from any source that provides the minimum information required for entries,
        the minimum is: entrant number, first name, last name, gender and date of birth (SI Entries and Entry Central, at least, meet this requirement).</p>
    <p>The <strong>Data</strong> tab shows the imported list. After an import, the <strong>Issues</strong> tab lists any
        problems found in the imported rows (the row number, the name and what is wrong) so you can fix the source file and
        import it again. <strong>Clear All</strong> removes every pre-entry.</p>
    <p>Pre-entries are personal data, so they are only ever shown to the race's owner and to admins. Anyone else who opens
        the race — even a public one — sees an empty list, and copying someone else's race with <strong>Copy</strong> on the
        Datasets page leaves them behind, so import them again in the copy if you need them. (Your own copy of your own
        race, and <strong>Save As</strong>, keep them.)</p>
  `,
  'view-forms': `
    <p>The <strong>Paperwork</strong> page provides facilities to print all the pre-race paperwork. When the print dialog opens, set <strong>Margins to None</strong> —
        the app controls the whole layout, and any other margin shifts the content on the page.</p>
    <details><summary>Entry forms</summary>
      <p>Use <strong>Print Blank Entry Forms</strong> to generate one A4 page containing two entry forms, 
        print that as many times as required then guillotine into A5 sheets with one form per sheet.
        These are for solo races. Use <strong>Print Blank Pairs Entry Forms</strong> for pairs races.</p>
      <p>Use <strong>Print Pre-Entry Entry Forms</strong> to generate multiple A4 pages with filled in entry forms, one for each pre-entry.
        They are generated two per A4 page in alphabetical order of surname in such a way that guillotining the whole 
        printed stack into A5 sheets maintains the order when the two half stacks are combined.
        These are for solo races. Use <strong>Print Pre-Entry Pairs Entry Forms</strong> for pairs races.</p>
      <p>The blank entry forms and the pre-filled ones have identical format and comply with FRA guidelines for both senior and junior races.</p>
      <p>Every entry form (solo, pairs or handicap) has a <strong>Predicted Time</strong> box next
        to the Full Name line — always blank, even on a pre-filled pre-entry form. It's only
        relevant for a <strong>Handicap Race</strong> (Event Settings), where the runner writes
        their own predicted finish time there by hand at registration; it can simply be ignored
        for any other race mode, so there's no need to stock separate forms per mode.</p>
    </details>
    <details><summary>Helpers list, finish sheets, number matrix and bibs</summary>
      <p>Use <strong>Print Helpers List</strong> to print a form intended to be given to the RO to record the names and roles of helpers. 
        They can be later registered as helpers for the race and thereby acknowledged in the results.</p>
      <p>The <strong>Finish Sheets</strong> report is intended to be given to finish funnel marshals to record bib numbers as entrants cross the finish line.
        This is not necessary if dibber timing is being used but is useful as a backup (should SI Timing fail).
        The senior and junior sheets are identical, just a different number of pages created to cover the entry limits.</p>
      <p>The <strong>Number Matrix</strong> report is intended to be given to an on-course marshalls to check off runners as they pass a CP. 
        Bib numbers are always allocated sequentially, so this makes it easy to check for missing runners.</p>
      <p>The <strong>Print Bibs</strong> button allows you to print two A5 landscape numbers per A4 sheet, for use when the RO forgets to get bibs.</p>
    </details>
  `,
  'view-entries': `
    <p>Add competitors as they register on race day. 
        Bib and dibber numbers are assigned automatically starting from the <strong>first bib number</strong> and <strong>first dibber number</strong>
        as set in Event Settings. Dibbers are only assigned if dibbers are being used for the course. 
        The course (Seniors or Juniors) is auto assigned according to the entrant category. The category is auto calculated from gender and date of birth.</p>
    <p>The form is designed to be used with a keyboard for very fast entry, typing a pre-entry number will auto-fill the rest of the form, 
        typing a name that has been seen before will do the same, then just pressing return (or enter) will add the entry. 
        The form will auto reset for the next entry.</p>
    <p>In all cases, when starting a new entry, typing a number or a name will do the appropriate thing, no need to tab to a specific field.</p>
    <p>Use <strong>Export to SI</strong> to create a CSV file in a format that can be imported into SI Timing. This is only relevant when using dibber timing.</p>
    <p><strong>Clear All</strong> removes every entry and should only be used to start over.</p>
    <details><summary>Pairs races</summary>
      <p>If you have enabled pairs in the event settings, this form will show a <strong>Type</strong> field that is either <strong>- Solo</strong> or <strong>= Pair</strong>.
        Typing '-' or '=' will change the selection.</p>
    </details>
    <details><summary>Handicap races and start slips</summary>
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
    </details>
  `,
  'view-helpers': `
    <p>Record officials, marshals and volunteers. Helpers can appear in the results report as an acknowledgement of their contribution to the event.</p>
    <p>As with entries, typing a name that has been seen before will autofill the rest of the form.</p>
    <p>Assign a <strong>role</strong> to each helper (e.g. Timekeeper, Marshal) so the report shows who did what. Roles are managed on the Roles page. If the text you type in the role
        field is only the start of more than one existing role (<em>RE</em> for Registration and Results, say), it may be
        unfinished, so you are asked whether to add it as a new role; answering <strong>Cancel</strong> puts you back in
        the role field with the text still there.</p>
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
    <details><summary>Deleting a line, or just its time</summary>
      <p><strong>Del</strong> asks whether to delete <em>This line only</em> or <em>This and all below</em>. A tick box says whether the bib(s)
        go too. When the line has a time the box starts <strong>unticked</strong>: only the time(s) are cleared, the bib(s) stay and Time mode
        will ask for those times again, which is what you want after a mistyped time. A line with no time (blank; a <strong>-</strong> skip mark
        counts as a time) starts <strong>ticked</strong>, so the bib is deleted. Tick or untick the box to do the other thing.</p>
    </details>
    <details><summary>Ignore (an accidental stopwatch trigger)</summary>
      <p>If the stopwatch was triggered by accident, record the <strong>Ignore</strong> special code at that point in finishing order.
        The stopwatch still logged a split for it, so Ignore takes a time like any other line: Time mode stops on it and asks for the time shown against that split
        (enter <strong>-</strong> to skip it if you do not have one). The Ignore line is then left out of the results.</p>
    </details>
    <details><summary>The Clock record (Bib No. 0)</summary>
      <p>One particular special code is always present as Bib No. 0 - <strong>Clock</strong>: This specifes the time reference for all other times.
        If a stopwatch is being used in a conventional way the time associated with this record is 0. 
        If the stopwatch was started late (after runners had already started) the time specifies how late (up to an hour).
        If the stopwatch is being used in <strong>time-of-day</strong> mode the time specifies the time of day the stopwatch was started. 
        All later times are then interpreted as time-of-day rather than split times.</p>
    </details>
    <details><summary>Entering times quickly</summary>
      <p><div>
        This form, like entries, is very keyboard-centric.
        In particular, when <strong>entering a time</strong>, it can be done by:
        <ul style="margin-left:2em">
            <li>entering 3 numbers: hours and minutes and seconds with anything in between (space is easiest),</li>
            <li>or by 2 numbers: minutes then seconds, in this case the hours is inherited from the previous time,</li> 
            <li>or by 1 number: seconds, in this case the hours and minutes are inherited from the previous time.</li>
        </ul>
    </div></p>
    </details>
    <details><summary>Early or late starters, and retirees (DNF)</summary>
      <p>If an entrant started early or late, record their individual start time by entering their BIb No and 
        checking the <strong>This is a start event</strong> option before pressing return. 
        This adds a special record where its time will be interpreted as the time the entrant actually started. 
        A subsequent finish record is also required, their elapsed time is then calculated as the difference.</p>
      <p>An entrant can also be marked as <strong>DNF</strong> (did not finish) by entering their Bib No and 
        checking the <strong>This is a retiree</strong> option before pressing return. 
        This adds a special record that indicates the entrant has finished but is excluded from the results (except as a DNF).
        These records do not get a split number.</p>
    </details>
  `,
  'view-safety': `
    <p>In the <strong>Outstanding</strong> tab, shows all entrants who have <strong>not yet been recorded as finishers or retired</strong> —
        plus any bib a phone or the stopwatch has actually recorded (a checkpoint sighting, a Start, anything) that doesn't
        match anyone in Entries at all, highlighted the same way as the other tabs (see below): whoever recorded splits
        under that bib is genuinely out on the course, registered correctly or not, and this app has a duty of care to
        keep tracking them until they're accounted for rather than letting a typo make them invisible.
        Use this at the end of the race to confirm that everyone is accounted for.</p>
    <p>When the list is empty, all entrants have either finished or been marked as DNF. The other tabs are <strong>Retirees / DNFs</strong>, <strong>Finishers</strong>, <strong>Early Starters</strong> and
        <strong>No-shows</strong>, and the Outstanding list is split into <strong>Seniors</strong> and <strong>Juniors</strong>.</p>
    <details><summary>Times shown on this page</summary>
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
    </details>
    <details><summary>Retirees / DNFs tab</summary>
      <p>The <strong>Retirees / DNFs</strong> tab shows <strong>Where</strong> and <strong>When</strong> for the
        last place each runner was known to be: the last checkpoint (CPn) they were seen at and the time of that
        sighting, as described above. The sighting can come from a phone or, on a Dibbers course, from the SI results (SI's last control for
        them, counted as a time of day from their start); where both have one, the later is used. A runner who retired at
        a checkpoint shows that checkpoint and the time the retirement was recorded. If they were never seen at a
        checkpoint, Where is <em>Finish</em> with whatever time was recorded for the retirement (a manual retirement may
        have none). Both are blank when there's genuinely nothing to show.</p>
    </details>
    <details><summary>No-shows tab</summary>
      <p><strong>No-shows</strong> lists pre-entries who never turned up — a pre-entry that no race-day entry is linked to.
        When someone with the same name (and the same date of birth, if both are known) <em>did</em> enter on the day without linking
        their pre-entry, the row is highlighted and <strong>On-day bib</strong> shows the bib they were given, so they are probably the
        same person rather than a genuine no-show.</p>
    </details>
    <details><summary>Highlighted rows</summary>
      <p>A row highlighted in the <strong>Outstanding</strong>, <strong>Retirees / DNFs</strong>, <strong>Finished</strong>
        or <strong>Early Starters</strong> tabs means a phone recorded that bib but it doesn't match anyone currently
        in Entries —
        a typo on the device, or someone genuinely not yet entered. It's shown here anyway (a real sighting is
        worth knowing about for safety purposes) rather than silently dropped, and it's ignored on the Results &amp;
        Prize List page until the bib is corrected or added.</p>
    </details>
    <details><summary>Bibs recorded by more than one source (yellow banner)</summary>
      <p>A yellow banner above the tabs lists any bib recorded by more than one source — SI Results, the
        stopwatch/manual Finishers list, and Mobile Files' Update Progress — including one source saying Finish
        while another says retired/DNF for the same bib, not just two sources disagreeing on the time. One source
        is used (SI, then Finishers, then Mobile Files) and the others are ignored, so this bib appears in exactly
        one of the Finishers/Retirees tabs below, never both; see the Results &amp; Prize List page's own help for
        why that order, and its own copy of the same banner. An early/late start recorded by both the stopwatch/
        manual Finishers list and Mobile Files for the same bib is flagged the same way — there's no SI side to a
        Start record, so it's just those two, stopwatch taking priority — even when they happen to agree on the
        time, since a bib genuinely shouldn't be independently timed twice with nobody the wiser.</p>
    </details>
  `,
  'view-si-results': `
    <p>Import finish times from an SI Timing (processable) results export with <strong>Import SI Results CSV</strong>. The import matches competitors by bib number.
        The <strong>Data</strong> tab shows what was imported; unmatched records and other errors can be seen in the <strong>Issues</strong> tab.</p>
    <p>Run this <strong>before</strong> to populate the <strong>Results & Prize List</strong> page.
        You can re-import if more data arrives later. <strong>Clear All</strong> deletes every imported SI result.
        SI results are only used for a course whose Event Settings timing method is <strong>Dibbers</strong>; for a Stopwatch or
        Beacons course they are ignored.</p>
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
    <details><summary>Seniors, Juniors and Handicap races</summary>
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
    </details>
    <details><summary>Splits tab</summary>
      <p>The <strong>Splits</strong> tab lists each finisher with <strong>Pos</strong>, <strong>Bib</strong>,
        <strong>Name</strong>, <strong>Club</strong> and <strong>Cat</strong>, then one column per control — the
        cumulative time above, the leg time since the previous control below — and <strong>Finish</strong>, with the total
        race time above and the last leg below. The controls come from the SI results or from the phones' checkpoints,
        never both: a race that has SI split times shows the SI columns only, and the phones' checkpoint columns are not
        repeated after them. The Club column is kept narrow and wraps a long club name onto a second line.
        Runners who retired, and runners a phone has seen at a checkpoint who haven't finished yet, are listed too. Its
        <strong>Export CSV</strong> and the published results both include it.</p>
    </details>
    <details><summary>When sources disagree</summary>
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
    </details>
    <details><summary>Export, print and publish</summary>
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
    </details>
  `,
  'view-people': `
    <p>The master database of competitors. Records here can be persisted between events so names,
        clubs and other relevant information accumulate to facilitate auto-complete during entry registration.
        You can search, add and edit people directly on this page. In a row you are editing, press <strong>Enter</strong>
        to save it or <strong>Escape</strong> to cancel (the same on a club's member list), so the Save and Cancel buttons,
        which can scroll out of sight in a narrow window, are not needed.</p>
    <p>People are also added automatically when a new name is entered during race-day registration.</p>
    <details><summary>Finding people</summary>
      <p>Type in the filter box to narrow the list by name or club. Tick <strong>Show banned</strong> to list only the people
          currently banned from competition (a banned person is marked <em>(banned)</em> wherever they appear in the list).
          <strong>Show All</strong> clears the filter and the banned filter.</p>
    </details>
    <details><summary>Tidying the list: duplicates, merging and removing</summary>
      <p>Use <strong>Find Duplicates</strong> to identify likely duplicated records and merge them —
          it asks whether to match <strong>Fuzzy</strong> (also catches near-misses, like a typo'd
          letter) or <strong>Exact</strong> (names identical once case and punctuation are
          ignored, nothing more).</p>
      <p>Use <strong>Merge...</strong> to merge people from another dataset into the list here.</p>
      <p>Use <strong>Remove Old…</strong> to clear out people who haven't raced or helped for a while: it asks for a date and
          then offers to remove everyone last seen before it, including anyone who has never been seen at all, telling you how
          many first. To remove particular people, tick the box at the start of their rows and press
          <strong>Remove Selected</strong>. <strong>Clear All</strong> deletes the whole list. None of these can be undone.</p>
    </details>
    <details><summary>Importing and exporting</summary>
      <p><strong>Export CSV</strong> saves the people list as a spreadsheet. <strong>Import CSV</strong> adds new people and
          updates ones already there; the file needs at least <em>name</em>, <em>gender</em> and <em>dob</em> (or
          <em>Date of Birth</em>) columns.</p>
    </details>
  `,
  'view-clubs': `
    <p>The master list of clubs used for auto-complete during entry.
        Clubs are extracted from the people list, you can also manage them here.</p>
    <p>The <strong>Clubs</strong> tab lists every club with how many people belong to it. The <strong>Members</strong> tab lists the
        people in whichever clubs you have selected on the Clubs tab.</p>
    <p>To tidy up club names, use <strong>Find Duplicates</strong> to pick out names that look like the same club (for example
        different spellings), or select clubs yourself, press <strong>Merge Selected…</strong>, type the name to merge them into
        (an existing club or a new name) and press <strong>Merge</strong>. Every person in the selected clubs is changed to the
        new name.</p>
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
        <strong>Last Used</strong> is set the moment a beacon is allocated to an entry, before any phone has reported on it.
        <strong>Status</strong> (<em>Issued</em>, <em>On-course</em> or <em>Returned</em>) and <strong>As At</strong>,
        <strong>Battery Level</strong>, <strong>Total Hours</strong> and a refreshed <strong>Last Used</strong> are then kept
        up to date automatically each time <strong>Update Progress</strong> runs on the Mobile Files page, from the beacon
        records in the selected device files. A battery level below the low battery threshold, set on the Mobile Files page's
        Beacons tab, is highlighted. Status can also be corrected by hand when editing a beacon.</p>
    <p>Use the <strong>Add Beacon</strong> form to register a new beacon — it defaults Owner, Date Acquired and
        Notes from the last one added and suggests the next number, so pressing Enter (or Add Beacon) repeatedly
        adds a whole batch quickly.</p>
    <p>Use <strong>Import CSV</strong> to import a beacon list, new numbers are added, existing ones are updated.
        The CSV must include at least a "Number" column.</p>
  `,
  'view-categories': `
    <p>The <strong>FRA</strong> (5-year age groups) and <strong>WFRA</strong> (10-year age groups)
        tabs show the built-in schemes (read-only). Select either scheme in Event Settings to use it.</p>
    <p>Use the <strong>Custom</strong> tab to define your own categories — press <strong>Load FRA Preset</strong> or
        <strong>Load WFRA Preset</strong> to copy a built-in scheme in as a starting point (this replaces anything already in the
        custom list), then edit freely, adding lines with <strong>Add Row</strong>. <strong>Import CSV</strong> and
        <strong>Export CSV</strong> move the custom list to and from a spreadsheet, and <strong>Clear All</strong> deletes it.
        Select <em>Custom</em> in Event Settings to activate your custom list.</p>
  `,
  'view-roles': `
    <p>The list of helper roles (e.g. Timekeeper, Start Marshal, Registration).
        Assign roles when recording helpers on the Helpers page so the helpers report shows who did what.</p>
    <p>The <strong>Custom</strong> tab is your own list: use <strong>Add Role</strong>, <strong>Import CSV</strong> and
        <strong>Export CSV</strong> to manage it, <strong>Reset to Built-in</strong> to restore the default roles, or
        <strong>Clear All</strong> to empty it. The <strong>Built-in</strong> tab shows the default roles (read-only).
        Add roles here before recording helpers, or type them directly into the helpers form.</p>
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
    <details><summary>The cards on this page</summary>
      <p>The page is made of cards, depending on whether you're signed in:</p>
      <p><strong>Account</strong> (top-left) — sign in, create a free account, or
        <strong>Continue without signing in</strong> to work purely locally with no server at all
        (use <strong>Export</strong>/<strong>Import</strong>, top of the page, to save/restore a local
        JSON snapshot in that mode). Creating an account asks for the password twice —
        <strong>Confirm password</strong> has to be retyped by hand, pasting into it is deliberately
        blocked, so a copy-paste slip can't sail through both fields unnoticed. Five wrong passwords in a row
        pause sign-in for that account, from that computer, for a minute. Every password field
        has a small eye icon to reveal what you typed. If your login expires while you're working, the header dot reads <em>login expired</em> and a <strong>Re-sign In</strong> box appears at the top of this
        page — enter your password there to sign in again. Admin accounts get an extra
        <strong>Users</strong> section here listing every account, with per-user buttons to
        grant/revoke admin and delete accounts, plus an <strong>Add user</strong> form (same
        double-entry password check) to create one directly without them signing themself up.</p>
      <p>When not signed in you'll see just the login panel: sign in to an existing account, create a
        new one (free, no catches), or select <strong>Continue without signing in</strong> to skip
        accounts entirely and work purely locally via Export/Import.</p>
      <p><strong>Field-Use Testing</strong> — a <strong>Hide Server</strong> toggle that simulates the
        server being completely unreachable, exactly as it would be out on the course with no
        signal. Use it to check that offline behaviour (cached data, the local sync queue, connecting
        while offline) works the way you expect, without needing to actually lose signal.</p>
      <p><strong>This Device</strong> — settings for this browser only, never saved in a dataset. <strong>Lock zoom</strong>
        blocks accidental zooming (keyboard, mouse wheel, touchpad or touchscreen pinch). Ctrl+0 still resets to 100%.</p>
    </details>
    <details><summary>Your Datasets list</summary>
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
    <p>Loading a dataset (connecting to one, switching, or importing a state file) replaces everything
      with that dataset's own contents, so nothing of the previous one carries over. A setting the
      dataset doesn't have, such as logos on an older race, comes back blank. Text half-typed into the
      Entries, Helpers or Finishers form is dropped, and any Mobile Files ticked for the previous dataset
      are unticked. Reloading the page keeps your ticked files.</p>
    </details>
    <details><summary>Creating datasets</summary>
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
      <p>A race's pre-entries are personal data, so only its owner or an admin can load them. Other users can open or Copy a
        public race but never get its pre-entries.</p>
    </details>
    <details><summary>Connect, Rename, Copy and Delete</summary>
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
    </details>
  `,
  'view-mobile-files': `
    <p>Lists the timing data uploaded from the <strong>RaceMaster Mobile</strong> Android app, split across four tabs:
        <strong>Devices</strong> (one row per physical phone), <strong>Progress</strong> (one row per entry),
        <strong>Beacons</strong> (the beacon fleet for this event) and <strong>All Files</strong> (everything stored on
        the server). You see your own uploads; admins see everyone's. Click a heading below to open that part of the help.</p>
    <details><summary>Connecting to phones (WiFi)</summary>
      <p><strong>Scan for phones (WiFi)…</strong> finds the phones running RaceMaster Mobile that are reachable through a WiFi dongle plugged
        into this laptop and pulls their history — no internet needed, for use out on the course, and it works in any browser. The button opens a dialog that explains the set-up (the dongle as a
        hotspot on an unusual subnet, <strong>192.168.77.x</strong> by default, handing out addresses in a small range such as
        <strong>100–120</strong>; each phone joined to it with the RaceMaster app open and its WiFi server on) and asks for an <strong>Address</strong> (the dongle's own, <strong>192.168.77.1</strong> by default — only its first three numbers are used, the last is ignored) and the range of last numbers to scan. What you enter is remembered for next time; <strong>Reset to defaults</strong> puts the defaults back. <strong>Scan</strong> tries each address in turn, echoing
        the one it is on and listing each phone as it answers; <strong>Stop</strong> ends it early. You can <strong>Add</strong>
        an address by hand, or <strong>Remove</strong> a phone, before <strong>Confirm</strong> puts the list on the Devices tab
        (<strong>Cancel</strong> discards the session's changes), so scanning again just refreshes the same list. Confirm also
        tells each phone on the confirmed list — added ones included, removed ones not — which race is loaded here. No token needs typing: a phone's pairing token follows from its name, so an
        older build of the phone app that does not give its name cannot be used. The scan needs popups allowed for this site. While it
        works (scanning, and again on Confirm) it opens one small window that says what it is doing and may flicker as it checks
        each address — keep it open, minimise it if you like, but don't close it or the scan stops; it closes itself when done.
        Each phone you connect also has its own window (keep those open, minimised is fine; closing one disconnects that phone).
        Each address gets about a second to answer, so a range of 21 takes under half a minute.</p>
      <p>Phones found sit on the <strong>Devices</strong> tab, even before they have any data. Each has a <strong>Connect</strong> button
        that opens its WiFi link — any number can be connected at once, each with its own window and its own timer — and a connected
        phone has a <strong>Disconnect</strong> button that drops it. Those two buttons are the only way a phone is connected or
        disconnected: the row's tick box just <strong>selects</strong> the device for Update Progress and has nothing to do with the
        link, so a phone can be connected without being ticked and ticked without being connected. Nothing reconnects a phone for you —
        after a page reload or an app update you press <strong>Connect</strong> on the rows you want (a browser only lets a page open a window
        in response to a click, one per click). A phone's row says <strong>● WiFi connected</strong>, <strong>⚠ WiFi not responding</strong>
        if a ping gets no answer, or <strong>○ WiFi, not connected</strong>. A phone with no file yet has nothing to tick: its tick box
        is greyed out until its first data arrives. Closing a phone's window also disconnects it. Beside the Scan button each connected phone has its own two-part line:
        <strong>N pings</strong>, then <strong>Last seen HH:MM:SS</strong> with what came back. It pings and pulls on a timer — the <strong>Poll phones every (seconds)</strong> setting (see Page options). A phone with the newer RaceMaster Mobile build also tells this page the moment it
        records something, so a bib closed on a Close phone is stored here, and its splits slip printed, straight away even with no server to reach (the server copy follows in the background); the timer is then only a backstop, and an older phone is simply polled. Data
        pulled goes to the server, or is kept in this browser as <strong>pending upload</strong> if it's unreachable, until you push it (or discard it) once you're back in signal; it also
        syncs phones a Mule is relaying, delivers Progress to them, and tells each connected phone which race is loaded here.
        A big backlog on a phone is pulled a page at a time, each page sent on to the server before the next is asked for, so a
        weak link that drops part-way keeps the pages already done. A phone that hasn't sent anything yet has no View/Raw and
        isn't used by Update Progress. If a phone's address has changed (the dongle hands out addresses as phones join), connecting
        fails — scan again.
        <strong>Connection logging</strong> (see Page options) covers it too.</p>
    </details>
    <details><summary>Devices tab — reading the columns</summary>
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
        an error: relocating stays the same file, marked by a move you can undo if it was a mistake.</p>
      <p><strong>Last Seen</strong> is the time of the newest line in the device's own history — every phone writes a
        Ping heartbeat when it has nothing else to record, so this stays current for as long as the phone itself is
        alive, and goes stale when it isn't, even if a Mule is still relaying its old data. A device that is in more than
        one race shows the newest line from any of them, so a phone that has moved on from an old race, or whose old
        race is stale, still reads as alive while its Pings arrive in the new one. A Mule that is connected
        over WiFi shows the later of that and the last time this browser heard from it, so a Mule with no file of
        its own still shows when it was last seen. <strong>Last Update</strong>
        is the newest genuine entry (Pings don't count), across every line on the device, not just what's currently
        visible. <strong>Via</strong> says how this browser can reach the device <em>right now</em> — <em>WiFi</em>
        while it has a working WiFi link to the phone itself, the Mule phone's own name while that Mule is
        connected and relaying it, <em>Server</em> when neither is true. A device reachable more than one way
        lists every way, e.g. <em>WiFi, zingy-brook</em>. It never shows an earlier connection: when a link
        drops or a Mule stops carrying the device, it leaves the list. A phone that is
        acting as a Mule gets a <strong>mule</strong> mark beside its name — when other rows show its name in Via,
        or its WiFi connection shows it has no race of its own or is relaying other phones (then the mark also says how
        many devices it is carrying).</p>
      <p><strong>Started At</strong>, shown the same dd/mm/yy hh:mm format as Last Seen/Last Update, is when this
        device most recently went active — its latest ModeStart marker (written the moment Bibs/Checkpoint or Time
        mode is actually chosen) — so at a glance you can confirm every station is actually set up and running, not
        just that a file exists for it.</p>
      <p><strong>View</strong> shows the Bibs and Time entries side by side, aligned by split number, with the location
        and each entry's time-of-day, for whichever location was chosen (or the device's only one, if there's just one) — if the device has recorded at
        more than one you're asked which before it opens.
        <strong>Raw</strong> shows every field of every line exactly as stored, with nothing filtered or folded —
        useful for troubleshooting, and always covers every location. Deleting a device's file is done from the <strong>All Files</strong> tab now (see below),
        not here.</p>
    </details>
    <details><summary>Adopting a phone, and deleted races</summary>
      <p><strong>Adopting a phone.</strong> A phone set up without the real race name (it defaults to
        <em>unknown-yy-mm-dd</em>) is brought into the current race by ticking its row. Ticking a row whose race isn't
        one of this event's own (derived from Event Settings' name and date, one per course in use — you're asked which
        course when there's more than one) adopts it: the adoption is written to the server next to that phone's file,
        and delivered over WiFi when connected. The phone picks it up over the server within about 30 seconds, or
        via a Mule that can see it, and renames its race to match; until it does, the row shows <strong>→ race</strong>,
        and it already counts as part of that race for Update Progress. Once the phone's data arrives under the real race,
        its old file is removed and the tick moves across with it. Unticking an adopted row that hasn't renamed yet
        cancels the adoption. If this browser can't reach the server, the adoption is kept here and sent when it can —
        and a Mule that can reach the server records it on this browser's behalf.</p>
      <p>A race deleted on the phone itself disappears from here too — the phone replaces it with a deletion marker that
        reaches the server (and every Mule) like any other data, and the server then refuses any older copy a Mule may
        still be holding, so it can't reappear.</p>
    </details>
    <details><summary>Update Progress and Clear Progress</summary>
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
      <p>Use <strong>Clear Progress</strong> to delete the finishers list and all checkpoint data without selecting or
        recomputing anything — this also clears their effects everywhere else that reads them, e.g. Safety Check's
        finished/outstanding counts and "Last CP" hint — and re-locks Auto-update progress above, the same as a
        failed Update Progress attempt would.</p>
    </details>
    <details><summary>Auto-update progress</summary>
      <p>Tick <strong>Auto-update progress</strong> to also re-run it right here, the moment a ticked file's data
        changes from any source — a phone pull (whether from the background poll or a manual Refresh),
        Refresh, Push, Discard, or the live server connection described under Staying in sync — rather than only when the Results page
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
    </details>
    <details><summary>Closing a runner, splits slips, Count and Grant</summary>
      <p>The <strong>Close bib</strong> box at the top of the Progress tab closes a runner by hand. Type a bib number: the
        list scrolls to it as you type, and a complete number highlights its row and enables the buttons that apply.
        <strong>Close</strong> closes a runner who is not closed yet, <strong>Re-print</strong> prints a closed runner's
        splits slip again, and <strong>Unclose</strong> takes a close back. A runner is also closed when the Close phone
        closes their beacon. A closed runner who has no finish recorded is a <strong>DNF</strong>.</p>
      <p>A splits slip lists the runner's start and finish times and each checkpoint with its elapsed time and leg. The
        times are the phones' only: SI results arrive after the event, so they are never used on a slip. The foot of
        the slip has the same "Generated by RaceMaster" line as the published results (plain text on paper). The
        start shown is the runner's own recorded start (an early or late starter), else the mass start a phone
        recorded for their course (a Seniors, Juniors, Male or Female marker), else the start time in Event Settings. In a Stopwatch race
        a recorded start is the Time phone's start plus the time it allocated to the split the Bibs phone marked. It is the same
        start the Progress tab's <strong>Start</strong> column shows, where a start taken from Event Settings (nothing was recorded)
        is in grey.</p>
      <p>A checkpoint a runner has no time at, though they went on past it, shows as <strong>???</strong> with a line saying
        why, until the phones at that checkpoint have been heard from after the moment the runner would have been there. Until
        then it may be a miss, or the checkpoint's data may just not have reached this computer yet, so the slip gives the
        runner the benefit of the doubt (and may differ from the final results). The moment is estimated from the runners who
        reached the previous checkpoint at a similar time: if the runner kept the same gap to them, that is when they should
        arrive. A grace of half those runners' own time over the stretch is added (so a runner who has slowed badly isn't marked
        as having missed it), and it never waits past the runner's next recorded time. If the others have arrived and the runner
        has not by then, it is likely missed. Without any of them recorded at the checkpoint yet, halfway between the runner's own
        times either side is used. Once the checkpoint's phones have
        been heard from past it a real miss is left off the slip, as is a checkpoint a DSQ names in its reason. Pressing Re-print
        after the data arrives gives the settled slip. How recently each checkpoint was heard from is kept on this computer and is
        cleared with the progress data.</p>
      <p>Tick <strong>Print splits</strong> on the computer with the thermal printer and a splits slip prints as each runner is
        closed, whether by hand or by the Close phone (a late finish after a DNF slip means pressing Re-print). It is
        off by default so only that one computer prints, and ticking it never prints runners who were already closed.
        It needs the phones linked over WiFi to see closes as they happen, and Chrome's silent printing for no print
        dialog, as for the start slips.</p>
      <p>A <strong>Count</strong> button in the Counted column counts a runner's beacon by hand, for a late starter who turned up after the
        Count phone had gone. With a course defined, a missing checkpoint a runner has plainly skipped (they have
        finished, or been seen further on) shows a <strong>Grant</strong> button: it counts that checkpoint as visited
        without a recording, for when the phone missed them. A granted checkpoint shows Granted with
        <strong>Revoke</strong> to take it back. Counts, closes and grants are kept when Update Progress is run again.</p>
    </details>
    <details><summary>Progress tab and the progress log</summary>
      <p>The <strong>Progress</strong> tab shows one row for every entry — BibNumber, Name, Category, Course, Start (the
        runner's own recorded start if they had one — an early/late start — else the mass start a phone
        recorded for their course, else the start time in Event Settings, shown in grey as it was not recorded; in a Stopwatch race a
        recorded start is the Time phone's start plus the time it allocated to the split the Bibs phone marked), FinishTime (the raw, unadjusted
        value — the adjusted race time is on Results &amp; Prize List, not here), and one column per checkpoint actually
        selected — pre-populated straight from this dataset's own Entries the moment a bib exists, with no button to
        press and no need for a mobile file to have been synced yet: this is what lets a phone in Bibs or Checkpoint
        mode know which bib belongs to which course before registration has even closed. Start/FinishTime/checkpoint
        columns then fill in from the most recent <strong>Update Progress</strong> run, same as before. Sorted by bib
        number, not position — this tab has no notion of finishing position, only Results &amp; Prize List does. A bib
        seen only at a checkpoint, with no finish yet, still gets its own row with a blank FinishTime — that's the
        safety-relevant case.</p>
      <p>The Progress tab is phone data only. <strong>SI Results</strong> are imported after the event, so they never appear
        here, and SI results are only used at all for a course timed with <strong>Dibbers</strong> (Results &amp; Prize List, its Splits
        tab and Safety Check); for a Stopwatch or Beacons course they are ignored.</p>
      <p>This table is also stored on the server as the race's <strong>progress log</strong>, split by course — one
        log per course's race, kept alongside that race's device files, each carrying only that course's own rows. It
        is an append-only list of changes (a record per change, written by this browser) rather than one file that
        gets rewritten, so only what's new ever needs sending. A course's race folder is named
        <em>&lt;event&gt;-&lt;course&gt;-yy-mm-dd</em> from the Event Settings name and date — the name a phone uses when it
        picks this race from its own server scan, or when it's adopted into it. Kept up to date within a couple of seconds
        of any relevant edit (an Entries change, or an Update/Clear Progress run), and it keeps working with no
        server — changes made offline are sent once it's reachable again. Fetching it needs a sign-in, and it
        deliberately carries only bib number, name, course, category, beacon and timing data — never anything else
        from an entry (no DOB, club, or contact details).</p>
      <p>A phone doesn't need to wait for the server to hand it this — it can be given the same Progress data directly,
        two ways. Whenever the Mobile Files page is <strong>connected to a phone</strong> over WiFi, the web
        app delivers its own already-loaded Progress to that phone over that same connection, in small pages starting
        from whatever the phone says it already holds, so a dropped link just resumes where it left off — but only
        when that phone's own race matches the one loaded here (or it's being adopted into it); a phone that
        already has everything is skipped, so this costs nothing once everyone's caught up. A phone reachable only
        through a Mule is sent its Progress the same way, relayed. A phone with its own network access can also fetch
        it directly from the server (authenticated, the same way its other syncing already is), page by page, without
        needing a connection to this page at all.</p>
    </details>
    <details><summary>Beacons tab</summary>
      <p>The <strong>Beacons</strong> tab tracks the beacon fleet for this event: one row for every beacon that has been allocated to
        an entry on a course timed by beacons, showing its <strong>Status</strong>, <strong>As At</strong> (when that
        status began), <strong>Battery</strong>, <strong>Last Used</strong> and <strong>Owner</strong>. A beacon moves
        through three states: <strong>Issued</strong> once allocated, <strong>On-course</strong> once a phone in Count
        mode has confirmed it at the pen pre-start, and <strong>Returned</strong> once a phone in Close mode has closed it
        (shown as <em>closed &times;N</em> when it was closed more than once). Status, As At and Battery are
        read from the Beacons catalogue and brought up to date by every <strong>Update Progress</strong> run, from
        the beacon records in the device files you've ticked — there is no separate report to read.</p>
      <p><strong>Low battery threshold</strong> (top of the tab, default 20%) is the level below which a beacon's battery is
        shown in red. It is saved with the event. The line under it summarises the last Update Progress run: how many
        issued beacons are still <em>missing</em> (not yet returned) and how many are <em>returned</em>, and when.</p>
      <p>A beacon that never gets a real Close report — for instance a runner who took it home and brought it back after
        the race was over — can be handled by hand: press <strong>Return</strong> on its row, check or edit the
        <strong>Date</strong>, <strong>Time</strong> and <strong>Battery</strong> it came back with (they start as now and its
        last known battery), then press <strong>Return</strong> again to confirm. It is marked Returned in the catalogue,
        and its row loses the Return button. Cancel closes the form without changing anything. The catalogue itself (adding,
        editing, importing and exporting beacons) is on the <strong>Beacons</strong> page under Data in the sidebar.</p>
    </details>
    <details><summary>All Files tab</summary>
      <p>The <strong>All Files</strong> tab lists the files actually stored on the server for you (or, if admin, everyone) —
        every device file <em>and</em> each race's progress log (one <strong>progress</strong> row). Like the other tabs it
        only has the races inside the "Skip races older than" window (the server does not even send older ones);
        tick <strong>Include files older than the "Skip races older than" setting</strong> above the table to ask for every race
        instead, which is how you find and delete old, abandoned files. That is slower, and is forgotten when you leave the page.
        This is the one place <strong>Delete</strong> lives now; it's gone from the Devices tab. A file whose race
        label is older than "Skip races older than" and that specific file has no recent activity of its own (a device
        with no recent line, or a progress log that hasn't been updated recently) is highlighted rather than
        hidden — this is judged per file, not per race, so it can disagree with a race still being visible elsewhere on
        this page: an old-labelled race with one still-active phone stays visible on Devices, but another, genuinely
        abandoned phone in that same race is still flagged here for review.</p>
      <p>Rows are sorted newest first by each file's own last activity — a device's newest recorded entry, or when the
        progress log was last updated — not by race, so the genuinely oldest files across every race sink to
        the bottom together regardless of which race they belong to. A stale row also offers <strong>Delete from
        here</strong>, alongside its ordinary Delete: this removes that row <em>and</em> every other stale row below it
        in this same newest-first order, skipping over any fresh row it happens to pass rather than stopping at it — a
        quick way to clear out a whole trailing run of old junk in one go. One confirmation lists every file it's about
        to remove before anything is deleted.</p>
    </details>
    <details><summary>Page options: Refresh, Poll phones, Skip races, Connection logging</summary>
      <p>Use <strong>Refresh</strong> to reload the list from the server and from anything already pulled locally from a phone. When phones are connected over WiFi it also pulls each of them straight away.</p>
      <p>Tick <strong>Connection logging</strong> to also log routine connection activity to the browser console — every request to the
        server (<code>[server]</code>), every call to a WiFi-connected phone and its connect/poll/progress-delivery steps
        (<code>[wifi]</code>), and the phone scan (<code>[scan]</code>). Off by default, useful
        when troubleshooting a connection problem of any kind; the setting is remembered across visits to this page. A genuine WiFi connect or pull
        failure is always logged to the console regardless of this setting; a failed server request is only logged with it ticked, since
        an unreachable server is normal out on the course.</p>
      <p><strong>Skip races older than (days)</strong> stops the app asking a connected phone for a race it's relaying on another device's
        behalf once it's this old (judged by the date baked into the end of its own race label) — no pull request is sent for it at all.
        The same cutoff also keeps a race that old from this page entirely once it's the server's own copy — the server isn't even
        asked for it — so the Devices and Progress tabs simply act as if it doesn't exist (All Files can include them on request). Neither ever applies to a race that's still genuinely active: a device's own
        currently-recorded race is never skipped, and a race fetched from the server stays visible as long as any of its
        devices has a recent entry, even with an old label — a multi-day event's label is set once on day one and never changes, so age
        alone can't tell "still running" apart from "abandoned". Defaults to 2 days and is remembered across visits. This shadows the same
        facility in the RaceMaster Mobile app itself, which stops relaying (though never stops recording) a race once it's this old.</p>
    </details>
    <details><summary>Staying in sync with the server</summary>
      <p>Independently of Auto-update progress, this page keeps itself current with the server, so a WiFi sync or
        another admin's upload shows up here too, not just something done in this browser. The server <strong>tells</strong> the page
        the moment a device file, progress, beacons or an adoption changes, over a live connection the page holds open
        (the header dot shows <strong>online</strong> while it is up). That costs next to nothing when idle — a tiny
        keep-alive every 15 seconds — and when something does change the page re-reads the listing, at most once every
        couple of seconds however busy the race. A re-read asks only for the races inside "Skip races older than" and, for each
        device file, only the records added since the page last had it, so a long race with a big file costs a few bytes to
        keep current, not the whole file each time. A race's progress is sent only as a small summary — when it was last
        generated and how many bibs it holds — and as nothing but "unchanged" while it has not changed; the full table is
        fetched when you press <strong>View</strong> on its All Files row, so even a race with hundreds of runners and a
        dozen checkpoints adds next to nothing to each refresh. If the connection drops, or a network in the middle holds it back, the
        page notices within about 35 seconds, reconnects with a growing delay, and meanwhile falls back to asking the
        server every <strong>Poll phones every (seconds)</strong> — the same setting that paces the WiFi phones;
        remembered the same way, defaults to 30, minimum 1. That fallback check is deliberately cheap: it covers only the races inside that window and costs each
        device file one timestamp comparison server-side (remembered between checks, so a file is only read when it changes), not a transfer of its actual data, and only when the
        timestamps disagree does it go on to pull the real data, the same as a manual Refresh would. While the live
        connection is up, the same check still runs as a slow backstop, every two minutes (or your setting if that is
        longer). A device that goes quiet is marked Offline by this page's own clock, with no network involved.
        Auto-update progress only decides whether that refresh also recomputes Progress unattended — it always keeps
        the tables themselves current, ticked or not.</p>
    </details>
    <details><summary>Starting a new race (Clear previous event)</summary>
      <p>This event's race(s) are activated automatically — there's no button to press. Ticking
        <strong>Clear previous event</strong> in Event Settings and saving starts a fresh progress log on
        the server for the new race (clearing any left over under the same race name) the moment it's set up, so mobile phones' own setup-time server scan can find
        and rank it right away — touches only this event's own race(s), derived the same way the automatic progress
        push is, so it can never reach a past or unrelated event's race by mistake. Which course(s) that means comes
        entirely from <strong>Event Settings</strong>, never from who's actually registered: Seniors always counts,
        and Juniors only exists as a course of its own once a junior age limit is actually set there — with no limit
        set, there's only one course, and every entry runs it regardless of its own age category. This happens
        before registration opens and before Update Progress has ever been run — unlike the background push that
        otherwise keeps the progress log up to date (which deliberately never starts one from nothing, so an idle
        dataset never leaves stray files behind), Clear Previous Event explicitly starts one. The status line
        below the buttons shows, for each course in use, whether it's currently <strong>active</strong> (progress
        for it exists on the server, last updated inside the "Skip races older than" window, shown in dd/mm/yy
        HH:MM), <strong>pending</strong> (this browser can't currently reach the server to confirm either way — see
        the header's own online/offline indicator), or <strong>not active</strong>. It's persistent, not a
        10-second toast, and updates on every refresh, since what matters is the server's own current state.</p>
    </details>
  `,
};
