// L005-eval: the evaluation core end to end through rego(). Refs into input, base data and rules; variables in
// refs iterate; a call's output argument is matched, not evaluated; the base document reads as the store reads it.

import { strict as assert } from 'node:assert';
import { rego } from '../src/index.js';

// Refs into input: a nested ref, an array index, an object key, an absent path (undefined, `[]`).
assert.equal(rego({ input: '{"a": {"b": [10, 20]}}', query: 'input.a.b[1]' }), '[{"expressions":[{"text":"input.a.b[1]","value":20}]}]');
assert.equal(rego({ input: '{"a": {"b": [10, 20]}}', query: 'input.a.b[1.0]' }), '[{"expressions":[{"text":"input.a.b[1.0]","value":20}]}]');
assert.equal(rego({ input: '{"a": {"b": [10, 20]}}', query: 'input.a.b[1e0]' }), '[]');
assert.equal(rego({ input: '{"a": {"b": [10, 20]}}', query: 'input.a.b["1"]' }), '[]');
assert.equal(rego({ input: '{"a": 1}', query: 'input.zzz' }), '[]');
assert.equal(rego({ input: '{"1": "a"}', query: 'input["1"]' }), '[{"expressions":[{"text":"input[\\"1\\"]","value":"a"}]}]');
assert.equal(rego({ input: '{"1": "a"}', query: 'input[1]' }), '[]');

// A variable in a ref iterates the value's keys in compare order, binding the key.
assert.equal(
  rego({ input: '[10, 20]', query: 'input[i]' }),
  '[{"bindings":{"i":0},"expressions":[{"text":"input[i]","value":10}]},{"bindings":{"i":1},"expressions":[{"text":"input[i]","value":20}]}]',
);
assert.equal(
  rego({ input: '{"b": 2, "a": 1}', query: 'input[i]' }),
  '[{"bindings":{"i":"a"},"expressions":[{"text":"input[i]","value":1}]},{"bindings":{"i":"b"},"expressions":[{"text":"input[i]","value":2}]}]',
);

// The base document under `data` reads as the store reads it: a string decimal integer indexes an array, a
// number finds the object key of its text, a boolean or null key finds nothing.
assert.equal(rego({ data: '{"a": [10, 20]}', query: 'data.a["1"]' }), '[{"expressions":[{"text":"data.a[\\"1\\"]","value":20}]}]');
assert.equal(rego({ data: '{"a": [10, 20]}', query: 'data.a["01"]' }), '[{"expressions":[{"text":"data.a[\\"01\\"]","value":20}]}]');
assert.equal(rego({ data: '{"a": [10, 20]}', query: 'data.a["1.0"]' }), '[{"expressions":[{"text":"data.a[\\"1.0\\"]","value":20}]}]');
assert.equal(rego({ data: '{"a": [10, 20]}', query: 'data.a["+1"]' }), '[{"expressions":[{"text":"data.a[\\"+1\\"]","value":20}]}]');
assert.equal(rego({ data: '{"a": [10, 20]}', query: 'data.a["1e0"]' }), '[]');
assert.equal(rego({ data: '{"a": [10, 20]}', query: 'data.a[" 1"]' }), '[]');
assert.equal(rego({ data: '{"1": "a"}', query: 'data[1]' }), '[{"expressions":[{"text":"data[1]","value":"a"}]}]');
assert.equal(rego({ data: '{"1": "a"}', query: 'data[1.0]' }), '[]');
assert.equal(rego({ data: '{"true": "a"}', query: 'data[true]' }), '[]');
assert.equal(rego({ data: '{"null": "a"}', query: 'data[null]' }), '[]');

// A set's member is the key it was asked by; a value read through a rule is Value.Get, not the store's.
assert.equal(rego({ input: '{"y": {"1": false}}', query: 'data.y[1]' , data: '{"y": {"1": false}}' }), '[{"expressions":[{"text":"data.y[1]","value":false}]}]');

// The capture rewrite: a lone expression shows its value even when `false`; with a second literal, or a variable
// in a ref, a captured `false` drops the row.
assert.equal(rego({ query: 'false' }), '[{"expressions":[{"text":"false","value":false}]}]');
assert.equal(rego({ input: '{"a": false}', query: 'input.a' }), '[{"expressions":[{"text":"input.a","value":false}]}]');
assert.equal(rego({ query: 'false; true' }), '[]');
assert.equal(rego({ input: '{"a": false, "b": true}', query: 'input.a; input.b' }), '[]');
assert.equal(
  rego({ input: '[false, true]', query: 'input[i]' }),
  '[{"bindings":{"i":1},"expressions":[{"text":"input[i]","value":true}]}]',
);

// A call's output argument is matched, not evaluated: `count(input, n)` answers through the `count` stub, not `[]`.
assert.throws(() => rego({ input: '[1, 2]', query: 'count(input, n)' }), (e) => e.errors[0].code === 'spec_rego_not_implemented');

// A rule below a package is not G01's to evaluate: the rule entry stub throws not-implemented.
assert.throws(() => rego({ modules: ['package test\np := 1'], query: 'data.test.p' }), (e) => e.errors[0].code === 'spec_rego_not_implemented');
assert.throws(() => rego({ modules: ['package test\np := 1'], query: 'data.test' }), (e) => e.errors[0].code === 'spec_rego_not_implemented');
