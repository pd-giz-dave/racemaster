# progress as per-author append-only logs

Replaces the old `progress.json` (a mutable snapshot of one row per runner). The Android app mirrors
this document in `docs/progress-log.md`; the two must stay identical in meaning.

## Why

`progress` is a derived join: the web app combines its registration entries with the times it pulled
from phones, and phones read it (who is expected, bib -> course, beacon -> bib, who started/finished).
It has to reach phones with the server off-line, through a Mule (the web app reaches it over WiFi; the Mule hands it on phone to phone). So nothing
central can number or stamp it, and a transfer has to survive a link that drops part-way.

## Model

* An **author** is one web-app instance, identified by a random `authorId` (8 hex chars).
  Each author has **its own log** per race label, numbered `lineNumber` 1, 2, 3... by the author
  itself. If an author's stored log is lost it starts a *new* `authorId`; numbers are never reused.
* Phones and the server never author progress. They store and relay the authors' logs.
* A **record** is `{lineNumber, stamp, bib, set?, clear?, remove?}`:
  * `stamp` - ms since epoch, `max(now, previousOwnStamp + 1)`, so strictly increasing per author.
  * `bib` - the runner. `bib 0` is the race header.
  * `set` - `{field: value}`. `clear` - `[field]`. `remove: true` - the bib is gone.
* **Fields**: `name category startTime finishTime beaconNumber beaconClosedAt
  beaconBatteryPercent beaconCountedAt`, one `cp<N>` per checkpoint (value is `HH:MM:SS` or `Retire`),
  and for bib 0 `raceName raceDate course timingMethod`.
* **A log is per race label, and a label is per course** (`deriveRaceLabel(event, course)`), so the
  course and its timing method are stated once in the header, not on every runner. A runner moving
  to the other course is a `remove` in one log and new facts in the other.

## Merge (the same on every replica, any order, any number of times)

For each `(bib, field)` the fact with the highest `(stamp, authorId)` wins; a winning `clear` means
"no value". A `remove` at `(stamp, author)` hides every fact of that bib with a lower `(stamp,
author)`. Per-field facts (not whole rows) so an author that simply has not yet seen a phone's data
cannot erase another author's value: absence is never a record.

## What an author writes

It compares the row it derived now with the row **it itself last emitted**:

* value new or changed -> `set` (skipped if the merged view already holds exactly that value);
* value was non-empty, now empty -> `clear` (the user cleared/deleted something *here*);
* a bib the merged view holds that its rows no longer have -> `remove` (any author's bib, not only
  its own: after a browser wipe the new author owns nothing, but the dataset is still the truth for
  who is registered);
* anything else -> nothing.

## Cursor, pages, resume

A receiver's checkpoint is a **vector** `{authorId: highestLine}`. Wire text form
`a1b2c3d4.17,e5f6a7b8.3`.

A sender serves **pages** `{author, from, upTo, records}`: for each author it holds beyond the
receiver's vector, ascending by line, whole records only, at most N records in total per reply;
`more: true` says records remain. `from` is the receiver's cursor for that author.

* **Fold on serve**: within one author a record whose every fact is superseded by a later record of
  the same author is dropped (stamps only rise within an author, so this cannot change the merge
  result). Line numbers keep their original values, so they have gaps; the cursor means "I hold the
  folded state up to here". The author's highest line is never dropped.
* **Apply rule**: a receiver applies a page only if `from <= its cursor for that author`, then its
  cursor becomes `upTo`. Otherwise it discards the page and its unchanged cursor makes the sender
  start again from there. Applying is idempotent.
* **Resume** needs no sender state: ask the receiver for its vector (`DeviceInfo`, WiFi `/status`,
  the server's reply) and send from there.

## The folded view

`foldView(state)` produces `{raceName, raceDate, timingMethod, generatedAt, entries}` where `entries`
have the old row shape minus `course` (`bibNumber name category startTime finishTime cpTimes
beaconNumber beaconClosedAt beaconBatteryPercent beaconCountedAt`); the course is in the header. `generatedAt` is the ISO time of the highest
stamp. UI code keeps reading this; only the transfer paths speak logs.

## Where each thing lives

| | Stores | Speaks |
|---|---|---|
| Web app | own log + everything it has pulled, in the browser | pages to phones (WiFi) and to the server |
| Server | `progress-<author>.json` per author, stored as given | pages, by vector |
| Phone | facts with `(stamp, author)` + a cursor per author | pages to/from peers and the web app |

Code: `js/progress-log.js` (shared by the browser and the server).

## The contract with a phone (web app -> phone, over WiFi)

What the web app sends and expects; the Android side implements the other end.

* **Reported cursor.** The phone reports `progressVector` (the `a1b2c3d4.17,e5f6a7b8.3` text, `""` when it
  holds nothing for its current race) in the WiFi `GET /api/local/status`. It
  is the vector of the race the phone is *currently* on.
* **Announcement.** The same `GET /api/local/status` reports `announcedRaces` (`[{raceLabel, raceName,
  raceDate}]`): what this browser last announced to the phone over WiFi, empty after a phone restart. The
  web app announces its loaded race(s) only when they differ from that, so an unchanged announcement is
  never re-sent on every poll. A phone that does not report the field is announced to as before.
* **Envelope**, POSTed to `/api/local/<raceLabel>/progress` as `{payload: envelope}` (or, for a device the
  phone only relays, to `/api/local/relay/progress`; phones also hand the same envelope on to each other
  over Bluetooth):
  `{ pages: [{author, from, upTo, records}], more, targetDeviceId?, targetRaceLabel?, fromRaceLabel?, targetDeviceName? }`.
  `more` says the sender has further pages for this receiver. The `target*` fields address a delivery
  at one device (a relay through a Mule) and, when `targetRaceLabel` is present, tell that device to
  adopt the race - they ride on every page and the phone applies the adoption once. An envelope with
  `pages: []` and an adoption target is the adoption signal alone, sent when nothing is held yet for
  that race.
* **Page size** per envelope: 40 records (`js/progress-delivery.js`).
* **The loop** (`deliverProgressPages`): send one envelope, re-read the phone's vector, send the next
  from there; stop when the phone's vector does not move, when it cannot be read, when nothing more is
  pending, or after 50 pages in a visit (the rest continues next visit). Nothing is assumed applied
  because a write succeeded.
* **A phone's rejection is silent**: it discards a page whose `from` is beyond its cursor for that
  author (or that fails validation) and its vector simply does not move.
* **Relay**: the web app cannot ask a relayed phone what it holds. It sends from the
  `progressVector` the Mule's relay manifest reports for that phone (`RelayManifestEntry.progressVector`)
  and, if the manifest has none, from what it last forwarded for that (Mule, phone) pair.
* **Adoption** sends from the phone's reported vector, which belongs to its old race (different
  authors), so it means "send everything for the target race".
