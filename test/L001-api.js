// L001-api: the public API rego({modules, data, input, query, strict}) end to end. A result is the canonical JSON
// text of the result set; an error is a RegoError with OPA's code and message letter for letter.

import { strict as assert } from 'node:assert';
import { rego } from '../src/index.js';

// A result is the canonical text: one row, no bindings key when nothing is bound.
assert.equal(rego({ query: '1' }), '[{"expressions":[{"text":"1","value":1}]}]');
assert.equal(rego({ query: 'true' }), '[{"expressions":[{"text":"true","value":true}]}]');
assert.equal(rego({ query: 'false' }), '[{"expressions":[{"text":"false","value":false}]}]');
assert.equal(rego({ query: '"a"' }), '[{"expressions":[{"text":"\\"a\\"","value":"a"}]}]');
assert.equal(rego({ query: 'null' }), '[{"expressions":[{"text":"null","value":null}]}]');

// An undefined query is `[]`; an empty or comment-only query is a compile error.
assert.equal(rego({ query: 'data.zzz' }), '[]');
assert.equal(rego({ query: 'input' }), '[]');
assert.throws(() => rego({ query: '' }), (e) => e.errors[0].code === 'rego_compile_error' && e.errors[0].message === 'empty query cannot be compiled');
assert.throws(() => rego({ query: '# only a comment' }), (e) => e.errors[0].code === 'rego_compile_error' && e.errors[0].message === 'empty query cannot be compiled');

// Data and input are JSON texts; absent data is `{}`, absent input is undefined.
assert.equal(rego({ data: '{"a": 1}', query: 'data.a' }), '[{"expressions":[{"text":"data.a","value":1}]}]');
assert.equal(rego({ data: '{"a": 1}', query: 'data' }), '[{"expressions":[{"text":"data","value":{"a":1}}]}]');
assert.equal(rego({ query: 'data' }), '[{"expressions":[{"text":"data","value":{}}]}]');
assert.equal(rego({ input: '{"a": 2}', query: 'input.a' }), '[{"expressions":[{"text":"input.a","value":2}]}]');
assert.equal(rego({ input: '[10, 20]', query: 'input[1]' }), '[{"expressions":[{"text":"input[1]","value":20}]}]');

// A parse error is `rego_parse_error` (code only is compared).
assert.throws(() => rego({ query: '01' }), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => rego({ query: '1e' }), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => rego({ query: '@foo' }), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => rego({ query: 'input.a;' }), (e) => e.errors[0].code === 'rego_parse_error');

// A module that does not compile is a compile error (the module compiles before the empty-query check).
assert.throws(
  () => rego({ modules: ['package test\np { input.a }'], query: '' }),
  (e) => e.errors[0].code === 'rego_parse_error',
);

// Strict mode changes nothing for a G01 query (no real builtin runs yet): the same answer strict and not, and a
// not-implemented stub throws the same way in both modes (it is not a builtin error set aside).
assert.equal(rego({ input: '{"a": 1}', query: 'input.a', strict: true }), '[{"expressions":[{"text":"input.a","value":1}]}]');
assert.throws(() => rego({ input: '[1, 2]', query: 'count(input)' }), (e) => e.errors[0].code === 'spec_rego_not_implemented');
assert.throws(() => rego({ input: '[1, 2]', query: 'count(input)', strict: true }), (e) => e.errors[0].code === 'spec_rego_not_implemented');

// A module compiles and its package alone is a document.
assert.equal(
  rego({ modules: ['package test'], query: 'data.test' }),
  '[{"expressions":[{"text":"data.test","value":{}}]}]',
);
assert.equal(
  rego({ modules: ['package test'], data: '{"test": {"q": 2}}', query: 'data.test' }),
  '[{"expressions":[{"text":"data.test","value":{"q":2}}]}]',
);

// Near twins: one compiles, one does not. `p if { input.a }` compiles (a rule with an `if` body); `p { input.a }`
// does not (a rule body needs `if`).
assert.throws(() => rego({ modules: ['package test\np { input.a }'], query: 'data.test.p' }), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => rego({ modules: ['package test\np if { input.a }'], query: 'data.test.p' }), (e) => e.errors[0].code === 'spec_rego_not_implemented');

// rego keeps no state between calls: the same query twice gives the same answer.
assert.equal(rego({ input: '{"a": 1}', query: 'input.a' }), rego({ input: '{"a": 1}', query: 'input.a' }));
