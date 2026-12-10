'use strict';

import { newProgressState, newAuthorId } from './progress-log.js';

// This browser's copy of each race's progress logs (docs/progress-log.md): its OWN author log plus
// whatever other authors' records it has pulled. Kept in memory and mirrored to localStorage so a
// reload - or being completely off-line - never loses it: the author's own log is the source of
// truth for what it has said, and the id that numbers it is stored WITH it, so a lost log can only
// ever be replaced by a new id, never continue an old one's numbering.
//
// A holder is { author, state, fresh }: `fresh` is true when this holder was just created because
// nothing was stored, i.e. the one case where pulling the server's logs first is worthwhile.

const holders = new Map();

const storageKey = (owner, raceLabel) => `racemaster-progress-log:${owner}:${raceLabel}`;
const memoryKey = (owner, raceLabel) => `${owner}:${raceLabel}`;

function load(owner, raceLabel) {
  try {
    const body = JSON.parse(localStorage.getItem(storageKey(owner, raceLabel)));
    if (!body || typeof body.author !== 'string' || !/^[0-9a-f]{8}$/.test(body.author) || !body.logs) return null;
    const state = newProgressState();
    for (const [author, records] of Object.entries(body.logs)) {
      if (/^[0-9a-f]{8}$/.test(author) && Array.isArray(records) && records.length) state.logs.set(author, records);
    }
    return { author: body.author, state, fresh: false };
  } catch {
    return null;
  }
}

// The holder for a race label, loading it from storage if this page load hasn't yet. null when
// there is none and [create] is false.
export function getProgressHolder(owner, raceLabel, { create = false } = {}) {
  const key = memoryKey(owner, raceLabel);
  let holder = holders.get(key);
  if (!holder) holder = load(owner, raceLabel);
  if (!holder && create) holder = { author: newAuthorId(), state: newProgressState(), fresh: true };
  if (holder) holders.set(key, holder);
  return holder || null;
}

// Best effort: if storage is full or unavailable the in-memory copy still serves this page load,
// and a reload simply starts a new author id and re-states what it derives.
export function saveProgressHolder(owner, raceLabel) {
  const holder = holders.get(memoryKey(owner, raceLabel));
  if (!holder) return;
  holder.fresh = false;
  try {
    localStorage.setItem(storageKey(owner, raceLabel), JSON.stringify({
      author: holder.author, logs: Object.fromEntries(holder.state.logs),
    }));
  } catch { /* storage unavailable or full */ }
}

// Forgets a race's logs here (Clear Previous Event, when the server's copy is wiped too).
export function forgetProgress(owner, raceLabel) {
  holders.delete(memoryKey(owner, raceLabel));
  try { localStorage.removeItem(storageKey(owner, raceLabel)); } catch { /* nothing to forget */ }
}

// Test-only: forget what is held in memory (localStorage is reset by the test's own mock).
export function resetProgressStoreForTests() {
  holders.clear();
}
