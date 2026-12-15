// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match.
import { defineBuiltin } from '../core/registry.js';
import { RegoSet, typeName } from '../core/value.js';

function needString(name, operand, value) {
  if (typeof value !== 'string') {
    throw new TypeError(name + ': operand ' + operand + ' must be string but got ' + typeName(value));
  }
  return value;
}

function needStringCollection(name, operand, value) {
  let items;
  if (Array.isArray(value)) items = value;
  else if (value instanceof RegoSet) items = [...value];
  else {
    throw new TypeError(name + ': operand ' + operand + ' must be one of {array, set} but got ' + typeName(value));
  }
  for (const item of items) {
    if (typeof item !== 'string') {
      throw new TypeError(name + ': operand ' + operand + ' must be one of {array[string], set[string]} but got ' + typeName(value) + '[' + typeName(item) + ']');
    }
  }
  return items;
}

defineBuiltin('startswith', {
  fn: (s, prefix) => needString('startswith', 1, s).startsWith(needString('startswith', 2, prefix)),
});
defineBuiltin('endswith', {
  fn: (s, suffix) => needString('endswith', 1, s).endsWith(needString('endswith', 2, suffix)),
});
defineBuiltin('strings.any_prefix_match', {
  fn: (a, b) => {
    const xs = needStringCollection('strings.any_prefix_match', 1, a);
    const ys = needStringCollection('strings.any_prefix_match', 2, b);
    return xs.some((x) => ys.some((y) => x.startsWith(y)));
  },
});
defineBuiltin('strings.any_suffix_match', {
  fn: (a, b) => {
    const xs = needStringCollection('strings.any_suffix_match', 1, a);
    const ys = needStringCollection('strings.any_suffix_match', 2, b);
    return xs.some((x) => ys.some((y) => x.endsWith(y)));
  },
});
