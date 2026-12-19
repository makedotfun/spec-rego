// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match. Its row is in
// DESIGN.md "Leaves".
//
// startswith/endswith answer whether a string begins/ends with the given affix. The any_*_match builtins take
// two collections of strings, each a single string, a set or an array, and answer whether any string of the
// first begins (resp. ends) with any affix of the second. Operand errors are OPA's: `<name>: operand <pos>
// must be string but got <type>`, `<name>: operand <pos> must be one of {string, set, array} but got <type>`
// and, for a non-string element, `must be array of strings but got array containing <type>` (set likewise).

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

function affix(name, [s, part], atStart) {
  operandOf(name, 1, s, 'string');
  operandOf(name, 2, part, 'string');
  return atStart ? s.startsWith(part) : s.endsWith(part);
}

function stringsOf(name, pos, value) {
  operandOf(name, pos, value, 'string', 'set', 'array');
  if (isString(value)) return [value];
  const items = isArray(value) ? value : value.values();
  for (const item of items) {
    if (!isString(item)) throw operandElementError(name, pos, value, item, 'string');
  }
  return items;
}

function anyMatch(name, [strings, affixes], atStart) {
  const texts = stringsOf(name, 1, strings);
  const parts = stringsOf(name, 2, affixes);
  return texts.some((s) => parts.some((p) => (atStart ? s.startsWith(p) : s.endsWith(p))));
}

defineBuiltin('startswith', { fn: (args) => affix('startswith', args, true) });
defineBuiltin('endswith', { fn: (args) => affix('endswith', args, false) });
defineBuiltin('strings.any_prefix_match', {
  fn: (args) => anyMatch('strings.any_prefix_match', args, true),
});
defineBuiltin('strings.any_suffix_match', {
  fn: (args) => anyMatch('strings.any_suffix_match', args, false),
});
