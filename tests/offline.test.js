/**
 * offline.test.js
 * ---------------
 * Tests the service worker (sw.js) with pretend browser storage, and the
 * download progress (js/download.js).
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { downloadAll, TRACKER_FILE_SIZES } from '../js/download.js';
import { SW_VERSION } from '../tools/stamp-version.mjs';

const PROJECT = new URL('../', import.meta.url);
const SITE = 'https://example.test/signly/';
const source = readFileSync(new URL('sw.js', PROJECT), 'utf8');

/**
 * Makes a pretend website and browser storage, shared by every version of the worker.
 * @returns {Object} files = what the server has (path -> text), online = is the server reachable,
 *   run(version) = starts a worker and returns { install, activate, get }.
 */
function makeWorld() {
  const boxes = new Map();
  const world = { files: {}, online: true, downloads: [], boxes };
  const addressOf = (request) => new URL(request.url ?? request, SITE).href;
  const fetchFile = async (request) => {
    const path = addressOf(request).replace(SITE, '');
    if (!world.online || world.files[path] === undefined) {
      throw new Error('no internet, or missing file: ' + path);
    }
    world.downloads.push(path);
    return new Response(world.files[path]);
  };
  const open = async (name) => {
    if (!boxes.has(name)) boxes.set(name, new Map());
    const box = boxes.get(name);
    return {
      match: async (request) => box.get(addressOf(request))?.clone(),
      put: async (request, response) => { box.set(addressOf(request), response); },
      addAll: async (requests) => {
        for (const request of requests) box.set(addressOf(request), await fetchFile(request));
      },
    };
  };
  world.run = (version) => {
    const listeners = {};
    vm.runInNewContext(source.replace(SW_VERSION, "const VERSION = '" + version + "';"), {
      self: { location: new URL(SITE + 'sw.js'), clients: { claim() {} }, addEventListener: (type, fn) => { listeners[type] = fn; } },
      caches: { open, keys: async () => [...boxes.keys()], delete: async (name) => boxes.delete(name) },
      fetch: fetchFile,
      Request: class { constructor(url) { this.url = url; } },
      URL, Set, Error, Promise,
    });
    const fire = async (type) => { let work; listeners[type]({ waitUntil: (promise) => { work = promise; } }); await work; };
    return {
      install: () => fire('install'),
      activate: () => fire('activate'),
      get: async (path) => {
        let reply;
        listeners.fetch({ request: { method: 'GET', url: SITE + path }, respondWith: (promise) => { reply = promise; } });
        return (await reply).text();
      },
    };
  };
  return world;
}

/**
 * Puts a version of the website on the pretend server.
 * @param {Object} world - From makeWorld.
 * @param {string} version - The version tag.
 * @returns {void}
 */
function publish(world, version) {
  world.files = {
    'index.html': '<script src="js/main.js?v=' + version + '"> "./js/ui.js?v=' + version + '"',
    ['js/main.js?v=' + version]: 'main ' + version,
    ['js/ui.js?v=' + version]: 'ui ' + version,
    'models/hand_landmarker.task': 'model',
    'tools/benchmark.html': 'benchmark',
  };
  for (const path of source.match(/const OTHER_FILES = \[([^\]]+)\]/)[1].match(/[\w./-]+/g)) {
    world.files[path] = path + ' from ' + version;
  }
}

test('after one visit, the app opens with no internet', async () => {
  const world = makeWorld();
  publish(world, 'aaa');
  const worker = world.run('aaa');
  await worker.install();
  await worker.activate();
  await worker.get('models/hand_landmarker.task'); // the camera was used once
  world.online = false;
  assert.match(await worker.get(''), /main\.js\?v=aaa/);
  assert.equal(await worker.get('js/ui.js?v=aaa'), 'ui aaa');
  assert.equal(await worker.get('models/hand_landmarker.task'), 'model');
});

test('while an update waits, the open page gets only old files, never a mix', async () => {
  const world = makeWorld();
  publish(world, 'aaa');
  const oldWorker = world.run('aaa');
  await oldWorker.install();
  await oldWorker.activate();
  await oldWorker.get('models/hand_landmarker.task');
  publish(world, 'bbb');
  const newWorker = world.run('bbb');
  await newWorker.install();
  assert.match(await oldWorker.get('index.html'), /v=aaa/);
  assert.equal(await oldWorker.get('js/main.js?v=aaa'), 'main aaa');
  assert.equal(await oldWorker.get('data/reference-hands.json'), 'data/reference-hands.json from aaa');

  // Every tab closes, and the new version takes over.
  await newWorker.activate();
  assert.match(await newWorker.get('index.html'), /v=bbb/);
  assert.equal(world.boxes.has('signly-app-aaa'), false, 'the old files are deleted');
  const before = world.downloads.length;
  assert.equal(await newWorker.get('models/hand_landmarker.task'), 'model');
  assert.equal(world.downloads.length, before, 'the big model is not downloaded again');
});

test('a half-updated website is not saved', async () => {
  const world = makeWorld();
  publish(world, 'aaa'); // the page is still the old one, but sw.js is already new
  await assert.rejects(world.run('bbb').install(), /different version/);
});

test('every file the service worker saves really exists', () => {
  for (const path of source.match(/const OTHER_FILES = \[([^\]]+)\]/)[1].match(/[\w./-]+/g)) {
    assert.ok(existsSync(new URL(path, PROJECT)), path);
  }
});

test('the download sizes match the real files', () => {
  assert.equal(TRACKER_FILE_SIZES['vision_wasm_internal.wasm'], statSync(new URL('vendor/mediapipe/wasm/vision_wasm_internal.wasm', PROJECT)).size);
  assert.equal(TRACKER_FILE_SIZES['hand_landmarker.task'], statSync(new URL('models/hand_landmarker.task', PROJECT)).size);
});

test('download progress only goes up, and ends at 100%', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => new Response(new Uint8Array(TRACKER_FILE_SIZES[url.split('/').pop()])));
  const seen = [];
  const files = await downloadAll(Object.keys(TRACKER_FILE_SIZES).map((name) => 'x/' + name), (share) => seen.push(share));
  assert.deepEqual(files.map((file) => file.length), Object.values(TRACKER_FILE_SIZES));
  assert.ok(seen.every((share, i) => i === 0 || share >= seen[i - 1]));
  assert.equal(seen.at(-1), 1);
});

test('a missing file is an error, not a broken tracker', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  await assert.rejects(downloadAll(['x/hand_landmarker.task'], () => {}), /404/);
});
