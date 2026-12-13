'use strict';

// js/print-text.js: the Event Settings boiler-plate text as HTML — plain text, escaped, where a blank
// line starts a new line (its own <p>) and nothing else is formatted.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { boilerplateBlocks, boilerplateHTML } from '../js/print-text.js';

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
