'use strict';

// js/forms/preview.js: print stylesheets are fetched by the main page and injected as <style> text
// (a script-created about:blank popup/iframe isn't service-worker controlled, so a <link> there
// fails offline). Browser globals are faked just enough to drive openPopup and fetchCssAll.

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fetchCssAll, reportPrintCssFailure, waitForImages, openPopup } from '../js/forms/preview.js';

class FakeEl {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.textContent = ''; this.innerHTML = ''; this.className = ''; }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = v; }
}

function fakePopup() {
  const doc = { head: new FakeEl('head'), body: new FakeEl('body'), title: '', createElement: t => new FakeEl(t) };
  return { document: doc, closed: false, printed: 0, print() { this.printed++; } };
}

const g = globalThis;
let saved, fetched, events, popup;

beforeEach(() => {
  saved = { window: g.window, location: g.location, fetch: g.fetch, CustomEvent: g.CustomEvent };
  fetched = [];
  events = [];
  popup = fakePopup();
  popup.document.querySelectorAll = () => [];
  g.location = { origin: 'https://race.example' };
  g.window = {
    open: () => popup,
    dispatchEvent: e => { events.push(e); return true; },
  };
  g.fetch = async url => {
    fetched.push(url);
    if (url.endsWith('/missing.css')) return { ok: false, status: 404, text: async () => '' };
    if (url.endsWith('/boom.css')) throw new TypeError('Failed to fetch');
    return { ok: true, status: 200, text: async () => `/* ${url} */` };
  };
  g.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
});

afterEach(() => {
  g.window = saved.window; g.location = saved.location; g.fetch = saved.fetch; g.CustomEvent = saved.CustomEvent;
});

const tick = () => new Promise(r => setTimeout(r, 0));

describe('fetchCssAll', () => {
  it('fetches each href from the site root, in order', async () => {
    const r = await fetchCssAll(['css/print.css', 'js/forms/entry-form.css']);
    assert.deepEqual(fetched, ['https://race.example/css/print.css', 'https://race.example/js/forms/entry-form.css']);
    assert.deepEqual(r.texts, ['/* https://race.example/css/print.css */', '/* https://race.example/js/forms/entry-form.css */']);
    assert.deepEqual(r.failed, []);
  });

  it('reports a bad status and a network error as failed, keeping the other results in place', async () => {
    const r = await fetchCssAll(['css/print.css', 'missing.css', 'boom.css']);
    assert.deepEqual(r.failed, ['missing.css', 'boom.css']);
    assert.equal(r.texts[1], '');
    assert.equal(r.texts[2], '');
    assert.match(r.texts[0], /print\.css/);
  });

  it('never rejects, even with nothing to fetch', async () => {
    assert.deepEqual(await fetchCssAll([]), { texts: [], failed: [] });
  });
});

describe('reportPrintCssFailure', () => {
  it('raises rm:print-css-failed with the failed list, and nothing when none failed', () => {
    reportPrintCssFailure([]);
    assert.equal(events.length, 0);
    reportPrintCssFailure(['css/print.css']);
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'rm:print-css-failed');
    assert.deepEqual(events[0].detail.failed, ['css/print.css']);
  });
});

describe('openPopup', () => {
  it('injects fetched CSS as <style> in order ahead of inlineCSS, never as <link>, then prints', async () => {
    openPopup({ title: 'T', cssLinks: ['css/print.css', 'js/forms/x.css'], inlineCSS: '@page{}', html: '<p>hi</p>' });
    const kids = popup.document.head.children;
    assert.deepEqual(kids.map(k => k.tag), ['base', 'meta', 'style', 'style', 'style']);
    assert.ok(!kids.some(k => k.tag === 'link'));
    assert.equal(popup.document.body.innerHTML, '<p>hi</p>');
    assert.equal(popup.printed, 0, 'not printed until the CSS has arrived');
    await tick();
    assert.match(kids[2].textContent, /css\/print\.css/);
    assert.match(kids[3].textContent, /js\/forms\/x\.css/);
    assert.equal(kids[4].textContent, '@page{}');
    assert.equal(popup.printed, 1);
    assert.equal(events.length, 0);
  });

  it('still prints, and raises the warning, when a stylesheet cannot be fetched', async () => {
    openPopup({ title: 'T', cssLinks: ['css/print.css', 'boom.css'], html: '' });
    await tick();
    assert.equal(popup.printed, 1);
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].detail.failed, ['boom.css']);
    assert.match(popup.document.head.children[2].textContent, /print\.css/);
    assert.equal(popup.document.head.children[3].textContent, '');
  });

  it('does not print a window the user has already closed', async () => {
    openPopup({ title: 'T', cssLinks: ['css/print.css'], html: '' });
    popup.closed = true;
    await tick();
    assert.equal(popup.printed, 0);
  });

  it('returns null and fetches nothing when the popup is blocked', () => {
    g.window.open = () => null;
    g.alert = () => {};
    assert.equal(openPopup({ title: 'T', cssLinks: ['css/print.css'], html: '' }), null);
    assert.equal(fetched.length, 0);
    delete g.alert;
  });
});

describe('waitForImages', () => {
  // A fake document whose <img>s decode (or not) as told.
  const docWith = (...imgs) => ({ querySelectorAll: sel => (sel === 'img' ? imgs : []) });
  const img = (alt, decode) => ({ getAttribute: k => (k === 'alt' ? alt : null), decode });

  it('resolves no failures when every picture decodes (or there are none)', async () => {
    assert.deepEqual(await waitForImages(docWith()), []);
    assert.deepEqual(await waitForImages(docWith(img('Logo', async () => {}), img('', () => Promise.resolve()))), []);
  });

  it('lists the pictures that fail to decode, by alt text', async () => {
    const bad = img('Sponsor', () => Promise.reject(new Error('EncodingError')));
    const nameless = img('', () => Promise.reject(new Error('EncodingError')));
    assert.deepEqual(await waitForImages(docWith(img('Logo', async () => {}), bad, nameless)), ['Sponsor', 'picture']);
  });

  it('gives up on a picture that never decodes, after the timeout', async () => {
    const hang = img('Stuck', () => new Promise(() => {}));
    const t0 = Date.now();
    assert.deepEqual(await waitForImages(docWith(hang), 30), ['Stuck']);
    assert.ok(Date.now() - t0 < 1000);
  });
});

describe('print waits for pictures', () => {
  it('reports a failed picture and still prints', async () => {
    popup.document.querySelectorAll = () => [{ getAttribute: () => 'Logo', decode: () => Promise.reject(new Error('x')) }];
    openPopup({ title: 'T', cssLinks: ['css/print.css'], html: '' });
    await tick(); await tick();
    assert.equal(popup.printed, 1);
    const ev = events.find(e => e.type === 'rm:print-image-failed');
    assert.deepEqual(ev?.detail.failed, ['Logo']);
  });

  it('does not print until the pictures have decoded', async () => {
    let release;
    popup.document.querySelectorAll = () => [{ getAttribute: () => 'Logo', decode: () => new Promise(r => { release = r; }) }];
    openPopup({ title: 'T', cssLinks: ['css/print.css'], html: '' });
    await tick(); await tick();
    assert.equal(popup.printed, 0);
    release();
    await tick(); await tick();
    assert.equal(popup.printed, 1);
  });
});
