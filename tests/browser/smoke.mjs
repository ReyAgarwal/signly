/**
 * smoke.mjs
 * ---------
 * A "smoke test": opens the real app in real Chrome and checks that nothing is badly
 * broken. (The name comes from electronics: turn it on and see if smoke comes out.)
 *
 *     npm run smoke
 *
 * It checks:
 *   1. Every screen opens at laptop size and phone size, with no errors and nothing wider
 *      than the window.
 *   2. The camera and hand tracker start. (Chrome's pretend camera shows a test
 *      pattern, not a hand, so this can't tell whether signs are recognized.)
 *      The Alphabet page shows 26 hands in 3D.
 *   3. Without WebGL (graphics), the user gets a clear message, flat hand drawings, and other
 *      things to do.
 *   4. After one visit, the app and the hand tracker still load with the server turned off.
 *
 * It needs Chrome and Python 3, and nothing to install. It talks to Chrome through its
 * DevTools connection, by sending messages like { method: 'Page.navigate', ... }.
 * If Chrome is somewhere unusual, set CHROME to its full path.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 8765;
const SITE = 'http://localhost:' + PORT + '/';
const PROJECT = fileURLToPath(new URL('../../', import.meta.url));
const SCREENS = ['home', 'learn', 'alphabet', 'spell', 'challenge', 'free', 'progress', 'data'];
const SIZES = [{ width: 1366, height: 768 }, { width: 390, height: 844 }];
const CHROME_PLACES = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

/** Everything that went wrong. Empty at the end means the test passed. */
const problems = [];

/**
 * Waits.
 * @param {number} ms - How long.
 * @returns {Promise<void>} Done waiting.
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Starts the app's own server and waits until it answers.
 * @returns {Promise<import('node:child_process').ChildProcess>} The server, so we can stop it.
 */
async function startServer() {
  const python = process.platform === 'win32' ? 'python' : 'python3';
  const server = spawn(python, ['serve.py', String(PORT)], { cwd: PROJECT, stdio: 'ignore' });
  for (let tries = 0; tries < 50; tries += 1) {
    if (server.exitCode !== null) {
      throw new Error('The server stopped. Is something else using port ' + PORT + '?');
    }
    if (await fetch(SITE).then(() => true, () => false)) {
      return server;
    }
    await sleep(100);
  }
  throw new Error('The server did not start.');
}

/**
 * Starts Chrome with no window and a pretend camera.
 * @param {string} profile - An empty folder for Chrome's files.
 * @returns {Promise<{chrome:Object, address:string}>} The process, and where to connect.
 */
function startChrome(profile) {
  const path = CHROME_PLACES.find((place) => place && existsSync(place));
  if (!path) {
    throw new Error('Chrome was not found. Set CHROME to its full path.');
  }
  const chrome = spawn(path, [
    '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    // GitHub's computers have no graphics card, so let Chrome draw with the processor instead.
    '--enable-unsafe-swiftshader',
    '--no-first-run', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start.')), 20000);
    chrome.stderr.on('data', (data) => {
      output += data;
      const match = output.match(/ws:\/\/([^/\s]+)\//);
      if (match) {
        clearTimeout(timer);
        resolve({ chrome, address: match[1] });
      }
    });
  });
}

/**
 * Connects to Chrome's tab and collects every error the page reports.
 * @param {string} address - From startChrome.
 * @returns {Promise<{send:Function, run:Function}>} send(method, params) talks to Chrome;
 *   run(code) runs JavaScript in the page and returns the result.
 */
async function connect(address) {
  const tabs = await (await fetch('http://' + address + '/json')).json();
  const socket = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve));
  const waiting = new Map();
  let lastId = 0;

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      waiting.get(message.id)(message.result ?? {});
      waiting.delete(message.id);
    } else if (message.method === 'Runtime.exceptionThrown') {
      problems.push('Error: ' + message.params.exceptionDetails.exception?.description);
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      const text = message.params.args.map((arg) => arg.value ?? arg.description).join(' ');
      // MediaPipe writes its ordinary status messages as errors. They start like this.
      if (!/^(INFO:|[IW]\d{4} )/.test(text)) {
        problems.push('Console error: ' + text);
      }
    }
  });

  const send = (method, params = {}) => new Promise((resolve) => {
    lastId += 1;
    waiting.set(lastId, resolve);
    socket.send(JSON.stringify({ id: lastId, method, params }));
  });
  const run = async (code) => {
    const reply = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
    return reply.result?.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  return { send, run };
}

/**
 * Checks something again and again until it's true.
 * @param {Object} page - From connect.
 * @param {string} code - JavaScript that gives true or false.
 * @param {string} what - What we're waiting for, for the error message.
 * @returns {Promise<void>} Done. After 30 seconds it gives up, which ends the whole test.
 */
async function waitFor(page, code, what) {
  for (let tries = 0; tries < 150; tries += 1) {
    if (await page.run(code)) {
      return;
    }
    await sleep(200);
  }
  throw new Error('Waited 30 seconds for: ' + what);
}

/** True once the page's JavaScript has started. */
const APP_STARTED = "!document.getElementById('load-warning') && !!document.querySelector('.screen:not([hidden])')";
/** True once the camera and hand tracker are both running. */
const CAMERA_READY = "document.getElementById('video').srcObject !== null && document.getElementById('camera-status').textContent === ''";

/** True once all 26 alphabet pictures are 3D (the flat backup drawing has no <image>). */
const HANDS_ARE_3D = "document.querySelectorAll('#alphabet-grid svg image').length === 26";

/**
 * Opens both reading tabs on the Alphabet page and checks that they really start.
 * @param {Object} page - From connect.
 * @returns {Promise<void>} Done.
 */
async function checkReadingTabs(page) {
  await page.run("document.getElementById('alphabet-tab-quiz').click()");
  await waitFor(page, "document.querySelectorAll('#quiz-picture svg, #quiz-choices button').length === 5", 'the reading quiz to show a hand and 4 choices');
  await page.run("document.getElementById('alphabet-tab-reading').click()");
  await page.run("document.getElementById('reading-play').click()");
  await waitFor(page, "document.querySelector('#reading-picture svg') !== null", 'Read words to play a word');
  await page.run("document.getElementById('alphabet-tab-chart').click()");
}

/**
 * Opens every screen at one window size.
 * @param {Object} page - From connect.
 * @param {{width:number, height:number}} size - The window size.
 * @returns {Promise<void>} Done.
 */
async function checkScreens(page, size) {
  await page.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false });
  await page.send('Page.navigate', { url: SITE });
  await waitFor(page, APP_STARTED, 'the app to start');
  for (const screen of SCREENS) {
    await page.run("location.hash = '" + screen + "'");
    await sleep(400);
    const name = screen + ' at ' + size.width + 'x' + size.height;
    if (!(await page.run("[...document.querySelectorAll('main h1')].some((title) => title.offsetParent)"))) {
      problems.push(name + ' has no visible title');
    }
    if (await page.run('document.documentElement.scrollWidth > innerWidth')) {
      problems.push(name + ' is wider than the window');
    }
  }
  await page.run("location.hash = 'alphabet'");
  await waitFor(page, HANDS_ARE_3D, 'the 3D hands');
  await checkReadingTabs(page);
  await page.run("location.hash = 'learn'");
  await waitFor(page, CAMERA_READY, 'the camera and hand tracker at ' + size.width + 'x' + size.height);
}

/**
 * Pretends the browser has no WebGL, which hand tracking needs.
 * @param {Object} page - From connect.
 * @returns {Promise<void>} Done.
 */
async function checkNoGraphics(page) {
  const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'HTMLCanvasElement.prototype.getContext = OffscreenCanvas.prototype.getContext = () => null;',
  });
  await page.send('Page.navigate', { url: 'about:blank' });
  await page.send('Page.navigate', { url: SITE + '#learn' });
  await waitFor(page, "document.getElementById('camera-status').textContent.includes('graphics acceleration')", 'the "no WebGL" message');
  if (await page.run("document.getElementById('no-camera').hidden")) {
    problems.push('Without WebGL, the reading practice is not offered');
  }
  await waitFor(page, "document.querySelector('#learn-diagram line')", 'the flat backup drawing');
  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
}

/**
 * Visits once, turns the server off, and checks that everything still loads.
 * @param {Object} page - From connect.
 * @param {Object} server - From startServer.
 * @returns {Promise<void>} Done.
 */
async function checkOffline(page, server) {
  const address = SITE + '?offline-test#learn';
  await page.send('Page.navigate', { url: address });
  await waitFor(page, CAMERA_READY, 'the camera on the first visit');
  await waitFor(page, "caches.match('models/hand_landmarker.task').then(Boolean)", 'the hand tracker to be saved');
  server.kill();
  await new Promise((resolve) => server.once('exit', resolve));
  // Without this, Chrome's ordinary cache could hide a missing file.
  await page.send('Network.enable');
  await page.send('Network.clearBrowserCache');
  await page.send('Page.navigate', { url: 'about:blank' });
  await page.send('Page.navigate', { url: address });
  await waitFor(page, APP_STARTED, 'the app to start with the server off');
  await waitFor(page, CAMERA_READY, 'the hand tracker to start with the server off');
  await page.run("location.hash = 'alphabet'");
  await waitFor(page, HANDS_ARE_3D, 'the 3D hands with no internet');
}

/**
 * Closes Chrome and deletes its temporary folder.
 * @param {Object} chrome - From startChrome.
 * @param {string} profile - Chrome's folder.
 * @returns {Promise<void>} Done.
 */
async function cleanUp(chrome, profile) {
  if (chrome) {
    chrome.kill();
    await new Promise((resolve) => chrome.once('exit', resolve));
  }
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    // Chrome's helper programs can still be writing for a moment. A leftover temporary
    // folder isn't a problem with the app, so it must not fail the test.
    console.log('Could not delete ' + profile + ' (' + error.code + ')');
  }
}

const profile = mkdtempSync(join(tmpdir(), 'signly-smoke-'));
let server = null;
let chrome = null;
try {
  server = await startServer();
  const started = await startChrome(profile);
  chrome = started.chrome;
  const page = await connect(started.address);
  for (const size of SIZES) {
    await checkScreens(page, size);
  }
  await checkNoGraphics(page);
  await checkOffline(page, server);
} catch (error) {
  problems.push(error.message);
} finally {
  server?.kill();
  await cleanUp(chrome, profile);
}

if (problems.length > 0) {
  console.log('Smoke test FAILED:\n- ' + [...new Set(problems)].join('\n- '));
  process.exit(1);
}
console.log('Smoke test passed: ' + SCREENS.length + ' screens at ' + SIZES.length + ' sizes, the camera, no WebGL, and offline use.');
