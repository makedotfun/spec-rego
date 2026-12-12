// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse. Its row is in DESIGN.md "Leaves".
//
// OPA's lower/upper are Go's strings.ToLower/ToUpper: each rune maps through unicode.ToLower/ToUpper, one rune
// to one rune, never a multi-rune expansion. JS's whole-string toLowerCase/toUpperCase do expand (U+0130 lower is
// "i\u0307", "ß" upper is "SS"), so map one code point at a time: take JS's single-character map only when it is
// exactly one code point, else keep the code point. A sweep of all 1,112,064 code points against OPA v1.23.0
// found the only code points where that rule still differs from Go, fixed explicitly below: U+0130 lower is "i",
// and 27 Greek ypogegrammeni letters upper to their capitals (U+1F80-U+1F87, U+1F90-U+1F97, U+1FA0-U+1FA7 map
// +8; U+1FB3, U+1FC3, U+1FF3 map +9). strings.reverse reverses by rune (code point), not by grapheme: the
// combining marks of "2\uFE0F\u20E3" and the two regional indicators of a flag swap places.
//
// A non-string operand is an eval_type_error in OPA's words (operands.js): lower/upper name themselves, and
// strings.reverse reports as "reverse", as the design's examples pin down.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

/** Go's lower map where it differs from JS's single-character map: U+0130 İ -> i. */
const LOWER_FIX = new Map([[0x130, 0x69]]);

/** Go's upper map where it differs from JS's single-character map: Greek letters with ypogegrammeni. */
const UPPER_FIX = new Map([
  [0x1f80, 0x1f88],
  [0x1f81, 0x1f89],
  [0x1f82, 0x1f8a],
  [0x1f83, 0x1f8b],
  [0x1f84, 0x1f8c],
  [0x1f85, 0x1f8d],
  [0x1f86, 0x1f8e],
  [0x1f87, 0x1f8f],
  [0x1f90, 0x1f98],
  [0x1f91, 0x1f99],
  [0x1f92, 0x1f9a],
  [0x1f93, 0x1f9b],
  [0x1f94, 0x1f9c],
  [0x1f95, 0x1f9d],
  [0x1f96, 0x1f9e],
  [0x1f97, 0x1f9f],
  [0x1fa0, 0x1fa8],
  [0x1fa1, 0x1fa9],
  [0x1fa2, 0x1faa],
  [0x1fa3, 0x1fab],
  [0x1fa4, 0x1fac],
  [0x1fa5, 0x1fad],
  [0x1fa6, 0x1fae],
  [0x1fa7, 0x1faf],
  [0x1fb3, 0x1fbc],
  [0x1fc3, 0x1fcc],
  [0x1ff3, 0x1ffc],
]);

/** Go's per-rune case map of the one code point `cp`: the fix table first, else JS's map when it stays one code point. */
function mapOne(cp, upper) {
  const fix = upper ? UPPER_FIX.get(cp) : LOWER_FIX.get(cp);
  if (fix !== undefined) return fix;
  const mapped = upper ? String.fromCodePoint(cp).toUpperCase() : String.fromCodePoint(cp).toLowerCase();
  const points = [...mapped];
  return points.length === 1 ? points[0].codePointAt(0) : cp;
}

/** Go's strings.ToLower/ToUpper of `text`, rune by rune. */
function mapCase(text, upper) {
  let out = '';
  for (const ch of text) out += String.fromCodePoint(mapOne(ch.codePointAt(0), upper));
  return out;
}

function lowerFn(args) {
  return mapCase(operandOf('lower', 1, args[0], 'string'), false);
}

function upperFn(args) {
  return mapCase(operandOf('upper', 1, args[0], 'string'), true);
}

function reverseFn(args) {
  return [...operandOf('reverse', 1, args[0], 'string')].reverse().join('');
}

defineBuiltin('lower', { fn: lowerFn });
defineBuiltin('upper', { fn: upperFn });
defineBuiltin('strings.reverse', { fn: reverseFn });
