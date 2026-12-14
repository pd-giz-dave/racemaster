'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { state, loadAll, DATASET_LOADED_EVENT, applyFRACategories, applyWFRACategories, applyCustomCategories } from '../js/state.js';
import { FRA_CATEGORIES, WFRA_CATEGORIES } from '../js/categories.js';
import { installLocalStorageMock, installWindowMock } from './helpers/mock-browser.js';

function seedCache(tables) {
  localStorage.setItem('racemaster-data', JSON.stringify(tables));
}

beforeEach(() => {
  installLocalStorageMock();
  installWindowMock();
});

describe('state.js:state', () => {
  it('starts with every persisted table as an empty array and a default event', () => {
    // Fresh import-time shape — sanity check the defaults documented in the field comments.
    assert.ok(Array.isArray(state.people));
    assert.ok(Array.isArray(state.entries));
    assert.equal(state.event.startTime, '19:30:00');
    assert.ok(state.dirty instanceof Set);
  });
});

describe('state.js:applyFRACategories / applyWFRACategories / applyCustomCategories', () => {
  it('applyFRACategories/applyWFRACategories populate state.categories from the built-in presets', () => {
    state.categories = [];
    applyFRACategories();
    assert.equal(state.categories.length, FRA_CATEGORIES.length);
    assert.equal(state.categories[0].maleCat, 'U10B');

    applyWFRACategories();
    assert.equal(state.categories.length, WFRA_CATEGORIES.length);
  });

  it('applyCustomCategories copies from state.customCategories (as independent objects)', () => {
    state.customCategories = [{ minAge: 0, maleCat: 'X', femaleCat: 'Y', ref: 'EOY', maxDist: 1 }];
    applyCustomCategories();
    assert.equal(state.categories.length, 1);
    assert.equal(state.categories[0].maleCat, 'X');
    state.categories[0].maleCat = 'CHANGED';
    assert.equal(state.customCategories[0].maleCat, 'X'); // not the same object
  });
});

describe('state.js:loadAll', () => {
  it('loads each table from the cache and coerces numeric event fields', async () => {
    seedCache({
      event: [{ name: 'Test Race', firstBibNumber: '5', entryLimit: '', hasPairs: '' }],
      people: [{ name: 'Dave' }],
      entries: [{ bibNumber: '1' }],
      categories: [{ minAge: 0, maleCat: 'X', femaleCat: 'Y', ref: 'EOY', maxDist: 1 }],
    });
    await loadAll();
    assert.equal(state.event.name, 'Test Race');
    assert.equal(state.event.firstBibNumber, 5);   // coerced to number
    assert.equal(state.event.entryLimit, 200);      // blank -> default
    assert.equal(state.event.hasPairs, false);      // '' -> falsy -> coerced boolean
    assert.equal(state.people.length, 1);
    assert.equal(state.entries.length, 1);
    assert.equal(state.categories.length, 1); // loaded from cache, so the FRA-default fallback is skipped
  });

  it("does not carry one dataset's event settings into the next, including a dataset with no event at all", async () => {
    seedCache({ event: [{ name: 'First', organisation: 'Old Club', boilerplate: 'old text', logoImage: 'data:image/png;base64,AAAA', sponsorImage: 'data:x', sponsorImage2: 'data:y', notes: 'n', entryLimit: 50 }] });
    await loadAll();
    assert.equal(state.event.organisation, 'Old Club');
    assert.equal(state.event.logoImage, 'data:image/png;base64,AAAA');

    // An older dataset: has an event row, but none of the printing fields.
    seedCache({ event: [{ name: 'Second' }] });
    await loadAll();
    assert.equal(state.event.name, 'Second');
    assert.equal(state.event.logoImage, '');
    assert.equal(state.event.sponsorImage, '');
    assert.equal(state.event.sponsorImage2, '');
    assert.equal(state.event.boilerplate, '');
    assert.equal(state.event.notes, '');
    assert.equal(state.event.organisation, undefined, 'a setting the dataset never had is not left over');
    assert.equal(state.event.entryLimit, 180, 'a numeric setting the dataset lacks takes the schema default, not the old 50');

    // And one with no event row whatsoever.
    seedCache({ event: [{ name: 'Third', boilerplate: 'again', logoImage: 'data:z' }] });
    await loadAll();
    seedCache({});
    await loadAll();
    assert.equal(state.event.name, '');
    assert.equal(state.event.boilerplate, '');
    assert.equal(state.event.logoImage, '');
  });

  it('leaves nothing of the previous dataset behind: every table, and every field of every row, comes only from the one loaded', async () => {
    const LISTS = ['people', 'dibbers', 'beacons', 'customCategories', 'preEntries', 'entries', 'helpers', 'finishers', 'siResults',
                   'mobileCheckpoints', 'mobileProgress', 'beaconReports', 'mobileBeaconOps', 'progressAdjust'];
    const full = { event: [{ name: 'Full', organisation: 'Club', boilerplate: 'b', logoImage: 'data:x' }], categories: [{ minAge: 0, maleCat: 'A', femaleCat: 'B', ref: 'EOY', maxDist: 1 }],
                   roles: [{ role: 'ONLY-IN-FIRST' }] };
    for (const k of LISTS) full[k] = [{ newField: 'from-first', old: 'kept?' }];
    seedCache(full);
    await loadAll();
    for (const k of LISTS) assert.equal(state[k].length, 1, k);

    // An old dataset that predates most tables, with one row that lacks a field the first one's rows had.
    seedCache({ event: [{ name: 'Old' }], entries: [{ old: 'only' }] });
    await loadAll();
    for (const k of LISTS.filter(k => k !== 'entries')) assert.deepEqual(state[k], [], `${k} is cleared`);
    assert.deepEqual(state.entries, [{ old: 'only' }], 'a row has just the fields the dataset gave it');
    assert.ok(!state.roles.some(r => r.role === 'ONLY-IN-FIRST'), 'roles fall back to the built-in set');
    assert.ok(state.categories.length > 1 && state.categories[0].maleCat !== 'A', 'categories fall back to the preset');
    assert.equal(state.event.organisation, undefined);
    assert.equal(state.event.boilerplate, '');
    assert.equal(state.event.logoImage, '');
  });

  it('announces each load on window once the tables are in, so the app can reset session state', async () => {
    const seen = [];
    const on = () => seen.push(state.event.name);
    window.addEventListener(DATASET_LOADED_EVENT, on);
    try {
      seedCache({ event: [{ name: 'Announced' }] });
      await loadAll();
      seedCache({ event: [{ name: 'Again' }] });
      await loadAll();
    } finally { window.removeEventListener(DATASET_LOADED_EVENT, on); }
    assert.deepEqual(seen, ['Announced', 'Again'], 'once per load, after the event had been loaded');
  });

  it('resets the event in place, so a held reference to state.event stays live', async () => {
    seedCache({ event: [{ name: 'One' }] });
    await loadAll();
    const held = state.event;
    seedCache({ event: [{ name: 'Two' }] });
    await loadAll();
    assert.equal(state.event, held);
    assert.equal(held.name, 'Two');
  });

  it('applies the FRA preset when no categories were saved and the event setting is FRA (or unset)', async () => {
    seedCache({ event: [{ categories: 'FRA' }] });
    await loadAll();
    assert.equal(state.categories.length, FRA_CATEGORIES.length);
  });

  it('applies the WFRA preset when the event setting is WFRA', async () => {
    seedCache({ event: [{ categories: 'WFRA' }] });
    await loadAll();
    assert.equal(state.categories.length, WFRA_CATEGORIES.length);
  });

  it('applies custom categories when the event setting is CUSTOM', async () => {
    seedCache({
      event: [{ categories: 'CUSTOM' }],
      customCategories: [{ minAge: 0, maleCat: 'X', femaleCat: 'Y', ref: 'EOY', maxDist: 1 }],
    });
    await loadAll();
    assert.equal(state.categories.length, 1);
    assert.equal(state.categories[0].maleCat, 'X');
  });

  it('seeds roles from BUILTIN_ROLES when none were saved', async () => {
    seedCache({});
    await loadAll();
    assert.ok(state.roles.length > 0);
    assert.ok(state.roles.some(r => r.role === 'MARSHAL'));
  });
});
