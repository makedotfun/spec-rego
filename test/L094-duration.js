// L094-duration: time.parse_duration_ns. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const valueOf = (expr) => {
  const out = rego({ query: `x := ${expr}` });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (input, expected) => assert.equal(valueOf(`time.parse_duration_ns(${JSON.stringify(input)})`), expected, input);
const fails = (input, message) => {
  assert.throws(
    () => rego({ query: `x := time.parse_duration_ns(${JSON.stringify(input)})`, strict: true }),
    (err) => {
      assert.equal(err.code, 'eval_builtin_error', input);
      assert.equal(err.message, `time.parse_duration_ns: ${message}`, input);
      return true;
    },
  );
};

test('standard Go units', () => {
  is('300ms', '300000000');
  is('1h30m', '5400000000000');
  is('1.5h', '5400000000000');
  is('.5s', '500000000');
  is('1.s', '1000000000');
  is('200us', '200000');
  is('200µs', '200000');
  is('200μs', '200000');
  is('0', '0');
  is('-0', '0');
  is('+0', '0');
});

test('extended units d, w, y', () => {
  is('1d', '86400000000000');
  is('1.5d', '129600000000000');
  is('0.5w', '302400000000000');
  is('1y', '31536000000000000');
  is('1d2h', '93600000000000');
  is('2w3d', '1468800000000000');
  is('-1d2h', '-93600000000000');
  is('1d200µs', '86400000200000');
  is('0.1d', '8640000000000');
});

test('int64 bounds', () => {
  is('9223372036854775807ns', '9223372036854775807');
  is('-9223372036854775808ns', '-9223372036854775808');
  fails('9223372036854775808ns', 'time: invalid duration "9223372036854775808ns"');
  fails('99999999999d', 'time: invalid duration "99999999999d"');
});

test('errors keep Go and OPA wording', () => {
  fails('', 'time: invalid duration ""');
  fails('1', 'time: missing unit in duration "1"');
  fails('badinput', 'time: invalid duration "badinput"');
  fails('1x', 'time: unknown unit "x" in duration "1x"');
  fails('1d2x', 'time: unknown unit "x" in duration "1d2x"');
  fails('1.5.2d', 'time: invalid duration "1.5.2d"');
  fails('.d', 'time: invalid duration ".d"');
  fails('1d2min', 'time: invalid duration "1d2min"');
  fails('xyz.y', 'time: invalid duration "xyz.y"');
});

test('undefined without strict builtin errors', () => {
  assert.equal(valueOf('time.parse_duration_ns("1")'), undefined);
});
