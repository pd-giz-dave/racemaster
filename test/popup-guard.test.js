'use strict';

// js/popup-guard.js: complain once, clearly, when the browser refuses to open a window.

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installWindowMock } from './helpers/mock-browser.js';
import { openWindow, reportPopupBlocked, popupBlockedStatus, POPUP_BLOCKED_MESSAGE } from '../js/popup-guard.js';

let blocked;
beforeEach(() => {
  installWindowMock();
  blocked = [];
  window.addEventListener('rm:popup-blocked', e => blocked.push(e.detail.what));
});

describe('popup-guard.js', () => {
  it('returns the window and says nothing when the browser opens it', () => {
    const win = { name: 'w' };
    window.open = () => win;
    assert.equal(openWindow('/x', '_blank', undefined, 'print'), win);
    assert.deepEqual(blocked, []);
  });

  it('reports a refusal, naming what was being attempted, and returns null', () => {
    window.open = () => null;
    assert.equal(openWindow('/x', '_blank', undefined, 'open the print window'), null);
    assert.deepEqual(blocked, ['open the print window']);
  });

  it('passes the url, target and features through', () => {
    const seen = [];
    window.open = (...a) => { seen.push(a); return {}; };
    openWindow('/u', 't', 'width=1', 'x');
    assert.deepEqual(seen, [['/u', 't', 'width=1']]);
  });

  it('reportPopupBlocked is safe with no window at all', () => {
    const saved = globalThis.window;
    delete globalThis.window;
    assert.doesNotThrow(() => reportPopupBlocked('x'));
    globalThis.window = saved;
  });

  it('the status text names the action, then how to fix it', () => {
    assert.equal(popupBlockedStatus(), POPUP_BLOCKED_MESSAGE);
    assert.match(popupBlockedStatus('open the print window'), /^Could not open the print window\. Pop-ups are blocked/);
    assert.match(POPUP_BLOCKED_MESSAGE, /Allow pop-ups/);
  });
});
