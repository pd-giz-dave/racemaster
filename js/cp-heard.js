'use strict';

// How far each checkpoint's phones have been heard from, kept so a splits slip can tell "this runner missed
// the checkpoint" apart from "that checkpoint's data hasn't reached this browser yet" (js/cp-doubt.js).
//
// A phone's lines reach this browser in line-number order, and every phone also writes a Ping heartbeat
// (every 60 seconds by default). So the newest line held from a checkpoint's phone, a crossing or a Ping,
// says up to when everything that phone recorded has arrived: nothing it recorded before that is still on
// its way. With several phones at one checkpoint the OLDEST of their newest lines is the figure that counts,
// since any one of them might hold the crossing in question.
//
// cpHeardFrom() works that out from the checkpoint buckets Update Progress builds (js/mobile-files-progress.js)
// and the result is kept as { '<cp>': 'HH:MM:SS' } (the phones' own wall-clock reading, the same unit as
// the checkpoint times of day). It is deliberately NOT one of the dataset's tables: a Ping changes it every
// minute or so, and a dataset table that changed that often would bump the dataset's version and re-upload it
// all day for no real change. It is held in this browser's localStorage and emptied with the progress data
// (clearProgressData), so a dataset load or Clear previous event leaves nothing stale behind.

const KEY = 'racemaster-cp-heard';

// "yyyy/MM/dd HH:mm:ss[.cc]" -> "HH:mm:ss", '' for anything else (as the phone's own timestamps are shaped).
function todOf(ts) {
  const m = /^\d{4}\/\d{2}\/\d{2} (\d{2}:\d{2}:\d{2})/.exec(ts || '');
  return m ? m[1] : '';
}

// cpBuckets: Map<cp number, segment[]> where each segment has its device's own lines for that checkpoint
// (Ping rows included, they carry the phone's location too). Returns { '<cp>': 'HH:MM:SS' }; a checkpoint
// none of whose phones has a usable timestamp is left out.
export function cpHeardFrom(cpBuckets) {
  const out = {};
  for (const [cp, segs] of cpBuckets || []) {
    let oldest = null;
    for (const seg of segs) {
      let newest = '';
      for (const l of seg.lines || []) {
        const ts = l.timestamp ?? '';
        if (ts > newest) newest = ts;
      }
      const tod = todOf(newest);
      if (!tod) continue;
      if (oldest === null || newest < oldest.full) oldest = { full: newest, tod };
    }
    if (oldest) out[cp] = oldest.tod;
  }
  return out;
}

export function getCpHeard() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch { return {}; }
}

// Stores the figures; only writes when something changed. Returns true if it did.
export function setCpHeard(map) {
  const text = JSON.stringify(map || {});
  try {
    if (localStorage.getItem(KEY) === text) return false;
    localStorage.setItem(KEY, text);
    return true;
  } catch { return false; }
}

export function clearCpHeard() {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable - nothing to clear */ }
}
