/**
 * measure-download.mjs
 * --------------------
 * Adds up everything a browser downloads the first time someone opens Signly:
 *
 *     node tools/measure-download.mjs
 *
 * "On disk" is the real file size. "Download" is the size after gzip, the
 * compression GitHub Pages uses when it sends files. (Fonts are already
 * compressed, so GitHub sends them as they are.)
 *
 * MediaPipe comes in two versions. Every current browser uses the faster
 * "SIMD" one, so the "nosimd" files are not counted.
 */

import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { listModules } from './stamp-version.mjs';

const PROJECT = new URL('../', import.meta.url);

/** Which files are downloaded, in groups that are easy to talk about. */
const FILE_GROUPS = {
  'Page, styles, and our code': ['index.html', 'css/style.css', ...listModules()],
  'Fonts': ['fonts/atkinson-hyperlegible-400.woff2', 'fonts/atkinson-hyperlegible-700.woff2', 'fonts/bricolage-grotesque.woff2'],
  'Real signers\' hands': ['data/reference-hands.json'],
  '3D hands': ['data/hands3d.json', 'data/hands3d.bin'],
  'MediaPipe library': [
    'vendor/mediapipe/vision_bundle.mjs',
    'vendor/mediapipe/wasm/vision_wasm_internal.js',
    'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  ],
  'Hand-tracking model': ['models/hand_landmarker.task'],
};

/**
 * Measures one file.
 * @param {string} path - Path inside the project.
 * @returns {{disk:number, download:number}} Sizes in bytes.
 */
function measureFile(path) {
  const contents = readFileSync(new URL(path, PROJECT));
  const isFont = path.endsWith('.woff2');
  return { disk: contents.length, download: isFont ? contents.length : gzipSync(contents).length };
}

/**
 * Prints one line of the table, in megabytes.
 * @param {string} name - What this line is about.
 * @param {number} disk - Bytes on disk.
 * @param {number} download - Bytes sent.
 * @returns {void}
 */
function printLine(name, disk, download) {
  const megabytes = (bytes) => ((bytes / 1e6).toFixed(2) + ' MB').padStart(10);
  console.log(name.padEnd(28) + megabytes(disk) + megabytes(download));
}

console.log(''.padEnd(28) + '   on disk' + '  download');
let totalDisk = 0;
let totalDownload = 0;
for (const [name, paths] of Object.entries(FILE_GROUPS)) {
  const sizes = paths.map(measureFile);
  const disk = sizes.reduce((sum, size) => sum + size.disk, 0);
  const download = sizes.reduce((sum, size) => sum + size.download, 0);
  printLine(name, disk, download);
  totalDisk += disk;
  totalDownload += download;
}
printLine('Total', totalDisk, totalDownload);
