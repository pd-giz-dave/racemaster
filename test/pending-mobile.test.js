'use strict';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installLocalStorageMock, installWindowMock } from './helpers/mock-browser.js';

installLocalStorageMock();
installWindowMock();
const { savePendingMobileFile, getPendingMobileFiles, removePendingLines } = await import('../js/pending-mobile.js');

const line = n => ({ lineNumber: n, action: 'Close' });

describe('pending-mobile.js: removePendingLines', () => {
  beforeEach(() => localStorage.clear());

  it('removes only the lines that were delivered, keeping any still waiting to be pushed', () => {
    savePendingMobileFile('dave', 'Race', 'Close phone', 'Close phone', [line(1), line(2), line(3), line(4)]);

    removePendingLines('dave', 'Race', 'Close phone', [3, 4]);

    const [file] = getPendingMobileFiles();
    assert.deepEqual(file.lines.map(l => l.lineNumber), [1, 2]);
  });

  it('removes the file itself once nothing is left in it', () => {
    savePendingMobileFile('dave', 'Race', 'Close phone', 'Close phone', [line(1), line(2)]);

    removePendingLines('dave', 'Race', 'Close phone', [1, 2]);

    assert.deepEqual(getPendingMobileFiles(), []);
  });

  it('leaves other devices, other races and other users alone', () => {
    savePendingMobileFile('dave', 'Race', 'Close phone', 'Close phone', [line(1)]);
    savePendingMobileFile('dave', 'Race', 'Other phone', 'Other phone', [line(1)]);
    savePendingMobileFile('dave', 'Other race', 'Close phone', 'Close phone', [line(1)]);
    savePendingMobileFile('sam', 'Race', 'Close phone', 'Close phone', [line(1)]);

    removePendingLines('dave', 'Race', 'Close phone', [1]);

    assert.equal(getPendingMobileFiles().length, 3);
  });

  it('does nothing for a file that is not there', () => {
    assert.doesNotThrow(() => removePendingLines('dave', 'Race', 'Nobody', [1]));
  });
});
