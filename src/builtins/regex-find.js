// L074-regex-find: regex.find_n, regex.find_all_string_submatch_n. Their row is in DESIGN.md
// "Leaves".
//
// OPA's v1/topdown/regex.go (builtinRegexFind, builtinRegexFindAllStringSubmatch): the pattern
// and text are operands 1 and 2, the count operand 3 is Go's IntOperand, and Go's
// FindAllString / FindAllStringSubmatch return at most n non-overlapping leftmost-first
// matches (-1 all, 0 none).

import { RegoNumber } from '../core/number.js';
import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isString } from '../core/value.js';
import { compileFor } from './re2.js';
import { groupStrings } from './re2/engine.js';

const MIN_I64 = -(1n << 63n);
const MAX_I64 = (1n << 63n) - 1n;

function intArg(value, name) {
  if (!(value instanceof RegoNumber)) throw operandTypeError(name, 3, value, 'number');
  const text = value.text;
  const negative = text[0] === '-';
  const body = negative ? text.slice(1) : text;
  const m = /^([0-9]+)(?:\.0*)?$/.exec(body);
  if (body.length === 0 || body.length > 19 || m === null) {
    throw operandError(name, 3, 'must be integer number but got floating-point number');
  }
  let v = 0n;
  for (const ch of m[1]) v = v * 10n + BigInt(ch);
  if (negative) v = -v;
  if (v < MIN_I64 || v > MAX_I64) {
    throw operandError(name, 3, 'must be integer number but got floating-point number');
  }
  return v;
}

function findArgs(name, operands) {
  const pattern = operands[0];
  const text = operands[1];
  if (!isString(pattern)) throw operandTypeError(name, 1, pattern, 'string');
  if (!isString(text)) throw operandTypeError(name, 2, text, 'string');
  const n = intArg(operands[2], name);
  const re = compileFor(name, pattern);
  const max = n < 0n ? null : Number(n);
  return { re, text, max };
}

defineBuiltin('regex.find_n', {
  fn: (operands) => {
    const name = 'regex.find_n';
    const { re, text, max } = findArgs(name, operands);
    const matches = re.findAll(text, max);
    return arrayOf(matches.map((m) => text.slice(m.indices[0][0], m.indices[0][1])));
  },
});

defineBuiltin('regex.find_all_string_submatch_n', {
  fn: (operands) => {
    const name = 'regex.find_all_string_submatch_n';
    const { re, text, max } = findArgs(name, operands);
    const matches = re.findAll(text, max);
    return arrayOf(matches.map((m) => arrayOf(groupStrings(text, m))));
  },
});
