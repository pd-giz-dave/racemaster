'use strict';

// Which races and device files are "recent enough" to bother with — the one definition, shared by the
// browser (Mobile Files hides what is older than its "Skip races older than" setting) and the server
// (which no longer sends the browser what it would only hide: GET /api/mobile/status and
// POST /api/mobile/listing take the same window). Pure: no DOM, no storage, so both sides can import
// it and the two can never disagree about what is in the window.
//
// A race is in the window when its label's own trailing date ("-YY-MM-DD") is younger than the window,
// or when it has no such date, or when ANY of its devices has a line stamped inside the window — the
// safety exemption for a multi-day event whose label was set once on day one but is still recording.

export const DAY_MS = 24 * 60 * 60 * 1000;

// raceLabel's trailing "-YY-MM-DD", in days old as of [nowMs]; null (never old) when it has none.
export function raceLabelAgeDays(raceLabel, nowMs = Date.now()) {
  const m = /-(\d{2})-(\d{2})-(\d{2})$/.exec(raceLabel || '');
  if (!m) return null;
  const [, yy, mm, dd] = m;
  const raceDate = new Date(2000 + Number(yy), Number(mm) - 1, Number(dd));
  if (isNaN(raceDate.getTime())) return null;
  return (nowMs - raceDate.getTime()) / DAY_MS;
}

// Old enough for staleness to even be a question: a young or undated label never is.
export function raceLabelIsOld(raceLabel, days, nowMs = Date.now()) {
  const age = raceLabelAgeDays(raceLabel, nowMs);
  return age !== null && age >= days;
}

// "yyyy/mm/dd HH:MM:SS" (a device line's own timestamp) → epoch ms, or null if unparseable.
export function parsePhoneTimestamp(ts) {
  const m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(ts || '');
  if (!m) return null;
  const [, yyyy, mm, dd, HH, MM, SS] = m;
  const t = new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(HH), Number(MM), Number(SS)).getTime();
  return isNaN(t) ? null : t;
}

// The newest timestamp among [lines] (optionally only those passing [filter]), as the phone wrote it.
// Strings compare correctly because the format is fixed-width, most significant first.
export function latestLineTimestamp(lines, filter = () => true) {
  let max = null;
  for (const l of lines) {
    if (!filter(l)) continue;
    const ts = l.timestamp ?? l.timestampMillis;
    if (ts && (!max || ts > max)) max = ts;
  }
  return max;
}

export function msWithinDays(ms, days, nowMs = Date.now()) {
  return ms != null && (nowMs - ms) / DAY_MS < days;
}

export function deviceHasRecentActivity(lines, days, nowMs = Date.now()) {
  return msWithinDays(parsePhoneTimestamp(latestLineTimestamp(lines || [])), days, nowMs);
}

// race: { raceLabel, devices: [{ lines }] }
export function raceInWindow(race, days, nowMs = Date.now()) {
  if (!raceLabelIsOld(race.raceLabel, days, nowMs)) return true;
  return (race.devices || []).some(d => deviceHasRecentActivity(d.lines, days, nowMs));
}
