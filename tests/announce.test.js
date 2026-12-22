/**
 * announce.test.js
 * ----------------
 * Tests what a screen reader hears while you sign (announce in js/ui.js). The hint can
 * change many times a second, and reading every one aloud would be useless noise.
 * Run with: node --test
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePage } from './helpers/fakePage.js';
import { announce } from '../js/ui.js';

test('only a message that stays for half a second is read aloud', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const live = installFakePage()('announcer');
  announce('Curl your ring finger more.');
  t.mock.timers.tick(200);
  announce('Move your thumb.');
  t.mock.timers.tick(200);
  assert.equal(live.textContent, '', 'both came and went too fast');
  announce('Move your thumb.'); // the same message again must not restart the wait
  t.mock.timers.tick(320);
  assert.equal(live.textContent, 'Move your thumb.');
});
