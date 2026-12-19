// L055 w2: concat, split, strings.split_n.
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isSet } from '../core/value.js';
import { operandElementError, operandError, operandOf } from '../core/operands.js';

// Go strings.Split: an empty separator splits after each code point, so
// split("", "") is [] while split("", "x") is [""]; a non-empty separator
// is matched literally, left to right, keeping empty pieces.
function splitParts(text, delimiter) {
  if (delimiter === '') {
    return Array.from(text);
  }
  return text.split(delimiter);
}

// The integer value of a RegoNumber's text, capped far above any part
// count a string can produce, or null when the number is not an integer.
// The text may use a fraction or an exponent (2.0 and 2e1 are integers,
// 2.5 and 25e-1 are not), so the digits are normalised exactly instead
// of going through a double.
function integerCount(text) {
  const match = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/.exec(text);
  const fraction = match[3] ?? '';
  let digits = (match[2] + fraction).replace(/^0+/, '');
  if (digits === '') {
    return 0;
  }
  let exponent = BigInt(match[4] ?? '0') - BigInt(fraction.length);
  if (exponent < 0n) {
    const drop = -exponent;
    const trailing = digits.length - digits.replace(/0+$/, '').length;
    if (BigInt(trailing) < drop) {
      return null;
    }
    digits = digits.slice(0, digits.length - Number(drop));
    exponent = 0n;
  }
  let value = 0;
  for (const digit of digits) {
    value = value * 10 + (digit.charCodeAt(0) - 48);
    if (value > 1000000000000) {
      break;
    }
  }
  if (exponent > 0n) {
    value *= 10 ** Number(exponent > 12n ? 12n : exponent);
  }
  return match[1] === '-' ? -value : value;
}

defineBuiltin('concat', {
  fn: ([delimiter, collection]) => {
    operandOf('concat', 1, delimiter, 'string');
    operandOf('concat', 2, collection, 'array', 'set');
    // A set joins in its sorted (compare) order, an array in its own.
    const items = isSet(collection) ? collection.values() : collection;
    for (const item of items) {
      if (typeof item !== 'string') {
        throw operandElementError('concat', 2, collection, item, 'string');
      }
    }
    return items.join(delimiter);
  },
});

defineBuiltin('split', {
  fn: ([text, delimiter]) => {
    operandOf('split', 1, text, 'string');
    operandOf('split', 2, delimiter, 'string');
    return arrayOf(splitParts(text, delimiter));
  },
});

defineBuiltin('strings.split_n', {
  fn: ([text, delimiter, count]) => {
    operandOf('strings.split_n', 1, text, 'string');
    operandOf('strings.split_n', 2, delimiter, 'string');
    operandOf('strings.split_n', 3, count, 'number');
    const n = integerCount(count.text);
    if (n === null) {
      throw operandError(
        'strings.split_n',
        3,
        'must be integer but got floating-point number',
      );
    }
    // OPA semantics (not Go SplitN): a positive n keeps the first n
    // parts, a negative n keeps the last |n| parts, and 0 keeps none.
    // Keeping more parts than there are keeps them all, and no part
    // holds an unsplit remainder.
    const parts = splitParts(text, delimiter);
    if (n > 0) {
      return arrayOf(parts.slice(0, n));
    }
    if (n < 0) {
      return arrayOf(parts.slice(n));
    }
    return arrayOf([]);
  },
});
