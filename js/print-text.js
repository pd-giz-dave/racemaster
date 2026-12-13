'use strict';

// Turns the Event Settings "Boiler-plate Text" (state.event.boilerplate) into HTML for the splits
// slip and the results. Plain text only: every character is escaped, so a "<" or "&" prints as
// typed. The one bit of layout is that a blank line (a line empty or holding only spaces) starts a
// new line in the output, as its own <p>; a single line break inside a block is just a space, as it
// would be on any web page, and runs of blank lines count as one.
//
// Pages that can be clicked (the published results) pass { links: true } to make web addresses in the
// text real links. Only an explicit http:// or https:// address, or one starting www., is linked: an
// email address is never turned into a link (not even a mailto:), and nothing else is. The text
// around and inside a link is still escaped, and the href can only ever be http(s).

import { escHtml } from './utils.js';

// The blocks of text between blank lines, trimmed, none empty.
export function boilerplateBlocks(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map(b => b.trim())
    .filter(Boolean);
}

// A web address: http(s)://… up to whitespace or a closing angle bracket, or www.… that is not part of a
// longer word, path or email address (so "me@www.example.com" is left alone).
const URL_RE = /(?:\bhttps?:\/\/|(?<![\w@./:%+-])www\.)[^\s<>"]+/gi;

// Sentence punctuation that ends a sentence rather than the address, trimmed off the end of a match; a
// closing bracket is only trimmed when it has no opening partner inside the address, so wiki-style
// (…) URLs survive but "(see https://x.org)" doesn't swallow the bracket.
const count = (s, ch) => s.split(ch).length - 1;
function trimUrl(url) {
  for (;;) {
    const last = url.slice(-1);
    if (/[.,;:!?'"*]/.test(last)) url = url.slice(0, -1);
    else if (last === ')' && count(url, ')') > count(url, '(')) url = url.slice(0, -1);
    else if (last === ']' && count(url, ']') > count(url, '[')) url = url.slice(0, -1);
    else return url;
  }
}

// Escaped text with its web addresses made into links (target _blank, rel noopener).
export function linkifyText(text) {
  let out = '', pos = 0;
  for (const m of String(text ?? '').matchAll(URL_RE)) {
    const url = trimUrl(m[0]);
    if (!/^(?:https?:\/\/)?[^\s/]*[a-z0-9]/i.test(url) || /^(?:https?:\/\/|www\.)$/i.test(url)) continue;
    const href = /^https?:/i.test(url) ? url : `https://${url}`;
    out += escHtml(text.slice(pos, m.index)) + `<a href="${escHtml(href)}" target="_blank" rel="noopener">${escHtml(url)}</a>`;
    pos = m.index + url.length;
  }
  return out + escHtml(String(text ?? '').slice(pos));
}

// One <p class="cls"> per block, or '' when there is no text, so a caller can drop it straight in.
// cls is a trusted class name (the caller's own). opts.links: make web addresses clickable (see above).
export function boilerplateHTML(text, cls = 'print-boilerplate', { links = false } = {}) {
  return boilerplateBlocks(text).map(b => `<p class="${cls}">${links ? linkifyText(b) : escHtml(b)}</p>`).join('');
}
