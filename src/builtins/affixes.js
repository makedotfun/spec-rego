// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match.
// Matches OPA v1.23.0 (v1/topdown/strings.go: builtinStartsWith, builtinEndsWith, anyAffixMatch).

import { operandElementError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isSet, isString } from '../core/value.js';

function stringListOperand(name, pos, value) {
  if (isString(value)) return [value];
  let items;
  if (isArray(value)) items = value;
  else if (isSet(value)) items = value.values();
  else throw operandTypeError(name, pos, value, 'string', 'set', 'array');

  const out = [];
  for (const item of items) {
    if (!isString(item)) throw operandElementError(name, pos, value, item, 'string');
    out.push(item);
  }
  return out;
}

function builtinStartsWith([s, prefix]) {
  const text = operandOf('startswith', 1, s, 'string');
  const pref = operandOf('startswith', 2, prefix, 'string');
  return text.startsWith(pref);
}

function builtinEndsWith([s, suffix]) {
  const text = operandOf('endswith', 1, s, 'string');
  const suff = operandOf('endswith', 2, suffix, 'string');
  return text.endsWith(suff);
}

function anyAffixMatch(name, [search, base], isSuffix) {
  const needles = stringListOperand(name, 1, search);
  const bases = stringListOperand(name, 2, base);
  for (const text of needles) {
    for (const affix of bases) {
      if (isSuffix ? text.endsWith(affix) : text.startsWith(affix)) return true;
    }
  }
  return false;
}

defineBuiltin('startswith', { fn: builtinStartsWith });
defineBuiltin('endswith', { fn: builtinEndsWith });
defineBuiltin('strings.any_prefix_match', { fn: (args) => anyAffixMatch('strings.any_prefix_match', args, false) });
defineBuiltin('strings.any_suffix_match', { fn: (args) => anyAffixMatch('strings.any_suffix_match', args, true) });
