/**
 * version-stamp.test.js
 * ---------------------
 * Checks that index.html's version tag matches the current code. If this
 * fails, run:  node tools/stamp-version.mjs
 * (Without a fresh tag, browsers could mix old cached files with new ones
 * after an update and the app would fail to start. See tools/stamp-version.mjs.)
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { currentVersion, stampedVersion, listModules, SW_VERSION } from '../tools/stamp-version.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('index.html is stamped with the current code version (run tools/stamp-version.mjs)', () => {
  assert.equal(stampedVersion(html), currentVersion());
});

test('the offline copy (sw.js) has the same version', () => {
  const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.equal(worker.match(SW_VERSION)[1], currentVersion());
});

test('every JavaScript module is in the import map, with the same version tag', () => {
  const version = currentVersion();
  for (const path of listModules()) {
    assert.ok(html.includes('"./' + path + '": "./' + path + '?v=' + version + '"'), path + ' is missing from the import map');
  }
  assert.ok(html.includes('css/style.css?v=' + version), 'the stylesheet needs the version tag too');
});
