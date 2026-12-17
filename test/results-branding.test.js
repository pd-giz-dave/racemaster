'use strict';

// js/results-branding.js: the event logo + organisation name header, and the boiler-plate + sponsor
// logos footer, written inline into the published results page.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resultsHeaderHTML, resultsFooterHTML, generatedByHTML, GITHUB_URL, brandLogos, brandBoilerplate } from '../js/results-branding.js';

const LOGO = 'data:image/png;base64,AAAA';
const S1 = 'data:image/png;base64,BBBB';
const S2 = 'data:image/png;base64,CCCC';

describe('resultsHeaderHTML', () => {
  it('is empty with neither a logo nor an organisation name', () => {
    assert.equal(resultsHeaderHTML({}), '');
    assert.equal(resultsHeaderHTML({ logoImage: '', organisation: '   ' }), '');
  });

  it('shows the logo and organisation name together', () => {
    const h = resultsHeaderHTML({ logoImage: LOGO, organisation: 'Shropshire Fell Runners' });
    assert.match(h, /^<div class="re-header"><img class="re-logo" src="data:image\/png;base64,AAAA"/);
    assert.match(h, /<span class="re-org">Shropshire Fell Runners<\/span><\/div>$/);
  });

  it('shows just the name, or just the logo', () => {
    assert.equal(resultsHeaderHTML({ organisation: 'WFRA' }), '<div class="re-header"><span class="re-org">WFRA</span></div>');
    const h = resultsHeaderHTML({ logoImage: LOGO });
    assert.ok(h.includes('<img') && !h.includes('re-org'));
  });

  it('escapes the organisation name', () => {
    const h = resultsHeaderHTML({ organisation: 'A & B <i>Club</i>' });
    assert.ok(h.includes('A &amp; B &lt;i&gt;Club&lt;/i&gt;') && !h.includes('<i>'));
  });

  it('writes the picture inline as a data URL, never a link to a file that a later event could overwrite', () => {
    const h = resultsHeaderHTML({ logoImage: LOGO });
    assert.ok(h.includes('src="data:image/png;base64,AAAA"'));
    assert.ok(!/src="(?!data:)/.test(h));
  });
});

describe('resultsFooterHTML', () => {
  it('is empty with no boiler-plate and no sponsors', () => {
    assert.equal(resultsFooterHTML({}), '');
  });

  it('puts the boiler-plate paragraphs before the sponsor logos, which sit in one row', () => {
    const h = resultsFooterHTML({ boilerplate: 'Thanks\n\nSee you', sponsorImage: S1, sponsorImage2: S2 });
    assert.ok(h.indexOf('re-boilerplate') < h.indexOf('re-sponsors'));
    assert.equal((h.match(/<p class="re-boilerplate">/g) || []).length, 2);
    assert.equal((h.match(/<div class="re-sponsors">/g) || []).length, 1);
    assert.ok(h.indexOf('BBBB') < h.indexOf('CCCC'), 'sponsor 1 then sponsor 2');
    assert.match(h, /alt="Sponsor 1"[\s\S]*alt="Sponsor 2"/);
  });

  it('shows a single sponsor, in either slot', () => {
    assert.equal((resultsFooterHTML({ sponsorImage: S1 }).match(/<img/g) || []).length, 1);
    assert.equal((resultsFooterHTML({ sponsorImage2: S2 }).match(/<img/g) || []).length, 1);
    assert.match(resultsFooterHTML({ sponsorImage2: S2 }), /alt="Sponsor 2"/);
  });

  it('shows the boiler-plate with no sponsors, and sponsors with no boiler-plate', () => {
    const a = resultsFooterHTML({ boilerplate: 'Hi' });
    assert.ok(a.includes('re-boilerplate') && !a.includes('re-sponsors'));
    const b = resultsFooterHTML({ sponsorImage: S1 });
    assert.ok(b.includes('re-sponsors') && !b.includes('re-boilerplate'));
  });

  it('makes web addresses and email addresses in the boiler-plate real links', () => {
    const h = resultsFooterHTML({ boilerplate: 'Results at https://fell.org/r or mail me@fell.org' });
    assert.ok(h.includes('<a href="https://fell.org/r" target="_blank" rel="noopener">https://fell.org/r</a>'));
    assert.ok(h.includes('<a href="mailto:me@fell.org" target="_blank" rel="noopener">me@fell.org</a>'));
    assert.equal((h.match(/<a /g) || []).length, 2);
  });

  it('writes pictures inline and escapes the boiler-plate', () => {
    const h = resultsFooterHTML({ boilerplate: '<b>x</b>', sponsorImage: S1 });
    assert.ok(h.includes('src="data:image/png;base64,BBBB"') && h.includes('&lt;b&gt;x&lt;/b&gt;') && !h.includes('<b>'));
  });
});

describe("the Printing tab's don't-print flags", () => {
  const ev = { logoImage: LOGO, sponsorImage: S1, sponsorImage2: S2, boilerplate: 'Thanks', organisation: 'Fell Club' };

  it('print everything when the flags are unset (the default for older events)', () => {
    assert.deepEqual(brandLogos(ev), { logo: LOGO, sponsors: [S1, S2] });
    assert.equal(brandBoilerplate(ev), 'Thanks');
    assert.ok(resultsHeaderHTML(ev).includes('re-logo'));
    assert.ok(resultsFooterHTML(ev).includes('re-sponsors') && resultsFooterHTML(ev).includes('re-boilerplate'));
  });

  it('noLogoImage drops only the event logo, keeping the organisation name, the sponsors and the text', () => {
    const e = { ...ev, noLogoImage: true };
    assert.deepEqual(brandLogos(e), { logo: '', sponsors: [S1, S2] });
    const header = resultsHeaderHTML(e);
    assert.ok(!header.includes('re-logo') && header.includes('Fell Club'));
    const footer = resultsFooterHTML(e);
    assert.ok(footer.includes('re-sponsors') && footer.includes('re-boilerplate'));
  });

  it('each sponsor has its own flag: leaving one off keeps the other and the event logo', () => {
    const one = { ...ev, noSponsorImage: true };
    assert.deepEqual(brandLogos(one), { logo: LOGO, sponsors: ['', S2] });
    assert.equal((resultsFooterHTML(one).match(/class="re-sponsor"/g) || []).length, 1);
    assert.ok(resultsFooterHTML(one).includes('CCCC') && !resultsFooterHTML(one).includes('BBBB'));
    const two = { ...ev, noSponsorImage2: true };
    assert.deepEqual(brandLogos(two), { logo: LOGO, sponsors: [S1, ''] });
    assert.ok(resultsFooterHTML(two).includes('BBBB') && !resultsFooterHTML(two).includes('CCCC'));
    assert.ok(resultsHeaderHTML(two).includes('re-logo'));
  });

  it('noBoilerplate drops the text but keeps the logos', () => {
    const e = { ...ev, noBoilerplate: true };
    assert.equal(brandBoilerplate(e), '');
    const footer = resultsFooterHTML(e);
    assert.ok(!footer.includes('re-boilerplate') && footer.includes('re-sponsors'));
    assert.ok(resultsHeaderHTML(e).includes('re-logo'));
  });

  it('everything flagged leaves the footer empty, and the header just the organisation name', () => {
    const e = { ...ev, noLogoImage: true, noSponsorImage: true, noSponsorImage2: true, noBoilerplate: true };
    assert.equal(resultsFooterHTML(e), '');
    assert.ok(resultsHeaderHTML(e).includes('Fell Club') && !resultsHeaderHTML(e).includes('<img'));
  });
});

describe('links on the logos and organisation name', () => {
  const link = 'href="https://example.org/club" target="_blank" rel="noopener"';

  it('make the event logo and organisation name links, each with its address in light text underneath', () => {
    const h = resultsHeaderHTML({ logoImage: LOGO, logoLink: 'example.org/club', organisation: 'Fell Club', organisationLink: 'example.org/club' });
    assert.ok(h.includes(`<div class="re-brand re-brand--logo"><a ${link}><img class="re-logo"`));
    assert.ok(h.includes(`<div class="re-brand re-brand--org"><a ${link}><span class="re-org">Fell Club</span></a>`));
    assert.equal(h.split('<span class="re-link-text">').length - 1, 2);
    assert.ok(h.includes(`<span class="re-link-text"><a ${link}>example.org/club</a></span>`));
  });

  it('link only what has one, leaving the rest exactly as before', () => {
    const h = resultsHeaderHTML({ logoImage: LOGO, organisation: 'Fell Club', organisationLink: 'www.example.org' });
    assert.match(h, /^<div class="re-header"><img class="re-logo" src="data:image\/png;base64,AAAA" alt="Event logo">/);
    assert.ok(h.includes('<div class="re-brand re-brand--org">') && !h.includes('re-brand--logo'));
  });

  it('link each sponsor on its own, in its own slot', () => {
    const f = resultsFooterHTML({ sponsorImage: S1, sponsorImage2: S2, sponsorLink2: 'https://two.example.org' });
    assert.ok(f.includes('<img class="re-sponsor" src="data:image/png;base64,BBBB" alt="Sponsor 1">'));
    assert.ok(!f.includes('re-brand--sponsor"><a href="https://one'));
    assert.equal(f.split('re-brand--sponsor').length - 1, 1);
    assert.ok(f.includes('<a href="https://two.example.org" target="_blank" rel="noopener"><img class="re-sponsor" src="data:image/png;base64,CCCC"'));
    assert.ok(f.includes('>https://two.example.org</a></span>'));
  });

  it('ignore a link that is not a web address, an email address or a script', () => {
    for (const bad of ['me@example.org', 'mailto:me@example.org', 'javascript:alert(1)', 'not a link']) {
      const h = resultsHeaderHTML({ logoImage: LOGO, logoLink: bad, organisation: 'X', organisationLink: bad });
      assert.ok(!h.includes('<a ') && !h.includes('re-link-text'), bad);
    }
  });

  it('show a link only with its picture or name: nothing to hang it on, nothing shown', () => {
    assert.equal(resultsHeaderHTML({ logoLink: 'example.org', organisationLink: 'example.org' }), '');
    assert.equal(resultsFooterHTML({ sponsorLink: 'example.org', sponsorLink2: 'example.org' }), '');
    const h = resultsHeaderHTML({ logoImage: LOGO, noLogoImage: true, logoLink: 'example.org', organisation: 'Club' });
    assert.ok(!h.includes('<a ') && h.includes('re-org'));
    const f = resultsFooterHTML({ sponsorImage: S1, noSponsorImage: true, sponsorLink: 'example.org' });
    assert.equal(f, '');
  });

  it('escape the address text and keep it out of any attribute but the href', () => {
    const h = resultsHeaderHTML({ logoImage: LOGO, logoLink: 'example.org/a&b' });
    assert.ok(h.includes('href="https://example.org/a&amp;b"') && h.includes('>example.org/a&amp;b</a>'));
  });
});

describe('generatedByHTML', () => {
  it('links the word RaceMaster, led by the GitHub mark, to the project page', () => {
    const h = generatedByHTML('13 December 2026');
    assert.match(h, new RegExp(`^<p class="re-footer">Generated by <a class="re-gh-link" href="${GITHUB_URL.replace(/[.\/]/g, '\\$&')}" target="_blank" rel="noopener"><svg `));
    assert.match(h, /<\/svg>RaceMaster<\/a> on 13 December 2026<\/p>$/);
    assert.equal(GITHUB_URL, 'https://github.com/pd-giz-dave/racemaster');
  });

  it('is self-contained: an inline SVG, no external image, and the link is the only anchor', () => {
    const h = generatedByHTML('x');
    assert.ok(h.includes('<svg') && h.includes('<path'));
    assert.ok(!h.includes('<img') && !/src=/.test(h));
    assert.equal((h.match(/<a /g) || []).length, 1);
  });

  it('escapes the date text', () => {
    assert.ok(generatedByHTML('<b>').includes('on &lt;b&gt;</p>'));
  });
});
