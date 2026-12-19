// L059 w2: contains, indexof, indexof_n, strings.count.
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';

function stringPair(name, haystack, needle) {
  operandOf(name, 1, haystack, 'string');
  operandOf(name, 2, needle, 'string');
}

// Code points in text before the UTF-16 offset `end`.
function codePointsBefore(text, end) {
  return Array.from(text.slice(0, end)).length;
}

// UTF-16 length of the code point starting at `at` (1 at the end).
function codePointLength(text, at) {
  return at < text.length && text.codePointAt(at) > 0xffff ? 2 : 1;
}

defineBuiltin('contains', {
  fn: ([haystack, needle]) => {
    stringPair('contains', haystack, needle);
    return haystack.includes(needle);
  },
});

defineBuiltin('indexof', {
  fn: ([haystack, needle]) => {
    stringPair('indexof', haystack, needle);
    const at = haystack.indexOf(needle);
    // Indices count code points, not UTF-16 units or bytes; an empty
    // needle is found at 0, even in an empty haystack.
    return num(at < 0 ? -1 : codePointsBefore(haystack, at));
  },
});

defineBuiltin('indexof_n', {
  fn: ([haystack, needle]) => {
    stringPair('indexof_n', haystack, needle);
    // Every index at which the needle occurs, overlapping occurrences
    // included: the search resumes one code point past each match
    // start, so indexof_n("aaa", "aa") is [0, 1]. An empty needle
    // occurs at every code point boundary, 0 through the length.
    const indices = [];
    let from = 0;
    let fromCodePoints = 0;
    while (from <= haystack.length) {
      const at = haystack.indexOf(needle, from);
      if (at < 0) {
        break;
      }
      const atCodePoints = fromCodePoints + codePointsBefore(haystack.slice(from), at - from);
      indices.push(num(atCodePoints));
      from = at + codePointLength(haystack, at);
      fromCodePoints = atCodePoints + 1;
    }
    return arrayOf(indices);
  },
});

defineBuiltin('strings.count', {
  fn: ([haystack, needle]) => {
    stringPair('strings.count', haystack, needle);
    // Go strings.Count: non-overlapping instances, and an empty
    // substring counts one more than the number of code points.
    if (needle === '') {
      return num(Array.from(haystack).length + 1);
    }
    let count = 0;
    let from = 0;
    for (;;) {
      const at = haystack.indexOf(needle, from);
      if (at < 0) {
        return num(count);
      }
      count += 1;
      from = at + needle.length;
    }
  },
});
