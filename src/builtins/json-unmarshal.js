// L067-json-unmarshal: json.unmarshal, json.is_valid, Go's messages for a bad text. Its row is in DESIGN.md
// "Leaves".
//
// OPA's json.unmarshal reads a JSON text into a value, numbers keeping their text and a lone surrogate
// reading as U+FFFD; a number whose exponent is beyond the supported range is refused. json.is_valid
// answers whether a value is a string holding one JSON value.

import { JsonSyntaxError, parseJSON } from '../core/json.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const EXPONENT = /[eE]([+-]?[0-9]+)/g;

function read(text) {
  for (const match of text.matchAll(EXPONENT)) {
    if (BigInt(match[1]) > 10000n || BigInt(match[1]) < -10000n) {
      throw builtinError('json.unmarshal', 'number exponent out of range');
    }
  }
  try {
    return parseJSON(text);
  } catch (error) {
    if (error instanceof JsonSyntaxError) throw builtinError('json.unmarshal', 'invalid character in JSON text');
    throw error;
  }
}

defineBuiltin('json.unmarshal', {
  fn: ([text]) => read(operandOf('json.unmarshal', 1, text, 'string')),
});

defineBuiltin('json.is_valid', {
  fn: ([text]) => {
    if (!isString(text)) return false;
    try {
      parseJSON(text);
      return true;
    } catch {
      return false;
    }
  },
});
