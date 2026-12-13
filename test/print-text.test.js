'use strict';

// js/print-text.js: the Event Settings boiler-plate text as HTML — plain text, escaped, where a blank
// line starts a new line (its own <p>) and nothing else is formatted.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { boilerplateBlocks, boilerplateHTML, linkifyText } from '../js/print-text.js';

describe('boilerplateBlocks', () => {
  it('splits on blank lines', () => {
    assert.deepEqual(boilerplateBlocks('One\n\nTwo'), ['One', 'Two']);
  });

  it('treats a line of only spaces or tabs as blank', () => {
    assert.deepEqual(boilerplateBlocks('One\n  \t \nTwo'), ['One', 'Two']);
  });

  it('counts a run of blank lines as one', () => {
    assert.deepEqual(boilerplateBlocks('One\n\n\n\n\nTwo'), ['One', 'Two']);
  });

  it('keeps a single line break inside a block', () => {
    assert.deepEqual(boilerplateBlocks('Line one\nline two\n\nNext'), ['Line one\nline two', 'Next']);
  });

  it('accepts Windows and old Mac line endings', () => {
    assert.deepEqual(boilerplateBlocks('One\r\n\r\nTwo\r\rThree'), ['One', 'Two', 'Three']);
  });

  it('trims each block and drops empty ones', () => {
    assert.deepEqual(boilerplateBlocks('\n\n  One  \n\n\n  \n'), ['One']);
  });

  it('is empty for nothing', () => {
    for (const v of ['', '   ', '\n\n', null, undefined]) assert.deepEqual(boilerplateBlocks(v), []);
  });
});

describe('boilerplateHTML', () => {
  it('is empty when there is no text', () => {
    assert.equal(boilerplateHTML(''), '');
    assert.equal(boilerplateHTML(undefined), '');
  });

  it('makes one paragraph per block with the default class', () => {
    assert.equal(boilerplateHTML('Thanks\n\nSee you next year'),
      '<p class="print-boilerplate">Thanks</p><p class="print-boilerplate">See you next year</p>');
  });

  it('uses the caller\'s class', () => {
    assert.equal(boilerplateHTML('Hi', 're-boilerplate'), '<p class="re-boilerplate">Hi</p>');
  });

  it('escapes everything, so no formatting or markup gets through', () => {
    const h = boilerplateHTML('<b>Bold</b> & "quoted" <script>x</script>');
    assert.ok(!h.includes('<b>') && !h.includes('<script>'));
    assert.match(h, /&lt;b&gt;Bold&lt;\/b&gt; &amp; &quot;quoted&quot;/);
  });

  it('adds no line break for a single newline (it is only whitespace in HTML)', () => {
    assert.ok(!boilerplateHTML('a\nb').includes('<br'));
    assert.equal(boilerplateHTML('a\nb'), '<p class="print-boilerplate">a\nb</p>');
  });
});

describe('linkifyText / boilerplateHTML { links: true }', () => {
  const a = (href, text = href) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

  it('links http(s):// and www. addresses', () => {
    assert.equal(linkifyText('See https://example.com/a now'), `See ${a('https://example.com/a')} now`);
    assert.equal(linkifyText('http://x.org'), a('http://x.org'));
    assert.equal(linkifyText('at www.fell.org today'), `at ${a('https://www.fell.org', 'www.fell.org')} today`);
  });

  it('never links an email address, with or without a mailto:', () => {
    for (const t of ['me@example.com', 'a.b@c.org', 'me@www.example.com', 'mailto:x@y.com', 'Mail Me <me@fell.org>']) {
      assert.ok(!linkifyText(t).includes('<a '), t);
    }
  });

  it('leaves sentence punctuation outside the link', () => {
    assert.equal(linkifyText('Go to https://x.org/r.'), `Go to ${a('https://x.org/r')}.`);
    assert.equal(linkifyText('(see https://x.org)'), `(see ${a('https://x.org')})`);
    assert.equal(linkifyText('https://x.org, www.y.org; ok'), `${a('https://x.org')}, ${a('https://www.y.org', 'www.y.org')}; ok`);
    assert.equal(linkifyText('https://en.wiki.org/p_(1)'), a('https://en.wiki.org/p_(1)'));
  });

  it('keeps an @ inside the path of a real address', () => {
    assert.equal(linkifyText('https://x.org/@user'), a('https://x.org/@user'));
  });

  it('does not link a bare scheme or www.', () => {
    assert.equal(linkifyText('http:// and www. alone'), 'http:// and www. alone');
  });

  it('escapes the text around the link and inside its href', () => {
    assert.equal(linkifyText('<b>https://e.com/?a=1&b=2</b>'), `&lt;b&gt;${a('https://e.com/?a=1&amp;b=2')}&lt;/b&gt;`);
    assert.ok(!/href="(?!https?:)/.test(linkifyText('javascript:alert(1) www.x.org')));
  });

  it('only links when asked: off by default', () => {
    assert.equal(boilerplateHTML('See https://x.org'), '<p class="print-boilerplate">See https://x.org</p>');
    assert.equal(boilerplateHTML('See https://x.org', 'c', { links: true }), `<p class="c">See ${a('https://x.org')}</p>`);
  });
});
