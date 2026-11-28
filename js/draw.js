/**
 * draw.js
 * -------
 * Draws the live hand skeleton (dots for joints, lines for bones) on the
 * <canvas> that sits on top of the webcam video.
 *
 * Each finger gets its own color. The finger the hint is about is drawn
 * thick and red so the user can see exactly which one to fix.
 */

import { BONES, fingerOfLandmark } from './landmarks.js';

/** One color per finger, plus the palm. */
export const FINGER_COLORS = {
  thumb: '#f59e0b',
  index: '#22c55e',
  middle: '#38bdf8',
  ring: '#a78bfa',
  pinky: '#2dd4bf',
  palm: '#e5e7eb',
};

/** Color for the finger that needs fixing. */
export const HIGHLIGHT_COLOR = '#ff2d2d';

/**
 * Draws one skeleton from points that are already in canvas pixels.
 * @param {CanvasRenderingContext2D} context - The canvas drawing tool.
 * @param {number[][]} pixelPoints - 21 points as [x, y] in pixels.
 * @param {{highlightFinger?:string|null, lineWidth?:number, dotRadius?:number}} options
 * @returns {void}
 */
export function drawSkeleton(context, pixelPoints, options = {}) {
  const highlightFinger = options.highlightFinger ?? null;
  const lineWidth = options.lineWidth ?? 5;
  const dotRadius = options.dotRadius ?? 5;
  context.lineCap = 'round';

  // Draw the bones first, so the joint dots sit on top of them.
  for (const bone of BONES) {
    const isHighlighted = bone.finger === highlightFinger;
    context.strokeStyle = isHighlighted ? HIGHLIGHT_COLOR : FINGER_COLORS[bone.finger];
    // The red finger is drawn more than twice as thick so it really stands out.
    context.lineWidth = isHighlighted ? lineWidth * 2.2 : lineWidth;
    context.beginPath();
    context.moveTo(pixelPoints[bone.from][0], pixelPoints[bone.from][1]);
    context.lineTo(pixelPoints[bone.to][0], pixelPoints[bone.to][1]);
    context.stroke();
  }

  for (let i = 0; i < pixelPoints.length; i++) {
    const isHighlighted = highlightFinger !== null && fingerOfLandmark(i) === highlightFinger;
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

/**
 * Draws the live hand on the overlay canvas.
 * @param {HTMLCanvasElement} canvas - The overlay canvas (same size as the video).
 * @param {Array<{x:number, y:number}>} landmarks - MediaPipe points (0 to 1 across the picture).
 * @param {string|null} highlightFinger - The finger to draw in red, or null.
 * @returns {void}
 */
export function drawLiveHand(canvas, landmarks, highlightFinger) {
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
  drawSkeleton(context, pixelPoints, { highlightFinger, lineWidth: thickness, dotRadius: thickness });
}
