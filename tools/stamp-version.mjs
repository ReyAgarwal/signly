/**
 * stamp-version.mjs
 * -----------------
 * Stops browsers from mixing old and new files after an update.
 *
 * Browsers keep a copy of each file for a while (GitHub Pages says 10
 * minutes). Right after an update, a browser could use the NEW main.js with
 * an OLD cached ui.js; the app then fails to start, and nothing works, not
 * even the camera. The fix is to give every file a version tag in its
 * address, like "js/ui.js?v=3f9a1c2b". When the code changes, the tag
 * changes, so the browser has to download the new copy.
 *
 * This script:
 *   1. makes a short "fingerprint" (hash) of every JavaScript and CSS file, and the 3D hands,
 *   2. writes it into index.html: on the stylesheet, on main.js, and in an
 *      "import map" that tells the browser to add the tag to every module
 *      that main.js imports,
 *   3. writes it into sw.js, which is how browsers with a saved offline copy notice
 *      there's an update.
 *
 * Run it after changing any .js or .css file, or the 3D hands:   node tools/stamp-version.mjs
 * (A unit test fails if you forget, so the site can't be published unstamped.)
 */

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const PROJECT = new URL('../', import.meta.url);
const START = '<!-- version-stamp: start (made by tools/stamp-version.mjs, do not edit by hand) -->';
const END = '<!-- version-stamp: end -->';

/** The line in sw.js that holds the tag. */
export const SW_VERSION = /const VERSION = '(\w+)';/;

/**
 * Lists every JavaScript file the page loads, as paths like "js/modes/learnMode.js".
 * @returns {string[]} The paths, sorted so the result is always the same.
 */
export function listModules() {
  const files = [];
  for (const folder of ['js', 'js/modes']) {
    for (const name of readdirSync(new URL(folder + '/', PROJECT))) {
      if (name.endsWith('.js')) {
        files.push(folder + '/' + name);
      }
    }
  }
  return files.sort();
}

/**
 * Makes the version tag: the first 10 characters of a SHA-1 hash of all the
 * JavaScript, CSS, and 3D hands. Same files in, same tag out; any change gives a new tag.
 * (sw.js contains the tag itself, so that line is left out of its fingerprint.)
 * @returns {string} The tag, e.g. "3f9a1c2b7d".
 */
export function currentVersion() {
  const hash = createHash('sha1');
  for (const path of [...listModules(), 'css/style.css', 'data/hands3d.json', 'data/hands3d.bin']) {
    hash.update(path);
    hash.update(readFileSync(new URL(path, PROJECT)));
  }
  hash.update(readFileSync(new URL('sw.js', PROJECT), 'utf8').replace(SW_VERSION, ''));
  return hash.digest('hex').slice(0, 10);
}

/**
 * Builds the block of HTML that loads the stylesheet, the import map, and main.js.
 * @param {string} version - The version tag.
 * @returns {string} The HTML.
 */
export function stampBlock(version) {
  const imports = {};
  for (const path of listModules()) {
    imports['./' + path] = './' + path + '?v=' + version;
  }
  const map = JSON.stringify({ imports }, null, 2).replace(/\n/g, '\n  ');
  return [
    START,
    '  <link rel="stylesheet" href="css/style.css?v=' + version + '">',
    '  <script type="importmap">',
    '  ' + map,
    '  </script>',
    '  <script type="module" src="js/main.js?v=' + version + '"></script>',
    '  ' + END,
  ].join('\n');
}

/**
 * Finds the version tag currently written in index.html.
 * @param {string} html - The page.
 * @returns {string|null} The tag, or null if the page isn't stamped.
 */
export function stampedVersion(html) {
  const match = html.match(/js\/main\.js\?v=([0-9a-f]+)/);
  return match ? match[1] : null;
}

// Only rewrite index.html when this file is run directly (not when a test imports it).
if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const pagePath = new URL('index.html', PROJECT);
  let html = readFileSync(pagePath, 'utf8');
  const version = currentVersion();
  if (html.includes(START)) {
    const begin = html.indexOf(START);
    const finish = html.indexOf(END) + END.length;
    html = html.slice(0, begin) + stampBlock(version).trimStart() + html.slice(finish);
  } else {
    html = html.replace(
      /  <link rel="stylesheet" href="css\/style\.css[^"]*">\n  <script type="module" src="js\/main\.js[^"]*"><\/script>/,
      '  ' + stampBlock(version),
    );
  }
  writeFileSync(pagePath, html);
  const workerPath = new URL('sw.js', PROJECT);
  writeFileSync(workerPath, readFileSync(workerPath, 'utf8').replace(SW_VERSION, "const VERSION = '" + version + "';"));
  console.log('index.html and sw.js stamped with version', version);
}
