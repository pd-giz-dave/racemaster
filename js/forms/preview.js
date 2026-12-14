'use strict';

// Shared print-popup plumbing used by every forms/*.js module: openPopup() opens a blank window,
// injects the given CSS/HTML, and calls print() once all stylesheets have loaded; openPrintPreview
// layers css/print.css plus a form-specific stylesheet on top for the common case. Forms that
// can't use a visible popup (e.g. handicap-start-slip.js, for silent registration-desk printing)
// use printInHiddenFrame() below instead.
//
// The stylesheets are fetched here, by the main page, and injected as <style> text — never linked
// from the popup/iframe. A script-created about:blank window or iframe is NOT controlled by the
// service worker (verified in Chrome: no controller, and even a file that exists only in the
// cache fails to load), so a <link> there goes straight to the network and fails offline; the old
// code treated that error like a load and printed unstyled with no warning. The main page IS
// controlled, so a fetch() from it is served from the precache. A stylesheet that still can't be
// fetched raises the 'rm:print-css-failed' window event (the app shows it as an error status)
// instead of failing silently; the printout still goes ahead, since an unformatted copy may
// beat none. Pictures (the event/sponsor logos) are data URLs inside the HTML, so they need no
// request at all; waitForImages() just holds the print until they have decoded.

import { openWindow } from '../popup-guard.js';

// Fetches each stylesheet (hrefs relative to the site root, e.g. 'css/print.css') through the
// calling page. Resolves { texts, failed } with texts in the same order as hrefs ('' for a
// failure) and failed listing the hrefs that couldn't be had. Never rejects.
export async function fetchCssAll(hrefs) {
  const base = location.origin + '/';
  const results = await Promise.all(hrefs.map(async href => {
    try {
      const res = await fetch(new URL(href, base).href);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { href, text: await res.text() };
    } catch {
      return { href, text: '', failed: true };
    }
  }));
  return { texts: results.map(r => r.text), failed: results.filter(r => r.failed).map(r => r.href) };
}

// Tells the app a print stylesheet couldn't be loaded (see the header). Kept an event so this
// module stays free of ui.js and so a hidden iframe print can report it the same way.
export function reportPrintCssFailure(failed) {
  if (!failed.length) return;
  window.dispatchEvent(new CustomEvent('rm:print-css-failed', { detail: { failed } }));
}

// Waits for every <img> in doc to decode, so print() doesn't fire before a logo has painted (it would
// print as a blank gap). Resolves the list of pictures that failed or took longer than timeoutMs;
// never rejects. A stored picture is a data URL, so this normally takes a few milliseconds.
export async function waitForImages(doc, timeoutMs = 5000) {
  const failed = [];
  await Promise.all([...doc.querySelectorAll('img')].map(async img => {
    let timer;
    try {
      await Promise.race([
        img.decode(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); }),
      ]);
    } catch {
      failed.push(img.getAttribute('alt') || 'picture');
    } finally {
      clearTimeout(timer);
    }
  }));
  return failed;
}

// Like reportPrintCssFailure, for pictures: raises 'rm:print-image-failed' (the app shows it as an
// error status); the printout still goes ahead without them.
export function reportPrintImageFailure(failed) {
  if (!failed.length) return;
  window.dispatchEvent(new CustomEvent('rm:print-image-failed', { detail: { failed } }));
}

function openPopup({ title, cssLinks = [], inlineCSS = null, html }) {
  const win = openWindow('', '_blank', 'width=900,height=700', 'open the print window');
  if (!win) return null;

  const doc  = win.document;
  const head = doc.head;

  const base = doc.createElement('base');
  base.href = location.origin + '/';
  head.appendChild(base);

  doc.title = title;

  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  head.appendChild(meta);

  // One <style> per stylesheet, appended now so they keep their order ahead of inlineCSS, and
  // filled in as soon as the page has fetched the text.
  const styleEls = cssLinks.map(() => {
    const el = doc.createElement('style');
    head.appendChild(el);
    return el;
  });

  if (inlineCSS) {
    const style = doc.createElement('style');
    style.textContent = inlineCSS;
    head.appendChild(style);
  }

  doc.body.className = 'print-preview';
  doc.body.innerHTML = html;

  fetchCssAll(cssLinks).then(async ({ texts, failed }) => {
    texts.forEach((text, i) => { styleEls[i].textContent = text; });
    reportPrintCssFailure(failed);
    reportPrintImageFailure(await waitForImages(doc));
    if (!win.closed) win.print();
  });

  return win;
}

export { openPopup };

// Prints a narrow slip straight to the printer through a hidden iframe — no window for anyone to dismiss,
// which is what registration-desk and finish-line slips need (handicap-start-slip.js, splits-slip.js).
// `cssHref` is the slip's own stylesheet (fetched by this page and injected, see the header), `pageCss`
// the @page/width rules that depend on the slip, `html` its body. Resolves once print() has been called
// (the iframe removes itself after printing). Fully silent printing still needs the browser started with
// its silent-printing flag (e.g. Chrome's --kiosk-printing): a one-time race-day setup this code can't do.
export function printInHiddenFrame({ html, cssHref, pageCss }) {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  const cleanup = () => iframe.remove();

  const doc  = iframe.contentDocument;
  const head = doc.head;

  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  head.appendChild(meta);

  // The <style> is added now, to keep its place ahead of pageCss, and filled in once fetched.
  const cssStyle = doc.createElement('style');
  head.appendChild(cssStyle);
  const cssLoaded = fetchCssAll([cssHref]).then(({ texts, failed }) => {
    cssStyle.textContent = texts[0];
    reportPrintCssFailure(failed);
    return waitForImages(doc).then(reportPrintImageFailure);
  });

  const style = doc.createElement('style');
  style.textContent = pageCss;
  head.appendChild(style);

  doc.body.className = 'print-preview';
  doc.body.innerHTML = html;

  return cssLoaded.then(() => {
    iframe.contentWindow.addEventListener('afterprint', cleanup);
    setTimeout(cleanup, 5000); // fallback in case afterprint doesn't fire
    iframe.contentWindow.print();
  });
}

export function openPrintPreview(contentHTML, title = 'Print Preview', formCss = null, inlineCSS = null) {
  const cssLinks = ['css/print.css'];
  if (formCss) cssLinks.push(formCss);
  openPopup({ title, cssLinks, html: contentHTML, inlineCSS });
}