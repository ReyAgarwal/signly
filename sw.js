/**
 * sw.js
 * -----
 * The service worker: a small script the browser keeps, which can answer the page's
 * requests from saved copies. That's how the website works with no internet after
 * the first visit.
 *
 * The rule that matters most: NEVER MIX OLD AND NEW FILES. A new main.js with an old
 * ui.js would break the app. So each version gets its own box of files (a "cache"):
 *
 *   - Installing a new version fills a new box, and the old box stays in use.
 *   - The new version takes over only after every open Signly tab is closed. Then the
 *     old box is deleted.
 *
 * The hand tracker (about 19 MB) has a separate box. It's saved the first time the camera is used,
 * and it's kept when our own code changes, so an update doesn't download it again.
 *
 * On localhost this isn't used, because serve.py already works offline (see
 * setUpOffline in main.js).
 */

// Written by tools/stamp-version.mjs. A different version here is how browsers notice an update.
const VERSION = '447d75f860';

const APP_CACHE = 'signly-app-' + VERSION;
const TRACKER_CACHE = 'signly-tracker-0.10.35'; // change this if MediaPipe or the model changes

/** Files the app needs that don't have a version tag in their address. */
const OTHER_FILES = [
  'fonts/atkinson-hyperlegible-400.woff2',
  'fonts/atkinson-hyperlegible-700.woff2',
  'fonts/bricolage-grotesque.woff2',
  'data/reference-hands.json',
  'data/hands3d.json',
  'data/hands3d.bin',
  'vendor/mediapipe/vision_bundle.mjs',
  'icons/favicon.svg',
];

/** The big hand-tracking files, saved when they're first used. */
const TRACKER_FOLDERS = ['/vendor/mediapipe/wasm/', '/models/'];

/**
 * Saves every file of this version.
 * @returns {Promise<void>} Fails if anything is missing, and then the browser tries again later.
 */
async function saveApp() {
  const page = await fetch('index.html', { cache: 'no-cache' });
  const html = await page.clone().text();
  // The website might still be updating. Don't save a page that belongs to another version.
  if (!html.includes('?v=' + VERSION)) {
    throw new Error('index.html is a different version');
  }
  const tagged = [...html.matchAll(/"((?:\.\/)?(?:js|css)\/[^"]+\?v=\w+)"/g)].map((match) => match[1]);
  const files = [...new Set([...tagged, ...OTHER_FILES].map((path) => new URL(path, self.location).href))];
  const cache = await caches.open(APP_CACHE);
  await cache.addAll(files.map((url) => new Request(url, { cache: 'no-cache' })));
  await cache.put('index.html', page);
}

/**
 * Deletes the boxes of older versions.
 * @returns {Promise<void>} When it's done.
 */
async function deleteOldCaches() {
  for (const name of await caches.keys()) {
    if (name.startsWith('signly-') && name !== APP_CACHE && name !== TRACKER_CACHE) {
      await caches.delete(name);
    }
  }
}

/**
 * Answers one request: from this version's box if we have it, otherwise from the internet.
 * @param {Request} request - What the page asked for.
 * @returns {Promise<Response>} The file.
 */
async function answer(request) {
  const appCache = await caches.open(APP_CACHE);
  const home = new URL('./', self.location).pathname;
  const path = new URL(request.url).pathname;
  const isHomePage = path === home || path === home + 'index.html';
  const saved = await appCache.match(isHomePage ? 'index.html' : request);
  if (saved) {
    return saved;
  }
  if (!TRACKER_FOLDERS.some((folder) => path.includes(folder))) {
    return fetch(request);
  }
  const trackerCache = await caches.open(TRACKER_CACHE);
  const savedTracker = await trackerCache.match(request);
  if (savedTracker) {
    return savedTracker;
  }
  const response = await fetch(request);
  if (response.ok) {
    await trackerCache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('install', (event) => event.waitUntil(saveApp()));
self.addEventListener('activate', (event) => event.waitUntil(deleteOldCaches().then(() => self.clients.claim())));
self.addEventListener('fetch', (event) => {
  const isOurs = new URL(event.request.url).origin === self.location.origin;
  if (event.request.method === 'GET' && isOurs) {
    event.respondWith(answer(event.request));
  }
});
