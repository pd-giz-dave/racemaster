'use strict';

// js/image-prep.js: the pure parts of preparing a logo (sizing, the greyscale conversion used only for
// the thermal printer, shrink-until-small-enough) and the <img>
// builder. prepareImageFile() and toThermalDataUrl() need a browser (Image + canvas) and are checked there.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  fitWithin, flattenToGrey, shrinkWidths, renderUnderLimit, imageTag, MAX_IMAGE_CHARS,
} from '../js/image-prep.js';

describe('fitWithin', () => {
  it('shrinks to the width limit, keeping the aspect ratio', () => {
    assert.deepEqual(fitWithin(1152, 400, 576, 288), { width: 576, height: 200 });
  });

  it('shrinks to the height limit when that is the tighter one', () => {
    assert.deepEqual(fitWithin(400, 800, 576, 288), { width: 144, height: 288 });
  });

  it('never enlarges a small picture', () => {
    assert.deepEqual(fitWithin(100, 50, 576, 288), { width: 100, height: 50 });
  });

  it('never returns less than 1 pixel', () => {
    assert.deepEqual(fitWithin(4000, 1, 576, 288), { width: 576, height: 1 });
  });
});

describe('flattenToGrey', () => {
  const px = (...vals) => new Uint8ClampedArray(vals);

  it('makes every pixel grey and opaque, and stretches the levels to 0..255', () => {
    // dark grey-ish red, light blue: both squeezed into a narrow band, so they stretch to the extremes
    const d = px(100, 100, 100, 255, 180, 180, 180, 255);
    const { min, max } = flattenToGrey(d);
    assert.equal(min, 100);
    assert.equal(max, 180);
    assert.deepEqual([...d], [0, 0, 0, 255, 255, 255, 255, 255]);
  });

  it('composites a transparent pixel onto white', () => {
    const d = px(0, 0, 0, 0, 0, 0, 0, 255); // fully transparent black, then opaque black
    flattenToGrey(d);
    assert.deepEqual([...d], [255, 255, 255, 255, 0, 0, 0, 255]);
  });

  it('weights green most heavily when converting to grey', () => {
    const d = px(255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255);
    flattenToGrey(d);
    // luma: red 76, green 150, blue 29 -> stretched between 29 and 150
    assert.ok(d[4] > d[0] && d[0] > d[8], `green ${d[4]} > red ${d[0]} > blue ${d[8]}`);
  });

  it('leaves a flat picture alone rather than stretching noise', () => {
    const d = px(120, 120, 120, 255, 124, 124, 124, 255);
    flattenToGrey(d);
    assert.deepEqual([...d], [120, 120, 120, 255, 124, 124, 124, 255]);
  });

  it('copes with no pixels at all', () => {
    assert.doesNotThrow(() => flattenToGrey(new Uint8ClampedArray(0)));
  });
});

describe('shrinkWidths', () => {
  it('goes from the full width down in steps, widest first', () => {
    assert.deepEqual(shrinkWidths(576), [576, 432, 288, 202]);
  });

  it('drops widths under the minimum, and keeps at least one', () => {
    assert.deepEqual(shrinkWidths(120), [120]);
    assert.deepEqual(shrinkWidths(50), [50]);
  });
});

describe('renderUnderLimit', () => {
  const fake = size => widthPx => ({ dataUrl: 'x'.repeat(size(widthPx)), width: widthPx, height: 10 });

  it('uses the first width that fits', async () => {
    const calls = [];
    const r = await renderUnderLimit(w => { calls.push(w); return fake(w => w * 100)(w); }, 576, 50000);
    assert.deepEqual(calls, [576, 432]);       // 57600 too big, 43200 fits
    assert.equal(r.width, 432);
    assert.equal(r.chars, 43200);
  });

  it('accepts the full width at once when it already fits', async () => {
    const r = await renderUnderLimit(fake(() => 100), 576);
    assert.equal(r.width, 576);
  });

  it('awaits an async renderer', async () => {
    const r = await renderUnderLimit(async w => fake(() => 10)(w), 576);
    assert.equal(r.width, 576);
  });

  it('refuses a picture that is too big even at the smallest width', async () => {
    await assert.rejects(renderUnderLimit(fake(() => MAX_IMAGE_CHARS + 1), 576), /too detailed/);
  });
});

describe('imageTag', () => {
  it('is empty when there is no picture', () => {
    assert.equal(imageTag(''), '');
    assert.equal(imageTag(undefined), '');
  });

  it('builds an <img> with the default class and an escaped alt', () => {
    assert.equal(imageTag('data:image/png;base64,AAAA', undefined, 'Jim & "Co"'),
      '<img class="print-logo" src="data:image/png;base64,AAAA" alt="Jim &amp; &quot;Co&quot;">');
  });

  it('escapes a data URL that is not what it should be', () => {
    assert.ok(!imageTag('"><script>x</script>').includes('<script>'));
  });

  it('uses a given class', () => {
    assert.match(imageTag('data:x', 'slip-sponsor'), /class="slip-sponsor"/);
  });
});
