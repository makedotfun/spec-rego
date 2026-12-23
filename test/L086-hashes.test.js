import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rego } from '../src/index.js';
import { digest } from '../src/builtins/hashes.js';

const examples = JSON.parse(readFileSync(new URL('../examples/L086-hashes.json', import.meta.url), 'utf8'));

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

const extraCases = [
  ['md5 empty', 'crypto.md5("")', 'd41d8cd98f00b204e9800998ecf8427e'],
  ['sha1 empty', 'crypto.sha1("")', 'da39a3ee5e6b4b0d3255bfef95601890afd80709'],
  ['sha256 empty', 'crypto.sha256("")', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['md5 abc', 'crypto.md5("abc")', '900150983cd24fb0d6963f7d28e17f72'],
  ['sha1 abc', 'crypto.sha1("abc")', 'a9993e364706816aba3e25717850c26c9cd0d89d'],
  ['sha256 abc', 'crypto.sha256("abc")', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['sha256 utf8 emoji', 'crypto.sha256("hello 🌍")', '92de6bbfa52e6cfa0f85916fd8176cb1644b95a4c0148cdda94745ba6c35e5eb'],
];

for (const [label, expr, expected] of extraCases) {
  checkEval(
    label,
    { modules: [`package test\n\np := ${expr}\n`], data: '{}', query: 'data.test.p = x', strict: true },
    { result: [{ x: expected }] },
  );
}

// Type error tests
checkEval(
  'md5 type error',
  { modules: ['package test\n\np := crypto.md5(input.x)\n'], data: '{}', input: '{"x": 123}', query: 'data.test.p = x', strict: true },
  { error: { code: 'eval_type_error', contains: 'crypto.md5: operand 1 must be string but got number' } },
);
checkEval(
  'sha256 type error',
  { modules: ['package test\n\np := crypto.sha256(input.x)\n'], data: '{}', input: '{"x": null}', query: 'data.test.p = x', strict: true },
  { error: { code: 'eval_type_error', contains: 'crypto.sha256: operand 1 must be string but got null' } },
);

assert.equal(digest('md5', new Uint8Array()).length, 16);
passed += 1;
assert.equal(digest('sha1', new Uint8Array()).length, 20);
passed += 1;
assert.equal(digest('sha256', new Uint8Array()).length, 32);
passed += 1;

console.log(`L086-hashes: ${passed}/${passed} assertions passed`);
