// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match.
import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandElementError } from '../core/operands.js';
import { RegoSet } from '../core/value.js';

function stringsOf(name, pos, v) {
  operandOf(name, pos, v, 'string', 'set', 'array');
  if (typeof v === 'string') return [v];
  const items = v instanceof RegoSet ? v.values() : v;
  for (const el of items) {
    if (typeof el !== 'string') throw operandElementError(name, pos, v, el, 'string');
  }
  return items;
}

function anyMatch(name, a, b, test) {
  const strs = stringsOf(name, 1, a);
  const affixes = stringsOf(name, 2, b);
  return strs.some((s) => affixes.some((p) => test(s, p)));
}

defineBuiltin('startswith', {
  fn: ([s, p]) => {
    operandOf('startswith', 1, s, 'string');
    operandOf('startswith', 2, p, 'string');
    return s.startsWith(p);
  },
});
defineBuiltin('endswith', {
  fn: ([s, p]) => {
    operandOf('endswith', 1, s, 'string');
    operandOf('endswith', 2, p, 'string');
    return s.endsWith(p);
  },
});
defineBuiltin('strings.any_prefix_match', {
  fn: ([a, b]) => anyMatch('strings.any_prefix_match', a, b, (s, p) => s.startsWith(p)),
});
defineBuiltin('strings.any_suffix_match', {
  fn: ([a, b]) => anyMatch('strings.any_suffix_match', a, b, (s, p) => s.endsWith(p)),
});
