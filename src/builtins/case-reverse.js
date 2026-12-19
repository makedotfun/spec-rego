// L058 w2: lower, upper, strings.reverse.
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';

// Go strings.ToLower / ToUpper apply the simple (one-rune-to-one-rune)
// Unicode case mapping to each rune. JavaScript case conversion applies
// the full mapping instead, which can expand one code point into several.
// Where the full mapping expands and Go has no simple mapping, Go leaves
// the rune unchanged, so an expanding result falls back to the original.
// Known expanding cases covered by that guard include:
//   lower: U+0130 (capital I with dot above) -> i + combining dot above
//   upper: U+00DF (sharp s) -> SS, U+FB00..U+FB06 ligatures -> FF, FI, ...
// Mapping per code point also matches Go for Greek sigma: a word-final
// capital sigma lowercases to the medial form, never the final form,
// because Go maps runes without word context.

// Greek small letters with ypogegrammeni are the exception to the guard:
// their full uppercase expands (for example U+1F80 -> U+1F08 U+0399),
// yet Go's simple mapping gives the matching capital with prosgegrammeni.
function greekUpperSimple(codePoint) {
  if (codePoint >= 0x1f80 && codePoint <= 0x1f87) {
    return codePoint + 0x08;
  }
  if (codePoint >= 0x1f90 && codePoint <= 0x1f97) {
    return codePoint + 0x08;
  }
  if (codePoint >= 0x1fa0 && codePoint <= 0x1fa7) {
    return codePoint + 0x08;
  }
  if (codePoint === 0x1fb3) {
    return 0x1fbc;
  }
  if (codePoint === 0x1fc3) {
    return 0x1fcc;
  }
  if (codePoint === 0x1ff3) {
    return 0x1ffc;
  }
  return -1;
}

function mapRune(rune, upper) {
  if (upper) {
    const simple = greekUpperSimple(rune.codePointAt(0));
    if (simple !== -1) {
      return String.fromCodePoint(simple);
    }
  }
  const mapped = upper ? rune.toUpperCase() : rune.toLowerCase();
  // Accept only a one-code-point result; an expansion means the full
  // mapping has no simple counterpart, so Go keeps the rune as-is.
  return Array.from(mapped).length === 1 ? mapped : rune;
}

function mapCase(name, text, upper) {
  operandOf(name, 1, text, 'string');
  return Array.from(text, (rune) => mapRune(rune, upper)).join('');
}

defineBuiltin('lower', {
  fn: ([s]) => mapCase('lower', s, false),
});

defineBuiltin('upper', {
  fn: ([s]) => mapCase('upper', s, true),
});

defineBuiltin('strings.reverse', {
  fn: ([s]) => {
    operandOf('strings.reverse', 1, s, 'string');
    // Reverse by code point (rune): surrogate pairs stay intact, while
    // combining marks move with their own code point, as in Go.
    return Array.from(s).reverse().join('');
  },
});
