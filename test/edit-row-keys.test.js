'use strict';

// js/views/people.js:wireEditRowKeys — in an inline edit row Enter saves and Escape cancels (and Escape is
// stopped so it cannot also reach the app's own Escape-goes-Home handler). A button keeps its own Enter.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { installWindowMock } from './helpers/mock-browser.js';

// people.js pulls in ui.js, which attaches a document listener at load: give it a stub, then import.
installWindowMock();
globalThis.document ??= { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
const { wireEditRowKeys } = await import('../js/views/people.js');

function setup() {
  let handler = null;
  const row = { addEventListener: (type, fn) => { if (type === 'keydown') handler = fn; } };
  const calls = [];
  wireEditRowKeys(row, () => calls.push('save'), () => calls.push('cancel'));
  const press = (key, tagName = 'INPUT') => {
    const ev = { key, target: { tagName }, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
    handler(ev);
    return ev;
  };
  return { calls, press };
}

describe('wireEditRowKeys', () => {
  it('Enter in a field saves', () => {
    const { calls, press } = setup();
    const ev = press('Enter');
    assert.deepEqual(calls, ['save']);
    assert.equal(ev.defaultPrevented, true);
  });
  it('Escape cancels and is kept from the app-wide Escape handler', () => {
    const { calls, press } = setup();
    const ev = press('Escape');
    assert.deepEqual(calls, ['cancel']);
    assert.equal(ev.stopped, true);
    assert.equal(ev.defaultPrevented, true);
  });
  it('Enter on a button is left to the button itself', () => {
    const { calls, press } = setup();
    press('Enter', 'BUTTON');
    assert.deepEqual(calls, []);
  });
  it('other keys do nothing', () => {
    const { calls, press } = setup();
    press('a'); press('Tab');
    assert.deepEqual(calls, []);
  });
});
