/**
 * draw.js
 * -------
 * Draws the live hand skeleton (dots for joints, lines for bones) on the
 * <canvas> that sits on top of the webcam video.
 *
 * Each finger gets its own color. The fingers the hint is about are drawn
 * thick and red so the user can see exactly which to fix. If the hand points or
 * faces the wrong way, an arrow shows which way to turn it instead.
 */

import { BONES, WRIST, MIDDLE_KNUCKLE, fingerOfLandmark } from './landmarks.js';

/** One color per finger, plus the palm. */
export const FINGER_COLORS = {
  thumb: '#f59e0b',
  index: '#22c55e',
  middle: '#38bdf8',
  ring: '#a78bfa',
  pinky: '#2dd4bf',
  palm: '#e5e7eb',
};

/** Color of the coaching arrow (the same indigo as the arrows on the diagrams). */
export const ARROW_COLOR = '#4f46e5';

/** Color for the fingers that need fixing. */
export const HIGHLIGHT_COLOR = '#ff2d2d';

/**
 * Draws one skeleton from points that are already in canvas pixels.
 * @param {CanvasRenderingContext2D} context - The canvas drawing tool.
 * @param {number[][]} pixelPoints - 21 points as [x, y] in pixels.
 * @param {{highlightFingers?:string[], lineWidth?:number, dotRadius?:number}} options
 * @returns {void}
 */
export function drawSkeleton(context, pixelPoints, options = {}) {
  const highlightFingers = options.highlightFingers ?? [];
  const lineWidth = options.lineWidth ?? 5;
  const dotRadius = options.dotRadius ?? 5;
  context.lineCap = 'round';

  // Draw the bones first, so the joint dots sit on top of them.
  for (const bone of BONES) {
    const isHighlighted = highlightFingers.includes(bone.finger);
    context.strokeStyle = isHighlighted ? HIGHLIGHT_COLOR : FINGER_COLORS[bone.finger];
    // The red finger is drawn more than twice as thick so it really stands out.
    context.lineWidth = isHighlighted ? lineWidth * 2.2 : lineWidth;
    context.beginPath();
    context.moveTo(pixelPoints[bone.from][0], pixelPoints[bone.from][1]);
    context.lineTo(pixelPoints[bone.to][0], pixelPoints[bone.to][1]);
    context.stroke();
  }

  for (let i = 0; i < pixelPoints.length; i++) {
    const isHighlighted = highlightFingers.includes(fingerOfLandmark(i));
    context.fillStyle = isHighlighted ? HIGHLIGHT_COLOR : '#ffffff';
    context.beginPath();
    context.arc(pixelPoints[i][0], pixelPoints[i][1], isHighlighted ? dotRadius * 1.6 : dotRadius, 0, Math.PI * 2);
    context.fill();
  }
}

/**
 * Makes the canvas use the same number of pixels as the video, so the
 * skeleton lines up exactly with the hand in the picture.
 * @param {HTMLCanvasElement} canvas - The overlay canvas.
 * @param {HTMLVideoElement} video - The webcam video.
 * @returns {void}
 */
export function matchCanvasToVideo(canvas, video) {
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
}

/**
 * Erases everything on a canvas.
 * @param {HTMLCanvasElement} canvas - The canvas to clear.
 * @returns {void}
 */
export function clearCanvas(canvas) {
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
}

/** Keep arrows this far (as a share of the picture) from the edges, so the arrowhead always shows. */
const ARROW_MARGIN = 0.12;

/**
 * Works out where a coaching arrow goes on the video.
 * @param {number[][]} pixelPoints - The hand's points in pixels.
 * @param {string} arrow - "up", "down", "sideways", or "turn".
 * @param {boolean} isLeftHand - True for a left-handed signer.
 * @param {{width:number, height:number}} picture - The size of the picture in pixels.
 * @returns {{from:number[], bend:number[], to:number[]}} Start, middle control point, and end.
 */
export function placeArrow(pixelPoints, arrow, isLeftHand, picture) {
  const wrist = pixelPoints[WRIST];
  const knuckle = pixelPoints[MIDDLE_KNUCKLE];
  const center = [(wrist[0] + knuckle[0]) / 2, (wrist[1] + knuckle[1]) / 2];
  // Measure the arrow in palms, so it fits the hand at any distance.
  const size = Math.max(Math.hypot(knuckle[0] - wrist[0], knuckle[1] - wrist[1]), 40);
  // The camera's picture isn't mirrored here (the page mirrors it for display), so
  // "toward your other hand" is to the right in it for a right-handed signer.
  const inward = isLeftHand ? -1 : 1;
  if (arrow === 'turn') {
    return {
      from: keepInside([center[0] - size * inward, center[1] + size * 0.3], picture),
      bend: keepInside([center[0], center[1] + size * 1.2], picture),
      to: keepInside([center[0] + size * inward, center[1] + size * 0.3], picture),
    };
  }
  const direction = { up: [0, -1], down: [0, 1], sideways: [inward, 0] }[arrow];
  const to = keepInside([center[0] + direction[0] * size * 1.6, center[1] + direction[1] * size * 1.6], picture);
  return { from: center, bend: [(center[0] + to[0]) / 2, (center[1] + to[1]) / 2], to };
}

/**
 * Moves a point inside the picture if it's outside or too close to the edge.
 * @param {number[]} point - [x, y] in pixels.
 * @param {{width:number, height:number}} picture - The size of the picture.
 * @returns {number[]} The moved point.
 */
function keepInside(point, picture) {
  const clamp = (value, size) => Math.min(size * (1 - ARROW_MARGIN), Math.max(size * ARROW_MARGIN, value));
  return [clamp(point[0], picture.width), clamp(point[1], picture.height)];
}

/**
 * Draws a coaching arrow on the video.
 * @param {CanvasRenderingContext2D} context - The canvas drawing tool.
 * @param {{from:number[], bend:number[], to:number[]}} place - From placeArrow().
 * @param {number} lineWidth - How thick to draw it.
 * @returns {void}
 */
function drawArrow(context, place, lineWidth) {
  const angle = Math.atan2(place.to[1] - place.bend[1], place.to[0] - place.bend[0]);
  const headSize = lineWidth * 3.5;
  // Draw it twice: a wide white one, then the colored one on top, so it shows on any background.
  for (const [color, extra] of [['#ffffff', lineWidth * 0.8], [ARROW_COLOR, 0]]) {
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = lineWidth + extra;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    context.moveTo(...place.from);
    context.quadraticCurveTo(...place.bend, ...place.to);
    context.stroke();
    context.beginPath();
    context.moveTo(place.to[0] + headSize * Math.cos(angle), place.to[1] + headSize * Math.sin(angle));
    context.lineTo(place.to[0] + headSize * Math.cos(angle + 2.2), place.to[1] + headSize * Math.sin(angle + 2.2));
    context.lineTo(place.to[0] + headSize * Math.cos(angle - 2.2), place.to[1] + headSize * Math.sin(angle - 2.2));
    context.closePath();
    context.lineWidth = extra;
    if (extra > 0) {
      context.stroke();
    }
    context.fill();
  }
}

/**
 * Draws the live hand on the overlay canvas.
 * @param {HTMLCanvasElement} canvas - The overlay canvas (same size as the video).
 * @param {Array<{x:number, y:number}>} landmarks - MediaPipe points (0 to 1 across the picture).
 * @param {{fingers:string[], arrow:string|null}|null} correction - What to fix (see coaching.js), or null.
 * @param {boolean} isLeftHand - True for a left-handed signer.
 * @returns {void}
 */
export function drawLiveHand(canvas, landmarks, correction, isLeftHand) {
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);

  // MediaPipe's x and y go from 0 to 1 across the picture, so multiplying
  // by the canvas size converts them to pixel positions.
  const pixelPoints = [];
  for (const landmark of landmarks) {
    pixelPoints.push([landmark.x * canvas.width, landmark.y * canvas.height]);
  }

  // Scale line thickness with the picture size so it looks the same on any camera.
  const thickness = Math.max(3, canvas.width / 160);
  drawSkeleton(context, pixelPoints, {
    highlightFingers: correction?.fingers, lineWidth: thickness, dotRadius: thickness,
  });
  if (correction?.arrow) {
    drawArrow(context, placeArrow(pixelPoints, correction.arrow, isLeftHand, canvas), thickness * 1.6);
  }
}
