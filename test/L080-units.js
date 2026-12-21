// L080-units: units.parse and units.parse_bytes against OPA v1.23.0. The expectations are OPA's own answers, and the
// error messages are OPA's letter for letter (strict mode: the builtin error carries the helper's own `<name>: `
// prefix a second time). A number's text is what a case compares: units.parse's fraction is ten decimal places.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const moduleOf = (expr) => [`package test\np := ${expr}\n`];
const text = (expr, strict = false) => rego({ modules: moduleOf(expr), query: 'data.test.p', strict });
const value = (expr, strict = false) => JSON.parse(text(expr, strict))[0]?.expressions[0].value;
const raw = (expr) => /"value":(.*)\}\]\}\]$/.exec(text(expr))[1];
const error = (expr, strict = true) => {
  try {
    text(expr, strict);
  } catch (e) {
    return { code: e.code, message: e.message };
  }
  return null;
};

test('units.parse: SI and binary units, the exact text of the amount', () => {
  assert.equal(value('units.parse("1Ki")'), 1024);
  assert.equal(value('units.parse("100k")'), 100000);
  assert.equal(value('units.parse("2.5e3K")'), 2500000);
  assert.equal(value('units.parse("10e")'), 10000000000000000000);
  assert.match(text('units.parse("100m")'), /0\.1000000000/);
  assert.match(text('units.parse("1.1Ki")'), /1126\.4000000000/);
  assert.match(text('units.parse("-1e-15")'), /-0\.0000000000/);
  assert.match(text('units.parse("0.00000000005")'), /0\.0000000001/);
  assert.match(text('units.parse("2.5e-10")'), /0\.0000000003/);
  assert.match(text('units.parse("1.2")'), /1\.2000000000/);
  assert.equal(value('units.parse("100m") * 1000'), 100);
  assert.equal(value('units.parse("-3.5E2m")'), -0.35);
});

test('units.parse_bytes: decimal and binary bytes, truncated towards zero', () => {
  assert.equal(value('units.parse_bytes("1.1KB")'), 1100);
  assert.equal(value('units.parse_bytes("1.1KiB")'), 1126);
  assert.equal(value('units.parse_bytes(".5KB")'), 500);
  assert.equal(value('units.parse_bytes("300GiB")'), 322122547200);
  assert.equal(value('units.parse_bytes("128Gi")'), 137438953472);
  assert.equal(value('units.parse_bytes("-2.5")'), -2);
  assert.equal(value('units.parse_bytes("2.5")'), 2);
  assert.equal(raw('units.parse_bytes("9007199254740993")'), '9007199254740993');
  assert.match(text('units.parse_bytes("10EiB")'), /11529215046068469760/);
  assert.match(text('units.parse_bytes("10KB")'), /\b10000\b/);
});

test('both refuse what OPA refuses, with OPA\'s eval_builtin_error messages', () => {
  const cases = [
    ['units.parse("")', 'units.parse: units.parse: no amount provided'],
    ['units.parse("G")', 'units.parse: units.parse: no amount provided'],
    ['units.parse("100 k")', 'units.parse: units.parse: spaces not allowed in resource strings'],
    ['units.parse("1KB")', 'units.parse: units.parse: unit Kb not recognized'],
    ['units.parse("0.0.0")', 'units.parse: units.parse: could not parse amount to a number'],
    ['units.parse("1e999999")', 'units.parse: units.parse: exponent too large'],
    ['units.parse("1e30103")', 'units.parse: units.parse: exponent too large'],
    ['units.parse("1.2.3")', 'units.parse: units.parse: could not parse amount to a number'],
    ['units.parse_bytes("")', 'units.parse_bytes: units.parse_bytes: no byte amount provided'],
    ['units.parse_bytes("100 kb")', 'units.parse_bytes: units.parse_bytes: spaces not allowed in resource strings'],
    ['units.parse_bytes("1xb")', 'units.parse_bytes: units.parse_bytes: byte unit xb not recognized'],
    ['units.parse_bytes(".5.2")', 'units.parse_bytes: units.parse_bytes: could not parse byte amount to a number'],
    ['units.parse_bytes("1e999999")', 'units.parse_bytes: units.parse_bytes: exponent too large'],
    ['units.parse_bytes("10e10000000EiB")', 'units.parse_bytes: units.parse_bytes: exponent too large'],
  ];
  for (const [expr, message] of cases) {
    assert.deepEqual(error(expr), { code: 'eval_builtin_error', message }, expr);
    assert.equal(text(expr), '[]', expr);
  }
});

test('a number big.Float rounds at 64 bits, not 53', () => {
  assert.match(text('units.parse_bytes("1e30102")'), /^\[.*99999999999999999997767708883602579716882589613298666/);
  assert.match(text('units.parse_bytes("1e30000")'), /10000000000000000000302237264899507087054028261019720/);
});

test('an operand that is not a string is an eval_type_error', () => {
  const result = (() => {
    try {
      rego({ modules: ['package test\np := units.parse(input.x)\n'], input: '{"x":3}', query: 'data.test.p', strict: true });
    } catch (e) {
      return { code: e.code, message: e.message };
    }
    return null;
  })();
  assert.deepEqual(result, { code: 'eval_type_error', message: 'units.parse: operand 1 must be string but got number' });
});
