/**
 * handPoses.js
 * ------------
 * The "recipe" for each letter's diagram: how much each finger bends, where
 * the thumb goes, and how the hand is turned. handModel.js turns a recipe
 * into 21 joints, and Blender bends our 3D hand to match them.
 *
 * After changing a recipe, run  npm run hands  so the 3D hands match it. (A test checks.)
 * Changing only "view", "note", or "motion" doesn't need that.
 *
 * How to read a recipe:
 *   fingers.index = { spread, flex: [knuckle, middle joint, top joint] }
 *       spread: degrees tilted sideways (+ = toward the pinky, - = toward the thumb)
 *       flex:   degrees bent at each joint (0 = straight, 90 = bent like an L)
 *   thumb = { base, middle, tip }: the direction each thumb bone points
 *       (x = right, y = up, z = toward the viewer), OR
 *   thumb = { base, touch: { finger, at } }: the thumb reaches to touch a
 *       spot on a finger (at: 0 = knuckle ... 3 = fingertip), OR
 *   thumb = { base, reach: [x, y, z] }: the thumb tip reaches an exact spot
 *   fingers.index.lean = degrees a curled finger is pushed sideways (M, N, and T, where the
 *       thumb wedges between two fingers)
 *   arm = where the arm ends, if the wrist is bent (P and Q)
 *   thumb.layer = only for the flat backup drawing: put the thumb in front of / behind the fingers
 *       (or a list of 3, one per thumb bone; 'peek' = tucked under, with only the
 *       end of the tip showing, like M, N, and T)
 *   view = rotations of the whole hand, e.g. [['y', -70]] turns the palm to the side
 *   note = a short caption when the drawing isn't the straight-on mirror view,
 *          e.g. "Drawn from the side" (the angle that shows the handshape best)
 *   motion = for J and Z: the path the fingertip draws, as [x, y] steps in picture units,
 *            starting from landmark `from` (shown as a bold arrow; curve = smooth J hook)
 *
 * All recipes are for a RIGHT hand as you see it in the mirror (the webcam view).
 */

/**
 * A finger curled tightly into the palm (like in a fist).
 * @param {number} spread - Sideways tilt in degrees.
 * @returns {{spread:number, flex:number[]}} The finger pose.
 */
function curled(spread = 0) {
  // About 205 degrees in total, which matches real signers' fists (measured
  // from the reference data); a tighter curl looked unnatural.
  return { spread, flex: [75, 85, 45] };
}

/**
 * A straight finger.
 * @param {number} spread - Sideways tilt in degrees.
 * @returns {{spread:number, flex:number[]}} The finger pose.
 */
function straight(spread = 0) {
  // Real fingers are never perfectly straight, so add a tiny natural bend.
  return { spread, flex: [3, 8, 5] };
}

/**
 * A finger folded down but held loosely (for example, ring and pinky held by
 * the thumb in U, V, and R). Real signers fold these less than in a fist.
 * @param {number} spread - Sideways tilt in degrees.
 * @returns {{spread:number, flex:number[]}} The finger pose.
 */
function folded(spread = 0) {
  return { spread, flex: [70, 75, 25] };
}

/**
 * A finger with custom bends.
 * @param {number} spread - Sideways tilt in degrees.
 * @param {number} knuckle - Bend at the knuckle.
 * @param {number} middle - Bend at the middle joint.
 * @param {number} top - Bend at the top joint.
 * @returns {{spread:number, flex:number[]}} The finger pose.
 */
function bent(spread, knuckle, middle, top) {
  return { spread, flex: [knuckle, middle, top] };
}

/*
 * Thumb BASE directions were chosen so the thumb's two joints bend the way a
 * real thumb can (knuckle under about 60°, top joint under about 90°, never
 * folding backward). tests/handModel.test.js checks this for every letter.
 *
 * Where the thumb-tip "reach" numbers come from:
 *   - A, K, X: FITTED by tools/fit-diagrams.mjs, which searched for the spot whose
 *     distances to the fingertips and knuckles best match the average of the real
 *     signers in data/reference-hands.json.
 *   - E, H, I, M, N, R, S, T, U, V, W: set by hand from the ASL definition (what the thumb
 *     covers, or where it peeks out). We used to fit most of these too. But where the thumb
 *     crosses other fingers, MediaPipe guesses its depth, so the average thumb went
 *     THROUGH the fingers. The flat drawing hid that, and the 3D one shows it.
 *     tests/hand3d.test.js checks that no thumb passes through a finger.
 */

/**
 * Thumb tucked under the fingers, with only the end of its tip showing (M, N, T).
 * For M and N the tip points toward the camera, so it shows as a small round
 * nub (with a nail) in the gap between two fingers.
 */
const TIP_PEEKS_OUT = ['behind', 'behind', 'peek'];

/**
 * Most letters face you. Real signers angle the palm slightly toward the
 * middle of their body (measured from the reference data), so we do too.
 */
const FACING_YOU = [['y', -8]];

/** The recipe for every letter. */
export const LETTER_POSES = {
  A: {
    view: [['y', -5]],
    fingers: { index: curled(-3), middle: curled(0), ring: curled(3), pinky: curled(6) },
    // Thumb straight up against the SIDE of the index finger (not across the front).
    thumb: { base: [-0.3, 0.75, 0.8], reach: [-2.3, 3.95, 0.8] },
  },
  B: {
    view: FACING_YOU,
    fingers: { index: straight(-2), middle: straight(0), ring: straight(2), pinky: straight(5) },
    // Thumb folded across the palm. Its tip ends by the ring finger's base and
    // doesn't stick out past the hand. (Joints bend about 52° and 74°, which a
    // real thumb can do; the old fold needed 123°, which it can't.)
    thumb: { base: [0.2, 0.3, 0.7], reach: [0.9, 2.5, 1.2], layer: 'front' },
  },
  C: {
    // Seen from the side, so the curve of the fingers and thumb reads like the letter C.
    view: [['y', -90]],
    note: 'Drawn from the side',
    fingers: { index: bent(-2, 30, 40, 30), middle: bent(0, 30, 40, 30), ring: bent(2, 30, 40, 30), pinky: bent(4, 30, 40, 30) },
    // Thumb curved only a little, opposite the fingers, leaving a gap.
    thumb: { base: [-0.1, 0.55, 1], middle: [0, 0.8, 0.9], tip: [0.05, 1, 0.7] },
  },
  D: {
    view: FACING_YOU,
    fingers: { index: straight(-3), middle: bent(0, 55, 70, 35), ring: bent(2, 55, 70, 38), pinky: bent(5, 45, 60, 28) },
    thumb: { base: [0.2, 0.7, 1], touch: { finger: 'middle', at: 3, offset: [-0.1, -0.4, 0.4] } },
  },
  E: {
    view: FACING_YOU,
    fingers: { index: bent(-2, 48, 105, 45), middle: bent(0, 40, 105, 45), ring: bent(2, 40, 105, 45), pinky: bent(4, 32, 105, 45) },
    // Thumb lies across the palm, and the bent fingertips rest on it. (We searched for a pose where
    // they touch, the thumb bends like a real one, and the coach still sees an E.)
    thumb: { base: [0.1, 0.8, 0.6], reach: [1.1, 3, 2.1], layer: 'behind' },
  },
  F: {
    view: [['y', 15]],
    // The index finger curls forward to meet the thumb tip; the other three stand up and spread.
    fingers: { index: bent(-8, 25, 70, 45), middle: straight(2), ring: straight(9), pinky: straight(17) },
    thumb: { base: [-0.15, 0.7, 1], touch: { finger: 'index', at: 3 } },
  },
  G: {
    // Turned sideways: index points across your body, palm facing you, seen from a bit above.
    view: [['y', 180], ['z', 90], ['x', 35]],
    fingers: { index: straight(0), middle: curled(0), ring: curled(3), pinky: curled(6) },
    // Thumb parallel to the index finger, with a small gap between them.
    thumb: { base: [-0.3, 1, 0.75], middle: [0, 1, 0.3], tip: [0.05, 1, 0.1], layer: 'front' },
  },
  H: {
    // The U handshape turned sideways: index and middle point across your body,
    // and the thumb holds down the ring and pinky fingers.
    view: [['y', 180], ['z', 90], ['x', 35]],
    fingers: { index: straight(-1), middle: straight(1), ring: bent(3, 80, 80, 30), pinky: bent(6, 80, 80, 30) },
    thumb: { base: [0.35, 0.45, 1], reach: [0.35, 2.75, 3.0], layer: 'front' },
  },
  I: {
    view: FACING_YOU,
    fingers: { index: curled(-3), middle: curled(0), ring: curled(3), pinky: straight(6) },
    thumb: { base: [0, 0.43, 1.09], reach: [-0.11, 3.03, 3.19], layer: 'front' },
  },
  K: {
    view: FACING_YOU,
    fingers: { index: straight(-8), middle: bent(14, 35, 10, 5), ring: curled(3), pinky: curled(6) },
    // Thumb tip sits in the V between the index and middle fingers, against the middle finger.
    thumb: { base: [0.05, 0.85, 0.55], reach: [-0.7, 4.25, 1.0], layer: 'front' },
  },
  L: {
    view: FACING_YOU,
    fingers: { index: straight(-2), middle: curled(0), ring: curled(3), pinky: curled(6) },
    // Thumb straight out to the side, making an L.
    thumb: { base: [-1, 0.55, 0.2], middle: [-1, 0.1, 0], tip: [-1, 0, 0] },
  },
  M: {
    view: FACING_YOU,
    // Index, middle, and ring drape over the thumb. The pinky leans away a little,
    // and the thumb tip pokes out through the gap.
    fingers: { index: { ...bent(-2, 70, 70, 30), lean: -7 }, middle: { ...bent(0, 70, 70, 30), lean: -7 }, ring: { ...bent(2, 70, 70, 30), lean: -7 }, pinky: { ...curled(8), lean: 12 } },
    // Thumb tucked under three fingers; only its tip shows, between ring and pinky.
    thumb: { base: [0.65, 0.51, 0.69], reach: [1.01, 3, 2.72], layer: TIP_PEEKS_OUT },
  },
  N: {
    view: FACING_YOU,
    // Index and middle drape over the thumb. The ring finger leans away a little,
    // and the thumb tip pokes out through the gap.
    fingers: { index: { ...bent(-2, 70, 70, 30), lean: -9 }, middle: { ...bent(0, 70, 70, 30), lean: -9 }, ring: { ...curled(3), lean: 9 }, pinky: { ...curled(6), lean: 6 } },
    // Thumb tucked under two fingers; only its tip shows, between middle and ring.
    thumb: { base: [0.32, 0.55, 0.83], reach: [0.07, 3.29, 2.75], layer: TIP_PEEKS_OUT },
  },
  O: {
    // Seen from the side, like C, so you can compare them: here the fingertips
    // curl all the way down to meet the thumb, leaving a round hole in the middle.
    view: [['y', -80], ['x', 8]],
    note: 'Drawn from the side',
    fingers: { index: bent(-2, 45, 75, 55), middle: bent(0, 45, 75, 55), ring: bent(2, 45, 75, 55), pinky: bent(4, 47, 75, 52) },
    // The thumb bows outward as it reaches the fingertips, which makes the O round.
    thumb: { base: [-0.09, 0.41, 1.08], touch: { finger: 'index', at: 3, offset: [0.1, -0.48, 0.17] }, bend: [0, -0.6, 1] },
  },
  P: {
    // The K handshape with the wrist bent down: the middle finger points to the
    // floor and the index points out to the side (forward and toward your other
    // hand, which is LEFT in the mirror view). From the camera, the thumb faces
    // the signer, so it's hidden behind the fingers. It's drawn at its true
    // depth (behind), not on top: real signers' thumb tips are behind the middle
    // finger in 68% of 250 P signs.
    view: [['x', -45], ['y', -90], ['z', 135], ['y', 20]],
    note: 'Thumb is hidden behind the middle finger',
    arm: [-1.06, -1.77, 4.6],
    fingers: { index: straight(-2), middle: bent(4, 90, 5, 0), ring: curled(3), pinky: curled(6) },
    // The thumb tip presses on the side of the middle finger that faces the index.
    thumb: { base: [-0.06, 0.63, 1.02], touch: { finger: 'middle', at: 0.7, offset: [-0.58, 0, 0] } },
  },
  Q: {
    // The G handshape turned to point down: you see the back of the hand, the
    // index hangs down (tipped slightly toward the camera), and the thumb points
    // down just behind it, on the thumb side. Drawn at its true depth: real
    // signers' thumb tips are behind the index in 77% of 257 Q signs.
    view: [['x', 160], ['y', 25]],
    arm: [0.6, -1.2, 4.7],
    fingers: { index: straight(0), middle: curled(0), ring: curled(3), pinky: curled(6) },
    thumb: { base: [-0.3, 1, 0.75], middle: [0, 1, 0.3], tip: [0.05, 1, 0.1] },
  },
  R: {
    view: FACING_YOU,
    // Index and middle fingers crossed. Seen from the front (palm facing you),
    // the middle finger crosses BEHIND the index: the index bends slightly
    // forward and the middle finger leans back over it (checked against
    // Lifeprint and against the depth of real signers' fingertips).
    // Spread wide enough at the tips that the X of the crossing is easy to see.
    fingers: { index: bent(14, 14, 4, 0), middle: bent(-20, -4, 0, 0), ring: bent(3, 80, 80, 30), pinky: bent(6, 80, 80, 30) },
    thumb: { base: [0.35, 0.45, 1], reach: [0.35, 2.75, 3.0], layer: 'front' },
  },
  S: {
    view: FACING_YOU,
    fingers: { index: curled(-3), middle: curled(0), ring: curled(3), pinky: curled(6) },
    // Thumb across the FRONT of the curled fingers.
    thumb: { base: [0.12, 0.4, 1.15], reach: [0, 2.98, 3.16], layer: 'front' },
  },
  T: {
    view: FACING_YOU,
    fingers: { index: { ...bent(-3, 68, 75, 35), lean: -15 }, middle: { ...curled(0), lean: 3 }, ring: curled(3), pinky: curled(6) },
    // Thumb tucked under the index finger; its tip pokes up between index and middle.
    thumb: { base: [0, 0.8, 0.7], reach: [-0.85, 3.75, 2.75], layer: TIP_PEEKS_OUT },
  },
  U: {
    view: FACING_YOU,
    fingers: { index: straight(-1), middle: straight(1), ring: bent(3, 80, 80, 30), pinky: bent(6, 80, 80, 30) },
    thumb: { base: [0.35, 0.45, 1], reach: [0.35, 2.75, 3.0], layer: 'front' },
  },
  V: {
    view: FACING_YOU,
    fingers: { index: straight(-13), middle: straight(10), ring: bent(3, 80, 80, 30), pinky: bent(6, 80, 80, 30) },
    thumb: { base: [0.35, 0.45, 1], reach: [0.35, 2.75, 3.0], layer: 'front' },
  },
  W: {
    view: FACING_YOU,
    fingers: { index: straight(-14), middle: straight(0), ring: straight(12), pinky: bent(6, 60, 55, 20) },
    // Thumb holds down the pinky.
    thumb: { base: [0.09, 0.64, 0.79], reach: [0.67, 3.49, 1.29], layer: 'front' },
  },
  X: {
    // Seen three-quarters from the side, so you see both the hook of the index
    // finger and the fist under it. (The thumb rests on the curled fingers.)
    view: [['y', -60], ['x', 12]],
    note: 'Drawn from the side',
    fingers: { index: bent(-3, 5, 65, 30), middle: curled(0), ring: curled(3), pinky: curled(6) },
    thumb: { base: [-0.2, 0.4, 0.4], reach: [-2.15, 4.1, 1.25] },
  },
  Y: {
    // Fitted to the real signers' average Y (247 signs from 6 groups of people):
    // the thumb angles UP and out (not flat), the three middle fingers fold
    // loosely, and the hand tilts slightly toward the pinky side. The pinky has
    // a slight curve but stays long, like in real signers' photos (it points the same way
    // as the real signers' pinky: about 63 vs 65 degrees).
    view: [...FACING_YOU, ['z', -10]],
    fingers: { index: folded(-3), middle: folded(0), ring: folded(3), pinky: bent(20, 8, 15, 8) },
    thumb: { base: [-1, 0.6, 0.25], middle: [-1, 1.1, 0], tip: [-1, 0.5, 0] },
  },
};

/**
 * J and Z move, so the diagrams show the
 * starting handshape plus a dashed arrow for the movement. Arrow points are
 * in picture units (y goes DOWN), starting at the fingertip that draws.
 */
export const MOTION_POSES = {
  J: {
    // Starts as I; the pinky draws a J: down, then curving toward the thumb side.
    ...LETTER_POSES.I,
    motion: { from: 20, offset: [0.25, -0.1], path: [[0, 0], [1.7, 0.4], [1.8, 4.6], [0.2, 4.1]], curve: true },
  },
  Z: {
    // The index finger points (like the number 1) and draws a Z in the air.
    view: FACING_YOU,
    fingers: { index: straight(-3), middle: curled(0), ring: curled(3), pinky: curled(6) },
    thumb: { base: [0.24, 0.43, 1.13], reach: [-0.09, 2.96, 3.03], layer: 'front' },
    motion: { from: 8, offset: [0.25, -0.2], path: [[0, 0], [2.7, 0], [0.5, 2.4], [3.1, 2.4]] },
  },
};
