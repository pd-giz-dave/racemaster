'use strict';

// The "Download Mobile App" dialog behind the sidebar link of the same name. The link still points
// straight at the APK (so it works if scripting is off, and can be copied), but a normal click is
// intercepted to show this dialog first: what the mobile app is, that the download is meant to be done
// on the phone itself, and that the phone must allow side-loading (installing from outside Google Play)
// because this is a debug build. Download starts the file download; Cancel, Escape or a click outside
// closes the dialog without downloading. Built dynamically with the shared choice-dialog styling, like
// the other modals.

let dialogOpen = false;

// Shows the dialog; resolves true if the operator pressed Download, false otherwise.
export function openAppDownloadDialog(href) {
  return new Promise(resolve => {
    if (dialogOpen) { resolve(false); return; }
    dialogOpen = true;

    const overlay = document.createElement('div');
    overlay.className = 'choice-dialog-overlay';
    const box = document.createElement('div');
    box.className = 'choice-dialog-box choice-dialog-box--wide app-download-box';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'app-download-title');
    box.innerHTML = `
      <h3 id="app-download-title">Download Mobile App</h3>
      <p>RaceMaster Mobile is the Android companion app. It runs on the phones used at the race, records
         what they see (finishes, checkpoints, beacons), and passes it to this app over WiFi.</p>
      <p><b>Do this on the phone.</b> Open RaceMaster in the phone's own browser and use this link there, so
         the file lands on the phone you want to install it on. (Downloading here on the laptop works too,
         but you would then have to copy the file across.)</p>
      <p><b>Side-loading must be allowed.</b> This is a debug build that isn't on Google Play, so Android
         will refuse to install it until you allow your browser to install unknown apps. This is usually under
         <i>Settings &rarr; Apps &rarr; Special access &rarr; Install unknown apps</i> (or <i>Security</i>); pick
         the browser you downloaded with and switch on <i>Allow from this source</i>. The exact wording varies
         between phones. Once the app is installed you can switch it off again.</p>
      <p>After the download finishes, open the file from the browser's download notification or the
         Downloads app and follow the prompts.</p>
      <div class="choice-dialog-btns">
        <button class="btn" id="app-download-go">Download</button>
        <button class="btn btn-secondary choice-dialog-cancel" id="app-download-cancel">Cancel</button>
      </div>`;
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    const close = download => {
      document.removeEventListener('keydown', onKey);
      document.body.removeChild(overlay);
      dialogOpen = false;
      if (download) {
        // A throwaway link click rather than navigating, so the app page stays put.
        const a = document.createElement('a');
        a.href = href;
        a.download = '';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      resolve(download);
    };
    const onKey = e => { if (e.key === 'Escape') close(false); };
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(false); });
    box.querySelector('#app-download-go').addEventListener('click', () => close(true));
    box.querySelector('#app-download-cancel').addEventListener('click', () => close(false));
    setTimeout(() => box.querySelector('#app-download-go')?.focus(), 0);
  });
}

// Hooks the sidebar link so a plain click opens the dialog instead of downloading at once. Modified
// clicks (ctrl/shift/middle: "save link as", open in a new tab) are left to the browser.
export function wireAppDownloadLink() {
  const link = document.getElementById('link-download-app');
  if (!link) return;
  link.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openAppDownloadDialog(link.getAttribute('href'));
  });
}
