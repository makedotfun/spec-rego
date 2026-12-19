// L060-replace-substring: replace, strings.replace_n and substring
// (OPA v1.23.0).
//
// replace is Go's strings.ReplaceAll: non-overlapping matches, left to
// right, and an empty search string matches before every code point and at
// the end. strings.replace_n is Go's strings.NewReplacer fed the pattern
// object's pairs in key order: at each position the first pattern in that
// order that matches wins (not the longest), replaced text is never
// re-scanned, and an empty pattern inserts at every code point boundary
// while a non-empty pattern matching at the same position still applies.
// substring counts code points (Go runes), not UTF-16 units or bytes.

import { defineBuiltin } from '../core/registry.js';
import { builtinError, operandError, operandOf } from '../core/operands.js';

function stringOperand(name, pos, value) {
  operandOf(name, pos, value, 'string');
  return value;
}

// Go's IntOperand: the number's text must be a plain integer within int64
// range (strconv.ParseInt). A fractional value fails, and so do spellings
// of an integer value that are not plain integer text (2.0, 2e1) and plain
// integers past int64; OPA reports all of them the same way. Returns the
// value as a bigint so no precision is lost before clamping.
function intOperand(name, pos, value) {
  operandOf(name, pos, value, 'number');
  const text = value.text;
  const parsed = /^-?(?:0|[1-9][0-9]*)$/.test(text) ? BigInt(text) : null;
  if (parsed === null || parsed < -9223372036854775808n || parsed > 9223372036854775807n) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return parsed;
}

// ReplaceAll for one pattern. An empty search string inserts the
// replacement at every code point boundary, both ends included, so
// replace("", "", "-") is "-" and replace("abc", "", "-") is "-a-b-c-".
function replaceAll(text, search, replacement) {
  if (search === '') {
    if (text === '') {
      return replacement;
    }
    return replacement + Array.from(text).join(replacement) + replacement;
  }
  return text.split(search).join(replacement);
}

// The pattern pairs of strings.replace_n, validated in the object's entry
// order (compare() order of keys). A non-string key or value is OPA's own
// operand error, in its words. For string keys the entry order is Go's
// string order, which is the order OPA hands the pairs to NewReplacer, so
// the pairs come out already in the order they must be tried.
function patternPairs(patterns) {
  const pairs = [];
  for (const [key, value] of patterns.entries()) {
    if (typeof key !== 'string') {
      throw operandError('strings.replace_n', 1, 'non-string key found in pattern object');
    }
    if (typeof value !== 'string') {
      throw operandError('strings.replace_n', 1, 'non-string value found in pattern object');
    }
    pairs.push([key, value]);
  }
  return pairs;
}

// NewReplacer over `pairs` (already in try order) applied to `text` in one
// left-to-right pass. Non-empty patterns are bucketed by their first UTF-16
// unit, keeping try order inside a bucket; at each position the first
// bucket pattern the text starts with wins and is consumed whole, otherwise
// one code point is copied. The empty pattern, if present, inserts before
// whatever happens at each boundary and once more at the end.
function replaceMany(pairs, text) {
  let emptyReplacement = null;
  const buckets = new Map();
  for (const [search, replacement] of pairs) {
    if (search === '') {
      emptyReplacement = replacement;
    } else {
      const bucket = buckets.get(search[0]);
      if (bucket === undefined) {
        buckets.set(search[0], [[search, replacement]]);
      } else {
        bucket.push([search, replacement]);
      }
    }
  }
  const out = [];
  let at = 0;
  while (at < text.length) {
    if (emptyReplacement !== null) {
      out.push(emptyReplacement);
    }
    const bucket = buckets.get(text[at]);
    let matched = null;
    if (bucket !== undefined) {
      for (const pair of bucket) {
        if (text.startsWith(pair[0], at)) {
          matched = pair;
          break;
        }
      }
    }
    if (matched !== null) {
      out.push(matched[1]);
      at += matched[0].length;
    } else {
      const width = text.codePointAt(at) > 0xffff ? 2 : 1;
      out.push(text.slice(at, at + width));
      at += width;
    }
  }
  if (emptyReplacement !== null) {
    out.push(emptyReplacement);
  }
  return out.join('');
}

defineBuiltin('replace', {
  fn: ([text, search, replacement]) => {
    stringOperand('replace', 1, text);
    stringOperand('replace', 2, search);
    stringOperand('replace', 3, replacement);
    return replaceAll(text, search, replacement);
  },
});

defineBuiltin('strings.replace_n', {
  fn: ([patterns, text]) => {
    operandOf('strings.replace_n', 1, patterns, 'object');
    stringOperand('strings.replace_n', 2, text);
    return replaceMany(patternPairs(patterns), text);
  },
});

defineBuiltin('substring', {
  fn: ([text, start, length]) => {
    stringOperand('substring', 1, text);
    const offset = intOperand('substring', 2, start);
    const count = intOperand('substring', 3, length);
    if (offset < 0n) {
      throw builtinError('substring', 'negative offset');
    }
    const runes = Array.from(text);
    if (offset >= BigInt(runes.length)) {
      return '';
    }
    const from = Number(offset);
    // A negative length takes the remainder; a length past the end is
    // clamped to the end. Both are OPA's rules, for any negative length.
    if (count < 0n) {
      return runes.slice(from).join('');
    }
    const wanted = count > BigInt(runes.length) ? runes.length : Number(count);
    return runes.slice(from, from + wanted).join('');
  },
});
