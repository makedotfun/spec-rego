// Code-point helpers for the RE2 engine: ASCII classes and case folding (Go's SimpleFold orbit).

/** The largest Unicode code point. */
export const MAX_CP = 0x10ffff;

/** [0-9A-Za-z_] (Go's \w is ASCII). */
export const isWord = (cp) => (cp >= 48 && cp <= 57) || (cp >= 65 && cp <= 90) || cp === 95 || (cp >= 97 && cp <= 122);

/** [0-9]. */
export const isDigit = (cp) => cp >= 48 && cp <= 57;

/** [\t\n\f\r ] (Go's \s). */
export const isSpace = (cp) => cp === 9 || cp === 10 || cp === 12 || cp === 13 || cp === 32;

/** [A-Za-z]. */
export const isAlpha = (cp) => (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122);

// The fold pairs JS case mapping misses: i/I with U+0130, k/K with U+212A (Kelvin), s/S with U+017F
// (long s), and U+00DF (sharp s) with U+1E9E. Both directions are listed so the orbit closes.
const SPECIALS = new Map([
  [0x49, 0x130], [0x69, 0x130], [0x130, 0x69],
  [0x4b, 0x212a], [0x6b, 0x212a], [0x212a, 0x6b],
  [0x53, 0x17f], [0x73, 0x17f], [0x17f, 0x73],
  [0xdf, 0x1e9e], [0x1e9e, 0xdf],
]);

/** The fold partners of one code point: its one-code-point lower/upper forms, plus the specials. */
function partners(cp) {
  const out = new Set([cp]);
  const s = String.fromCodePoint(cp);
  for (const form of [s.toLowerCase(), s.toUpperCase()]) {
    const cps = [...form];
    if (cps.length === 1) out.add(cps[0].codePointAt(0));
  }
  const special = SPECIALS.get(cp);
  if (special !== undefined) out.add(special);
  return out;
}

/** Every code point that folds with `cp` (Go's SimpleFold orbit), `cp` included. */
export function foldOrbit(cp) {
  const seen = new Set([cp]);
  const queue = [cp];
  while (queue.length > 0) {
    const cur = queue.pop();
    for (const next of partners(cur)) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return [...seen];
}

/** [codePoint, width] at `s[i]` (width 2 for an astral code point). */
export function cpAt(s, i) {
  const cp = s.codePointAt(i);
  return [cp, cp > 0xffff ? 2 : 1];
}
