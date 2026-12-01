/**
 * diagram.js
 * ----------
 * Draws a handshape diagram for a letter as an SVG picture.
 *
 * Steps:
 *   1. handModel.js builds the 3D hand for the letter's recipe (handPoses.js).
 *   2. We flatten it to 2D by dropping z (z only decides what's in front).
 *   3. Every bone becomes a thick rounded line ("capsule") with a dark outline.
 *      The palm is a rounded shape. Parts farther away are drawn first, so
 *      closer parts cover them, like layers of paper ("painter's algorithm").
 *   4. Each finger gets the same color as in the live skeleton, so you can
 *      match them up, and (on the big diagrams) a name tag like "Index".
 *      The finger a hint is about turns red.
 *
 * buildDiagramShapes() is pure math (unit tested); renderHandDiagram() makes the SVG.
 */

import { buildHand } from './handModel.js';
import { LETTER_POSES, MOTION_POSES } from './handPoses.js';

/** Colors: light versions of the skeleton's finger colors, so they're easy to match. */
export const DIAGRAM_COLORS = {
  outline: '#1f2937',
  palm: '#f1f5f9',
  forearm: '#e2e8f0',
  thumb: '#fde68a',
  index: '#bbf7d0',
  middle: '#bae6fd',
  ring: '#ddd6fe',
  pinky: '#99f6e4',
  nail: '#ffffff',
  highlightFill: '#fca5a5',
  highlightOutline: '#b91c1c',
  motion: '#4f46e5',
  label: '#1f2937',
};

/** How thick each bone is drawn (thumb bones first; the thumb's first bone is the fleshy base). */
const BONE_WIDTHS = {
  thumb: [1.35, 1.02, 0.94],
  index: [0.95, 0.88, 0.8],
  middle: [0.98, 0.9, 0.82],
  ring: [0.92, 0.85, 0.78],
  pinky: [0.8, 0.74, 0.68],
};

/** First landmark number of each finger (MediaPipe numbering). */
const FIRST_LANDMARK = { thumb: 1, index: 5, middle: 9, ring: 13, pinky: 17 };

/** How wide the fleshy pad at the base of the thumb is drawn (part of the palm). */
const THUMB_PAD_WIDTH = 1.55;

/** Thickness of the dark outline around every shape. */
const OUTLINE_WIDTH = 0.15;

/** Farthest-away parts are mixed this much with gray, so depth is easier to see. */
const MAX_DEPTH_SHADE = 0.22;

/** The gray used for depth shading. */
const SHADE_COLOR = '#64748b';

/** The smallest picture size, so a fist isn't drawn giant next to an open hand. */
const MIN_VIEW_SIZE = 9.6;

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Names written on the finger labels. */
const LABEL_NAMES = { thumb: 'Thumb', index: 'Index', middle: 'Middle', ring: 'Ring', pinky: 'Pinky' };

/** Size of the label text, as a share of the picture's size (so every diagram's labels look the same size). */
const LABEL_FONT_SHARE = 0.058;

/** How far past the end of its finger a label is placed. */
const LABEL_GAP = 1.1;

/**
 * Flattens a 3D point to 2D drawing coordinates.
 * @param {number[]} point - [x, y, z] from the hand model (y points up).
 * @param {boolean} flipX - True to mirror left-right.
 * @returns {number[]} [x, y] for SVG (where y points DOWN, so we flip y).
 */
function project(point, flipX) {
  const x = flipX ? -point[0] : point[0];
  return [x, -point[1]];
}

/**
 * Averages the z (depth) of some points. Bigger z = closer to the viewer.
 * @param {number[][]} points - 3D points.
 * @returns {number} The average depth.
 */
function averageDepth(points) {
  let total = 0;
  for (const point of points) {
    total += point[2];
  }
  return total / points.length;
}

/**
 * Picks the depth (drawing order) for a thumb bone.
 * @param {number[][]} bonePoints - The bone's two 3D end points.
 * @param {string|string[]|undefined} layer - 'front', 'behind', undefined (use real depth),
 *   or a list with one of those for each of the 3 thumb bones.
 * @param {number} palmDepth - The palm's depth.
 * @param {number} boneNumber - 0, 1, or 2 (keeps the thumb's own bones in order).
 * @returns {number} The depth to sort by.
 */
function thumbDepth(bonePoints, layer, palmDepth, boneNumber) {
  // Some letters (S, M, N, T, E) need the thumb clearly in front of or tucked
  // behind the fingers. Real depth alone can get this wrong by a hair, so the
  // recipe can force it, even bone by bone (M: tucked under, but the tip peeks out).
  let boneLayer = layer;
  if (Array.isArray(layer)) {
    boneLayer = layer[boneNumber];
  }
  if (boneLayer === 'front') {
    return 100 + boneNumber;
  }
  if (boneLayer === 'behind' || boneLayer === 'peek') {
    return palmDepth + 0.01 + boneNumber * 0.001;
  }
  return averageDepth(bonePoints);
}

/** For a 'peek' thumb tip: how much of the last bone shows in front of the fingers. */
const PEEK_SHARE = 0.62;

/**
 * Makes a fingernail shape on a fingertip, if the nail faces the viewer.
 * @param {number[]} start - 2D start of the last finger bone.
 * @param {number[]} end - 2D fingertip.
 * @param {number} realLength - The bone's true 3D length.
 * @param {number} width - The bone's drawn width.
 * @param {number[]} nailFacing - 3D direction the nail faces.
 * @param {number} depth - The bone's depth (the nail sits just on top).
 * @returns {Object|null} A nail shape, or null if the nail isn't visible.
 */
function makeNail(start, end, realLength, width, nailFacing, depth) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const drawnLength = Math.sqrt(dx * dx + dy * dy);
  // Only draw a nail if it faces us AND the fingertip isn't pointing straight at us.
  if (nailFacing[2] < 0.3 || drawnLength < realLength * 0.45) {
    return null;
  }
  return {
    type: 'nail',
    center: [start[0] + dx * 0.62, start[1] + dy * 0.62],
    angleDegrees: (Math.atan2(dy, dx) * 180) / Math.PI,
    radiusAlong: drawnLength * 0.3,
    radiusAcross: width * 0.3,
    depth: depth + 0.0001,
  };
}

/**
 * Turns a posed 3D hand into a list of flat shapes, sorted back-to-front.
 * @param {Object} hand - From buildHand() in handModel.js.
 * @param {{flipX?:boolean, highlightFinger?:string|null, thumbLayer?:string, showForearm?:boolean,
 *   motion?:Object}} options
 *   motion = for J and Z: the movement path to draw as a dashed arrow (see handPoses.js).
 * @returns {{shapes:Array<Object>, viewBox:number[]}} Shapes to draw and the picture frame.
 */
export function buildDiagramShapes(hand, options = {}) {
  const flipX = options.flipX ?? false;
  const highlight = options.highlightFinger ?? null;
  const points = hand.landmarks;
  const shapes = [];

  // Depth shading: find the nearest and farthest points, so each bone can be
  // shaded by how far back it is (0 = nearest, 1 = farthest).
  let nearest = -Infinity;
  let farthest = Infinity;
  for (const point of points) {
    nearest = Math.max(nearest, point[2]);
    farthest = Math.min(farthest, point[2]);
  }
  const depthRange = Math.max(nearest - farthest, 0.001);

  // The palm: wrist corners, thumb base, and the four knuckles. The first
  // thumb bone (thumb base to thumb knuckle) is drawn as part of the palm,
  // as the fleshy pad at the base of the thumb. In a real hand that bone is
  // inside the palm, so only the last two thumb bones stick out on their own.
  const palmCorners = [hand.wristThumbSide, points[1], points[5], points[9], points[13], points[17], hand.wristPinkySide];
  const palmDepth = averageDepth(palmCorners) - 0.05;
  shapes.push({
    type: 'palm', points: palmCorners.map((p) => project(p, flipX)), depth: palmDepth,
    thumbPad: { from: project(points[1], flipX), to: project(points[2], flipX), width: THUMB_PAD_WIDTH },
  });

  // The forearm is always drawn first (behind everything), unless the recipe hides it.
  if (options.showForearm !== false) {
    shapes.push({
      type: 'bone', finger: 'forearm', from: project(points[0], flipX), to: project(hand.forearmEnd, flipX),
      width: 2.3, depth: -Infinity,
    });
  }

  for (const finger of Object.keys(FIRST_LANDMARK)) {
    const first = FIRST_LANDMARK[finger];
    // Thumb bone 0 is the pad at the base of the thumb, drawn with the palm above.
    for (let bone = finger === 'thumb' ? 1 : 0; bone < 3; bone++) {
      const start3d = points[first + bone];
      const end3d = points[first + bone + 1];
      let depth = averageDepth([start3d, end3d]);
      if (finger === 'thumb') {
        depth = thumbDepth([start3d, end3d], options.thumbLayer, palmDepth, bone);
      }
      const shape = {
        type: 'bone', finger, from: project(start3d, flipX), to: project(end3d, flipX),
        width: BONE_WIDTHS[finger][bone], depth, highlighted: finger === highlight,
        shade: ((nearest - averageDepth([start3d, end3d])) / depthRange) * MAX_DEPTH_SHADE,
      };
      shapes.push(shape);

      // 'peek' (M, N, T): the thumb is tucked under the fingers, so the whole
      // bone is drawn behind them, and only the end of the tip is drawn again
      // on top, as if poking out between two fingers.
      const layer = Array.isArray(options.thumbLayer) ? options.thumbLayer[bone] : options.thumbLayer;
      if (finger === 'thumb' && layer === 'peek') {
        const peekStart = start3d.map((value, axis) => value + (end3d[axis] - value) * (1 - PEEK_SHARE));
        shapes.push({ ...shape, from: project(peekStart, flipX), depth: 200 });
        // A small round nail on the end, so it's clearly a fingertip poking out.
        const tip = project(end3d, flipX);
        shapes.push({
          type: 'nail', finger: 'thumb', center: tip, radiusAlong: shape.width * 0.26, radiusAcross: shape.width * 0.22,
          angleDegrees: 0, depth: 201,
        });
      }

      if (bone === 2 && finger !== 'thumb') {
        const realLength = Math.sqrt((end3d[0] - start3d[0]) ** 2 + (end3d[1] - start3d[1]) ** 2 + (end3d[2] - start3d[2]) ** 2);
        const nail = makeNail(shape.from, shape.to, realLength, shape.width, hand.nailFacing[finger], depth);
        if (nail) {
          shapes.push({ ...nail, finger });
        }
      }
    }
  }

  // Painter's algorithm: draw the farthest shapes first.
  shapes.sort((first, second) => first.depth - second.depth);

  const framePoints = points.map((p) => project(p, flipX));
  if (options.labels) {
    // Finger name tags go on top of the hand, so they're added after sorting.
    // Their text size follows the size of the hand's picture frame.
    const fontSize = computeViewBox(framePoints)[2] * LABEL_FONT_SHARE;
    // When the thumb is tucked under the fingers (M, N, T), its tag points to the
    // tip poking out, because that's the part the learner needs to find.
    const thumbLayer = options.thumbLayer;
    const thumbPeeks = Array.isArray(thumbLayer) && thumbLayer.includes('peek');
    for (const label of placeFingerLabels(hand, flipX, options.showForearm !== false, fontSize, thumbPeeks)) {
      shapes.push({ type: 'label', ...label, highlighted: label.finger === highlight, depth: Infinity });
      framePoints.push([label.at[0] - label.width / 2, label.at[1] - label.height / 2]);
      framePoints.push([label.at[0] + label.width / 2, label.at[1] + label.height / 2]);
    }
  }
  if (options.motion) {
    // The movement arrow goes on top of everything (so it's added last).
    const motionShape = makeMotionShape(points, options.motion, flipX);
    shapes.push(motionShape);
    framePoints.push(...motionShape.points);
  }
  return { shapes, viewBox: computeViewBox(framePoints) };
}

/**
 * Decides where each finger's name tag goes, so the picture shows which finger
 * is which, without covering the hand.
 *
 * 1. Each finger is labeled at the part that sticks out the most (measured from
 *    the middle of the palm): the fingertip for a straight finger, or the
 *    knuckle for a curled one.
 * 2. The tag goes OUTSIDE the box around the hand, on the side nearest that
 *    point (top, left, right, or bottom), but never on the forearm's side.
 * 3. Tags that overlap are pushed apart, a little at a time, and always kept
 *    outside the hand's box. A dotted line connects each tag to its finger.
 * @param {{landmarks:number[][], forearmEnd:number[]}} hand - The 3D hand from handModel.js.
 * @param {boolean} flipX - True if the picture is mirrored.
 * @param {boolean} showForearm - Whether the forearm is drawn (its side is then off limits).
 * @param {number} fontSize - Text size in picture units.
 * @param {boolean} thumbAtTip - True to label the thumb at its tip (for a tucked thumb that peeks out).
 * @returns {Array<{finger:string, name:string, anchor:number[], at:number[], width:number, height:number, side:string, fontSize:number}>}
 *   One tag per finger: anchor = the point it labels, at = the tag's center.
 */
export function placeFingerLabels(hand, flipX = false, showForearm = true, fontSize = 0.6, thumbAtTip = false) {
  const flat = hand.landmarks.map((p) => project(p, flipX));
  // Middle of the palm: the average of the wrist and the four knuckles.
  const palmPoints = [flat[0], flat[5], flat[9], flat[13], flat[17]];
  const palm = [0, 1].map((axis) => palmPoints.reduce((sum, p) => sum + p[axis], 0) / palmPoints.length);
  const box = handBox(flat);
  const sides = allowedSides(flat[0], project(hand.forearmEnd, flipX), showForearm);

  const labels = [];
  for (const [finger, first] of Object.entries(FIRST_LANDMARK)) {
    // The three points past the knuckle: middle joint, top joint, and tip.
    let anchor = flat[first + 1];
    for (let i = first + 2; i <= first + 3; i++) {
      if (Math.hypot(flat[i][0] - palm[0], flat[i][1] - palm[1]) > Math.hypot(anchor[0] - palm[0], anchor[1] - palm[1])) {
        anchor = flat[i];
      }
    }
    if (finger === 'thumb' && thumbAtTip) {
      anchor = flat[4];
    }
    const name = LABEL_NAMES[finger];
    const label = {
      finger, name, anchor, at: [0, 0], fontSize,
      // A rough text width: each letter is about 0.62 of the font size wide.
      width: name.length * fontSize * 0.62 + fontSize * 0.8,
      height: fontSize * 1.55,
      side: nearestSide(anchor, box, sides),
    };
    label.at = [anchor[0], anchor[1]];
    keepOutside(label, box);
    labels.push(label);
  }
  separateLabels(labels, box);
  return labels;
}

/**
 * The box around the hand's points, with a little extra for finger thickness.
 * @param {number[][]} flat - 2D hand points.
 * @returns {{left:number, right:number, top:number, bottom:number}} The box.
 */
function handBox(flat) {
  const xs = flat.map((p) => p[0]);
  const ys = flat.map((p) => p[1]);
  const pad = 0.45;
  return { left: Math.min(...xs) - pad, right: Math.max(...xs) + pad, top: Math.min(...ys) - pad, bottom: Math.max(...ys) + pad };
}

/** Which way each side of the box faces (y grows downward in the picture). */
const SIDE_DIRECTIONS = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };

/**
 * The sides of the hand where tags may go: all of them except the forearm's side.
 * @param {number[]} wrist - 2D wrist point.
 * @param {number[]} forearmEnd - 2D end of the forearm.
 * @param {boolean} showForearm - Whether the forearm is drawn.
 * @returns {string[]} Side names, like ["top", "left", "right"].
 */
function allowedSides(wrist, forearmEnd, showForearm) {
  const names = Object.keys(SIDE_DIRECTIONS);
  if (!showForearm) {
    return names;
  }
  const dx = forearmEnd[0] - wrist[0];
  const dy = forearmEnd[1] - wrist[1];
  let forearmSide = names[0];
  for (const name of names) {
    const [sx, sy] = SIDE_DIRECTIONS[name];
    const [fx, fy] = SIDE_DIRECTIONS[forearmSide];
    if (dx * sx + dy * sy > dx * fx + dy * fy) {
      forearmSide = name;
    }
  }
  return names.filter((name) => name !== forearmSide);
}

/**
 * Picks the allowed side of the box that a point is closest to.
 * @param {number[]} point - 2D point.
 * @param {{left:number, right:number, top:number, bottom:number}} box - The hand's box.
 * @param {string[]} sides - Allowed sides.
 * @returns {string} The side's name.
 */
function nearestSide(point, box, sides) {
  // Measure position from the box's center, as a fraction of its half-size,
  // so tall and wide hands are treated fairly.
  const u = (point[0] - (box.left + box.right) / 2) / ((box.right - box.left) / 2);
  const v = (point[1] - (box.top + box.bottom) / 2) / ((box.bottom - box.top) / 2);
  let best = sides[0];
  let bestScore = -Infinity;
  for (const side of sides) {
    const [sx, sy] = SIDE_DIRECTIONS[side];
    const score = u * sx + v * sy;
    if (score > bestScore) {
      best = side;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Moves a tag so it sits just outside its side of the hand's box.
 * @param {{at:number[], width:number, height:number, side:string}} label - The tag (changed in place).
 * @param {{left:number, right:number, top:number, bottom:number}} box - The hand's box.
 * @returns {void}
 */
function keepOutside(label, box) {
  const gap = LABEL_GAP * 0.5;
  if (label.side === 'top') {
    label.at[1] = Math.min(label.at[1], box.top - gap - label.height / 2);
  } else if (label.side === 'bottom') {
    label.at[1] = Math.max(label.at[1], box.bottom + gap + label.height / 2);
  } else if (label.side === 'left') {
    label.at[0] = Math.min(label.at[0], box.left - gap - label.width / 2);
  } else {
    label.at[0] = Math.max(label.at[0], box.right + gap + label.width / 2);
  }
}

/**
 * Pushes overlapping tags apart (changes them in place). Each round, every
 * pair that overlaps moves apart along whichever direction (left-right or
 * up-down) needs the smaller move; then each tag is put back outside the hand.
 * @param {Array<{at:number[], width:number, height:number, side:string}>} labels - The tags.
 * @param {{left:number, right:number, top:number, bottom:number}} box - The hand's box.
 * @returns {void}
 */
function separateLabels(labels, box) {
  const space = 0.15;
  for (let round = 0; round < 80; round++) {
    let moved = false;
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i];
        const b = labels[j];
        const overlapX = (a.width + b.width) / 2 + space - Math.abs(a.at[0] - b.at[0]);
        const overlapY = (a.height + b.height) / 2 + space - Math.abs(a.at[1] - b.at[1]);
        if (overlapX <= 0 || overlapY <= 0) {
          continue;
        }
        moved = true;
        // Move each tag half of the way (in opposite directions).
        if (overlapX < overlapY) {
          const push = (a.at[0] <= b.at[0] ? -1 : 1) * overlapX / 2;
          a.at[0] += push;
          b.at[0] -= push;
        } else {
          const push = (a.at[1] <= b.at[1] ? -1 : 1) * overlapY / 2;
          a.at[1] += push;
          b.at[1] -= push;
        }
        keepOutside(a, box);
        keepOutside(b, box);
      }
    }
    if (!moved) {
      return;
    }
  }
}

/**
 * Works out where the J or Z movement arrow goes in the picture.
 * @param {number[][]} points - The hand's 3D points.
 * @param {{from:number, offset:number[], path:number[][]}} motion - From handPoses.js.
 * @param {boolean} flipX - True if the picture is mirrored.
 * @returns {{type:string, points:number[][], depth:number}} The arrow shape.
 */
function makeMotionShape(points, motion, flipX) {
  const start = project(points[motion.from], flipX);
  const sign = flipX ? -1 : 1;
  const arrowPoints = [];
  for (const [dx, dy] of motion.path) {
    arrowPoints.push([start[0] + (motion.offset[0] + dx) * sign, start[1] + motion.offset[1] + dy]);
  }
  return { type: 'motion', points: arrowPoints, curve: motion.curve === true, depth: Infinity };
}

/**
 * Finds a square picture frame that fits the hand, with some margin.
 * @param {number[][]} flatPoints - 2D points of the hand.
 * @returns {number[]} [left, top, width, height] for the SVG viewBox.
 */
function computeViewBox(flatPoints, minSize = MIN_VIEW_SIZE) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of flatPoints) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const margin = 1.1;
  const size = Math.max(minSize, maxX - minX + 2 * margin, maxY - minY + 2 * margin);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  return [centerX - size / 2, centerY - size / 2, size, size];
}

// ---------- Making the SVG (browser only) ----------

/**
 * Creates an SVG element with attributes.
 * @param {string} tag - e.g. "line".
 * @param {Object<string, string|number>} attributes - Attribute names and values.
 * @returns {SVGElement} The element.
 */
function svgElement(tag, attributes) {
  const element = document.createElementNS(SVG_NAMESPACE, tag);
  for (const name of Object.keys(attributes)) {
    element.setAttribute(name, String(attributes[name]));
  }
  return element;
}

/**
 * Mixes two colors, like mixing paint.
 * @param {string} first - A color like "#bbf7d0".
 * @param {string} second - Another color like "#64748b".
 * @param {number} amount - 0 = all first color, 1 = all second color.
 * @returns {string} The mixed color as "rgb(r, g, b)".
 */
export function mixColors(first, second, amount) {
  const parts = [];
  for (let i = 1; i <= 5; i += 2) {
    // Each pair of hex digits is one channel (red, green, blue), 0 to 255.
    const a = parseInt(first.slice(i, i + 2), 16);
    const b = parseInt(second.slice(i, i + 2), 16);
    parts.push(Math.round(a + (b - a) * amount));
  }
  return 'rgb(' + parts.join(', ') + ')';
}

/**
 * Draws one bone as a rounded line with an outline.
 * @param {SVGElement} svg - Where to draw.
 * @param {Object} shape - A 'bone' shape.
 * @returns {void}
 */
function drawBone(svg, shape) {
  let fill = mixColors(DIAGRAM_COLORS[shape.finger], SHADE_COLOR, shape.shade ?? 0);
  let outline = DIAGRAM_COLORS.outline;
  if (shape.highlighted) {
    fill = DIAGRAM_COLORS.highlightFill;
    outline = DIAGRAM_COLORS.highlightOutline;
  }
  // A line of zero length wouldn't show its round ends, so nudge it a tiny bit.
  const to = [...shape.to];
  if (Math.abs(to[0] - shape.from[0]) + Math.abs(to[1] - shape.from[1]) < 0.01) {
    to[1] += 0.01;
  }
  const line = { x1: shape.from[0], y1: shape.from[1], x2: to[0], y2: to[1], 'stroke-linecap': 'round' };
  // Draw a slightly wider dark line first, then the colored line on top: that leaves a dark outline.
  svg.append(svgElement('line', { ...line, stroke: outline, 'stroke-width': shape.width + 2 * OUTLINE_WIDTH }));
  svg.append(svgElement('line', { ...line, stroke: fill, 'stroke-width': shape.width }));
}

/**
 * Draws the palm as a rounded shape with an outline.
 * @param {SVGElement} svg - Where to draw.
 * @param {Object} shape - The 'palm' shape.
 * @returns {void}
 */
function drawPalm(svg, shape) {
  const pointText = shape.points.map((p) => p[0].toFixed(3) + ',' + p[1].toFixed(3)).join(' ');
  const outline = DIAGRAM_COLORS.outline;
  const fill = DIAGRAM_COLORS.palm;
  // A thick stroke with round corners makes the palm look soft instead of pointy.
  const rounding = 0.8;
  // The thumb pad tapers: wide where it joins the palm, narrower at the
  // thumb knuckle (two round strokes, one for each half).
  const pad = shape.thumbPad;
  const padParts = [];
  if (pad) {
    const middle = [(pad.from[0] + pad.to[0]) / 2, (pad.from[1] + pad.to[1]) / 2];
    padParts.push({ from: pad.from, to: middle, width: pad.width });
    padParts.push({ from: middle, to: pad.to, width: pad.width * 0.78 });
  }
  const padLine = (part) => ({ x1: part.from[0], y1: part.from[1], x2: part.to[0], y2: part.to[1], 'stroke-linecap': 'round' });
  // Outlines first (palm and thumb pad), then the fills on top, so the
  // shapes join into one smooth palm with no line between them.
  svg.append(svgElement('polygon', {
    points: pointText, fill: outline, stroke: outline,
    'stroke-width': rounding + 2 * OUTLINE_WIDTH, 'stroke-linejoin': 'round',
  }));
  for (const part of padParts) {
    svg.append(svgElement('line', { ...padLine(part), stroke: outline, 'stroke-width': part.width + 2 * OUTLINE_WIDTH }));
  }
  svg.append(svgElement('polygon', {
    points: pointText, fill, stroke: fill,
    'stroke-width': rounding, 'stroke-linejoin': 'round',
  }));
  for (const part of padParts) {
    svg.append(svgElement('line', { ...padLine(part), stroke: fill, 'stroke-width': part.width }));
  }
}

/**
 * Draws a fingernail.
 * @param {SVGElement} svg - Where to draw.
 * @param {Object} shape - A 'nail' shape.
 * @returns {void}
 */
function drawNail(svg, shape) {
  // A pale version of the finger's own color with a soft edge, so nails read
  // as nails and not as dark-ringed holes.
  const fingerColor = DIAGRAM_COLORS[shape.finger] ?? DIAGRAM_COLORS.nail;
  svg.append(svgElement('ellipse', {
    cx: shape.center[0], cy: shape.center[1], rx: shape.radiusAlong, ry: shape.radiusAcross,
    transform: 'rotate(' + shape.angleDegrees + ' ' + shape.center[0] + ' ' + shape.center[1] + ')',
    fill: mixColors(fingerColor, '#ffffff', 0.65),
    stroke: mixColors(fingerColor, DIAGRAM_COLORS.outline, 0.45),
    'stroke-width': OUTLINE_WIDTH * 0.45,
  }));
}

/**
 * Draws the J / Z movement as a dashed line with an arrowhead.
 * @param {SVGElement} svg - Where to draw.
 * @param {Object} shape - A 'motion' shape.
 * @returns {void}
 */
function drawMotion(svg, shape) {
  const [p0, p1, p2, p3] = shape.points;
  const text = (p) => p[0].toFixed(3) + ' ' + p[1].toFixed(3);
  // J is a smooth curve (a "Bezier curve" through control points); Z is straight lines.
  let pathData = 'M ' + text(p0) + ' L ' + text(p1) + ' L ' + text(p2) + ' L ' + text(p3);
  if (shape.curve) {
    pathData = 'M ' + text(p0) + ' C ' + text(p1) + ' ' + text(p2) + ' ' + text(p3);
  }
  // A thick white line underneath makes the arrow stand out even on top of the hand.
  const line = { d: pathData, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  svg.append(svgElement('path', { ...line, stroke: '#ffffff', 'stroke-width': 0.75 }));
  svg.append(svgElement('path', { ...line, stroke: DIAGRAM_COLORS.motion, 'stroke-width': 0.36 }));

  // Arrowhead: a triangle pointing along the last part of the path.
  const angle = Math.atan2(p3[1] - p2[1], p3[0] - p2[0]);
  const size = 1.1;
  const tip = [p3[0] + 0.35 * Math.cos(angle), p3[1] + 0.35 * Math.sin(angle)];
  const left = [tip[0] - size * Math.cos(angle - 0.55), tip[1] - size * Math.sin(angle - 0.55)];
  const right = [tip[0] - size * Math.cos(angle + 0.55), tip[1] - size * Math.sin(angle + 0.55)];
  svg.append(svgElement('polygon', {
    points: [tip, left, right].map((p) => p[0].toFixed(3) + ',' + p[1].toFixed(3)).join(' '),
    fill: DIAGRAM_COLORS.motion, stroke: '#ffffff', 'stroke-width': 0.18, 'stroke-linejoin': 'round',
  }));

  // A dot shows where the movement STARTS.
  svg.append(svgElement('circle', {
    cx: p0[0], cy: p0[1], r: 0.42, fill: DIAGRAM_COLORS.motion, stroke: '#ffffff', 'stroke-width': 0.2,
  }));
}

/**
 * Draws one finger name tag: a thin line from the finger to a colored tag.
 * @param {SVGElement} svg - Where to draw.
 * @param {{finger:string, name:string, anchor:number[], at:number[], width:number, height:number, highlighted:boolean}} shape
 * @returns {void}
 */
function drawLabel(svg, shape) {
  const outline = shape.highlighted ? DIAGRAM_COLORS.highlightOutline : DIAGRAM_COLORS.outline;
  svg.append(svgElement('line', {
    x1: shape.anchor[0], y1: shape.anchor[1], x2: shape.at[0], y2: shape.at[1],
    stroke: outline, 'stroke-width': 0.07, 'stroke-dasharray': '0.18 0.12',
  }));
  svg.append(svgElement('rect', {
    x: shape.at[0] - shape.width / 2, y: shape.at[1] - shape.height / 2,
    width: shape.width, height: shape.height, rx: shape.height / 2,
    fill: shape.highlighted ? DIAGRAM_COLORS.highlightFill : DIAGRAM_COLORS[shape.finger],
    stroke: outline, 'stroke-width': 0.07,
  }));
  const text = svgElement('text', {
    x: shape.at[0], y: shape.at[1], 'text-anchor': 'middle', 'dominant-baseline': 'central',
    'font-size': shape.fontSize, 'font-weight': 750, fill: DIAGRAM_COLORS.label,
  });
  text.textContent = shape.name;
  svg.append(text);
}

/**
 * Draws a list of shapes (palm, bones, nails, motion arrow, name tags) into an <svg>.
 * @param {SVGElement} svg - Where to draw.
 * @param {Array<Object>} shapes - From buildDiagramShapes().
 * @returns {void}
 */
function drawShapes(svg, shapes) {
  for (const shape of shapes) {
    if (shape.type === 'label') {
      drawLabel(svg, shape);
    } else if (shape.type === 'palm') {
      drawPalm(svg, shape);
    } else if (shape.type === 'nail') {
      drawNail(svg, shape);
    } else if (shape.type === 'motion') {
      drawMotion(svg, shape);
    } else {
      drawBone(svg, shape);
    }
  }
}

/**
 * Finds the recipe for a letter: one of the 24 still letters, or J / Z.
 * @param {string} letter - The letter.
 * @returns {Object|undefined} The recipe from handPoses.js.
 */
function poseFor(letter) {
  return LETTER_POSES[letter] ?? MOTION_POSES[letter];
}

/**
 * Draws (or redraws) the diagram for a letter into an existing <svg>.
 * @param {SVGElement} svg - The SVG element to fill.
 * @param {string} letter - The letter, e.g. "B".
 * @param {{flipX?:boolean, highlightFinger?:string|null, labels?:boolean, turn?:{yaw:number, pitch:number}}} options
 *   flipX = mirror the picture (for left-handed signers),
 *   highlightFinger = finger to draw in red,
 *   labels = write each finger's name next to it,
 *   turn = extra rotation in degrees when the user drags the picture to look around.
 * @returns {void}
 */
export function renderHandDiagram(svg, letter, options = {}) {
  svg.replaceChildren();
  const basePose = poseFor(letter);
  if (!basePose) {
    return;
  }
  let pose = basePose;
  if (options.turn && (options.turn.yaw !== 0 || options.turn.pitch !== 0)) {
    // Extra turns are added after the recipe's own view, like turning your head
    // around a hand model. The movement arrow is hidden while turned (it's drawn flat).
    // The thumb's front/behind/peek layers were chosen for the normal view, so
    // once you turn the hand the thumb is drawn at its real depth instead;
    // otherwise a tucked thumb would show through fingers that should hide it.
    pose = {
      ...basePose,
      view: [...(basePose.view ?? []), ['y', options.turn.yaw], ['x', options.turn.pitch]],
      motion: undefined,
      thumb: { ...basePose.thumb, layer: undefined },
    };
  }
  const hand = buildHand(pose);
  const { shapes, viewBox } = buildDiagramShapes(hand, {
    ...options,
    thumbLayer: pose.thumb.layer,
    showForearm: pose.forearm !== false,
    motion: pose.motion,
  });
  svg.setAttribute('viewBox', viewBox.map((n) => n.toFixed(3)).join(' '));
  svg.setAttribute('role', 'img');
  let label = 'Diagram of the handshape for the letter ' + letter;
  if (pose.motion) {
    label += ', with an arrow showing the movement';
  }
  svg.setAttribute('aria-label', label);
  drawShapes(svg, shapes);
}

/**
 * The caption note for a letter whose diagram is drawn from an unusual angle.
 * @param {string} letter - The letter.
 * @returns {string} For example "Drawn from the side", or "" for the normal front view.
 */
export function diagramNote(letter) {
  return poseFor(letter)?.note ?? '';
}

/**
 * Lets the user drag a diagram to turn the 3D hand and see it from other sides.
 * Double-clicking (or pressing the returned reset function) goes back to normal.
 * @param {SVGElement} svg - The diagram to make draggable.
 * @param {function({yaw:number, pitch:number}):void} redraw - Called with the new turn.
 * @returns {function():void} A function that resets the turn to zero (reset.silently() resets it without redrawing).
 */
export function enableDragToTurn(svg, redraw) {
  const turn = { yaw: 0, pitch: 0 };
  let dragStart = null;

  svg.addEventListener('pointerdown', (event) => {
    // Stop the browser from treating the drag as "select text", which would
    // highlight the finger labels (and nearby words) blue while you turn the hand.
    event.preventDefault();
    dragStart = { x: event.clientX, y: event.clientY, yaw: turn.yaw, pitch: turn.pitch };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('dragging');
  });
  svg.addEventListener('pointermove', (event) => {
    if (!dragStart) {
      return;
    }
    // Half a degree per pixel dragged; looking up/down is limited to +-80 degrees.
    turn.yaw = dragStart.yaw + (event.clientX - dragStart.x) * 0.5;
    turn.pitch = Math.max(-80, Math.min(80, dragStart.pitch - (event.clientY - dragStart.y) * 0.5));
    redraw(turn);
  });
  const stop = () => {
    dragStart = null;
    svg.classList.remove('dragging');
  };
  svg.addEventListener('pointerup', stop);
  svg.addEventListener('pointercancel', stop);

  const reset = () => {
    turn.yaw = 0;
    turn.pitch = 0;
    redraw(turn);
  };
  // Forget the turn without redrawing (for when the caller is about to draw a new letter anyway).
  reset.silently = () => {
    turn.yaw = 0;
    turn.pitch = 0;
  };
  svg.addEventListener('dblclick', (event) => {
    // A double-click would normally select a word; we only want the reset.
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    reset();
  });
  return reset;
}

/**
 * Creates a brand-new SVG diagram for a letter.
 * @param {string} letter - The letter, e.g. "B".
 * @param {{flipX?:boolean, highlightFinger?:string|null, className?:string}} options
 * @returns {SVGElement} The finished picture.
 */
export function createHandDiagram(letter, options = {}) {
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('class', options.className ?? 'hand-diagram');
  renderHandDiagram(svg, letter, options);
  return svg;
}
