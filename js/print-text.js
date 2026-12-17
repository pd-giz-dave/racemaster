'use strict';

// Turns the Event Settings "Boiler-plate Text" (state.event.boilerplate) into HTML for the splits
// slip and the results. Plain text only: every character is escaped, so a "<" or "&" prints as
// typed. The one bit of layout is that a blank line (a line empty or holding only spaces) starts a
// new line in the output, as its own <p>; a single line break inside a block is just a space, as it
// would be on any web page, and runs of blank lines count as one.
//
// Pages that can be clicked (the published results) pass { links: true } to make web and email addresses
// in the text real links. A web address is linked only when it is an explicit http:// or https:// address,
// or starts www.; an email address (name@domain.tld, with or without a leading mailto:) becomes a mailto:
// link; nothing else is linked. The text around and inside a link is still escaped, and an href can only
// ever be http(s) or mailto:.
//
// webLinkHref() is the same rule for a single typed address (the Printing tab's link fields): it also
// accepts a bare domain such as example.org/results, and answers '' for anything that is not a web
// address, including an email address or any other kind of link (javascript:, mailto:, file: ...).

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
// longer word, path or email address (so the www.example.com in "me@www.example.com" is part of that
// email address, not a web address of its own).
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

// The https/http address a typed link means, or '' when it is not a web address. The text is trimmed; a bare
// domain (example.org, www.example.org/x) gets https:// put in front. A port needs the full http(s):// form.
const BARE_DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:[/?#]\S*)?$/i;
export function webLinkHref(text) {
  const t = String(text ?? '').trim();
  if (!t || /[\s<>"@]/.test(t)) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return /^https?:\/\/[^/?#]*[a-z0-9]/i.test(t) ? t : '';
  return BARE_DOMAIN_RE.test(t) ? `https://${t}` : '';
}

// An email address: letters, digits and . _ % + - before the @, then a domain ending in a 2+ letter ending.
// It must not start in the middle of a longer run of those characters. A leading mailto: is part of the match.
const EMAIL_SRC = '(?<![A-Za-z0-9._%+-])(?:mailto:)?[A-Za-z0-9][A-Za-z0-9._%+-]*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\\.)+[A-Za-z]{2,}';
// Group 1 is a web address, group 2 an email address. The leftmost match wins, so an @ inside a web
// address's path (https://x.org/@user) stays part of that address.
const LINK_RE = new RegExp(`(${URL_RE.source})|(${EMAIL_SRC})`, 'gi');

// Escaped text with its web addresses made into links and its email addresses into mailto: links, all
// target _blank, rel noopener: a mailto: that opens a web mail site (the browser's chosen handler) then
// opens it in a new tab instead of replacing the results page.
export function linkifyText(text) {
  const s = String(text ?? '');
  let out = '', pos = 0;
  for (const m of s.matchAll(LINK_RE)) {
    if (m[2] !== undefined) {
      const mail = m[2];
      out += escHtml(s.slice(pos, m.index)) + `<a href="mailto:${escHtml(mail.replace(/^mailto:/i, ''))}" target="_blank" rel="noopener">${escHtml(mail)}</a>`;
      pos = m.index + mail.length;
      continue;
    }
    const url = trimUrl(m[1]);
    if (!/^(?:https?:\/\/)?[^\s/]*[a-z0-9]/i.test(url) || /^(?:https?:\/\/|www\.)$/i.test(url)) continue;
    const href = /^https?:/i.test(url) ? url : `https://${url}`;
    out += escHtml(s.slice(pos, m.index)) + `<a href="${escHtml(href)}" target="_blank" rel="noopener">${escHtml(url)}</a>`;
    pos = m.index + url.length;
  }
  return out + escHtml(s.slice(pos));
}

// One <p class="cls"> per block, or '' when there is no text, so a caller can drop it straight in.
// cls is a trusted class name (the caller's own). opts.links: make web addresses clickable (see above).
export function boilerplateHTML(text, cls = 'print-boilerplate', { links = false } = {}) {
  return boilerplateBlocks(text).map(b => `<p class="${cls}">${links ? linkifyText(b) : escHtml(b)}</p>`).join('');
}
