// L080-units: tests. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of the query's x, or the error it stops with.
function outcome(query, input) {
  try {
    const rows = JSON.parse(rego({ query, input, strict: true }));
    return rows.map((row) => JSON.stringify(row.bindings.x)).join();
  } catch (e) {
    return `${e.code}: ${e.message}`;
  }
}

function check(cases) {
  for (const [query, expected, input] of cases) assert.equal(outcome(query, input), expected, query);
}

test('numbers', () => {
  check([
    ['x := units.parse("10K")', '10000'],
    ['x := units.parse("1.5Mi")', '1572864'],
    ['x := units.parse("200m")', '0.2'],
    ['x := units.parse("1E")', '1000000000000000000'],
    ['x := units.parse("\\"5\\"")', '5'],
  ]);
});

test('bytes', () => {
  check([
    ['x := units.parse_bytes("10KB")', '10000'],
    ['x := units.parse_bytes("1.5mib")', '1572864'],
    ['x := units.parse_bytes("0.1Ki")', '102'],
    ['x := units.parse_bytes("7")', '7'],
  ]);
});

test('refusals', () => {
  check([
    ['x := units.parse("")', 'eval_builtin_error: units.parse: units.parse: no amount provided'],
    ['x := units.parse("K")', 'eval_builtin_error: units.parse: units.parse: no amount provided'],
    ['x := units.parse("1 K")', 'eval_builtin_error: units.parse: units.parse: spaces not allowed in resource strings'],
    ['x := units.parse("1Q")', 'eval_builtin_error: units.parse: units.parse: unit Q not recognized'],
    ['x := units.parse_bytes("1m")', '1000000'],
    ['x := units.parse_bytes("a")', 'eval_builtin_error: units.parse_bytes: units.parse_bytes: no byte amount provided'],
    ['x := units.parse(input)', 'eval_type_error: units.parse: operand 1 must be string but got number', '1'],
  ]);
});
