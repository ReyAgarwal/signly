/**
 * page-ids.test.js
 * ----------------
 * Checks that every piece of the page our code looks for really exists in index.html.
 *
 * Why: we once deleted a box from index.html, but main.js still looked for it. That error
 * stopped the reading quiz from starting, and no other test noticed.
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCREEN_NUMBER_KEYS } from '../js/keyboard.js';
import { listModules } from '../tools/stamp-version.mjs';

const PROJECT = new URL('../', import.meta.url);
const html = readFileSync(new URL('index.html', PROJECT), 'utf8');
const pageIds = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);

test('every id the code looks for is in index.html', () => {
  const missing = [];
  let checked = 0;
  for (const path of listModules()) {
    const code = readFileSync(new URL(path, PROJECT), 'utf8');
    // Only whole names, like byId('home-start'). Names built from parts can't be checked this way.
    for (const [, id] of code.matchAll(/byId\('([^']+)'\)/g)) {
      checked += 1;
      if (!pageIds.includes(id)) {
        missing.push(path + ' looks for "' + id + '"');
      }
    }
  }
  assert.ok(checked > 50, 'the search itself must find the byId calls');
  assert.deepEqual(missing, []);
});

test('no id is used twice', () => {
  assert.deepEqual(pageIds.filter((id, i) => pageIds.indexOf(id) !== i), []);
});

test('the number keys follow the order of the menu, and of the list on Home', () => {
  const keys = Object.entries(SCREEN_NUMBER_KEYS).map(([key, screen]) => screen + ' ' + key);
  const menu = [...html.matchAll(/data-screen="(\w+)" title="Keyboard shortcut: (\d)"/g)].map((match) => match[1] + ' ' + match[2]);
  assert.deepEqual(menu, keys.slice(0, 6), 'About (7) is not in the menu');
  const homeList = [...html.matchAll(/class="route" data-screen="(\w+)".*<kbd>(\d)<\/kbd>/g)].map((match) => match[1] + ' ' + match[2]);
  assert.deepEqual(homeList, keys);
});
