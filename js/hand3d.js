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
 * A shape is about 7,000 points joined into triangles. To draw one, the graphics card runs
 * two small programs, written in its own language, GLSL:
 *   - The VERTEX shader runs once per point. It turns the point and finds its place in the picture.
 *   - The FRAGMENT shader runs once per pixel. It picks the finger's color and shades it.
 *
 * If the browser can't draw 3D, drawHand returns null and diagram.js uses its flat drawing.
 */

import { applyRotations } from './handModel.js';

/** Pictures are this many pixels wide and tall. */
const PICTURE_SIZE = 640;

/** How thick the dark outline is, in hand units (a finger is about 0.9 wide). */
const OUTLINE = 0.06;

/** The order the fingers are numbered in hands3d.bin. 0 is the palm. */
const PARTS = ['palm', 'thumb', 'index', 'middle', 'ring', 'pinky'];

const VERTEX_SHADER = `#version 300 es
in vec3 position;      // where this point is on the hand
in vec4 skin;          // xyz = which way the skin faces here, w = how much light gets in
in vec4 facts;         // finger number, how far past the color line, is it a nail, how visible
uniform mat3 turn;     // turns the hand
uniform float unit;    // positions are whole numbers of this size
uniform float grow;    // pushes the skin outward, to make the outline
uniform float mirror;  // -1 flips the picture for a left hand
uniform vec4 frame;    // left, top, width, and height of the picture
out vec3 facing;
out vec4 look;         // light, color line, nail, visible
flat out int finger;

void main() {
  facing = turn * skin.xyz;
  look = vec4(skin.w, facts.yzw / 255.0);
  finger = int(facts.x);
  vec3 spot = turn * position * unit + normalize(facing) * grow * (1.0 - look.z);
  spot.z -= grow * 3.0;  // keeps the outline behind the hand, so it doesn't poke out of creases
  // How far across and down the picture this is, from 0 to 1.
  vec2 share = (vec2(spot.x * mirror, -spot.y) - frame.xy) / frame.zw;
  // The graphics card wants -1 to 1, with y going up. z decides what's in front.
  gl_Position = vec4(share.x * 2.0 - 1.0, 1.0 - share.y * 2.0, -spot.z / 16.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec3 facing;
in vec4 look;
flat in int finger;
uniform vec3 colors[6];  // palm, then thumb to pinky
uniform vec3 ink;        // the outline's color
uniform bool isOutline;
uniform float mirror;
out vec4 result;

const vec3 LIGHT = vec3(-0.43, 0.62, 0.66);  // the light is up, to the left, and in front

void main() {
  float visible = look.w;  // the arm fades out
  if (isOutline) {
    result = vec4(ink, 1.0) * visible;
    return;
  }
  vec3 normal = normalize(facing) * vec3(mirror, 1.0, 1.0);

  // Past the line on each finger, its color starts. fwidth makes the edge one pixel soft.
  float past = look.y - 0.5;
  float soft = fwidth(look.y) + 0.001;
  vec3 color = mix(colors[0], colors[finger], smoothstep(-soft, soft, past));
  color = mix(color, vec3(1.0), 0.62 * look.z);

  // Skin that faces the light is brighter. Creases, where little light gets in, are darker.
  float bright = dot(normal, LIGHT) * 0.5 + 0.5;
  color *= mix(0.32, 1.02, look.x) * mix(0.62, 1.06, bright);
  // Darken where the surface turns away from you, so fingers stand out from each other.
  color = mix(color, ink, 0.5 * smoothstep(0.62, 1.0, 1.0 - max(normal.z, 0.0)));
  result = vec4(color, 1.0) * visible;
}`;

/** Everything needed to draw, once the hands have loaded: {canvas, gl, place, about}. */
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
 * Gives the graphics card the shapes and our two programs. One hidden canvas draws every
 * hand, because browsers only allow about 16 of these and the alphabet page has 26 hands.
 * @param {Object} about - From hands3d.json.
 * @param {ArrayBuffer} shapes - hands3d.bin.
 * @returns {Object|null} The studio, or null if this browser can't draw 3D.
 */
function setUpStudio(about, shapes) {
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_SIZE;
  canvas.height = PICTURE_SIZE;
  const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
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
    throw new Error(gl.getProgramInfoLog(program));
  }
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST); // whatever is closer covers what's behind it
  gl.enable(gl.BLEND); // lets the hand show through where the arm fades out
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.CULL_FACE); // lets us draw only the front or only the back of the skin

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(shapes, 0, about.corners * 2), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, shapes, gl.STATIC_DRAW);
  return { canvas, gl, about, program, place: (name) => gl.getUniformLocation(program, name) };
}

/**
 * Tells the graphics card where to read one letter's points.
 * @param {string} letter - The letter.
 * @returns {void}
 */
function chooseLetter(letter) {
  const { gl, about, program } = studio;
  const { facts, positions, skins } = fileLayout(about);
  const number = about.letters.indexOf(letter);
  const read = (name, count, type, isShare, start) => {
    const slot = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, count, type, isShare, 0, start);
  };
  read('facts', 4, gl.UNSIGNED_BYTE, false, facts);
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
 *   of the picture in hand units, colors = "palm" and each finger.
 * @returns {string|null} The picture as a "data:" address, or null if 3D isn't available.
 */
export function drawHand(letter, options) {
  if (!studio || studio.gl.isContextLost()) {
    return null;
  }
  const { canvas, gl, place, about } = studio;
  chooseLetter(letter);
  // Where "right", "up", and "toward you" end up tells the graphics card the whole turn.
  const turn = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((direction) => applyRotations(direction, options.view));
  gl.uniformMatrix3fv(place('turn'), false, new Float32Array(turn));
  gl.uniform1f(place('unit'), about.unit);
  gl.uniform1f(place('mirror'), options.flipX ? -1 : 1);
  gl.uniform4fv(place('frame'), new Float32Array(options.viewBox));
  gl.uniform3fv(place('colors'), new Float32Array(PARTS.flatMap((part) => toRgb(options.colors[part]))));
  gl.uniform3fv(place('ink'), new Float32Array(toRgb(options.ink)));

  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  // Mirroring a triangle turns it inside out, so tell the graphics card which side is the front.
  gl.frontFace(options.flipX ? gl.CW : gl.CCW);
  drawTriangles(gl.BACK, 0);
  // Then the outline: a slightly bigger, dark hand, showing only its inside. The real hand
  // is in front of all of it except a thin edge.
  drawTriangles(gl.FRONT, OUTLINE);
  return canvas.toDataURL();
}

/**
 * Draws the hand once.
 * @param {number} hiddenSide - gl.BACK to draw the outside of the skin, gl.FRONT for the inside.
 * @param {number} grow - How much to push the skin outward. More than 0 means it's the outline.
 * @returns {void}
 */
function drawTriangles(hiddenSide, grow) {
  const { gl, place, about } = studio;
  gl.cullFace(hiddenSide);
  gl.uniform1f(place('grow'), grow);
  gl.uniform1i(place('isOutline'), grow > 0 ? 1 : 0);
  gl.drawElements(gl.TRIANGLES, about.corners, gl.UNSIGNED_SHORT, 0);
}
