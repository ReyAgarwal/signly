/**
 * download.js
 * -----------
 * Downloads the two big hand-tracking files and reports real progress, so a slow
 * connection shows "42%" instead of a message that never changes. It also makes sure
 * those files get saved for offline use.
 */

/**
 * How big each file is, in bytes. The server does send a size, but it's the compressed one,
 * and we count bytes after they're unpacked. A test checks these against the real files.
 */
export const TRACKER_FILE_SIZES = {
  'vision_wasm_internal.wasm': 11153617,
  'hand_landmarker.task': 7819105,
};

/**
 * Downloads files at the same time.
 * @param {string[]} urls - What to download.
 * @param {function(number):void} onProgress - Called with how much is done, 0 to 1.
 * @returns {Promise<Uint8Array[]>} Each file's contents, in the same order.
 */
export async function downloadAll(urls, onProgress) {
  const sizeOf = (url) => TRACKER_FILE_SIZES[url.split('/').pop()] ?? 0;
  const total = urls.reduce((sum, url) => sum + sizeOf(url), 0);
  let received = 0;

  const downloadOne = async (url) => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error('Could not download ' + url + ' (' + response.status + ')');
    }
    const pieces = [];
    for (const reader = response.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      pieces.push(value);
      received += value.length;
      onProgress(Math.min(1, received / total));
    }
    return new Uint8Array(await new Blob(pieces).arrayBuffer());
  };
  return Promise.all(urls.map(downloadOne));
}

/**
 * Makes sure files are in the offline copy (see sw.js). The service worker saves what
 * it sees being downloaded, but on a first visit the camera can start before the
 * service worker does. Then it missed the download, so we ask for those files again.
 * (The browser usually still has them, so this rarely uses the internet.)
 * @param {string[]} urls - The files to keep.
 * @returns {Promise<void>} When they're saved. On localhost this waits forever, which is harmless.
 */
export async function keepForOffline(urls) {
  if (!('serviceWorker' in navigator)) {
    return;
  }
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
    });
  }
  for (const url of urls) {
    if (!(await caches.match(url))) {
      await fetch(url);
    }
  }
}
