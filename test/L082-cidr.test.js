import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rego } from '../src/index.js';
import { parseCIDR, parseIP } from '../src/builtins/cidr.js';

const examples = JSON.parse(readFileSync(new URL('../examples/L082-cidr.json', import.meta.url), 'utf8'));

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

// Extra edge cases (IPv6 self-contain ::/80, invalid type errors, exports)
checkEval(
  'ipv6 ::/80 contains itself',
  { modules: ['package test\n\np := net.cidr_contains("::/80", "::/80")\n'], data: '{}', query: 'data.test.p = x', strict: true },
  { result: [{ x: true }] },
);
checkEval(
  'cidr_is_valid leading zero rejected',
  { modules: ['package test\n\np := net.cidr_is_valid("01.2.3.4/24")\n'], data: '{}', query: 'data.test.p = x', strict: true },
  { result: [{ x: false }] },
);
checkEval(
  'cidr_is_valid ipv6 valid',
  { modules: ['package test\n\np := net.cidr_is_valid("2001:db8::/32")\n'], data: '{}', query: 'data.test.p = x', strict: true },
  { result: [{ x: true }] },
);
checkEval(
  'cidr_contains invalid ip or cidr error',
  { modules: ['package test\n\np := net.cidr_contains("10.0.0.0/8", "not-an-ip")\n'], data: '{}', query: 'data.test.p = x', strict: true },
  { error: { code: 'eval_builtin_error', contains: 'not a valid textual representation of an IP address or CIDR: not-an-ip' } },
);
checkEval(
  'cidr_is_valid type error',
  { modules: ['package test\n\np := net.cidr_is_valid(input.x)\n'], data: '{}', input: '{"x": 1}', query: 'data.test.p = x', strict: true },
  { error: { code: 'eval_type_error', contains: 'net.cidr_is_valid: operand 1 must be string but got number' } },
);

assert.deepEqual(parseIP('10.1.2.3'), { bytes: [10, 1, 2, 3] });
passed += 1;
assert.equal(parseIP('999.1.2.3'), null);
passed += 1;
assert.deepEqual(parseCIDR('10.1.2.3/24'), { ip: { bytes: [10, 1, 2, 0] }, bits: 24 });
passed += 1;
assert.equal(parseCIDR('10.1.2.3/33'), null);
passed += 1;

console.log(`L082-cidr: ${passed}/${passed} assertions passed`);
