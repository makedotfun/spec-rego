// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match. Its row is in
// DESIGN.md "Leaves".
//
// OPA's startswith and endswith are Go's strings.HasPrefix and strings.HasSuffix: a plain byte-prefix /
// byte-suffix test, so the empty prefix or suffix matches every string, the empty string included, and no
// normalisation or case folding happens. The any_*_match pair generalise them: each operand is a string, an
// array of strings or a set of strings (a lone string counts as a one-element collection), and the result is
// true when some string of the first operand has some prefix (or suffix) of the second. An empty collection
// on either side matches nothing, but an empty prefix or suffix inside the second matches any string of the
// first, the empty string included.
//
// Both operands are validated whole before any matching: a non-string element anywhere, even after a pair
// that would already match, is the operand type error (`strings.any_prefix_match: operand 2 must be array of
// strings but got array containing number`), and an operand that is none of string, set or array is
// `operand 1 must be one of {string, set, array} but got number`. Whether an error stops the query or only
// leaves the call undefined is the evaluator's business.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isSet, isString } from '../core/value.js';

/** The strings of an any_*_match operand: a lone string as one, an array's or set's elements checked whole. */
function stringsOf(name, pos, value) {
  operandOf(name, pos, value, 'string', 'set', 'array');
  if (isString(value)) return [value];
  const items = isSet(value) ? value.values() : value;
  for (const item of items) {
    if (!isString(item)) throw operandElementError(name, pos, value, item, 'string');
  }
  return items;
}

/** strings.any_prefix_match (`suffix` false) or strings.any_suffix_match (`suffix` true). */
function anyMatch(name, suffix, [a, b]) {
  const strings = stringsOf(name, 1, a);
  const affixes = stringsOf(name, 2, b);
  return strings.some((s) => affixes.some((affix) => (suffix ? s.endsWith(affix) : s.startsWith(affix))));
}

defineBuiltin('startswith', {
  fn: ([a, b]) => operandOf('startswith', 1, a, 'string').startsWith(operandOf('startswith', 2, b, 'string')),
});
defineBuiltin('endswith', {
  fn: ([a, b]) => operandOf('endswith', 1, a, 'string').endsWith(operandOf('endswith', 2, b, 'string')),
});
defineBuiltin('strings.any_prefix_match', { fn: (args) => anyMatch('strings.any_prefix_match', false, args) });
defineBuiltin('strings.any_suffix_match', { fn: (args) => anyMatch('strings.any_suffix_match', true, args) });
