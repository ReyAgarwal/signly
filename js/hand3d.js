/**
 * hand3d.js
 * ---------
 * Draws the hand from handModel.js as a smooth, shaded 3D picture.
 *
 * How it works ("ray marching"):
 *   1. The hand is a set of rounded tubes: one per finger bone, plus a few for the palm
 *      and wrist. A short formula tells us how far any spot in space is from the
 *      nearest tube. Blending the tubes a little where they meet makes smooth skin.
 *   2. For every pixel, we send a straight line (a "ray") into the scene. The distance
 *      formula says how far we can safely move without passing through anything, so we
 *      jump that far, ask again, and repeat until we touch the hand.
 *   3. Where the ray lands, we work out which way the surface faces and shade it: bright
 *      toward the light, darker in creases and shadows.
 *
 * Because this is real 3D, whatever is in front covers what's behind. Nobody has to
 * say "draw the thumb on top."
 *
 * Step 2 and 3 run for every pixel, so they run on the graphics card. That code is written
 * in GLSL, the language graphics cards use (the text in FRAGMENT_SHADER below).
 * If the browser can't do that, draw3dHand returns null and diagram.js uses its flat drawing.
 */

/** Pictures are this many pixels wide and tall. */
const PICTURE_SIZE = 640;

/** While you drag a hand to turn it, a smaller picture keeps the movement smooth. */
const DRAGGING_SIZE = 360;

/** How thick each finger is (radius) at its knuckle, two joints, and tip. */
export const FINGER_RADIUS = {
  thumb: [0.66, 0.54, 0.5, 0.4],
  index: [0.5, 0.47, 0.43, 0.35],
  middle: [0.51, 0.48, 0.44, 0.36],
  ring: [0.49, 0.45, 0.41, 0.34],
  pinky: [0.43, 0.38, 0.35, 0.29],
};

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** Two triangles' worth of corners that cover the whole picture. */
const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform vec3 joints[21];      // the 21 hand points
uniform float radius[21];     // how thick the hand is at each point
uniform vec3 wristSides[2];   // thumb side and pinky side of the wrist
uniform vec3 forearm;         // where the arm goes
uniform float armFade;        // 1 = fade the arm out quickly (P and Q)
uniform vec3 nails[5];        // which way each fingernail faces (0,0,0 = no nail)
uniform vec3 colors[6];       // palm, then thumb to pinky
uniform vec3 ink;             // outline color
uniform vec4 frame;           // left, top, width, height of the picture in hand units
uniform float pixels;         // picture size in pixels
out vec4 result;

const vec3 LIGHT = vec3(-0.43, 0.62, 0.66);

// Distance from p to a tube from a to b that's ra thick at a and rb thick at b.
float tube(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 along = b - a;
  float share = clamp(dot(p - a, along) / dot(along, along), 0.0, 1.0);
  return length(p - a - along * share) - mix(ra, rb, share);
}

// The smaller of two distances, but rounded where they're close, like clay pressed together.
float blend(float a, float b, float amount) {
  float overlap = max(amount - abs(a - b), 0.0) / amount;
  return min(a, b) - overlap * overlap * amount * 0.25;
}

float palmDistance(vec3 p) {
  vec3 low = mix(joints[0], joints[9], 0.12);
  float d = tube(p, mix(wristSides[0], low, 0.35), joints[5], 0.62, 0.54);
  d = blend(d, tube(p, low, joints[9], 0.72, 0.56), 0.5);
  d = blend(d, tube(p, low, joints[13], 0.72, 0.54), 0.5);
  d = blend(d, tube(p, mix(wristSides[1], low, 0.35), joints[17], 0.62, 0.48), 0.5);
  // Skin between the knuckles, and the soft pad under the thumb.
  d = blend(d, tube(p, joints[5], joints[9], 0.52, 0.53), 0.3);
  d = blend(d, tube(p, joints[9], joints[13], 0.53, 0.51), 0.3);
  d = blend(d, tube(p, joints[13], joints[17], 0.51, 0.46), 0.3);
  d = blend(d, tube(p, joints[1], mix(joints[0], joints[5], 0.62), 0.66, 0.5), 0.6);
  // The wrist and arm.
  d = blend(d, tube(p, mix(wristSides[0], joints[0], 0.45), mix(wristSides[1], joints[0], 0.45), 0.66, 0.66), 0.5);
  vec3 side = (wristSides[1] - wristSides[0]) * 0.17;
  d = blend(d, tube(p, joints[0] - side, forearm - side * 1.4, 0.72, 0.86), 0.5);
  d = blend(d, tube(p, joints[0] + side, forearm + side * 1.4, 0.72, 0.86), 0.5);
  return d;
}

float fingerDistance(vec3 p, int finger) {
  int i = 1 + finger * 4;
  float d = tube(p, joints[i], joints[i + 1], radius[i], radius[i + 1]);
  d = blend(d, tube(p, joints[i + 1], joints[i + 2], radius[i + 1], radius[i + 2]), 0.03);
  return blend(d, tube(p, joints[i + 2], joints[i + 3], radius[i + 2], radius[i + 3]), 0.03);
}

float handDistance(vec3 p) {
  float d = blend(palmDistance(p), fingerDistance(p, 0), 0.45);
  for (int finger = 1; finger < 5; finger++) {
    d = blend(d, fingerDistance(p, finger), 0.07);
  }
  return d;
}

// Which color is the skin here? Each finger's color fades in just past its knuckle.
vec3 skinColor(vec3 p, vec3 normal) {
  float palm = palmDistance(p);
  float best = 1e6;
  int finger = 0;
  for (int f = 0; f < 5; f++) {
    float d = fingerDistance(p, f);
    if (d < best) { best = d; finger = f; }
  }
  int i = 1 + finger * 4;
  // The thumb's first bone is inside the palm, so its color starts one bone later.
  int start = finger == 0 ? i + 1 : i;
  vec3 bone = joints[start + 1] - joints[start];
  float past = dot(p - joints[start], bone) / dot(bone, bone);
  bool onFirstBone = tube(p, joints[start], joints[start + 1], radius[start], radius[start + 1]) < best + 0.05;
  float amount = onFirstBone ? smoothstep(0.02, 0.2, past) : 1.0;
  if (finger == 0) {
    float rest = min(tube(p, joints[2], joints[3], radius[2], radius[3]), tube(p, joints[3], joints[4], radius[3], radius[4]));
    amount = smoothstep(0.0, 0.08, tube(p, joints[1], joints[2], radius[1], radius[2]) - rest);
  }
  amount *= smoothstep(-0.04, 0.06, palm - best);
  vec3 color = mix(colors[0], colors[finger + 1], amount);

  // Fingernail: a rounded patch on the back of the last bone.
  vec3 nail = nails[finger];
  if (dot(nail, nail) > 0.5) {
    vec3 tip = joints[i + 3];
    vec3 forward = normalize(tip - joints[i + 2]);
    vec3 side = cross(forward, nail);
    vec3 fromTip = p - tip;
    float size = radius[i + 3];
    vec2 spot = vec2((dot(fromTip, forward) + size * 0.15) / (size * 0.95), dot(fromTip, side) / (size * 0.72));
    float edge = length(spot * spot);
    if (dot(normal, nail) > 0.25 && dot(fromTip, nail) > 0.0) {
      color = mix(color, mix(color, vec3(1.0), 0.72), 1.0 - smoothstep(0.75, 0.95, edge));
      color *= 1.0 - 0.28 * smoothstep(0.7, 0.92, edge) * (1.0 - smoothstep(0.95, 1.2, edge));
    }
  }
  return color;
}

void main() {
  vec2 share = gl_FragCoord.xy / pixels;
  vec3 p = vec3(frame.x + share.x * frame.z, -(frame.y + (1.0 - share.y) * frame.w), 9.0);
  float pixelSize = frame.z / pixels;
  float outline = max(0.055, pixelSize * 1.2);

  // March the ray straight into the picture.
  float closest = 1e6;
  vec3 closestSpot = p;
  float d = 0.0;
  bool hit = false;
  for (int step = 0; step < 140; step++) {
    d = handDistance(p);
    if (d < closest) { closest = d; closestSpot = p; }
    if (d < pixelSize * 0.35) { hit = true; break; }
    p.z -= d * 0.92;
    if (p.z < -9.0) break;
  }

  // Fade the arm out toward its end.
  vec3 arm = forearm - joints[0];
  float down = dot(closestSpot - joints[0], arm) / dot(arm, arm);
  float visible = 1.0 - smoothstep(mix(0.55, 0.1, armFade), mix(0.95, 0.36, armFade), down);

  if (!hit) {
    // Missed, but only just? That's the outline.
    float line = 1.0 - smoothstep(outline - pixelSize, outline + pixelSize * 0.5, closest);
    result = vec4(ink, 1.0) * line * visible;
    return;
  }

  // The surface faces the way the distance grows fastest.
  vec2 e = vec2(0.012, 0.0);
  vec3 normal = normalize(vec3(
    handDistance(p + e.xyy) - handDistance(p - e.xyy),
    handDistance(p + e.yxy) - handDistance(p - e.yxy),
    handDistance(p + e.yyx) - handDistance(p - e.yyx)));

  // Creases: step away from the surface. If something is still close, less light gets in.
  float crease = 0.0;
  for (int k = 1; k <= 5; k++) {
    float away = 0.11 * float(k);
    crease += (away - handDistance(p + normal * away)) * pow(0.72, float(k));
  }
  float open = clamp(1.0 - 1.25 * crease, 0.0, 1.0);

  // Shadow: march toward the light and see how close we come to hitting something.
  float lit = 1.0;
  float far = 0.12;
  for (int k = 0; k < 18; k++) {
    float gap = handDistance(p + LIGHT * far);
    lit = min(lit, 6.0 * gap / far);
    far += clamp(gap, 0.07, 0.5);
    if (lit < 0.02 || far > 6.0) break;
  }
  lit = clamp(lit, 0.0, 1.0);

  float facing = dot(normal, LIGHT) * 0.5 + 0.5;
  float brightness = 0.5 * mix(0.45, 1.0, open) + 0.58 * facing * mix(0.6, 1.0, lit) * mix(0.75, 1.0, open);
  vec3 color = skinColor(p, normal) * brightness;
  // Dark edges where the surface turns away, so fingers stand out from each other.
  color = mix(color, ink, 0.6 * smoothstep(0.66, 0.97, 1.0 - max(normal.z, 0.0)));
  result = vec4(color, 1.0) * visible;
}`;

let renderer = null; // made the first time it's needed, then shared by every picture

/**
 * Prepares the graphics card. One hidden canvas draws every hand, because browsers only
 * allow about 16 of these at once and the alphabet page alone has 26 hands.
 * @returns {{canvas:HTMLCanvasElement, gl:WebGL2RenderingContext, place:function(string):Object}|null}
 *   Null if the browser can't do it, or could only do it slowly without a graphics card.
 */
function createRenderer() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext?.('webgl2', { failIfMajorPerformanceCaveat: true, preserveDrawingBuffer: true });
  if (!gl) {
    return null;
  }
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('The 3D hand could not be set up, so the flat drawing is used.', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  return { canvas, gl, place: (name) => gl.getUniformLocation(program, name) };
}

/**
 * Turns a color like "#fde68a" into three numbers from 0 to 1.
 * @param {string} hex - The color.
 * @returns {number[]} Red, green, and blue.
 */
function toRgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

/**
 * Finds which way the thumbnail faces: the side the thumb bulges toward when it bends.
 * @param {number[][]} points - The 21 hand points.
 * @returns {number[]} A direction, or [0, 0, 0] if the thumb is too straight to tell.
 */
function thumbnailDirection(points) {
  const bulge = points[3].map((value, axis) => value - (points[2][axis] + points[4][axis]) / 2);
  const size = Math.hypot(...bulge);
  return size < 0.08 ? [0, 0, 0] : bulge.map((value) => value / size);
}

/**
 * Draws a hand and returns it as a picture.
 * @param {Object} hand - From buildHand() in handModel.js.
 * @param {{viewBox:number[], colors:Object<string, string>, ink:string, flipX:boolean,
 *   hideArm:boolean, dragging:boolean}} options
 *   viewBox = left, top, width, and height of the picture, colors = "palm" and each finger,
 *   hideArm = fade the arm out quickly, dragging = draw a smaller picture, faster.
 * @returns {string|null} The picture as a "data:" address, or null if 3D isn't available.
 */
export function draw3dHand(hand, options) {
  renderer = renderer ?? createRenderer() ?? { canvas: null };
  if (!renderer.canvas || renderer.gl.isContextLost()) {
    return null;
  }
  const { canvas, gl, place } = renderer;
  const size = options.dragging ? DRAGGING_SIZE : PICTURE_SIZE;
  if (canvas.width !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  gl.viewport(0, 0, size, size);

  const mirror = ([x, y, z]) => [options.flipX ? -x : x, y, z];
  const list = (points) => new Float32Array(points.flatMap(mirror));
  const nails = [thumbnailDirection(hand.landmarks), ...FINGERS.slice(1).map((finger) => hand.nailFacing[finger])];
  gl.uniform3fv(place('joints'), list(hand.landmarks));
  gl.uniform1fv(place('radius'), new Float32Array([0.7, ...FINGERS.flatMap((finger) => FINGER_RADIUS[finger])]));
  gl.uniform3fv(place('wristSides'), list([hand.wristThumbSide, hand.wristPinkySide]));
  gl.uniform3fv(place('forearm'), list([hand.forearmEnd]));
  gl.uniform1f(place('armFade'), options.hideArm ? 1 : 0);
  gl.uniform3fv(place('nails'), list(nails));
  gl.uniform3fv(place('colors'), new Float32Array(['palm', ...FINGERS].flatMap((part) => toRgb(options.colors[part]))));
  gl.uniform3fv(place('ink'), new Float32Array(toRgb(options.ink)));
  gl.uniform4fv(place('frame'), new Float32Array(options.viewBox));
  gl.uniform1f(place('pixels'), size);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return canvas.toDataURL();
}
