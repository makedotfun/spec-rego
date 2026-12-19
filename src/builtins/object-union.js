// L052-object-union: object.union, object.union_n (recursive merge, right wins on conflict;
// two objects under one key merge recursively). Its row is in DESIGN.md "Leaves".
// Iterative worklist so deeply nested objects cannot overflow the stack.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_OBJECT, isArray, isObject, objectOf } from '../core/value.js';

function merge(a, b) {
  // frames: {a,b,entries,keys,i,pendingKey} ; result stack
  const stack = [{ a, b, entries: [], keys: null, i: 0, pending: null }];
  let result = EMPTY_OBJECT;
  while (stack.length) {
    const f = stack[stack.length - 1];
    if (f.keys === null) {
      const seen = new Map();
      for (const [k] of f.a.entries()) seen.set(k, k);
      f.keys = [...f.a.keys(), ...f.b.keys().filter((k) => !f.a.has(k))];
    }
    if (f.pending !== null) { f.entries.push([f.pending, result]); f.pending = null; }
    if (f.i >= f.keys.length) { result = objectOf(f.entries); stack.pop(); continue; }
    const k = f.keys[f.i++];
    const inA = f.a.has(k); const inB = f.b.has(k);
    if (inA && inB && isObject(f.a.get(k)) && isObject(f.b.get(k))) {
      f.pending = k;
      stack.push({ a: f.a.get(k), b: f.b.get(k), entries: [], keys: null, i: 0, pending: null });
    } else {
      f.entries.push([k, inB ? f.b.get(k) : f.a.get(k)]);
    }
  }
  return result;
}
function union([a, b]) {
  operandOf('object.union', 1, a, 'object');
  operandOf('object.union', 2, b, 'object');
  return merge(a, b);
}
function unionN([list]) {
  operandOf('object.union_n', 1, list, 'array');
  let acc = EMPTY_OBJECT;
  for (const item of list) {
    if (!isObject(item)) throw operandElementError('object.union_n', 1, list, item, 'object');
    acc = merge(acc, item);
  }
  return acc;
}
defineBuiltin('object.union', { fn: union });
defineBuiltin('object.union_n', { fn: unionN });
