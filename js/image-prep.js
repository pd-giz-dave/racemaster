'use strict';

// Prepares a picture chosen on Event Settings (the event logo, the two sponsor logos) for the published
// results and for printing on an 80mm thermal slip, and for storing inside the event itself as a data URL. A data URL is used so
// the picture needs no network request at print time: a script-created print popup/iframe isn't
// controlled by the service worker (see js/forms/preview.js's header), so an <img src="/file.png">
// there would load online and print blank offline. It also travels with the dataset, so it follows
// the event to another laptop.
//
// The picture is STORED IN COLOUR: shrunk to fit the printable width (about 72mm, roughly 576 dots at
// the usual 203 dpi), flattened onto white (so transparency can't turn black) and re-encoded as a PNG,
// or a JPEG when that is much smaller. The published results show it as it is. Only the thermal
// printer needs black and white, since its head prints black or white only and a washed-out or coloured
// logo would come out muddy, so that conversion is a separate step applied at print time to a copy:
// toThermalDataUrl(), which turns it to greyscale and levels-stretches it. The stored picture is never
// altered by it. A picture that still comes out over MAX_IMAGE_CHARS is shrunk further, and refused if
// it can't be made small enough, since the whole dataset is re-sent on every save.
//
// fitWithin(), flattenToGrey(), shrinkWidths() and renderUnderLimit() are pure (unit tested); prepareImageFile() and toThermalDataUrl() are the browser parts (Image + canvas) and
// imageTag() builds the <img> a form puts in its printout.

import { escHtml } from './utils.js';

export const MAX_LOGO_WIDTH_PX  = 576;
export const MAX_LOGO_HEIGHT_PX = 288;
export const MAX_IMAGE_CHARS    = 90000; // of the data URL (~66 KB of PNG)
const MIN_WIDTH_PX = 96;

// The largest size within maxW x maxH that keeps the aspect ratio. Never enlarges; at least 1x1.
export function fitWithin(w, h, maxW, maxH) {
  const scale = Math.min(1, maxW / w, maxH / h);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

// Flattens RGBA pixel data (a Uint8ClampedArray, edited in place) onto white as greyscale, then
// stretches the levels so the darkest pixel becomes black and the lightest white. Returns the
// { min, max } greys found before stretching. A flat picture (all one grey) is left as it is.
export function flattenToGrey(rgba) {
  let min = 255, max = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    const r = rgba[i] * a + 255 * (1 - a);
    const g = rgba[i + 1] * a + 255 * (1 - a);
    const b = rgba[i + 2] * a + 255 * (1 - a);
    const grey = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    rgba[i] = rgba[i + 1] = rgba[i + 2] = grey;
    rgba[i + 3] = 255;
    if (grey < min) min = grey;
    if (grey > max) max = grey;
  }
  if (max - min >= 8) {
    const span = max - min;
    for (let i = 0; i < rgba.length; i += 4) {
      const v = Math.round((rgba[i] - min) * 255 / span);
      rgba[i] = rgba[i + 1] = rgba[i + 2] = v;
    }
  }
  return { min, max };
}

// The widths to try, widest first: the full width then smaller steps, none below MIN_WIDTH_PX.
export function shrinkWidths(startWidth) {
  const out = [];
  for (const f of [1, 0.75, 0.5, 0.35]) {
    const w = Math.round(startWidth * f);
    if (w >= MIN_WIDTH_PX && !out.includes(w)) out.push(w);
  }
  return out.length ? out : [Math.max(1, startWidth)];
}

// Renders at each width in turn until the result's dataUrl fits maxChars. render(widthPx) returns
// { dataUrl, width, height } (sync or async). Throws if even the smallest is too big.
export async function renderUnderLimit(render, startWidth, maxChars = MAX_IMAGE_CHARS) {
  let last = null;
  for (const w of shrinkWidths(startWidth)) {
    last = await render(w);
    if (last.dataUrl.length <= maxChars) return { ...last, chars: last.dataUrl.length };
  }
  throw new Error(`That picture is too detailed to store (over ${Math.round(maxChars / 1000)} KB even when shrunk). `
    + `Try a simpler one, such as a plain logo with flat colours.`);
}

const smaller = (a, b) => (b.length < a.length ? b : a);

// Browser only: reads an image File, and resolves { dataUrl, width, height, chars }.
export async function prepareImageFile(file, { maxWidth = MAX_LOGO_WIDTH_PX, maxHeight = MAX_LOGO_HEIGHT_PX, maxChars = MAX_IMAGE_CHARS } = {}) {
  if (!file || !/^image\//.test(file.type)) throw new Error('That file is not a picture.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); }
    catch { throw new Error("That picture couldn't be read — is it a damaged or unsupported image?"); }
    const natW = img.naturalWidth, natH = img.naturalHeight;
    if (!natW || !natH) throw new Error('That picture has no size (an SVG needs a width and height).');

    return await renderUnderLimit(widthPx => {
      const { width, height } = fitWithin(natW, natH, widthPx, maxHeight);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);
      // The white fill above already flattens a fully transparent pixel; partly transparent edges are
      // blended onto it by drawImage, so the canvas is opaque and the colour is kept as it is.
      const png = canvas.toDataURL('image/png');
      // A photographic or gradient logo can be far smaller as a JPEG (flattened onto white, so nothing is
      // lost to transparency); only worth trying when the PNG is over the limit.
      const dataUrl = png.length > maxChars ? smaller(png, canvas.toDataURL('image/jpeg', 0.85)) : png;
      return { dataUrl, width, height };
    }, maxWidth, maxChars);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Browser only: a black-and-white copy of a stored picture for the thermal printer, as a PNG data URL
// (flattened onto white, greyscale, levels-stretched; see flattenToGrey). The slip that prints logos on
// the thermal printer passes each stored picture through this first, so a colour logo is only ever
// reduced for the printer and the published results keep the colour. Resolves '' for no picture, and
// rejects if the picture can't be decoded (the caller reports it like any other failed image).
export async function toThermalDataUrl(dataUrl) {
  if (!dataUrl) return '';
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  flattenToGrey(data.data);
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL('image/png');
}

// The <img> for a stored picture, or '' when there isn't one, so a form can drop it straight in.
// cls is a trusted class name (the form's own); the data URL is escaped regardless.
export function imageTag(dataUrl, cls = 'print-logo', alt = '') {
  if (!dataUrl) return '';
  return `<img class="${cls}" src="${escHtml(dataUrl)}" alt="${escHtml(alt)}">`;
}
