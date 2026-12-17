// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match. Its row is in DESIGN.md
// "Leaves".
//
// OPA's v1/topdown/strings.go (builtinStartsWith, builtinEndsWith, anyAffixMatch) and v1/topdown/builtins
// (StringSliceOperand); Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md). The
// any_*_match operands are a string or an array or set of strings (the type error names {string, set, array});
// every member of both collections is checked for being a string before any match decides the answer. An empty
// collection on either side matches nothing.

import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isSet, isString } from '../core/value.js';

function stringOperand(name, pos, value) {
  if (!isString(value)) throw operandTypeError(name, pos, value, 'string');
  return value;
}

function startsWith([text, prefix]) {
  return stringOperand('startswith', 1, text).startsWith(stringOperand('startswith', 2, prefix));
}

function endsWith([text, suffix]) {
  return stringOperand('endswith', 1, text).endsWith(stringOperand('endswith', 2, suffix));
}

/** One operand of any_prefix_match / any_suffix_match: strings of the collection all checked in iteration order. */
function affixOperand(name, pos, value) {
  if (isString(value)) return [value];
  if (!isArray(value) && !isSet(value)) throw operandTypeError(name, pos, value, 'string', 'set', 'array');
  const items = [];
  const source = isArray(value) ? value : value.values();
  for (const item of source) {
    if (!isString(item)) throw operandElementError(name, pos, value, item, 'string');
    items.push(item);
  }
  return items;
}

function affixMatcher(name, suffix) {
  const test = suffix ? (whole, part) => whole.endsWith(part) : (whole, part) => whole.startsWith(part);
  return (args) => {
    const searches = affixOperand(name, 1, args[0]);
    const bases = affixOperand(name, 2, args[1]);
    for (const whole of searches) {
      for (const part of bases) if (test(whole, part)) return true;
    }
    return false;
  };
}

defineBuiltin('startswith', { fn: startsWith });
defineBuiltin('endswith', { fn: endsWith });
defineBuiltin('strings.any_prefix_match', { fn: affixMatcher('strings.any_prefix_match', false) });
defineBuiltin('strings.any_suffix_match', { fn: affixMatcher('strings.any_suffix_match', true) });
