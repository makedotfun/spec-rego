// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/strings.go (builtinLower, builtinUpper, builtinReverse, reverseString), copyright
// The OPA Authors, Apache License 2.0 (NOTICE.md). lower and upper map each rune with Go's simple
// case tables (unicode.ToLower, unicode.ToUpper: one rune to one rune, so "ß" stays "ß" and "İ"
// stays "İ"); the tables under case-reverse/ are generated from Go's unicode package. reverse
// reverses the runes.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { LOWER_SEGMENTS } from './case-reverse/lower-table.js';
import { UPPER_SEGMENTS } from './case-reverse/upper-table.js';

function mapCodePoint(cp, segments) {
  let lo = 0;
  let hi = segments.length / 3 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const base = mid * 3;
    if (cp < segments[base]) hi = mid - 1;
    else if (cp > segments[base + 1]) lo = mid + 1;
    else return cp + segments[base + 2];
  }
  return cp;
}

function mapText(name, value, segments) {
  if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
  let out = '';
  for (const ch of value) {
    const cp = ch.codePointAt(0);
    const mapped = mapCodePoint(cp, segments);
    out += mapped === cp ? ch : String.fromCodePoint(mapped);
  }
  return out;
}

defineBuiltin('lower', { fn: ([value]) => mapText('lower', value, LOWER_SEGMENTS) });
defineBuiltin('upper', { fn: ([value]) => mapText('upper', value, UPPER_SEGMENTS) });
defineBuiltin('strings.reverse', {
  fn: ([value]) => {
    if (!isString(value)) throw operandTypeError('strings.reverse', 1, value, 'string');
    return Array.from(value).reverse().join('');
  },
});
