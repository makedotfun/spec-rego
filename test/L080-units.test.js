import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rego } from '../src/index.js';

const examples = JSON.parse(readFileSync(new URL('../examples/L080-units.json', import.meta.url), 'utf8'));

let passed = 0;

function checkEval(label, opts, expect) {
  if (expect.result !== undefined) {
    const out = JSON.parse(rego(opts));
    const bindings = out[0]?.bindings ?? {};
    assert.deepEqual(bindings, expect.result[0], `${label}: unexpected bindings`);
  } else {
    assert.throws(
      () => rego(opts),
      (err) => {
        assert.equal(err.code, expect.error.code, `${label}: wrong error code`);
        assert.ok(
          err.message.includes(expect.error.contains),
          `${label}: message "${err.message}" missing "${expect.error.contains}"`,
        );
        return true;
      },
      `${label}: expected error`,
    );
  }
  passed += 1;
}

for (const ex of examples) {
  checkEval(
    ex.id,
    { modules: ex.modules, data: ex.data ?? '{}', input: ex.input, query: ex.query, strict: ex.strict },
    ex.expect,
  );
}

// Runtime type error tests
checkEval(
  'units.parse type error',
  { modules: ['package test\n\np := units.parse(input.x)\n'], data: '{}', input: '{"x": 123}', query: 'data.test.p = x', strict: true },
  { error: { code: 'eval_type_error', contains: 'units.parse: operand 1 must be string but got number' } },
);
checkEval(
  'units.parse_bytes type error',
  { modules: ['package test\n\np := units.parse_bytes(input.x)\n'], data: '{}', input: '{"x": null}', query: 'data.test.p = x', strict: true },
  { error: { code: 'eval_type_error', contains: 'units.parse_bytes: operand 1 must be string but got null' } },
);

console.log(`L080-units: ${passed}/${passed} assertions passed`);
