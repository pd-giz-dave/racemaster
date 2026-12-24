# RaceMaster

An offline first web-based fell race management system designed to handle all aspects of running a fell race event,
from pre-registration through to final results. Will run on anything that can run a modern web browser.
Once loaded it does not require internet access to use it.

An Android companion app, [RaceMaster Mobile](https://github.com/pd-giz-dave/racemaster-mobile), lets any number of
phones time the race at the start, the checkpoints and the finish, and hand what they record back to this app.

## Features

### Before the race (internet access required)

- **Event setup** — event details, seniors and juniors start times and timing methods (stopwatch, SI dibbers, 
  bluetooth beacons), race mode (solo, pairs or handicap), prizes, the course each race follows, and printing options
- **Pre-entries** — import pre-entry data from various sources.
- **Paperwork** — entry forms for on-the-day and pre-registered entrants, bib number sheets and more
- **People, Clubs, Categories, Roles, Dibbers and Beacons** — reference lists that accumulate from race to race, so
  entry forms auto-complete for runners seen before

### On the day (no internet access required)

- **On-the-day registration** — extremely fast entrant registration for solo or pairs (as little as 3 keystrokes)
- **Helpers** — record the officials, marshals and volunteers and their roles, to acknowledge them in the results
- **Finishers** — extremely fast recording of start and finish times and positions (it can be done in real-time at the
  end of the finish funnel) or fully automatic using the companion mobile app
- **Timing** — multiple options including: stopwatch, SI Timing integration, timing from phones, and early and late
  starters
- **Race modes** — solo, pairs (two runners under one bib) and handicap races with predicted times and staggered starts
- **Juniors** — junior races can run concurrently with adult races using the same stopwatch and/or phones
- **Safety Check** — who is still out on the hill, who has finished, who has retired, who started early and who never
  turned up, with where and when each runner was last seen.
- **Course definitions** — say which checkpoints a runner must visit, in what order, including repeat visits and time
  that does not count. A missed checkpoint disqualifies the runner.

### Phones

- **Mobile Files** — pull what the RaceMaster Mobile phones have recorded, over WiFi or from the server,
  and see each phone, each runner's progress and each beacon, with its own adopt, count, grant and close controls
- **Scan for phones** — find every phone on a WiFi dongle in one go and connect with no per-phone pairing
- **Splits slips** — print each runner's splits as they finish, with the event logo, sponsor logos and your own text.
- **Race progress** — the web app sends phones the entry list so they know who to expect, and the phones' records
  flow back
- **Download Mobile App** — the Android app installs straight from the app's own menu

### After the race (internet access required)

- **SI Results** — import SI Timing results, including splits, and use them alongside the stopwatch and phone times
- **Results** — calculate, display and publish results, with splits, and print a prize list by category
- **Published results** — standalone web pages with the event branding, logos with links and your own text, 
  ready to link from your own website
- **Export/Import** — save and restore event data to/from local storage or the cloud, and export to CSV

### Working anywhere

- **Run in the wild** — configure the event with internet access then go into the wild with no internet or mobile
  signal, run the event, and on return everything auto syncs to the cloud. Printing works offline too
- **Run standalone** — will run standalone using local storage, just visit the website where the app is deployed — job
  done
- **Safe saving** — if two people change the same race the app spots the clash and shows what differs, rather than
  silently overwriting either of them
- **Keyboard friendly** — Tab, arrow keys, F6 to jump between parts of the screen and F1 for help work everywhere
- **Built-in help** — every page has a help panel, tooltips on the table columns, and a What's New page

## History

This project started as a translation of a spreadsheet used by [Mercia Fellrunners](https://merciafr.club) for 
over twenty years. It embodies all the experience of running fell races over that period, including: junior races, 
adult races, and national championship races. It has evolved considerably since being translated into a web-app.

## Status

This is an early work in progress (alpha) although, as of December 20206, it has been used by Mercia Fellrunners
for a year. Feedback welcome.
The version is shown in the app's header, and the What's New page lists what changed in each one.

## Running the App With a Local server

Requires [Node.js](https://nodejs.org/).

```bash
node server.js
```

Then open your browser at `http://localhost:3000`. The `PORT` and `HOST` environment variables change where it listens.

The app also works as a Progressive Web App (PWA) and can be installed on mobile devices.

Tests are run with `npm test` (or `node --test test/`).

## Installation

The simplest way is to deploy as a Docker container.
There is a docker-compose.yml and a Dockerfile in the project root,
it pulls a standard node image, the rest is just the files of this project.
Copy the project root to a suitable location,
edit docker-compose.yml to suit your context, and fire up the container - job done.

```bash
docker-compose up
```

The `scripts/` directory has helpers to deploy the app to a server and to copy data to and from it.

## Authentication

Users are managed via simple `users.txt`, `admins.txt` and `sessions.txt` text files in the project root.
Passwords are stored as salted hashes and session tokens are stored hashed, repeated failed log-ins are slowed down.
The first user created is an admin, thereafter new users are not admins but any current admin can grant or revoke
admin rights to others.

Only the app's own files are served, never the user files or the data directory directly.

## Data

Event data is stored as JSON files in the `data/` directory, one folder per user. A race is either private to its
owner or public. Admins can see them all.
Data also includes a 'people' database that accumulates from race to race,
allowing entry form auto-complete for entrants that have been seen before.
Data can also be exported to a CSV file for easy import into spreadsheets.

The data stored is the complete state for an event, including all results and timing data.
Re-loading it provides the opportunity to update it or just use it as an event archive. Loading a dataset starts clean,
nothing from the race you had open before is carried over.

Results are stored as HTML files in the `results/` directory as complete
standalone pages so can be easily linked to from your website or just
publish its URL anywhere.

## The Mobile App

RaceMaster Mobile is a separate Android app, in its own repository. Phones run it side by side, each logging its own
station (stopwatch, bib numbers or a relay "mule" that carries other phones' data). The web app collects what they
recorded, over WiFi or via the server, and turns it into results, safety information and splits slips.

The app updates itself from this server. Three bearer-authenticated endpoints serve the builds that the mobile
repo's `scripts/publish-app-releases.sh` put in `app-releases/` (not public, unlike `downloads/`):

- `GET /api/app/latest`: the newest published `debug` and `release` build (`versionName`, `versionCode`, `size`,
  `sha256`), with `null` for a variant that has not been published.
- `GET /api/app/whats-new?from=X.Y.Z[&to=X.Y.Z]`: the release notes for the versions after `from`, up to `to`.
- `GET /api/app/download/debug` or `/release`: the APK, streamed, with `X-Sha256`.

The server's clock is the time reference for the phones. `GET /api/ping` (no auth) also returns `nowMs`, the server's
time in ms, and the app uses it to correct its own timestamps so that all phones agree to well under a second, whatever
their own clocks say (Android itself only corrects a phone that is more than 5 s out). The host running this server
therefore has to keep its own clock NTP-synced, or every phone is consistently wrong.

A debug build is signed differently from a release one, so each variant only ever updates to its own. Copy
`app-releases/` to the server with `scripts/deploy-downloads.sh`.

## License

MIT — see [LICENSE](LICENSE).
