// Go's unicode.SimpleFold orbits: the characters a (?i) pattern treats as one. The host's case maps reach the
// two-member orbits (a and A); ORBITS lists the ones they cannot reach from every member (k, K and the Kelvin sign;
// the Greek letters with a second lowercase form; the Cyrillic and Greek characters whose uppercase map is not
// simple). Code points are used throughout.

const ORBITS = [
  [0x4b, 0x6b, 0x212a], [0x53, 0x73, 0x17f], [0xb5, 0x39c, 0x3bc], [0xc5, 0xe5, 0x212b], [0xdf, 0x1e9e],
  [0x345, 0x399, 0x3b9, 0x1fbe], [0x392, 0x3b2, 0x3d0], [0x395, 0x3b5, 0x3f5], [0x398, 0x3b8, 0x3d1, 0x3f4],
  [0x39a, 0x3ba, 0x3f0], [0x3a0, 0x3c0, 0x3d6], [0x3a1, 0x3c1, 0x3f1], [0x3a3, 0x3c2, 0x3c3], [0x3a6, 0x3c6, 0x3d5],
  [0x3a9, 0x3c9, 0x2126], [0x412, 0x432, 0x1c80], [0x414, 0x434, 0x1c81], [0x41e, 0x43e, 0x1c82],
  [0x421, 0x441, 0x1c83], [0x422, 0x442, 0x1c84, 0x1c85], [0x42a, 0x44a, 0x1c86], [0x462, 0x463, 0x1c87],
  [0xa64a, 0xa64b, 0x1c88], [0x1e60, 0x1e61, 0x1e9b], [0xfb05, 0xfb06], [0x1fb3, 0x1fbc], [0x1fc3, 0x1fcc],
  [0x1ff3, 0x1ffc],
];
for (const base of [0x1f80, 0x1f90, 0x1fa0]) for (let k = 0; k < 8; k += 1) ORBITS.push([base + k, base + k + 8]);

// Characters with a simple case map but no case folding: the dotless i maps up to I, which does not fold to it.
const UNFOLDED = new Set([0x130, 0x131]);

const EXTRA = new Map();
for (const orbit of ORBITS) for (const cp of orbit) EXTRA.set(cp, orbit);

const cache = new Map();

// mapped: the single code point `s` maps to under the host's case map, or -1 when the map is not one to one.
function mapped(s) {
  const first = s.codePointAt(0);
  return s.length === (first > 0xffff ? 2 : 1) ? first : -1;
}

/** The orbit of `cp`: every code point equal to it under simple case folding, itself included. */
export function foldOrbit(cp) {
  let orbit = cache.get(cp);
  if (orbit !== undefined) return orbit;
  const members = new Set([cp]);
  if (!UNFOLDED.has(cp)) {
    const queue = [cp];
    while (queue.length > 0) {
      const x = queue.pop();
      const s = String.fromCodePoint(x);
      for (const y of [mapped(s.toLowerCase()), mapped(s.toUpperCase()), ...(EXTRA.get(x) ?? [])]) {
        if (y >= 0 && !UNFOLDED.has(y) && !members.has(y)) {
          members.add(y);
          queue.push(y);
        }
      }
    }
  }
  orbit = [...members];
  cache.set(cp, orbit);
  return orbit;
}

/** Whether `a` and `b` are the same code point under simple case folding. */
export function foldEqual(a, b) {
  return a === b || foldOrbit(a).includes(b);
}
