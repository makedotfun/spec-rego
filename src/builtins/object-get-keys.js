// L050 w2: object.get and object.keys builtins.
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, setOf } from '../core/value.js';
import { operandOf } from '../core/operands.js';

// object.get(object, key, default): a non-array key is looked up in the
// object directly (any value may be a key, scalar or composite). An array
// key is a path: each element steps into the current value, which must be
// an object holding that key or an array indexed by that element as an
// integer. A missing key, an out-of-range or non-integer index, or a step
// into any other type (scalar or set) yields the default instead of an
// error. An empty path returns the object itself.

// The exact integer a RegoNumber's text denotes, or -1 when it is not an
// integer an array could be indexed by (fractional, or so large that no
// array length reaches it). Parsed from the text so values like
// 0.99999999999999999 or 1.0000000000000001, which a double rounds to 1,
// stay fractional, while 1.0 and 1e2 count as the integers they are.
function indexOfNumber(text) {
  const match = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/.exec(text);
  if (match === null) {
    return -1;
  }
  const frac = match[3] ?? '';
  const digits = (match[2] + frac).replace(/^0+/, '');
  if (digits === '') {
    return 0;
  }
  const shift = Number(match[4] ?? '0') - frac.length;
  let whole;
  if (shift >= 0) {
    if (digits.length + shift > 15) {
      return -1;
    }
    whole = digits + '0'.repeat(shift);
  } else {
    const cut = digits.length + shift;
    if (cut <= 0 || /[^0]/.test(digits.slice(cut))) {
      return -1;
    }
    whole = digits.slice(0, cut);
  }
  if (whole.length > 15) {
    return -1;
  }
  return match[1] === '-' ? -Number(whole) : Number(whole);
}

// One path step: [true, value] when the step lands, [false] when it misses.
function step(current, key) {
  if (isObject(current)) {
    return current.has(key) ? [true, current.get(key)] : [false];
  }
  if (isArray(current) && isNumber(key)) {
    const index = indexOfNumber(key.text);
    if (index >= 0 && index < current.length) {
      return [true, current[index]];
    }
  }
  return [false];
}

defineBuiltin('object.get', {
  fn: ([obj, key, fallback]) => {
    operandOf('object.get', 1, obj, 'object');
    if (!isArray(key)) {
      return obj.has(key) ? obj.get(key) : fallback;
    }
    let current = obj;
    for (const part of key) {
      const [found, value] = step(current, part);
      if (!found) {
        return fallback;
      }
      current = value;
    }
    return current;
  },
});

defineBuiltin('object.keys', {
  fn: ([obj]) => {
    operandOf('object.keys', 1, obj, 'object');
    return setOf(obj.keys());
  },
});
