// L050-object-get-keys: object.get (a key or a path), object.keys. Its row is in DESIGN.md "Leaves".
//
// object.get(object, key, default) is OPA's builtinObjectGet. A non-array key is looked up in the object by
// value (any value may be a key, and 1, 1.0 and 1e0 are the one key), and the default stands when it is absent.
// An array key is a path, walked step by step: an object step looks the step up by value, an array step takes
// the step as an index only as ast.Number.Int reads one (util.Atoi64: digits with an optional sign, nothing
// but zeros after a decimal point, at most 19 characters after the sign) and in range, so 1.0 and -0 are
// indices and 1e0, 1.5, -1, a string and a huge integer are not, and any other value met on the way (a set, a
// string, a scalar) ends the walk. Every failure of the
// walk answers the default, never an error; the empty path answers the object itself. So an array key itself
// is read by wrapping it in a path of one step. The first operand must be an object, though: anything else
// is eval_type_error, which strict mode raises and non-strict mode leaves undefined (DESIGN.md "Builtin
// errors"). object.keys(object) is the set of the object's keys, of whatever type, the empty set for {}.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, setOf } from '../core/value.js';

function get([object, key, fallback]) {
  operandOf('object.get', 1, object, 'object');
  if (!isArray(key)) return object.has(key) ? object.get(key) : fallback;
  let current = object;
  for (const step of key) {
    if (isObject(current)) {
      if (!current.has(step)) return fallback;
      current = current.get(step);
    } else if (isArray(current) && isNumber(step)) {
      const spelled = /^(-?[0-9]+)(?:\.0+)?$/.exec(step.text);
      if (spelled === null || step.text.replace('-', '').length > 19) return fallback;
      const index = BigInt(spelled[1]);
      if (index < 0n || index >= BigInt(current.length)) return fallback;
      current = current[Number(index)];
    } else {
      return fallback;
    }
  }
  return current;
}

function keys([object]) {
  operandOf('object.keys', 1, object, 'object');
  return setOf(object.keys());
}

defineBuiltin('object.get', { fn: get });
defineBuiltin('object.keys', { fn: keys });
