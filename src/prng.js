/**
 * Deterministic PRNG and smooth 1D/2D noise utilities for organic handwriting
 * and procedural paper textures.
 */

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let state = (seed >>> 0) || 1;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function signedRange(rng, magnitude) {
  return (rng() * 2 - 1) * magnitude;
}

export function hashInt(n, seed = 0) {
  let x = (n ^ seed) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = x ^ (x >>> 16);
  return (x >>> 0) / 4294967296;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Smooth continuous 1D noise in range [-1, 1].
 */
export function smoothNoise1D(x, seed = 1337) {
  const i0 = Math.floor(x);
  const i1 = i0 + 1;
  const f = fade(x - i0);
  const v0 = hashInt(i0, seed) * 2 - 1;
  const v1 = hashInt(i1, seed) * 2 - 1;
  return v0 + (v1 - v0) * f;
}
