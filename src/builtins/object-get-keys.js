// L050-object-get-keys: object.get (a key or a path), object.keys. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's object.get (topdown/object.go builtinObjectGet) refuses a non-object first operand, then, when the
// second operand is not an array, looks it up as one key of the object. An array second operand is a path instead:
// each step is the term lookup OPA calls Term.Get — an object's value at the key, an array's element at an integer
// index, or the step itself when a set contains it — and the whole object when the path is empty. A miss at any
// point, including a step into a scalar, gives the third operand, never undefined. object.keys is the set of an
// object's keys, refusing a non-object the same way. A wrong first operand throws through operandOf
// (eval_type_error, `object.get: operand 1 must be object but got <type>`); whether that stops the query or only
// leaves the call undefined is the evaluator's strict-builtin-errors business, never this leaf's.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, setOf } from '../core/value.js';
import { valueStep } from '../eval/eval/lookup.js';

export const LEAF = 'L050-object-get-keys';

function objectGet([object, key, fallback]) {
  const obj = operandOf('object.get', 1, object, 'object');
  if (!isArray(key)) {
    const hit = obj.get(key);
    return hit === undefined ? fallback : hit;
  }
  let curr = obj;
  for (const step of key) {
    curr = valueStep(curr, step);
    if (curr === undefined) return fallback;
  }
  return curr;
}

function objectKeys([object]) {
  return setOf(operandOf('object.keys', 1, object, 'object').keys());
}

/** Registers both builtins with `registry` (anything holding `defineBuiltin`, or that function itself); called with no registry, or with the core registry this module already registered into at load, it is a no-op. */
export function register(registry) {
  const define = typeof registry === 'function' ? registry : registry?.defineBuiltin;
  if (typeof define !== 'function' || define === defineBuiltin) return;
  const receiver = typeof registry === 'function' ? undefined : registry;
  define.call(receiver, 'object.get', { fn: objectGet });
  define.call(receiver, 'object.keys', { fn: objectKeys });
}

defineBuiltin('object.get', { fn: objectGet });
defineBuiltin('object.keys', { fn: objectKeys });
