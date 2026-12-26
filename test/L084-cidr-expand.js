import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const ev = (q) => JSON.parse(rego({ modules: [], data: '{"n": 1}', query: q, strict: true }))[0].expressions[0].value;

test('net.cidr_expand lists every address of the network as Go prints it', () => {
  assert.deepEqual(ev('net.cidr_expand("10.0.0.255/31")'), ['10.0.0.254', '10.0.0.255']);
  assert.deepEqual(ev('net.cidr_expand("2001:db8::/126")'), ['2001:db8::', '2001:db8::1', '2001:db8::2', '2001:db8::3']);
  assert.deepEqual(ev('net.cidr_expand("::ffff:10.0.0.0/127")'), ['10.0.0.0', '10.0.0.1']);
});

test('a bad CIDR or operand is OPA\'s error', () => {
  assert.throws(() => ev('net.cidr_expand("1.2.3.4/33")'), {
    code: 'eval_builtin_error',
    message: 'net.cidr_expand: invalid CIDR address: 1.2.3.4/33',
  });
  assert.throws(() => ev('net.cidr_expand(data.n)'), {
    code: 'eval_type_error',
    message: 'net.cidr_expand: operand 1 must be string but got number',
  });
});
