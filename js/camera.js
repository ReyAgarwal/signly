/**
 * camera.js
 * ---------
 * Everything about "seeing" the hand:
 *   1. Turning the camera on (with friendly messages if it fails) and off.
 *   2. Loading MediaPipe's Hand Landmarker from our own /vendor and /models
 *      folders (so it works with no internet).
 *   3. Asking MediaPipe for the 21 hand points in the current video frame.
 */

import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { downloadAll, keepForOffline } from './download.js';

// new URL(..., import.meta.url) builds a full address relative to THIS file,
// so the paths work no matter which folder the server was started in.
const WASM_FOLDER_URL = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
const MODEL_URL = new URL('../models/hand_landmarker.task', import.meta.url).href;

/**
 * Turns a technical camera error into a message a person can act on.
 * @param {Error} error - The error from getUserMedia (or our own check).
 * @returns {string} A friendly explanation of what went wrong and how to fix it.
 */
export function friendlyCameraError(error) {
  const name = error && error.name ? error.name : '';

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera permission was denied. Click the camera icon at the right end of the address bar, choose "Allow", then press "Try the camera again".';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found. Plug one in, or check that it isn\'t covered or turned off, then press "Try the camera again".';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'The camera is busy. Close other apps that might be using it (Zoom, Teams, FaceTime, another browser tab), then press "Try the camera again".';
  }
  if (name === 'InsecureContext') {
    return error.message;
  }
  return 'The camera could not start (' + (error && error.message ? error.message : 'unknown error') + '). Try reloading the page.';
}

/**
 * Turns a hand tracker error into a message a person can act on.
 * @param {Error} error - The error from createHandTracker.
 * @returns {string} What went wrong and how to fix it.
 */
export function friendlyTrackerError(error) {
  if (error && error.name === 'NoGraphics') {
    return 'Hand tracking needs WebGL, and it\'s turned off in this browser. In Chrome, open Settings, choose System, turn on "Use graphics acceleration when available", and restart Chrome.';
  }
  return 'The hand tracker could not load. Check your internet connection, then press "Try the camera again". If you\'re running Signly from a folder, make sure "vendor" and "models" are next to index.html.';
}

/**
 * Checks for WebGL, the browser feature that lets a page use the graphics card.
 * MediaPipe needs it even when the regular processor (CPU) does the math. Without it,
 * MediaPipe seems to load fine and then fails on every picture, so we check first.
 * @returns {boolean} True if it works.
 */
function hasWebGL() {
  const canvases = [document.createElement('canvas')];
  if (typeof OffscreenCanvas !== 'undefined') {
    canvases.push(new OffscreenCanvas(1, 1));
  }
  return canvases.some((canvas) => canvas.getContext('webgl2') !== null);
}

/**
 * Starts the webcam and shows it in a <video> element.
 * @param {HTMLVideoElement} video - Where to show the camera picture.
 * @returns {Promise<MediaStream>} The camera stream once the video is playing.
 */
export async function startCamera(video) {
  // Browsers only allow the camera on "secure" pages: https:// or localhost.
  // If someone double-clicks index.html (a file:// address), there is no camera API.
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const error = new Error('The camera only works when the app is opened at http://localhost:8000. Start the server (see README.md) and open that address in Chrome, instead of double-clicking index.html.');
    error.name = 'InsecureContext';
    throw error;
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: 'user',
      // 640x480 is plenty for hand tracking and keeps things fast.
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
  });

  video.srcObject = stream;
  await video.play();
  return stream;
}

/**
 * Turns the webcam off, so the camera light goes out. We do this whenever
 * the user leaves a camera screen: no one should be "watched" on the Home page.
 * @param {HTMLVideoElement} video - The video element showing the camera.
 * @returns {void}
 */
export function stopCamera(video) {
  stopStream(video.srcObject);
  video.srcObject = null;
}

/**
 * Stops one camera stream. Stopping every track releases the camera (and its light).
 * @param {MediaStream|null} stream - The stream from startCamera (or null).
 * @returns {void}
 */
export function stopStream(stream) {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

/**
 * Loads MediaPipe's Hand Landmarker. Tries the graphics card (GPU) first
 * because it's faster, and falls back to the regular processor (CPU).
 * @param {function(number):void} onProgress - Called with how much has downloaded, 0 to 1.
 * @returns {Promise<HandLandmarker>} The ready-to-use hand tracker.
 */
export async function createHandTracker(onProgress = () => {}) {
  if (!hasWebGL()) {
    const error = new Error('WebGL is not available.');
    error.name = 'NoGraphics';
    throw error;
  }
  // The "fileset" tells MediaPipe where its WebAssembly engine files live.
  const vision = await FilesetResolver.forVisionTasks(WASM_FOLDER_URL);
  // MediaPipe could download these itself, but then we couldn't show any progress.
  const [engine, model] = await downloadAll([vision.wasmBinaryPath, MODEL_URL], onProgress);
  const engineUrl = URL.createObjectURL(new Blob([engine], { type: 'application/wasm' }));
  const files = { ...vision, wasmBinaryPath: engineUrl };
  keepForOffline([vision.wasmLoaderPath, vision.wasmBinaryPath, MODEL_URL])
    .catch((error) => console.warn('The hand tracker was not saved for offline use.', error));

  try {
    return await HandLandmarker.createFromOptions(files, makeTrackerOptions('GPU', model));
  } catch (gpuError) {
    console.warn('GPU hand tracking was not available, using CPU instead.', gpuError);
    return await HandLandmarker.createFromOptions(files, makeTrackerOptions('CPU', model));
  } finally {
    URL.revokeObjectURL(engineUrl);
  }
}

/**
 * Builds the settings object for the Hand Landmarker.
 * @param {'GPU'|'CPU'} delegate - Which chip should run the model.
 * @param {Uint8Array} model - The hand-tracking model's file.
 * @returns {Object} Options for HandLandmarker.createFromOptions.
 */
function makeTrackerOptions(delegate, model) {
  return {
    baseOptions: {
      modelAssetBuffer: model,
      delegate: delegate,
    },
    // VIDEO mode remembers the previous frame, which makes tracking
    // smoother and faster than treating every frame as a new photo.
    runningMode: 'VIDEO',
    // Fingerspelling uses one hand, so we only look for one.
    numHands: 1,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  };
}

/**
 * Finds the hand in the current video frame.
 * @param {HandLandmarker} tracker - From createHandTracker.
 * @param {HTMLVideoElement} video - The playing webcam video.
 * @param {number} nowMs - A timestamp that goes up every call (performance.now()).
 * @returns {{landmarks:Array<{x:number,y:number,z:number}>, handedness:string, score:number}|null}
 *   The 21 points plus "Left"/"Right", or null if no hand is visible.
 */
export function detectHand(tracker, video, nowMs) {
  const result = tracker.detectForVideo(video, nowMs);
  if (!result.landmarks || result.landmarks.length === 0) {
    return null;
  }

  // handedness[0] is a list of guesses for hand #0; the first is the best one.
  const bestGuess = result.handedness[0][0];
  return {
    landmarks: result.landmarks[0],
    handedness: bestGuess.categoryName,
    score: bestGuess.score,
  };
}
