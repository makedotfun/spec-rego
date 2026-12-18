// L052. Keep just the final run of object values at each key. A scalar,
// array or set discards the earlier subtree, even if an object follows.
import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_OBJECT, equal, isObject, keyOf, objectOf } from '../core/value.js';

function merge(objects, keepFirstKey) {
  const fields = new Map();
  for (const object of objects) {
    for (const [key, value] of object) {
      const id = keyOf(key);
      const field = fields.get(id);
      // Equal numeric keys can have different spellings. Binary union
      // retains the left key, while union_n retains the rightmost one.
      const spelling = keepFirstKey && field ? field.key : key;
      if (field && isObject(field.value) && isObject(value)) {
        field.key = spelling;
        field.layers ??= [field.value];
        field.layers.push(value);
      } else {
        fields.set(id, { key: spelling, value });
      }
    }
  }
  // Rebuild only the branches where multiple objects survived.
  return objectOf(Array.from(fields.values(), ({ key, value, layers }) =>
    [key, layers ? merge(layers, keepFirstKey) : value]));
}

function union([left, right], { name }) {
  operandOf(name, 1, left, 'object');
  operandOf(name, 2, right, 'object');
  if (!left.size) return right;
  if (!right.size || equal(left, right)) return left;
  return merge([left, right], true);
}

function unionMany([objects], { name }) {
  operandOf(name, 1, objects, 'array');
  for (const item of objects) {
    if (!isObject(item)) throw operandElementError(name, 1, objects, item, 'object');
  }
  if (objects.length < 2) return objects[0] ?? EMPTY_OBJECT;
  return merge(objects, false);
}

defineBuiltin('object.union', { fn: union });
defineBuiltin('object.union_n', { fn: unionMany });
