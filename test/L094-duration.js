// L094-duration: time.parse_duration_ns (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ modules: [], query: `x := ${expr}` }))[0].bindings.x;

test('units, fractions, sign and zero', () => {
  assert.equal(value('time.parse_duration_ns("100ms")'), 100000000);
  assert.equal(value('time.parse_duration_ns("1h30m")'), 5400000000000);
  assert.equal(value('time.parse_duration_ns("1d")'), 86400000000000);
  assert.equal(value('time.parse_duration_ns("-1h")'), -3600000000000);
  assert.equal(value('time.parse_duration_ns("0")'), 0);
});
