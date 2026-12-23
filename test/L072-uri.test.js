import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rego } from '../src/index.js';

const examples = JSON.parse(readFileSync(new URL('../examples/L072-uri.json', import.meta.url), 'utf8'));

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
        if (expect.error.contains) {
          assert.ok(
            err.message.includes(expect.error.contains),
            `${label}: message "${err.message}" missing "${expect.error.contains}"`,
          );
        }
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

// Extra edge cases
checkEval(
  'uri.is_valid non-string returns false',
  { modules: ['package test\n\np := uri.is_valid(input.x)\n'], data: '{}', input: '{"x": 123}', query: 'data.test.p = x', strict: true },
  { result: [{ x: false }] },
);
checkEval(
  'uri.parse type error',
  { modules: ['package test\n\np := uri.parse(input.x)\n'], data: '{}', input: '{"x": 123}', query: 'data.test.p = x', strict: true },
  { error: { code: 'eval_type_error', contains: 'uri.parse: operand 1 must be string but got number' } },
);
checkEval(
  'uri.is_valid control char false',
  { modules: ['package test\n\np := uri.is_valid("http://example.com/\\n")\n'], data: '{}', query: 'data.test.p = x', strict: true },
  { result: [{ x: false }] },
);
checkEval(
  'uri.parse relative path',
  { modules: ['package test\n\np := uri.parse("/a/b?c=1#d")\n'], data: '{}', query: 'data.test.p = x', strict: true },
  { result: [{ x: { path: '/a/b', raw_path: '/a/b', raw_query: 'c=1', fragment: 'd' } }] },
);

console.log(`L072-uri: ${passed}/${passed} assertions passed`);
