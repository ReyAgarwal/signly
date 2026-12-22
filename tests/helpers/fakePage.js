/**
 * fakePage.js (test helper)
 * -------------------------
 * A tiny pretend web page, so tests can run the screens (Learn, Challenge, ...)
 * in Node without a browser.
 *
 * It isn't a real browser: nothing is drawn. Every id "exists", and each pretend
 * element just remembers what was put into it, so a test can ask "what does the
 * hint say now?" or press a button with click().
 */

import { buildLetterRanges } from '../../js/coaching.js';
import { pointsToFeatures } from '../../js/landmarks.js';
import { STATIC_LETTERS } from '../../js/letters.js';
import { removeLastMiss } from '../../js/progress.js';
import { diagramHand } from './diagramHand.js';

/**
 * Makes coaching ranges from the diagrams alone (much faster than the real data).
 * @returns {Object} Ranges for every letter.
 */
function diagramRanges() {
  return buildLetterRanges(STATIC_LETTERS.map((letter) => ({ letter, features: pointsToFeatures(diagramHand(letter)) })));
}

/** A pretend page element that remembers its text, classes, attributes, and children. */
class FakeElement {
  /** @param {string} tag - The tag name, e.g. "div". */
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.found = {};
    this.dataset = {};
    this.className = '';
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.value = '';
    this.ownText = '';
    this.style = { setProperty() {} };
    const element = this;
    this.classList = {
      has: (name) => element.className.split(' ').includes(name),
      contains: (name) => element.className.split(' ').includes(name),
      add: (name) => { if (!this.classList.has(name)) element.className = (element.className + ' ' + name).trim(); },
      remove: (name) => { element.className = element.className.split(' ').filter((n) => n !== name).join(' '); },
      toggle: (name, on = !this.classList.has(name)) => (on ? this.classList.add(name) : this.classList.remove(name)),
    };
  }

  get textContent() { return this.ownText + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }

  set textContent(text) { this.children = []; this.ownText = String(text); }

  get lastChild() { return this.children[this.children.length - 1] ?? (this.found.last ??= new FakeElement()); }

  get parentElement() { return (this.found.parent ??= new FakeElement()); }

  append(...items) { this.children.push(...items); }

  replaceChildren(...items) { this.ownText = ''; this.children = items; }

  setAttribute(name, value) { this.attributes[name] = String(value); }

  getAttribute(name) { return this.attributes[name] ?? null; }

  removeAttribute(name) { delete this.attributes[name]; }

  toggleAttribute(name, on) { if (on) this.attributes[name] = ''; else delete this.attributes[name]; }

  querySelector(selector) { return (this.found[selector] ??= new FakeElement()); }

  querySelectorAll() { return []; }

  addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }

  /** Runs every "click" listener, like a user pressing the button. */
  click() { for (const listener of this.listeners.click ?? []) listener({ preventDefault() {} }); }

  focus() {}

  blur() {}

  remove() {}
}

/**
 * Installs the pretend page as the global "document".
 * @returns {function(string):FakeElement} A function that finds an element by id.
 */
export function installFakePage() {
  const elements = new Map();
  const find = (id) => {
    if (!elements.has(id)) {
      elements.set(id, new FakeElement());
    }
    return elements.get(id);
  };
  globalThis.document = {
    hidden: false,
    getElementById: find,
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (namespace, tag) => new FakeElement(tag),
    createTextNode: (text) => text,
    querySelector: () => new FakeElement(),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  globalThis.window = globalThis;
  return find;
}

/**
 * Makes a pretend version of main.js's shared "app" object.
 * The test decides what the coach "sees" by setting app.sees to a letter (or null).
 * @param {Object} extra - Anything to add or replace.
 * @returns {Object} The pretend app. app.attempts lists every recorded attempt.
 */
export function makeFakeApp(extra = {}) {
  const app = {
    data: { attempts: [], samples: [], bestScores: { easy: 0, medium: 0, hard: 0 } },
    attempts: [],
    sees: null,
    knowledge: { samples: [1] },
    confidence: 1,
    cameraLive: true,
    lastFrame: 0,
    settings: { autoAdvance: true, flipDiagrams: false, challengeDifficulty: 'medium', spellPictureHints: false, keepLearning: false },
    ranges: diagramRanges(),
    study: {}, // set app.study.A = { level: 'solid', ... } to change what's known
    studyLetters: () => Object.fromEntries(STATIC_LETTERS.map((letter) => [letter, app.study[letter] ?? { level: 'new', withPicture: 0 }])),
    showSummaryFact() {},
    learningOrder: () => STATIC_LETTERS,
    planDaily: () => ({ letters: ['B', 'L'], due: ['B'], weak: [], fresh: ['L'] }),
    weakestLetters: () => [],
    knownLetters: () => 'ABCDEFGHIKLMNOPQRSTUVWXY'.split(''),
    isTrackerReady: () => true,
    isCameraLive: () => app.cameraLive,
    lastFrameMs: () => app.lastFrame,
    learnFrom: () => false,
    setBestScore() {},
    setSetting(name, value) { app.settings[name] = value; },
    recordAttempt(letter, correct, mode, helped) { app.attempts.push({ letter, correct, mode }); app.helped = helped; },
    forgiveLastMiss(letter, mode) { app.attempts = removeLastMiss(app.attempts, letter, mode); },
    recognize(hand, smoother, nowMs) {
      const guess = app.sees ? { letter: app.sees, confidence: app.confidence, votes: [], known: true, accepted: true } : null;
      return { guess, smooth: smoother.update(app.sees, nowMs) };
    },
    ...extra,
  };
  return app;
}

/** A pretend processed hand: the S diagram, as if a real hand were making it. */
export const FAKE_HAND = { points: diagramHand('S'), landmarks: [], isStill: true };
