/**
 * build-hands.mjs
 * ---------------
 * Makes the 3D hands with Blender (free, from blender.org). Run it with:  npm run hands
 *
 *   1. Writes every letter's recipe (js/handPoses.js) to a temporary file Blender can read.
 *   2. build_hand.py makes the pieces of a hand, attaches them to a skeleton, and poses it for all 26 letters.
 *      The result is signly-hand.blend, which you can open in Blender.
 *   3. export_hands.py saves the 26 posed shapes to data/, where the app loads them.
 *
 * If you changed signly-hand.blend by hand, use  npm run hands -- --export-only
 * so steps 1 and 2 don't replace your work.
 */

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHand, BONE_LENGTHS, FINGER_RADIUS, PALM } from '../../js/handModel.js';
import { LETTER_POSES, MOTION_POSES } from '../../js/handPoses.js';

const HERE = fileURLToPath(new URL('./', import.meta.url));
const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const BLEND_FILE = join(HERE, 'signly-hand.blend');

/** Where Blender usually is. Set BLENDER to its path if yours is somewhere else. */
const MAC_BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender';
const BLENDER = process.env.BLENDER ?? (existsSync(MAC_BLENDER) ? MAC_BLENDER : 'blender');

/**
 * Collects what Blender needs to know: the hand's sizes, and where each letter's joints go.
 * @returns {Object} Everything build_hand.py reads.
 */
function collectRecipes() {
  const letters = {};
  const poses = Object.entries({ ...LETTER_POSES, ...MOTION_POSES });
  for (const [letter, pose] of poses.sort(([a], [b]) => a.localeCompare(b))) {
    // Leave out "view": the app turns the finished hand, so the shape itself never changes.
    const hand = buildHand({ ...pose, view: [] });
    letters[letter] = { points: hand.landmarks, arm: hand.forearmEnd, fingers: pose.fingers };
  }
  return { palm: PALM, lengths: BONE_LENGTHS, radius: FINGER_RADIUS, letters };
}

/**
 * Runs a Python script inside Blender, without opening its window.
 * @param {string[]} args - Blender's options.
 * @param {Object} settings - Extra environment settings.
 * @returns {void} Throws an error if the script fails.
 */
function runBlender(args, settings = {}) {
  const result = spawnSync(BLENDER, ['--background', '--python-exit-code', '1', ...args], {
    encoding: 'utf8', env: { ...process.env, ...settings },
  });
  if (result.error || result.status !== 0) {
    throw new Error('Blender failed. Is it installed?\n' + (result.error ?? result.stdout + result.stderr));
  }
  console.log(result.stdout.split('\n').filter((line) => line.startsWith('Signly:')).join('\n'));
}

if (!process.argv.includes('--export-only')) {
  // A .blend file remembers the folder it was saved in, and your home folder. Use a temporary
  // folder for both, so nobody's username ends up in the project.
  const folder = mkdtempSync(join(tmpdir(), 'signly-'));
  const recipes = join(folder, 'recipes.json');
  const blend = join(folder, 'signly-hand.blend');
  writeFileSync(recipes, JSON.stringify(collectRecipes()));
  runBlender(['--factory-startup', '--python', join(HERE, 'build_hand.py'), '--', recipes, blend], { HOME: folder });
  copyFileSync(blend, BLEND_FILE);
  rmSync(folder, { recursive: true });
}
runBlender([BLEND_FILE, '--python', join(HERE, 'export_hands.py'), '--', DATA]);
