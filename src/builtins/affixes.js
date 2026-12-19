// L056 w2: startswith, endswith, strings.any_prefix_match,
// strings.any_suffix_match.
import { defineBuiltin } from '../core/registry.js';
import { isArray } from '../core/value.js';
import { operandElementError, operandOf } from '../core/operands.js';

// OPA declares both operands of the any_*_match builtins as
// any<string, set[string], array[string]>: a bare string behaves as a
// one-element collection. The result is true when any search string
// begins (or ends) with any base string, so an empty search or base
// collection is false, while an empty base string matches every
// search string. Every element is type-checked before matching, so a
// non-string element is an error even if another pair would match.
function stringList(name, position, value) {
  operandOf(name, position, value, 'array', 'set', 'string');
  if (typeof value === 'string') {
    return [value];
  }
  const elements = isArray(value) ? value : [...value.values()];
  for (let index = 0; index < elements.length; index += 1) {
    if (typeof elements[index] !== 'string') {
      throw operandElementError(name, position, value, elements[index], 'string');
    }
  }
  return elements;
}

function anyMatch(name, search, base, prefix) {
  const searches = stringList(name, 1, search);
  const bases = stringList(name, 2, base);
  return searches.some((text) =>
    bases.some((affix) => (prefix ? text.startsWith(affix) : text.endsWith(affix))),
  );
}

defineBuiltin('startswith', {
  fn: ([text, search]) => {
    operandOf('startswith', 1, text, 'string');
    operandOf('startswith', 2, search, 'string');
    return text.startsWith(search);
  },
});

defineBuiltin('endswith', {
  fn: ([text, search]) => {
    operandOf('endswith', 1, text, 'string');
    operandOf('endswith', 2, search, 'string');
    return text.endsWith(search);
  },
});

defineBuiltin('strings.any_prefix_match', {
  fn: ([search, base]) =>
    anyMatch('strings.any_prefix_match', search, base, true),
});

defineBuiltin('strings.any_suffix_match', {
  fn: ([search, base]) =>
    anyMatch('strings.any_suffix_match', search, base, false),
});
