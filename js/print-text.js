'use strict';

// Turns the Event Settings "Boiler-plate Text" (state.event.boilerplate) into HTML for the splits
// slip and the results. Plain text only: every character is escaped, so a "<" or "&" prints as
// typed. The one bit of layout is that a blank line (a line empty or holding only spaces) starts a
// new line in the output, as its own <p>; a single line break inside a block is just a space, as it
// would be on any web page, and runs of blank lines count as one.

import { escHtml } from './utils.js';

// The blocks of text between blank lines, trimmed, none empty.
export function boilerplateBlocks(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map(b => b.trim())
    .filter(Boolean);
}

// One <p class="cls"> per block, or '' when there is no text, so a caller can drop it straight in.
// cls is a trusted class name (the caller's own).
export function boilerplateHTML(text, cls = 'print-boilerplate') {
  return boilerplateBlocks(text).map(b => `<p class="${cls}">${escHtml(b)}</p>`).join('');
}
