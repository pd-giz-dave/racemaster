'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { state } from '../js/state.js';
import { builtinFRARows } from '../js/categories.js';
import { installLocalStorageMock, installWindowMock } from './helpers/mock-browser.js';
import {
  isBanned, isEntryBanned, getEntriesOnCourse, getEntryLimit, courseFull,
  findEntryByBib, findEntryByDibber, getEntry, addEntry, submitEntry, updateEntry,
  insertEntryAndRenumber, deleteEntryAndRenumber, clearAllEntries, reapplyEntryCategories,
  getSortedEntries, getEntryName, exportSITimingCSV,
} from '../js/entries.js';

function dibbers(codes) {
  return codes.map(shortCode => ({ shortCode, longCode: shortCode + 1000, owner: '', lost: '', notes: '' }));
}

function beacons(numbers) {
  return numbers.map(number => ({ number, owner: '', dateAcquired: '', usageCount: 0, totalHours: 0, batteryLevel: 100, lastUsed: '', lost: '', notes: '' }));
}

beforeEach(() => {
  installLocalStorageMock();
  installWindowMock();
  state.entries    = [];
  state.people     = [];
  state.dibbers    = [];
  state.beacons    = [];
  state.preEntries = [];
  state.categories = builtinFRARows();
  state.event = {
    date: '15/06/2026', entryLimit: 180, juniorEntryLimit: 100,
    timingMethod: 'Stopwatch', juniorTimingMethod: 'Stopwatch',
    firstBibNumber: 1, firstDibberNumber: 1,
  };
});

describe('entries.js:isBanned', () => {
  it('is false with no ban date', () => {
    assert.equal(isBanned({ banned: '' }), false);
    assert.equal(isBanned(null), false);
  });

  it('is true while today is on/before the ban-until date', () => {
    const future = new Date(); future.setFullYear(future.getFullYear() + 1);
    const dd = String(future.getDate()).padStart(2, '0');
    const mm = String(future.getMonth() + 1).padStart(2, '0');
    assert.equal(isBanned({ banned: `${dd}/${mm}/${future.getFullYear()}` }), true);
  });

  it('is false once the ban-until date has passed', () => {
    assert.equal(isBanned({ banned: '01/01/2000' }), false);
  });
});

describe('entries.js:isEntryBanned', () => {
  it('looks the entry up in state.people by name+dob and checks their ban', () => {
    state.people = [{ name: 'Dave Nicholson', dob: '01/01/1990', banned: '01/01/2099' }];
    assert.equal(isEntryBanned({ name: 'Dave Nicholson', dob: '01/01/1990' }), true);
    assert.equal(isEntryBanned({ name: 'Someone Else', dob: '01/01/1990' }), false);
  });
});

describe('entries.js:getEntriesOnCourse / getEntryLimit / courseFull', () => {
  it('counts entries per course and checks the right limit', () => {
    state.entries = [{ course: 'Seniors' }, { course: 'Seniors' }, { course: 'Juniors' }];
    assert.equal(getEntriesOnCourse('Seniors'), 2);
    assert.equal(getEntryLimit('Seniors'), 180);
    assert.equal(getEntryLimit('Juniors'), 100);
  });

  it('a course is full once entries reach the limit; a zero limit means never full', () => {
    state.event.entryLimit = 2;
    state.entries = [{ course: 'Seniors' }, { course: 'Seniors' }];
    assert.equal(courseFull('Seniors'), true);
    state.event.entryLimit = 0;
    assert.equal(courseFull('Seniors'), false);
  });
});

describe('entries.js:findEntryByBib / findEntryByDibber / getEntry', () => {
  it('finds by bib or dibber/beacon number (one shared field), returns -1/null when absent', () => {
    state.entries = [{ bibNumber: '5', dibberNumber: '20' }];
    assert.equal(findEntryByBib(5), 0);
    assert.equal(findEntryByBib(999), -1);
    assert.equal(findEntryByDibber(20), 0);
    assert.equal(findEntryByDibber(999), -1);
    assert.equal(getEntry(5).bibNumber, '5');
    assert.equal(getEntry(999), null);
  });
});

describe('entries.js:addEntry', () => {
  it('creates a new entry, defaulting course to Seniors', () => {
    const idx = addEntry({ bibNumber: 1, name: 'Dave', gender: 'Male', dob: '01/01/1990' });
    assert.equal(idx, 0);
    assert.equal(state.entries[0].course, 'Seniors');
    assert.equal(state.entries[0].name, 'Dave');
  });

  it('updates an existing entry by bib, preserving unspecified fields', () => {
    addEntry({ bibNumber: 1, name: 'Dave', club: 'Dark Peak', gender: 'Male', dob: '01/01/1990' });
    const idx = addEntry({ bibNumber: 1, name: 'Dave Nicholson' });
    assert.equal(idx, 0);
    assert.equal(state.entries.length, 1);
    assert.equal(state.entries[0].name, 'Dave Nicholson');
    assert.equal(state.entries[0].club, 'Dark Peak'); // untouched
  });

  it('rejects a missing or non-positive bib number', () => {
    assert.equal(addEntry({ bibNumber: 0, name: 'Dave' }), -1);
    assert.equal(addEntry({ bibNumber: '', name: 'Dave' }), -1);
  });
});

describe('entries.js:submitEntry', () => {
  it('allocates the next bib number and saves a person record', async () => {
    const r = await submitEntry({ name: 'Dave Nicholson', gender: 'Male', dob: '01/01/1990' });
    assert.equal(r.error, '');
    assert.equal(r.bibNumber, 1); // state.event.firstBibNumber
    assert.equal(state.entries.length, 1);
    assert.ok(state.people.some(p => p.name === 'Dave Nicholson'));
  });

  it('rejects a duplicate name+dob', async () => {
    await submitEntry({ name: 'Dave Nicholson', gender: 'Male', dob: '01/01/1990' });
    const r = await submitEntry({ name: 'Dave Nicholson', gender: 'Male', dob: '01/01/1990' });
    assert.match(r.error, /already entered as bib 1/);
  });

  it('returns a bannedWarning instead of an error for a banned entrant, unless overridden', async () => {
    state.people = [{ name: 'Dave Nicholson', dob: '01/01/1990', banned: '01/01/2099' }];
    const r = await submitEntry({ name: 'Dave Nicholson', gender: 'Male', dob: '01/01/1990' });
    assert.equal(r.bannedWarning, '01/01/2099');
    assert.equal(state.entries.length, 0);

    const r2 = await submitEntry({ name: 'Dave Nicholson', gender: 'Male', dob: '01/01/1990', overrideBan: true });
    assert.equal(r2.error, '');
  });

  it('rejects entry once the course is full', async () => {
    state.event.entryLimit = 1;
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990' });
    const r = await submitEntry({ name: 'B', gender: 'Male', dob: '01/01/1990' });
    assert.match(r.error, /is full/);
  });

  it('allocates the next dibber number under Dibbers timing, skipping any marked lost', async () => {
    state.event.timingMethod = 'Dibbers';
    state.dibbers = dibbers([1, 2, 3]);
    state.dibbers[1].lost = '01/01/2026'; // dibber 2 lost
    const r1 = await submitEntry({ name: 'Dave',  gender: 'Male', dob: '01/01/1990' });
    assert.equal(r1.dibberNumber, 1);
    const r2 = await submitEntry({ name: 'Alice', gender: 'Female', dob: '01/01/1990' });
    assert.equal(r2.dibberNumber, 3); // dibber 2 skipped
    assert.match(r2.lostWarning, /Dibber 2 skipped/);
  });

  it('errors when no dibbers are loaded at all under Dibbers timing', async () => {
    state.event.timingMethod = 'Dibbers';
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990' });
    assert.match(r.error, /No dibbers loaded/);
  });

  it('allocates the next beacon number under Beacons timing, skipping any marked lost', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2, 3]);
    state.beacons[1].lost = '01/01/2026'; // beacon 2 lost
    const r1 = await submitEntry({ name: 'Dave',  gender: 'Male', dob: '01/01/1990' });
    assert.equal(r1.dibberNumber, 1); // the shared fob field — a beacon number in this case
    const r2 = await submitEntry({ name: 'Alice', gender: 'Female', dob: '01/01/1990' });
    assert.equal(r2.dibberNumber, 3); // beacon 2 skipped
    assert.match(r2.lostWarning, /Beacon 2 skipped/);
  });

  it('auto-issue skips a beacon still issued/on-course from an earlier race, same as a lost one', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2, 3]);
    state.beacons[1].status = 'on-course'; // beacon 2 still out from before
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990' });
    assert.equal(r.dibberNumber, 1);
    const r2 = await submitEntry({ name: 'Alice', gender: 'Female', dob: '01/01/1990' });
    assert.equal(r2.dibberNumber, 3); // beacon 2 skipped
    assert.match(r2.lostWarning, /Beacon 2 skipped \(not yet returned\)/);
  });

  it('allows the operator to override onto an unavailable beacon, with a warning instead of a block', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2]);
    state.beacons[1].status = 'issued'; // beacon 2 still out from before
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990', dibberOverride: '2' });
    assert.equal(r.error, '');
    assert.equal(r.dibberNumber, 2);
    assert.match(r.lostWarning, /Beacon 2 is still marked issued/);
  });

  it('still hard-blocks an override onto a beacon actually marked lost', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2]);
    state.beacons[1].lost = '01/01/2026';
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990', dibberOverride: '2' });
    assert.match(r.error, /Beacon 2 is marked lost/);
  });

  it('marks a beacon used (lastUsed = event date) the moment it\'s allocated to an entry, before any beacons report is read', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2]);
    await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990' });
    assert.equal(state.beacons[0].lastUsed, state.event.date);
    assert.equal(state.beacons[1].lastUsed, ''); // not yet allocated to anyone
  });

  it('stamps status/asAt to issued/now the moment a beacon is allocated, not just lastUsed/usageCount', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2]);
    state.beacons[0].status = 'returned'; // a stale status from an earlier race, now reissued
    await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990' });
    assert.equal(state.beacons[0].status, 'issued');
    assert.match(state.beacons[0].asAt, /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/);
    assert.equal(state.beacons[1].status, undefined); // not yet allocated to anyone
  });

  it('increments usageCount each time a beacon is allocated to a new registration, not on re-saves that keep it', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2]);
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990' });
    assert.equal(state.beacons[0].usageCount, 1);
    assert.equal(state.beacons[1].usageCount, 0); // not yet allocated to anyone
    // Re-saving the same entry without changing its beacon must not double-count.
    await updateEntry(r.bibNumber, { name: 'Dave', gender: 'Male', dob: '01/01/1990', dibberOverride: '1' });
    assert.equal(state.beacons[0].usageCount, 1);
    // Manually reassigning the entry to a different beacon counts as a new allocation for that one.
    await updateEntry(r.bibNumber, { name: 'Dave', gender: 'Male', dob: '01/01/1990', dibberOverride: '2' });
    assert.equal(state.beacons[1].usageCount, 1);
  });

  // Both pools allocate into the same entry.dibberNumber field (see createEntry()'s own doc) —
  // with Seniors on Dibbers and Juniors on Beacons simultaneously, interleaved registration must
  // not let one course's own allocator mistake the other course's entries for members of its own
  // sequence (predecessorDibber/predecessorBeacon, getLastDibberNumber/getLastBeaconNumber all
  // guard on the entry's own course for exactly this reason).
  it('keeps the dibber and beacon sequences independent when Seniors uses Dibbers and Juniors uses Beacons at once', async () => {
    state.event.timingMethod = 'Dibbers';
    state.event.juniorTimingMethod = 'Beacons';
    state.dibbers = dibbers([1, 2, 3]);
    state.beacons = beacons([101, 102, 103]);
    const rSeniorA = await submitEntry({ name: 'SeniorA', gender: 'Male', dob: '01/01/1990', course: 'Seniors' });
    const rJuniorA = await submitEntry({ name: 'JuniorA', gender: 'Male', dob: '01/01/2015', course: 'Juniors' });
    const rSeniorB = await submitEntry({ name: 'SeniorB', gender: 'Male', dob: '01/01/1990', course: 'Seniors' });
    const rJuniorB = await submitEntry({ name: 'JuniorB', gender: 'Male', dob: '01/01/2015', course: 'Juniors' });
    assert.equal(rSeniorA.dibberNumber, 1);
    assert.equal(rJuniorA.dibberNumber, 101);
    assert.equal(rSeniorB.dibberNumber, 2);   // not thrown off by JuniorA's 101 sitting in between
    assert.equal(rJuniorB.dibberNumber, 102); // not thrown off by SeniorB's 2 sitting in between
  });

  it('errors when no beacons are loaded at all under Beacons timing', async () => {
    state.event.timingMethod = 'Beacons';
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990' });
    assert.match(r.error, /No beacons loaded/);
  });

  it('computes a pair category/course from the younger competitor when a partner is given', async () => {
    const r = await submitEntry({
      name: 'Dave', gender: 'Male', dob: '01/01/1984',
      partner: { name: 'Junior Partner', gender: 'Male', dob: '01/01/2016' },
    });
    assert.equal(r.error, '');
    assert.equal(state.entries[0].category, 'U12B');
    assert.ok(state.people.some(p => p.name === 'Junior Partner'));
  });

  it('normalises and stores a handicap predicted time', async () => {
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990', predictedTime: '24:5' });
    assert.equal(r.error, '');
    assert.equal(state.entries[0].predictedTime, '00:24:05');
  });

  it('defaults predictedTime to empty when not given', async () => {
    await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990' });
    assert.equal(state.entries[0].predictedTime, '');
  });

  it('requires predictedTime for a handicap race', async () => {
    state.event.isHandicap = true;
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990' });
    assert.equal(r.error, 'Predicted Time is required for a Handicap Race');
    assert.equal(state.entries.length, 0);
  });

  it('accepts a handicap entry when predictedTime is given', async () => {
    state.event.isHandicap = true;
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990', predictedTime: '24:30' });
    assert.equal(r.error, '');
    assert.equal(state.entries[0].predictedTime, '00:24:30');
  });

  it('rejects a predictedTime faster than 0.5x the target time, reporting the fastest/slowest allowed times', async () => {
    state.event.isHandicap = true;
    state.event.handicapTargetTime = '00:25:00'; // allowed range is 0.5x-3x = 00:12:30-01:15:00
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990', predictedTime: '10:00' });
    assert.equal(r.error, 'Predicted Time must be between 00:12:30 and 01:15:00 for a target of 00:25:00');
    assert.equal(state.entries.length, 0);
  });

  it('rejects a predictedTime slower than 3x the target time, reporting the fastest/slowest allowed times', async () => {
    state.event.isHandicap = true;
    state.event.handicapTargetTime = '00:25:00'; // allowed range is 0.5x-3x = 00:12:30-01:15:00
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990', predictedTime: '1:20:00' });
    assert.equal(r.error, 'Predicted Time must be between 00:12:30 and 01:15:00 for a target of 00:25:00');
    assert.equal(state.entries.length, 0);
  });

  it('accepts a predictedTime within the target-time multiple range', async () => {
    state.event.isHandicap = true;
    state.event.handicapTargetTime = '00:25:00';
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990', predictedTime: '20:00' });
    assert.equal(r.error, '');
  });

  it('skips the multiple check when the target time is blank', async () => {
    state.event.isHandicap = true;
    state.event.handicapTargetTime = '';
    const r = await submitEntry({ name: 'Dave', gender: 'Male', dob: '01/01/1990', predictedTime: '1:00' });
    assert.equal(r.error, '');
  });
});

describe('entries.js:updateEntry', () => {
  it('errors for an unknown bib', async () => {
    const r = await updateEntry(999, { name: 'X' });
    assert.match(r.error, /not found/);
  });

  it('rejects moving to a bib already in use', async () => {
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990' });
    await submitEntry({ name: 'B', gender: 'Male', dob: '01/01/1990' });
    const r = await updateEntry(1, { bibOverride: 2 });
    assert.match(r.error, /already in use/);
  });

  it('drops the dibber and shifts later dibber holders backward when switching off a dibber course', async () => {
    state.event.timingMethod = 'Dibbers';
    state.dibbers = dibbers([1, 2, 3]);
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990' }); // dibber 1
    await submitEntry({ name: 'B', gender: 'Male', dob: '01/01/1990' }); // dibber 2
    const r = await updateEntry(1, { course: 'Juniors' }); // A switches off dibbers (still adult though — just testing the mechanism)
    assert.equal(r.error, '');
    assert.equal(+state.entries[0].dibberNumber, 0);
    assert.equal(+state.entries[1].dibberNumber, 1); // B shifted back into A's freed slot
  });

  it('allocates a new dibber and shifts later holders forward when switching a course onto dibbers', async () => {
    // wasUsingDibbers/nowUsingDibbers compare the OLD vs NEW course's own timing method, evaluated
    // at update time — so the trigger is a course change where the two courses' timing methods
    // differ, not a global timing-method change applied to the same course.
    state.event.timingMethod       = 'Stopwatch'; // Seniors
    state.event.juniorTimingMethod = 'Dibbers';   // Juniors
    state.dibbers = dibbers([1, 2]);
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990', course: 'Seniors' });
    const r = await updateEntry(1, { course: 'Juniors' });
    assert.equal(r.error, '');
    assert.equal(+state.entries[0].dibberNumber, 1);
  });

  it('drops the beacon and shifts later beacon holders backward when switching off a beacon course', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2, 3]);
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990' }); // beacon 1
    await submitEntry({ name: 'B', gender: 'Male', dob: '01/01/1990' }); // beacon 2
    const r = await updateEntry(1, { course: 'Juniors' });
    assert.equal(r.error, '');
    assert.equal(+state.entries[0].dibberNumber, 0);
    assert.equal(+state.entries[1].dibberNumber, 1); // B shifted back into A's freed slot
  });

  it('allocates a new beacon and shifts later holders forward when switching a course onto beacons', async () => {
    state.event.timingMethod       = 'Stopwatch'; // Seniors
    state.event.juniorTimingMethod = 'Beacons';   // Juniors
    state.beacons = beacons([1, 2]);
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990', course: 'Seniors' });
    const r = await updateEntry(1, { course: 'Juniors' });
    assert.equal(r.error, '');
    assert.equal(+state.entries[0].dibberNumber, 1);
    assert.equal(state.beacons[0].lastUsed, state.event.date); // marked used on allocation
  });

  it('rejects a manual beacon override already assigned to another bib', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2, 3]);
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990' }); // beacon 1
    await submitEntry({ name: 'B', gender: 'Male', dob: '01/01/1990' }); // beacon 2
    const r = await updateEntry(2, { dibberOverride: 1 });
    assert.match(r.error, /already assigned to bib 1/);
  });

  it('updates predictedTime, and leaves it unchanged when not given', async () => {
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990', predictedTime: '25:00' });
    await updateEntry(1, { predictedTime: '22:30' });
    assert.equal(state.entries[0].predictedTime, '00:22:30');
    await updateEntry(1, { name: 'A' }); // no predictedTime field in this update
    assert.equal(state.entries[0].predictedTime, '00:22:30');
  });

  it('requires predictedTime when updating in a handicap race', async () => {
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990', predictedTime: '25:00' });
    state.event.isHandicap = true;
    const r = await updateEntry(1, { predictedTime: '' });
    assert.equal(r.error, 'Predicted Time is required for a Handicap Race');
    assert.equal(state.entries[0].predictedTime, '00:25:00'); // unchanged on rejection
  });
});

describe('entries.js:insertEntryAndRenumber', () => {
  it('inserts at the given bib, shifting existing bibs (and their dibbers) up by one', async () => {
    state.event.timingMethod = 'Dibbers';
    state.dibbers = dibbers([1, 2, 3]);
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990' }); // bib 1, dibber 1
    await submitEntry({ name: 'B', gender: 'Male', dob: '01/01/1990' }); // bib 2, dibber 2

    const r = await insertEntryAndRenumber(1, { name: 'New', gender: 'Male', dob: '01/01/1990' });
    assert.equal(r.error, '');
    assert.equal(r.bibNumber, 1);
    assert.equal(state.entries.length, 3);
    assert.equal(state.entries[0].name, 'New');
    assert.equal(state.entries[1].bibNumber, 2); // A pushed to bib 2
    assert.equal(state.entries[2].bibNumber, 3); // B pushed to bib 3
  });

  it('errors for an unknown bib to insert at', async () => {
    const r = await insertEntryAndRenumber(5, { name: 'X', gender: 'Male', dob: '01/01/1990' });
    assert.match(r.error, /not found/);
  });

  it('inserts at the given bib, shifting existing bibs (and their beacons) up by one', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2, 3]);
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990' }); // bib 1, beacon 1
    await submitEntry({ name: 'B', gender: 'Male', dob: '01/01/1990' }); // bib 2, beacon 2

    const r = await insertEntryAndRenumber(1, { name: 'New', gender: 'Male', dob: '01/01/1990' });
    assert.equal(r.error, '');
    assert.equal(r.bibNumber, 1);
    assert.equal(state.entries.length, 3);
    assert.equal(state.entries[0].name, 'New');
    assert.equal(state.entries[1].bibNumber, 2); // A pushed to bib 2
    assert.equal(state.entries[2].bibNumber, 3); // B pushed to bib 3
  });
});

describe('entries.js:deleteEntryAndRenumber', () => {
  it('removes the entry and decrements all later bibs, filling the freed dibber slot', async () => {
    state.event.timingMethod = 'Dibbers';
    state.dibbers = dibbers([1, 2, 3]);
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990' }); // bib 1, dibber 1
    await submitEntry({ name: 'B', gender: 'Male', dob: '01/01/1990' }); // bib 2, dibber 2
    await submitEntry({ name: 'C', gender: 'Male', dob: '01/01/1990' }); // bib 3, dibber 3

    const r = await deleteEntryAndRenumber(1);
    assert.equal(r.error, '');
    assert.equal(state.entries.length, 2);
    assert.equal(state.entries[0].name, 'B');
    assert.equal(state.entries[0].bibNumber, 1);
    assert.equal(+state.entries[0].dibberNumber, 1); // shifted into freed slot
    assert.equal(state.entries[1].bibNumber, 2);
    assert.equal(+state.entries[1].dibberNumber, 2);
  });

  it('errors for an unknown bib', async () => {
    const r = await deleteEntryAndRenumber(999);
    assert.match(r.error, /not found/);
  });

  it('removes the entry and decrements all later bibs, filling the freed beacon slot', async () => {
    state.event.timingMethod = 'Beacons';
    state.beacons = beacons([1, 2, 3]);
    await submitEntry({ name: 'A', gender: 'Male', dob: '01/01/1990' }); // bib 1, beacon 1
    await submitEntry({ name: 'B', gender: 'Male', dob: '01/01/1990' }); // bib 2, beacon 2
    await submitEntry({ name: 'C', gender: 'Male', dob: '01/01/1990' }); // bib 3, beacon 3

    const r = await deleteEntryAndRenumber(1);
    assert.equal(r.error, '');
    assert.equal(state.entries.length, 2);
    assert.equal(state.entries[0].name, 'B');
    assert.equal(state.entries[0].bibNumber, 1);
    assert.equal(+state.entries[0].dibberNumber, 1); // shifted into freed slot
    assert.equal(state.entries[1].bibNumber, 2);
    assert.equal(+state.entries[1].dibberNumber, 2);
  });
});

describe('entries.js:clearAllEntries', () => {
  it('empties state.entries', async () => {
    state.entries = [{ bibNumber: '1' }];
    await clearAllEntries();
    assert.deepEqual(state.entries, []);
  });
});

describe('entries.js:reapplyEntryCategories', () => {
  it('recomputes category and course for every entry with a DOB', async () => {
    state.entries = [
      { bibNumber: '1', dob: '01/01/1990', gender: 'Male', category: 'STALE', course: 'Juniors' },
      { bibNumber: '2', dob: '', gender: 'Male', category: 'UNCHANGED' },
    ];
    await reapplyEntryCategories();
    assert.equal(state.entries[0].category, 'MSEN');
    assert.equal(state.entries[0].course, 'Seniors');
    assert.equal(state.entries[1].category, 'UNCHANGED'); // no DOB -> skipped
  });
});

describe('entries.js:getSortedEntries', () => {
  it('sorts by bib number ascending without mutating state.entries', () => {
    state.entries = [{ bibNumber: '3' }, { bibNumber: '1' }, { bibNumber: '2' }];
    assert.deepEqual(getSortedEntries().map(e => e.bibNumber), ['1', '2', '3']);
    assert.deepEqual(state.entries.map(e => e.bibNumber), ['3', '1', '2']);
  });
});

describe('entries.js:getEntryName', () => {
  it('joins partner names with a slash for a pair entry', () => {
    assert.equal(getEntryName({ name: 'Dave', partner: { name: 'Partner' } }), 'Dave / Partner');
    assert.equal(getEntryName({ name: 'Dave', partner: null }), 'Dave');
    assert.equal(getEntryName(null), '');
  });
});

describe('entries.js:exportSITimingCSV', () => {
  it('exports dibber-bearing entries using the dibber\'s long code', () => {
    state.event.timingMethod = 'Dibbers';
    state.dibbers = [{ shortCode: 1, longCode: 12345, lost: '' }];
    const rows = exportSITimingCSV([{ bibNumber: '1', dibberNumber: '1', name: 'Dave', gender: 'Male', category: 'MSEN', course: 'Seniors' }]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]['CardNumbers'], 12345);
    assert.equal(rows[0]['Name (Free Format)'], 'Dave');
  });

  it('skips entries without a bib or dibber number', () => {
    state.event.timingMethod = 'Dibbers';
    const rows = exportSITimingCSV([{ bibNumber: '', dibberNumber: '1', course: 'Seniors' }, { bibNumber: '1', dibberNumber: '', course: 'Seniors' }]);
    assert.deepEqual(rows, []);
  });

  it('throws a clear error when the dibber is not found in the dibbers list', () => {
    state.event.timingMethod = 'Dibbers';
    state.dibbers = [];
    assert.throws(
      () => exportSITimingCSV([{ bibNumber: '1', dibberNumber: '99', name: 'Dave', course: 'Seniors' }]),
      /dibber 99 not found/,
    );
  });

  // The shared entry.dibberNumber field (see createEntry()'s own doc) holds a beacon number for
  // a Beacons-timed course — exportSITimingCSV must tell the two apart by the course's own timing
  // method, not just "is this field nonzero", or it would wrongly try to look a beacon number up
  // in state.dibbers (and either throw, or coincidentally match an unrelated dibber).
  it('skips Beacon-timed entries, since SI export is dibber-only', () => {
    state.event.timingMethod = 'Beacons';
    state.dibbers = [];
    const rows = exportSITimingCSV([{ bibNumber: '1', dibberNumber: '7', name: 'Dave', gender: 'Male', category: 'MSEN', course: 'Seniors' }]);
    assert.deepEqual(rows, []);
  });
});
