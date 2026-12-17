// L067-json-unmarshal: json.unmarshal, json.is_valid, Go's messages for a bad text. Its row is
// in DESIGN.md "Leaves".
//
// OPA's v1/topdown/encoding.go (builtinJSONUnmarshal, builtinJSONIsValid), util.UnmarshalJSON
// (v1/util/json.go: Decoder with UseNumber, Decode then one Token check) and
// ast.InterfaceToValue (v1/ast/term.go), copyright The OPA Authors, Apache License 2.0
// (NOTICE.md). json.is_valid answers Go json.Valid's syntax test over the whole text, and false
// for any non-string operand. json.unmarshal reads one JSON value, lets a trailing null token
// pass (OPA's check sees no token there), rejects any other trailing token, then converts the
// value, checking every exponent form with NumberChecked.

import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isString, objectOf } from '../core/value.js';
import { numberCheckError } from './json-unmarshal/number-check.js';
import { JsonParser, NumText } from './json-unmarshal/parse.js';
import { JsonSyntaxError } from './json-unmarshal/text.js';

function convert(value) {
  if (value instanceof NumText) {
    const error = numberCheckError(value.text);
    if (error !== null) throw new JsonSyntaxError(error);
    return num(value.text);
  }
  if (Array.isArray(value)) return arrayOf(value.map(convert));
  if (value instanceof Map) return objectOf([...value].map(([key, item]) => [key, convert(item)]));
  return value;
}

// unmarshal(name, text): the value of the JSON `text`; throws the eval_builtin_error of the builtin `name`.
export function unmarshal(name, text) {
  try {
    const parser = new JsonParser(text);
    const raw = parser.parseTop();
    parser.checkTrailing();
    return convert(raw);
  } catch (err) {
    if (err instanceof JsonSyntaxError) throw builtinError(name, err.message);
    throw err;
  }
}

defineBuiltin('json.unmarshal', {
  fn: ([value]) => {
    if (!isString(value)) throw operandTypeError('json.unmarshal', 1, value, 'string');
    return unmarshal('json.unmarshal', value);
  },
});

defineBuiltin('json.is_valid', {
  fn: ([value]) => {
    if (!isString(value)) return false;
    try {
      const parser = new JsonParser(value);
      parser.parseTop();
      return parser.onlySpaceLeft();
    } catch (err) {
      if (err instanceof JsonSyntaxError) return false;
      throw err;
    }
  },
});
