'use strict';

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { state } from '../js/state.js';
import { installLocalStorageMock, installWindowMock } from './helpers/mock-browser.js';
import { buildSplitsSlipData } from '../js/splits-slip-data.js';
import { buildSplitsSlipHTML } from '../js/forms/splits-slip.js';
import {
  isPrintSplitsEnabled, setPrintSplitsEnabled, printPendingSlips, describeBib, closeBibAndPrint, uncloseBibNow, reprintSlip,
} from '../js/splits-printing.js';
import { isSlipPrinted } from '../js/progress-adjust.js';
import { setCpHeard } from '../js/cp-heard.js';

// js/splits-slip-data.js + js/forms/splits-slip.js + js/splits-printing.js: what a runner's splits slip
// says, and when it is printed.

beforeEach(() => {
  installLocalStorageMock();
  installWindowMock();
  state.event = {
    name: 'Test Fell Race', date: '30/08/2026', organisation: 'Fell Club', startTime: '09:00:00', juniorStartTime: '', juniorLimit: 'None',
    timingMethod: 'Beacons', boilerplate: 'Thanks for running.\n\nSee you next year.',
  };
  state.entries = [
    { bibNumber: '1', name: 'Alice', club: 'Hawks', category: 'FSEN', course: 'Seniors', dibberNumber: 11 },
    { bibNumber: '2', name: 'Bob',   club: 'Owls',  category: 'MSEN', course: 'Seniors', dibberNumber: 12 },
    { bibNumber: '3', name: 'Cy',    club: 'Kites', category: 'MSEN', course: 'Seniors', dibberNumber: 13 },
  ];
  state.finishers = []; state.siResults = []; state.progressAdjust = [];
  state.mobileProgress = [
    { action: 'Finish', number: 2, time: '00:40:00', timeOfDay: '09:40:00' },
    { action: 'Finish', number: 1, time: '00:45:12', timeOfDay: '09:45:12' },
    { action: 'Finish', number: 3, time: '00:50:00', timeOfDay: '09:50:00' },
  ];
  state.mobileCheckpoints = [
    { bibNumber: 1, cpTimes: { 1: '00:12:00', 2: '00:30:30' }, cpTimesOfDay: { 1: '09:12:00', 2: '09:30:30' } },
  ];
  state.mobileBeaconOps = [{ beaconNumber: 11, closedAt: '2026/08/30 09:46:00', batteryPercent: 80 }];
});
afterEach(() => { state.event = {}; });

describe('splits-slip-data.js: buildSplitsSlipData', () => {
  it('is null for a bib that is not an entry', () => {
    assert.equal(buildSplitsSlipData(99), null);
  });

  it('with a course defined, labels the checkpoints by course position (CP2(1)...) and a missed one is a DSQ slip', () => {
    state.event.courseDef = 's-cp1-cp2-cp1-f'; // cp1 out and back: Alice only has one cp1 crossing
    const d = buildSplitsSlipData(1);
    assert.equal(d.status, 'dsq');
    assert.match(d.dsqReason, /Missed CP1\(2\)/);
    assert.deepEqual(d.cps.map(c => c.label), ['CP1(1)', 'CP2']); // a DSQ slip names the missed one in its reason, no ??? row
    assert.equal(d.positionOverall, 0);
    const html = buildSplitsSlipHTML(d, { logo: '', sponsors: [] });
    assert.match(html, />DSQ</);
    assert.match(html, /Missed CP1\(2\)/);
  });

  it('carries the runner, their elapsed finish and time-of-day start and finish', () => {
    const d = buildSplitsSlipData(1);
    assert.equal(d.name, 'Alice');
    assert.equal(d.club, 'Hawks');
    assert.equal(d.category, 'FSEN');
    assert.equal(d.beaconNumber, 11);
    assert.equal(d.status, 'finished');
    assert.equal(d.finishElapsed, '00:45:12');
    assert.equal(d.finishTimeOfDay, '09:45:12');
    assert.equal(d.eventName, 'Test Fell Race');
    assert.equal(d.organisation, 'Fell Club');
  });

  describe('the start time when the runner has none of their own', () => {
    it('is the course\'s scheduled start when the runner has no start of their own', () => {
      assert.equal(buildSplitsSlipData(1).startTimeOfDay, '09:00:00');
    });

    it('is the junior start for a junior', () => {
      state.event.juniorStartTime = '08:30:00'; state.event.juniorLimit = 'U16'; state.event.juniorTimingMethod = 'Beacons';
      state.entries.push({ bibNumber: '4', name: 'Dee', club: 'Kites', category: 'FU14', course: 'Juniors', dibberNumber: 14 });
      state.mobileProgress.push({ action: 'Finish', number: 4, time: '00:30:00', timeOfDay: '09:00:00' });
      assert.equal(buildSplitsSlipData(4).startTimeOfDay, '08:30:00');
    });

    it('is the runner\'s own recorded start (an early or late starter) when they have one', () => {
      state.mobileProgress.push({ action: 'Start', number: 1, time: '00:02:00', timeOfDay: '09:02:00' });
      assert.equal(buildSplitsSlipData(1).startTimeOfDay, '09:02:00');
    });

    it('stays blank when Event Settings has no usable start time', () => {
      state.event.startTime = '';
      assert.equal(buildSplitsSlipData(1).startTimeOfDay, '');
    });

    it('is the scheduled start for any timing method', () => {
      state.event.timingMethod = 'Stopwatch';
      assert.equal(buildSplitsSlipData(1).startTimeOfDay, '09:00:00');
    });

    it('is the explicit mass start a phone recorded for the course, ahead of the scheduled start', () => {
      state.mobileProgress.push({ action: 'Seniors', number: 0, time: '', timeOfDay: '09:02:30' });
      assert.equal(buildSplitsSlipData(1).startTimeOfDay, '09:02:30');
    });

    it('is printed on the slip as Start hh:mm:ss', () => {
      assert.match(buildSplitsSlipHTML(buildSplitsSlipData(1)), /Start 09:00:00/);
    });
  });

  it('lists each checkpoint visited with the elapsed time and the leg from the one before, then the finish leg', () => {
    const d = buildSplitsSlipData(1);
    assert.deepEqual(d.cps.map(c => [c.label, c.elapsed, c.leg]), [['CP1', '00:12:00', '00:12:00'], ['CP2', '00:30:30', '00:18:30']]);
    assert.equal(d.finishLeg, '00:14:42'); // 45:12 - 30:30
  });

  it('gives position so far overall and in category, with the leading times', () => {
    const d = buildSplitsSlipData(1); // Bob 40:00, Alice 45:12, Cy 50:00
    assert.equal(d.positionOverall, 2);
    assert.equal(d.finishersOverall, 3);
    assert.equal(d.leaderOverall, '00:40:00');
    assert.equal(d.positionInCategory, 1); // the only FSEN
    assert.equal(d.leaderInCategory, '00:45:12');
    const cy = buildSplitsSlipData(3);
    assert.equal(cy.positionInCategory, 2); // MSEN: Bob then Cy
    assert.equal(cy.leaderInCategory, '00:40:00');
  });

  it('a runner with no finish is a DNF, showing the checkpoints reached', () => {
    state.mobileProgress = [{ action: 'DNF', number: 1, time: '', timeOfDay: '09:46:00' }];
    const d = buildSplitsSlipData(1);
    assert.equal(d.status, 'dnf');
    assert.equal(d.finishElapsed, '');
    assert.equal(d.positionOverall, 0);
    assert.equal(d.cps.length, 2);
    assert.equal(d.finishLeg, '');
  });

  it('a runner with no checkpoint times still gets a slip', () => {
    setCpHeard({ 1: '23:00:00', 2: '23:00:00' }); // both checkpoints heard from long after: nothing is left in doubt
    const d = buildSplitsSlipData(3);
    assert.deepEqual(d.cps, []);
    assert.equal(d.status, 'finished');
  });
});

describe('splits-slip.js: buildSplitsSlipHTML', () => {
  const images = { logo: 'data:image/png;base64,AAAA', sponsors: ['data:image/png;base64,BBBB', 'data:image/png;base64,CCCC'] };

  it('has the parts in the specified order', () => {
    const html = buildSplitsSlipHTML(buildSplitsSlipData(1), images);
    const order = ['ssl-brand', 'Test Fell Race', 'Alice', 'ssl-big', 'ssl-cps', 'Leading time', 'Thanks for running', 'ssl-sponsors'];
    let at = -1;
    for (const part of order) {
      const i = html.indexOf(part);
      assert.ok(i > at, `${part} comes after the previous part`);
      at = i;
    }
    assert.ok(html.includes('Fell Club'), 'organisation name beside the logo');
    assert.ok(html.includes('Beacon 11'));
    assert.equal((html.match(/class="ssl-sponsor"/g) || []).length, 2);
    assert.equal((html.match(/<p class="ssl-boilerplate">/g) || []).length, 2); // blank line = new paragraph
  });

  it("leaves the boiler-plate off when the event's noBoilerplate flag is set", () => {
    state.event.noBoilerplate = true;
    try {
      const html = buildSplitsSlipHTML(buildSplitsSlipData(1), images);
      assert.ok(!html.includes('ssl-boilerplate') && !html.includes('Thanks for running'));
      assert.ok(html.includes('ssl-sponsors'), 'the logos are a separate flag');
    } finally { state.event.noBoilerplate = false; }
  });

  it('shows DNF in place of a time, with no finish row or position', () => {
    state.mobileProgress = [{ action: 'DNF', number: 1, time: '', timeOfDay: '09:46:00' }];
    const html = buildSplitsSlipHTML(buildSplitsSlipData(1), images);
    assert.ok(html.includes('>DNF<'));
    assert.ok(!html.includes('FINISH'));
    assert.ok(!html.includes('Leading time'));
  });

  it('leaves out the brand block and sponsors when there are none, and escapes text', () => {
    state.event.organisation = '';
    state.entries[0].name = '<b>Al</b>';
    const html = buildSplitsSlipHTML(buildSplitsSlipData(1), { logo: '', sponsors: [] });
    assert.ok(!html.includes('ssl-brand'));
    assert.ok(!html.includes('ssl-sponsors'));
    assert.ok(html.includes('&lt;b&gt;Al&lt;/b&gt;'));
  });
});

describe('splits-printing.js', () => {
  const printed = [];
  const printer = async bib => { printed.push(bib); return true; };
  beforeEach(() => { printed.length = 0; });

  it('prints nothing while the Print splits box is off (the default)', async () => {
    assert.equal(isPrintSplitsEnabled(), false);
    assert.equal(await printPendingSlips(printer), 0);
    assert.deepEqual(printed, []);
  });

  it('switching it on never prints the runners already closed', async () => {
    await setPrintSplitsEnabled(true);
    assert.equal(isPrintSplitsEnabled(), true);
    assert.equal(await printPendingSlips(printer), 0);
    assert.ok(isSlipPrinted(1, 'b:2026/08/30 09:46:00'));
  });

  it('prints a newly closed runner once, however many times progress is rebuilt', async () => {
    await setPrintSplitsEnabled(true);
    state.mobileBeaconOps.push({ beaconNumber: 12, closedAt: '2026/08/30 09:41:00', batteryPercent: 70 });
    assert.equal(await printPendingSlips(printer), 1);
    assert.equal(await printPendingSlips(printer), 0);
    assert.deepEqual(printed, [2]);
  });

  it('prints in close order', async () => {
    await setPrintSplitsEnabled(true);
    state.mobileBeaconOps.push({ beaconNumber: 13, closedAt: '2026/08/30 09:52:00', batteryPercent: 70 });
    state.mobileBeaconOps.push({ beaconNumber: 12, closedAt: '2026/08/30 09:47:00', batteryPercent: 70 });
    await printPendingSlips(printer);
    assert.deepEqual(printed, [2, 3]);
  });

  it('a printer failure loses one slip, never loops', async () => {
    await setPrintSplitsEnabled(true);
    state.mobileBeaconOps.push({ beaconNumber: 12, closedAt: '2026/08/30 09:41:00', batteryPercent: 70 });
    const warn = console.warn; console.warn = () => {};
    try {
      assert.equal(await printPendingSlips(async () => { throw new Error('paper jam'); }), 0);
      assert.equal(await printPendingSlips(printer), 0); // already marked, not retried
    } finally { console.warn = warn; }
  });

  it('closing a bib by hand closes it and, with printing on, prints its slip', async () => {
    await setPrintSplitsEnabled(true);
    assert.equal(describeBib(2).closed, false);
    await closeBibAndPrint(2, printer);
    assert.equal(describeBib(2).closed, true);
    assert.equal(describeBib(2).source, 'manual');
    assert.deepEqual(printed, [2]);
  });

  it('closing by hand with printing off closes without printing', async () => {
    await closeBibAndPrint(2, printer);
    assert.equal(describeBib(2).closed, true);
    assert.deepEqual(printed, []);
  });

  it('closing an already-closed bib does nothing', async () => {
    await closeBibAndPrint(1, printer); // beacon-closed already
    assert.equal(state.progressAdjust.length, 0);
  });

  it('unclose reopens it, and closing again is a new close that prints again', async () => {
    await setPrintSplitsEnabled(true);
    await closeBibAndPrint(2, printer);
    await uncloseBibNow(2);
    assert.equal(describeBib(2).closed, false);
    await closeBibAndPrint(2, printer);
    assert.deepEqual(printed, [2, 2]);
  });

  it('unclose also takes back a beacon close', async () => {
    await uncloseBibNow(1);
    assert.equal(describeBib(1).closed, false);
  });

  it('re-print works on a closed bib whether or not printing is switched on, and not on an open one', async () => {
    assert.equal(await reprintSlip(1, printer), true);
    assert.equal(await reprintSlip(2, printer), false);
    assert.deepEqual(printed, [1]);
  });

  it('describeBib says no for a bib that is not an entry', () => {
    assert.equal(describeBib(99).exists, false);
  });
});

describe('splits slip: a checkpoint that may just be out of touch', () => {
  // Alice (1) and Cy (3) have all three checkpoints; Bob (2) has no CP2 but finished.
  beforeEach(() => {
    const row = (bib, tods) => ({
      bibNumber: bib,
      cpTimes: Object.fromEntries(Object.entries(tods).map(([k, v]) => [k, v.replace(/^09/, '00')])),
      cpTimesOfDay: tods,
    });
    state.mobileCheckpoints = [
      row(1, { 1: '09:10:00', 2: '09:20:00', 3: '09:30:00' }),
      row(2, { 1: '09:12:00', 3: '09:32:00' }),
      row(3, { 1: '09:14:00', 2: '09:24:00', 3: '09:34:00' }),
    ];
  });

  it('lists the missing checkpoint as ??? while its phone has not been heard from beyond the runner, and flags it', () => {
    setCpHeard({ 2: '09:21:00' });
    const d = buildSplitsSlipData(2);
    assert.deepEqual(d.cps.map(c => [c.label, c.elapsed, c.leg, !!c.unknown]), [
      ['CP1', '00:12:00', '00:12:00', false], ['CP2', '???', '???', true], ['CP3', '00:32:00', '00:20:00', false],
    ]);
    assert.equal(d.hasUnknownCp, true);
    const html = buildSplitsSlipHTML(d, { logo: '', sponsors: [] });
    assert.match(html, /<span>CP2<\/span><span>\?\?\?<\/span><span>\?\?\?<\/span>/);
    assert.match(html, /\?\?\? = no data from that checkpoint yet/);
  });

  it('leaves it off, with no note, once the checkpoint has been heard from beyond them (a real miss)', () => {
    setCpHeard({ 2: '09:40:00' });
    const d = buildSplitsSlipData(2);
    assert.deepEqual(d.cps.map(c => c.label), ['CP1', 'CP3']);
    assert.equal(d.hasUnknownCp, false);
    assert.doesNotMatch(buildSplitsSlipHTML(d, { logo: '', sponsors: [] }), /no data from that checkpoint yet/);
  });

  it('a runner with every checkpoint has no ??? and no note', () => {
    const d = buildSplitsSlipData(1);
    assert.equal(d.hasUnknownCp, false);
    assert.deepEqual(d.cps.map(c => c.label), ['CP1', 'CP2', 'CP3']);
  });
});

describe('splits-slip.js: the RaceMaster credit line', () => {
  it('the slip ends with "Generated by RaceMaster on <date>", the GitHub mark as inline SVG and no link', () => {
    const d = buildSplitsSlipData(1);
    assert.match(d.generatedOn, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
    const html = buildSplitsSlipHTML(d);
    assert.match(html, /<p class="ssl-credit">Generated by <span class="ssl-credit-name"><svg[^>]*>.*<\/svg>RaceMaster<\/span> on [^<]+<\/p>\s*<\/div>\s*$/s);
    assert.ok(html.includes(d.generatedOn));
    assert.ok(!/<a /.test(html.slice(html.indexOf('ssl-credit'))));
  });

  it('comes after the boiler-plate text and the sponsor logos', () => {
    const html = buildSplitsSlipHTML(buildSplitsSlipData(1), { logo: '', sponsors: ['data:image/png;base64,AAAA'] });
    assert.ok(html.indexOf('ssl-boilerplate') < html.indexOf('ssl-sponsor') && html.indexOf('ssl-sponsor') < html.indexOf('ssl-credit'));
  });
});
