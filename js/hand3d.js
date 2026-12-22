/**
 * hand3d.js
 * ---------
 * Draws the 3D hands we made in Blender.
 *
 * The hard work happens before the app runs: tools/blender/ sculpts one hand, bends it into
 * all 26 letters, and saves the finished shapes in data/hands3d.bin. (hands3d.json says what's in it.)
 * Nothing about a shape is worked out here, so turning a hand can't change it.
 * Turning only changes where you're looking from.
 *
 * A shape is about 6,400 points joined into triangles. We draw it like a cartoon, in two steps:
 *   1. PAINT the hand in flat colors. Also note which finger every pixel shows, and how close it is.
 *   2. INK it: draw a dark line wherever two neighboring pixels show different fingers, or
 *      where one is well in front of the other.
 *
 * The graphics card does the drawing with small programs in its own language, GLSL. A VERTEX
 * shader runs once per point, to find its place in the picture. A FRAGMENT shader runs once
 * per pixel, to pick its color.
 *
 * If the browser can't draw 3D, drawHand returns null and diagram.js uses its flat drawing.
 */

import { applyRotations } from './handModel.js';

/** Pictures are this many pixels wide and tall. */
const PICTURE_SIZE = 640;

/** The hand is painted this many times bigger first, so edges come out smooth when it's shrunk. */
const PAINT_SCALE = 2;

/** Half the thickness of the dark lines, in hand units (a finger is about 0.9 wide). */
const LINE = 0.07;

/** The order the colors are sent in. Numbers 1 to 5 match the finger numbers in hands3d.bin. */
const PARTS = ['palm', 'thumb', 'index', 'middle', 'ring', 'pinky', 'forearm'];

// STEP 1: PAINT. Colors the hand, and also notes which part each pixel shows and how close it is.

const PAINT_VERTEX_SHADER = `#version 300 es
in vec3 position;      // where this point is on the hand
in vec4 skin;          // xyz = which way the skin faces here, w = how much light gets in
in vec3 facts;         // finger number, how far past the color line, how far past the wrist
uniform mat3 turn;     // turns the hand
uniform float unit;    // positions are whole numbers of this size
uniform float mirror;  // -1 flips the picture for a left hand
uniform vec4 frame;    // left, top, width, and height of the picture
out vec3 facing;
out vec3 look;         // light, color line, wrist line
out float close;       // bigger = closer to you
flat out int finger;

void main() {
  facing = turn * skin.xyz * vec3(mirror, 1.0, 1.0);
  look = vec3(skin.w, facts.yz / 255.0);
  finger = int(facts.x);
  vec3 spot = turn * position * unit;
  close = spot.z / 32.0 + 0.5;
  // How far across and down the picture this is, from 0 to 1.
  vec2 share = (vec2(spot.x * mirror, -spot.y) - frame.xy) / frame.zw;
  // The graphics card wants -1 to 1, with y going up. z decides what's in front.
  gl_Position = vec4(share.x * 2.0 - 1.0, 1.0 - share.y * 2.0, -spot.z / 16.0, 1.0);
}`;

const PAINT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec3 facing;
in vec3 look;
in float close;
flat in int finger;
uniform vec3 colors[7];  // palm, thumb to pinky, forearm
layout(location = 0) out vec4 paint;
layout(location = 1) out vec4 notes;  // part number, closeness (a big and a small digit), how much it faces you

const vec3 LIGHT = vec3(-0.43, 0.62, 0.66);  // the light is up, to the left, and in front
const vec3 SHADE = vec3(0.39, 0.45, 0.55);   // the gray that's mixed in where it's darker

void main() {
  int part = look.y > 0.5 ? finger : look.z > 0.5 ? 6 : 0;
  vec3 color = colors[part];
  // Cartoon shading: every spot is either lit or in shade, with nothing in between. It's in
  // shade if it faces away from the light, or if it's in a crease where little light gets in.
  bool isShaded = dot(normalize(facing), LIGHT) < -0.3 || look.x < 0.25;
  paint = vec4(isShaded ? mix(color, SHADE, 0.2) : color, 1.0);
  float steps = close * 255.0;
  notes = vec4(float(part + 1) / 255.0, floor(steps) / 255.0, fract(steps), max(normalize(facing).z, 0.0));
}`;

// STEP 2: INK. Copies the painting to the picture, and draws the lines a cartoonist would.

const INK_VERTEX_SHADER = `#version 300 es
void main() {  // one big triangle that covers the whole picture
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

const INK_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform sampler2D painting;
uniform sampler2D notebook;
uniform vec3 ink;
uniform float reach;  // half the line's thickness, in painting pixels
out vec4 result;

float closeness(vec4 note) {
  return (note.g * 255.0 + note.b) / 255.0 * 32.0;
}

// Do these two spots show parts that need a line between them?
bool isBorder(vec4 here, vec4 there) {
  int a = int(here.r * 255.0 + 0.5), b = int(there.r * 255.0 + 0.5);  // 0 = background, 1 = palm
  bool fingerMeetsPalm = min(a, b) == 1 && max(a, b) < 7;  // it grows out of it, so no line
  return a != b && !fingerMeetsPalm;
}

void main() {
  ivec2 last = textureSize(notebook, 0) - 1;
  vec4 total = vec4(0.0);
  for (int n = 0; n < ${PAINT_SCALE * PAINT_SCALE}; n++) {
    ivec2 spot = ivec2(gl_FragCoord.xy) * ${PAINT_SCALE} + ivec2(n % ${PAINT_SCALE}, n / ${PAINT_SCALE});
    vec4 here = texelFetch(notebook, spot, 0);
    bool line = false;
    // Look in 12 directions, near and far, and also at the spot on the opposite side.
    for (int k = 0; k < 24 && !line; k++) {
      float angle = float(k) * 0.5236;
      ivec2 step = ivec2(round(vec2(cos(angle), sin(angle)) * reach * (k < 12 ? 1.0 : 0.5)));
      vec4 there = texelFetch(notebook, clamp(spot + step, ivec2(0), last), 0);
      vec4 opposite = texelFetch(notebook, clamp(spot - step, ivec2(0), last), 0);
      // On a smooth surface, even a slanted one, "here" is halfway between the other two.
      // If it's far from halfway, something is in front of something else.
      float jump = closeness(there) + closeness(opposite) - 2.0 * closeness(here);
      // Skin seen almost edge-on gets farther away quickly, so there it takes a bigger jump.
      float facing = max(max(here.a, 0.15), max(there.a, opposite.a));
      line = isBorder(here, there) || abs(jump) > 0.3 / facing;
    }
    total += line ? vec4(ink, 1.0) : texelFetch(painting, spot, 0);
  }
  result = total / ${(PAINT_SCALE * PAINT_SCALE).toFixed(1)};
}`;

/** Everything needed to draw, once the hands have loaded. See setUpStudio. */
let studio = null;

/** While the hands are loading: what to draw afterward, one entry per picture. Otherwise null. */
let waiting = null;

/**
 * Loads the hands. Pictures asked for in the meantime are drawn as soon as it's done.
 * @returns {Promise<void>} When it's done. If anything fails, the app uses flat drawings.
 */
export async function loadHands() {
  waiting = new Map();
  try {
    const files = await Promise.all(['data/hands3d.json', 'data/hands3d.bin'].map((path) => (
      // "no-cache" asks if there's a newer copy. The two files only work as a pair.
      fetch(path, { cache: 'no-cache' })
    )));
    if (files.every((file) => file.ok)) {
      studio = setUpStudio(await files[0].json(), await files[1].arrayBuffer());
    }
  } catch (error) {
    console.warn('The 3D hands could not be loaded, so flat drawings are used.', error);
  }
  const drawings = [...waiting.values()];
  waiting = null;
  for (const draw of drawings) {
    draw();
  }
}

/**
 * Puts off a drawing if the hands are still loading.
 * @param {Object} picture - The picture. If it's asked for twice, only the newest drawing counts.
 * @param {function():void} draw - Draws it.
 * @returns {boolean} True if it was put off. False if it can be drawn now.
 */
export function waitForHands(picture, draw) {
  waiting?.set(picture, draw);
  return waiting !== null;
}

/**
 * Finds where each part of hands3d.bin starts. (export_hands.py explains the order.)
 * @param {{letters:string, points:number, corners:number}} about - From hands3d.json.
 * @returns {{facts:number, positions:number, skins:number, end:number}} Places in the file, in bytes.
 */
export function fileLayout({ letters, points, corners }) {
  const facts = corners * 2; // a point number takes 2 bytes
  const positions = facts + points * 4;
  const skins = positions + letters.length * points * 6;
  return { facts, positions, skins, end: skins + letters.length * points * 4 };
}

/**
 * Prepares one pair of programs for the graphics card.
 * @param {WebGL2RenderingContext} gl - The graphics card.
 * @param {string} vertexCode - Runs for each point.
 * @param {string} fragmentCode - Runs for each pixel.
 * @returns {{program:WebGLProgram, place:function(string):Object}} place finds a setting by its name.
 */
function makeProgram(gl, vertexCode, fragmentCode) {
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, vertexCode], [gl.FRAGMENT_SHADER, fragmentCode]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  return { program, place: (name) => gl.getUniformLocation(program, name) };
}

/**
 * Makes the hidden surface that step 1 paints on: the painting, the notes, and the depth.
 * @param {WebGL2RenderingContext} gl - The graphics card.
 * @returns {WebGLFramebuffer} The surface. Its textures stay plugged into slots 0 and 1 for step 2.
 */
function makeEasel(gl) {
  const size = PICTURE_SIZE * PAINT_SCALE;
  const easel = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, easel);
  for (const slot of [0, 1]) {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + slot, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
  }
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, size, size);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  return easel;
}

/**
 * Gives the graphics card the shapes and our programs. One hidden canvas draws every
 * hand, because browsers only allow about 16 of these and the alphabet page has 26 hands.
 * @param {Object} about - From hands3d.json.
 * @param {ArrayBuffer} shapes - hands3d.bin.
 * @returns {Object|null} The studio, or null if this browser can't draw 3D.
 */
function setUpStudio(about, shapes) {
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_SIZE;
  canvas.height = PICTURE_SIZE;
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
  if (!gl) {
    return null;
  }
  const paint = makeProgram(gl, PAINT_VERTEX_SHADER, PAINT_FRAGMENT_SHADER);
  const ink = makeProgram(gl, INK_VERTEX_SHADER, INK_FRAGMENT_SHADER);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(shapes, 0, about.corners * 2), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, shapes, gl.STATIC_DRAW);
  return { canvas, gl, about, paint, ink, easel: makeEasel(gl) };
}

/**
 * Tells the graphics card where to read one letter's points.
 * @param {string} letter - The letter.
 * @returns {void}
 */
function chooseLetter(letter) {
  const { gl, about, paint } = studio;
  const { facts, positions, skins } = fileLayout(about);
  const number = about.letters.indexOf(letter);
  // spacing = bytes from one point to the next (0 = packed with no gaps)
  const read = (name, count, type, isShare, start, spacing = 0) => {
    const slot = gl.getAttribLocation(paint.program, name);
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, count, type, isShare, spacing, start);
  };
  read('facts', 3, gl.UNSIGNED_BYTE, false, facts, 4);
  read('position', 3, gl.SHORT, false, positions + number * about.points * 6);
  read('skin', 4, gl.BYTE, true, skins + number * about.points * 4);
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
 * Draws a letter's hand and returns it as a picture.
 * @param {string} letter - The letter.
 * @param {{view:Array<[string, number]>, viewBox:number[], colors:Object<string, string>,
 *   ink:string, flipX:boolean}} options
 *   view = how to turn the hand (like in handPoses.js), viewBox = left, top, width, and height
 *   of the picture in hand units, colors = one for each of PARTS, ink = the color of the lines.
 * @returns {string|null} The picture as a "data:" address, or null if 3D isn't available.
 */
export function drawHand(letter, options) {
  if (!studio || studio.gl.isContextLost()) {
    return null;
  }
  paintHand(letter, options);
  inkPicture(options);
  return studio.canvas.toDataURL();
}

/**
 * Step 1: paints the hand on the hidden surface.
 * @param {string} letter - The letter.
 * @param {Object} options - See drawHand.
 * @returns {void}
 */
function paintHand(letter, options) {
  const { gl, about, easel, paint: { program, place } } = studio;
  const size = PICTURE_SIZE * PAINT_SCALE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, easel);
  gl.viewport(0, 0, size, size);
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST); // whatever is closer covers what's behind it
  chooseLetter(letter);
  // Where "right", "up", and "toward you" end up tells the graphics card the whole turn.
  const turn = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((direction) => applyRotations(direction, options.view));
  gl.uniformMatrix3fv(place('turn'), false, new Float32Array(turn));
  gl.uniform1f(place('unit'), about.unit);
  gl.uniform1f(place('mirror'), options.flipX ? -1 : 1);
  gl.uniform4fv(place('frame'), new Float32Array(options.viewBox));
  gl.uniform3fv(place('colors'), new Float32Array(PARTS.flatMap((part) => toRgb(options.colors[part]))));
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.drawElements(gl.TRIANGLES, about.corners, gl.UNSIGNED_SHORT, 0);
}

/**
 * Step 2: shrinks the painting onto the canvas and draws the lines.
 * @param {Object} options - See drawHand.
 * @returns {void}
 */
function inkPicture(options) {
  const { gl, ink: { program, place } } = studio;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, PICTURE_SIZE, PICTURE_SIZE);
  gl.useProgram(program);
  gl.disable(gl.DEPTH_TEST);
  gl.uniform1i(place('painting'), 0);
  gl.uniform1i(place('notebook'), 1);
  gl.uniform3fv(place('ink'), new Float32Array(toRgb(options.ink)));
  gl.uniform1f(place('reach'), (LINE / options.viewBox[2]) * PICTURE_SIZE * PAINT_SCALE);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
