// L090-time-rfc3339: time.parse_rfc3339_ns, through rego().

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query) => JSON.parse(rego({ modules: [], query })).map((r) => r.expressions[0].value);

test('instants, offsets and fractions', () => {
  assert.deepEqual(value('time.parse_rfc3339_ns("1970-01-01T00:00:00Z")'), [0]);
  assert.deepEqual(value('time.parse_rfc3339_ns("2017-06-02T19:00:00-07:00")'), [1496455200000000000]);
  assert.deepEqual(value('time.parse_rfc3339_ns("2020-02-29T12:00:00.5Z")'), [1582977600500000000]);
  assert.deepEqual(value('time.parse_rfc3339_ns("1677-09-21T00:12:43.145224192-00:00")'), [-9223372036854775808]);
  assert.deepEqual(value('time.parse_rfc3339_ns("2262-04-11T23:47:16.854775807-00:00")'), [9223372036854775807]);
});

test('failures are undefined, and strict mode surfaces Go\'s message', () => {
  assert.deepEqual(value('time.parse_rfc3339_ns("2020-02-30T00:00:00Z")'), []);
  assert.deepEqual(value('time.parse_rfc3339_ns("garbage")'), []);
  assert.throws(
    () => rego({ modules: [], query: 'time.parse_rfc3339_ns("1677-09-21T00:12:43.145224191-00:00")', strict: true }),
    (err) => err.code === 'eval_builtin_error'
      && err.message === 'time.parse_rfc3339_ns: time outside of valid range',
  );
  assert.throws(
    () => rego({ modules: [], query: 'time.parse_rfc3339_ns("2020-13-01T00:00:00Z")', strict: true }),
    (err) => err.code === 'eval_builtin_error'
      && err.message === 'time.parse_rfc3339_ns: parsing time "2020-13-01T00:00:00Z": month out of range',
  );
});
