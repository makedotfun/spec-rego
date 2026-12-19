// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match. Its row is in
// DESIGN.md "Leaves".
//
// startswith(s, prefix) and endswith(s, suffix) are Go's strings.HasPrefix and strings.HasSuffix: both
// operands must be strings, and the empty affix matches every string, the empty one included.
// strings.any_prefix_match(strings, prefixes) and strings.any_suffix_match(strings, suffixes) take, for each
// operand, a string or an array or set of strings, and answer whether any of the strings has any of the
// affixes; an empty collection on either side matches nothing, and an empty affix matches any string there
// is. Both operands are checked whole before any matching, as OPA's builtin does: a non-string element is
// eval_type_error (`strings.any_prefix_match: operand 2 must be array of strings but got array containing
// number`) even when an earlier element already matches, and an operand of another type names the three types
// in OPA's order (`one of {string, set, array}`). Strict mode raises these errors, non-strict mode leaves the
// call undefined (DESIGN.md "Builtin errors").

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

function affix(name, test) {
  return ([s, part]) => {
    operandOf(name, 1, s, 'string');
    operandOf(name, 2, part, 'string');
    return test(s, part);
  };
}

// One any_*_match operand as an array of strings: a lone string, or every element of an array or a set.
function stringsOf(name, pos, value) {
  if (isString(value)) return [value];
  operandOf(name, pos, value, 'string', 'set', 'array');
  const strings = [];
  for (const element of isArray(value) ? value : value.values()) {
    if (!isString(element)) throw operandElementError(name, pos, value, element, 'string');
    strings.push(element);
  }
  return strings;
}

function anyMatch(name, test) {
  return ([strings, parts]) => {
    const candidates = stringsOf(name, 1, strings);
    const affixes = stringsOf(name, 2, parts);
    return candidates.some((s) => affixes.some((part) => test(s, part)));
  };
}

defineBuiltin('startswith', { fn: affix('startswith', (s, prefix) => s.startsWith(prefix)) });
defineBuiltin('endswith', { fn: affix('endswith', (s, suffix) => s.endsWith(suffix)) });
defineBuiltin('strings.any_prefix_match', {
  fn: anyMatch('strings.any_prefix_match', (s, prefix) => s.startsWith(prefix)),
});
defineBuiltin('strings.any_suffix_match', {
  fn: anyMatch('strings.any_suffix_match', (s, suffix) => s.endsWith(suffix)),
});
