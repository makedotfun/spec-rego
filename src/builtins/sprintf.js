// L061-sprintf: sprintf: Go's fmt verbs, flags, width and precision over Rego values. Its row is in DESIGN.md
// "Leaves".
//
// OPA's v1/topdown/strings.go (builtinSprintf, isFloatNumber): operand 1 is the format string, operand 2 an array of
// arguments. A number becomes a Go int64 when its text parses as one and has no `.eE` (util.Atoi64), else a float64
// when its text has `.eE` and parses (json.Number.Float64, where a text too big for float64 becomes a string), else
// a *big.Int when its text is a base-10 integer, else its text as a string; a string stays a string; every other
// value is its Rego text (ast.Value.String). The arguments then go to Go's fmt.Sprintf, whose answers this leaf
// reproduces. Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md).

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { isArray, isNumber, isString } from '../core/value.js';
import { goSprintf } from './sprintf/print.js';

const FLOAT_TEXT = /[.eE]/;
const UINT64 = (1n << 64n) - 1n;
const DIGITS = /^[0-9]+$/;
const SIGNED_DIGITS = /^[+-]?[0-9]+$/;

/** util.Atoi64: the number as a signed 64-bit integer, or null when Go's parser refuses it. */
function atoi64(text) {
  let negative = false;
  let body = text;
  if (body[0] === '-' || body[0] === '+') {
    negative = body[0] === '-';
    body = body.slice(1);
  }
  if (body.length === 0 || body.length > 19 || !DIGITS.test(body)) return null;
  let wrapped = 0n;
  for (const digit of body) wrapped = (wrapped * 10n + BigInt(digit)) & UINT64;
  let value = BigInt.asIntN(64, wrapped);
  if (!negative && value < 0n) return null;
  if (negative) {
    value = BigInt.asIntN(64, -value);
    if (value > 0n) return null;
  }
  return value;
}

/** The Go value OPA passes to fmt.Sprintf for one Rego argument. */
function goArg(value) {
  if (isNumber(value)) {
    const text = value.text;
    if (FLOAT_TEXT.test(text)) {
      const parsed = Number(text);
      if (Number.isFinite(parsed)) return { kind: 'float', value: parsed };
      return { kind: 'string', value: text };
    }
    const small = atoi64(text);
    if (small !== null) return { kind: 'int', value: small };
    if (SIGNED_DIGITS.test(text)) return { kind: 'big', value: BigInt(text) };
    return { kind: 'string', value: text };
  }
  if (isString(value)) return { kind: 'string', value };
  return { kind: 'string', value: textOf(value) };
}

function sprintf([format, list]) {
  if (!isString(format)) throw operandTypeError('sprintf', 1, format, 'string');
  if (!isArray(list)) throw operandTypeError('sprintf', 2, list, 'array');
  return goSprintf(format, list.map(goArg));
}

defineBuiltin('sprintf', { fn: sprintf });
