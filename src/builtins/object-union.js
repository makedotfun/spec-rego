// L052-object-union: object.union, object.union_n.
import { defineBuiltin } from '../core/registry.js';
import { operandOf } from '../core/operands.js';
import { isObject, objectOf, EMPTY_OBJECT } from '../core/value.js';

const LEAF = 'L052-object-union';

function union([a, b]) {
  operandOf('object.union', 1, a, 'object');
  operandOf('object.union', 2, b, 'object');
  return objectOf([...a.entries(), ...b.entries()]);
}

function recursiveMerge(a, b) {
  if (!isObject(a) || !isObject(b)) return b;
  const pairs = [...a.entries()];
  for (const [k, v] of b) {
    const existing = a.get(k);
    if (existing !== undefined) {
      pairs.push([k, recursiveMerge(existing, v)]);
    } else {
      pairs.push([k, v]);
    }
  }
  return objectOf(pairs);
}

function unionN([xs]) {
  operandOf('object.union_n', 1, xs, 'array');
  if (xs.length === 0) return EMPTY_OBJECT;
  let res = xs[0];
  operandOf('object.union_n', 1, res, 'object');
  for (let i = 1; i < xs.length; i++) {
    operandOf('object.union_n', 1, xs[i], 'object');
    res = recursiveMerge(res, xs[i]);
  }
  return res;
}

defineBuiltin('object.union', { fn: union });
defineBuiltin('object.union_n', { fn: unionN });
