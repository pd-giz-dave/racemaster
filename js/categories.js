'use strict';

import { state } from './state.js';
import { GENDER, COURSE } from './constants.js';
import { normaliseDate, parseDate, ciEq } from './utils.js';

// Age-category and course classification, built on whichever category table is actually
// configured for the event. FRA_CATEGORIES/WFRA_CATEGORIES are only the two built-in presets —
// applyFRAPreset()/applyWFRAPreset() copy them into the event's own editable state.categories,
// which calculateCategory()/calculateCourse() classify people against, not these constants
// directly.

// [minAge, maleCat, femaleCat, ref, maxDist]
export const FRA_CATEGORIES = [
  [6,  'U10B', 'U10G', 'EOY', 1.5],
  [10, 'U12B', 'U12G', 'EOY', 3],
  [12, 'U14B', 'U14G', 'EOY', 5],
  [14, 'U16B', 'U16G', 'EOY', 6],
  [16, 'U18B', 'U18G', 'EOY', 8],
  [18, 'U20B', 'U20G', 'EOY', 10],
  [20, 'MU23', 'WU23', 'EOY', 999],
  [23, 'MSEN', 'WSEN', 'NOW', 999],
  [40, 'M40',  'W40',  'NOW', 999],
  [45, 'M45',  'W45',  'NOW', 999],
  [50, 'M50',  'W50',  'NOW', 999],
  [55, 'M55',  'W55',  'NOW', 999],
  [60, 'M60',  'W60',  'NOW', 999],
  [65, 'M65',  'W65',  'NOW', 999],
  [70, 'M70',  'W70',  'NOW', 999],
  [75, 'M75',  'W75',  'NOW', 999],
  [80, 'M80',  'W80',  'NOW', 999],
];

export const WFRA_CATEGORIES = [
  [6,  'U10B', 'U10G', 'EOY', 1.5],
  [10, 'U12B', 'U12G', 'EOY', 3],
  [12, 'U14B', 'U14G', 'EOY', 5],
  [14, 'U16B', 'U16G', 'EOY', 6],
  [16, 'U18B', 'U18G', 'EOY', 8],
  [18, 'U20B', 'U20G', 'EOY', 10],
  [20, 'MU23', 'WU23', 'EOY', 999],
  [23, 'MSEN', 'WSEN', 'NOW', 999],
  [40, 'M40',  'W40',  'NOW', 999],
  [50, 'M50',  'W50',  'NOW', 999],
  [60, 'M60',  'W60',  'NOW', 999],
  [70, 'M70',  'W70',  'NOW', 999],
  [80, 'M80',  'W80',  'NOW', 999],
];

/** Get all male/open category names from state */
export function getMaleCategories() {
  return state.categories.map(r => r.maleCat).filter(Boolean);
}

/** Get all female category names from state */
export function getFemaleCategories() {
  return state.categories.map(r => r.femaleCat).filter(Boolean);
}

/**
 * Calculate the category for the given DoB and gender on the race date.
 * Returns the category string or '' if cannot determine.
 */
export function calculateCategory(dob, genderIn) {
  const gender = genderIn || '';

  const raceDateStr = state.event.date;
  const raceDate = parseDate(raceDateStr);
  const dobDate  = parseDate(normaliseDate(dob));
  if (!raceDate || !dobDate) return '';

  const isFemale = ciEq(gender, GENDER.FEMALE);

  // EOY age = age at end of race year
  const eoyAge = raceDate.getFullYear() - dobDate.getFullYear();
  // NOW age = actual age on race date
  const birthday = new Date(raceDate.getFullYear(), dobDate.getMonth(), dobDate.getDate());
  const nowAge = birthday > raceDate ? eoyAge - 1 : eoyAge;

  let setCat = '';
  let prevRef = '';

  for (const row of state.categories) {
    const minAge = +row.minAge;
    const cat    = isFemale ? row.femaleCat : row.maleCat;
    const ref    = row.ref;

    if (ref === 'EOY') {
      if (minAge > eoyAge) break;
      setCat  = cat;
      prevRef = ref;
    } else if (minAge === eoyAge && prevRef === 'EOY') {
      // Edge case: transitioning from EOY to NOW
      break;
    } else {
      if (minAge > nowAge) break;
      setCat  = cat;
      prevRef = ref;
    }
  }
  return setCat;
}

/**
 * Calculate the max age limit (exclusive) for a category.
 * Returns 0 if not found.
 */
export function maxAgeFromCategory(fromCategory) {
  const maleCat = toMaleCategory(fromCategory);
  for (let i = 0; i < state.categories.length - 1; i++) {
    if ((state.categories[i].maleCat || '').toUpperCase() === maleCat.toUpperCase()) {
      return +state.categories[i+1].minAge || 0;
    }
  }
  return 0;
}

/** Return the male version of a category (strips/adds gender prefix) */
export function toMaleCategory(category, truncate = false) {
  if (!category) return '';
  const c = String(category).trim();
  // Junior: starts with U, ends with G or B
  if (c.toUpperCase().startsWith('U')) {
    const base = /[GB]$/i.test(c) ? c.slice(0, -1) : c;
    if (truncate) return base;
    return base + 'B';
  }
  // Senior female: starts with W
  if (c.toUpperCase().startsWith('W')) {
    if (truncate) return c.slice(1);
    return 'M' + c.slice(1);
  }
  // Senior male: starts with M
  if (c.toUpperCase().startsWith('M')) {
    if (truncate) return c.slice(1);
    return c;
  }
  // Truncated senior
  if (truncate) return c;
  return 'M' + c;
}

/** Return true if the category qualifies for the senior race */
export function seniorAllowed(category) {
  const juniorLimit = (state.event.juniorLimit || '').toUpperCase();
  if (!juniorLimit || juniorLimit === 'NONE') return true;
  const catMax = maxAgeFromCategory(category);
  if (catMax === 0) return true; // unknown or open-ended (oldest) category → senior
  return catMax > maxAgeFromCategory(juniorLimit);
}

// Which courses this event actually uses — from Event Settings alone, never from whether anyone
// has registered for either yet (js/progress-sync.js's own progress.json push, and Event
// Settings' Clear Previous Event checkbox creating the new race's progress.json, both need this:
// a phone may need to be set up before registration has even opened, let alone before any entry
// exists).
// Seniors always runs. Juniors only exists as a course of its own once a junior age limit is
// actually configured (the exact same check seniorAllowed() above already makes to decide which
// course a given bib belongs on) — with no limit set, there's only one course, and
// calculateCourse() above already sends every entry there regardless of its own age category, so
// there's never a genuinely separate Juniors race to report on.
export function coursesInUse() {
  const juniorLimit = (state.event.juniorLimit || '').toUpperCase();
  return (!juniorLimit || juniorLimit === 'NONE') ? [COURSE.SENIORS] : [COURSE.SENIORS, COURSE.JUNIORS];
}

/**
 * Given a distance, return the highest junior category (male, truncated)
 * that is NOT allowed at that distance.
 * Returns '' if all categories are allowed.
 */
export function categoryFromDistance(distance) {
  let best = '';
  let bestDist = 0;
  for (const row of state.categories) {
    const dist = +row.maxDist || 0;
    if (dist > 0 && dist < distance && dist > bestDist) {
      bestDist = dist;
      best = row.maleCat;
    }
  }
  return best ? toMaleCategory(best, true) : '';
}

/** Determine the gender from a category name */
export function genderFromCategory(category) {
  for (const row of state.categories) {
    if (ciEq(row.femaleCat, category)) return GENDER.FEMALE;
    if (ciEq(row.maleCat,   category)) return GENDER.MALE;
  }
  return '';
}

/** Return the age-band row index of a category (same for both genders, lower = younger) */
export function getCategoryPriority(category) {
  for (let i = 0; i < state.categories.length; i++) {
    const row = state.categories[i];
    if (ciEq(row.femaleCat, category) || ciEq(row.maleCat, category)) return i;
  }
  return 999999;
}

/** Derive pair gender label from two gender strings */
export function derivePairGender(gender1, gender2) {
  const f1 = (gender1 || '').charAt(0).toUpperCase() === 'F';
  const f2 = (gender2 || '').charAt(0).toUpperCase() === 'F';
  if (f1 && f2)   return 'Female';
  if (!f1 && !f2) return 'Male';
  return 'Mixed';
}

/**
 * Calculate the combined category and pair gender for a pairs entry.
 * Rule: if either competitor is a junior, use the younger one's category;
 *       if both are senior, use the older one's category.
 * Returns { category, pairGender } where pairGender is 'Male'/'Female'/'Mixed'.
 */
export function calculatePairCategory(dob1, gender1, dob2, gender2) {
  const cat1 = calculateCategory(dob1, gender1);
  const cat2 = calculateCategory(dob2, gender2);
  const pg   = derivePairGender(gender1, gender2);
  if (!cat1 && !cat2) return { category: '', pairGender: pg };
  if (!cat1) return { category: cat2, pairGender: pg };
  if (!cat2) return { category: cat1, pairGender: pg };

  const p1 = getCategoryPriority(cat1);
  const p2 = getCategoryPriority(cat2);
  const isJunior = cat => /^U\d/i.test(cat || '');

  let category;
  if (isJunior(cat1) || isJunior(cat2)) {
    // Use younger person (lower table index = smaller age = younger junior)
    category = p1 <= p2 ? cat1 : cat2;
  } else {
    // Both senior — use older person (higher table index = higher age band)
    category = p1 >= p2 ? cat1 : cat2;
  }
  return { category, pairGender: pg };
}

/** Calculate the course for an entrant based on their category or DoB */
export function calculateCourse(category, dob) {
  let cat = category;
  if (!cat) cat = calculateCategory(dob, GENDER.MALE);
  if (seniorAllowed(cat)) return COURSE.SENIORS;
  return COURSE.JUNIORS;
}

export function applyFRAPreset() {
  state.categories = _builtinRows(FRA_CATEGORIES);
}

export function applyWFRAPreset() {
  state.categories = _builtinRows(WFRA_CATEGORIES);
}

export function builtinFRARows()  { return _builtinRows(FRA_CATEGORIES); }
export function builtinWFRARows() { return _builtinRows(WFRA_CATEGORIES); }

function _builtinRows(preset) {
  return preset.map(row => ({
    minAge: row[0], maleCat: row[1], femaleCat: row[2], ref: row[3], maxDist: row[4],
  }));
}