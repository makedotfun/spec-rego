import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCIDR, parseIP } from '../src/builtins/cidr.js';
import { rego } from '../src/index.js';

function evalP(mod, strict = false) {
  const rows = JSON.parse(rego({ modules: [mod], query: 'data.t.p = x', strict }));
  return rows[0]?.bindings?.x;
}

test('parseIP handles IPv4, IPv6, IPv4-mapped IPv6, and rejects malformed inputs', () => {
  assert.deepEqual([...parseIP('10.1.2.3').bytes], [10, 1, 2, 3]);
  assert.equal(parseIP('01.2.3.4'), null);
  assert.equal(parseIP('256.0.0.1'), null);
  assert.equal(parseIP(''), null);
  assert.equal(parseIP('fe80::1%eth0'), null);
  const v6 = parseIP('::ffff:192.0.2.128');
  assert.equal(v6.bytes.length, 16);
  assert.deepEqual([...v6.bytes.slice(10)], [0xff, 0xff, 192, 0, 2, 128]);
  assert.equal(parseIP('1::2::3'), null);
});

test('parseCIDR masks host bits and validates prefix length', () => {
  const c4 = parseCIDR('192.168.1.77/25');
  assert.equal(c4.bits, 25);
  assert.deepEqual([...c4.ip], [192, 168, 1, 0]);
  assert.equal(parseCIDR('192.168.1.0/33'), null);
  assert.equal(parseCIDR('::/129'), null);
  assert.equal(parseCIDR('10.0.0.1'), null);
  assert.equal(parseCIDR('::/0').bits, 0);
});

test('net.cidr_is_valid, net.cidr_contains, net.cidr_intersects end-to-end', () => {
  assert.equal(evalP('package t\np := net.cidr_is_valid("192.168.1.0/24")'), true);
  assert.equal(evalP('package t\np := net.cidr_is_valid("192.168.1.2")'), false);
  assert.equal(evalP('package t\np := net.cidr_contains("10.0.0.0/8", "10.1.2.3")'), true);
  assert.equal(evalP('package t\np := net.cidr_contains("::/0", "1.2.3.4")'), false);
  assert.equal(evalP('package t\np := net.cidr_contains("0.0.0.0/0", "::/80")'), false);
  assert.equal(evalP('package t\np := net.cidr_intersects("192.168.1.77/25", "192.168.1.1/25")'), true);
  assert.equal(evalP('package t\np := net.cidr_intersects("192.168.1.77/25", "192.168.1.200/25")'), false);
  assert.throws(
    () => evalP('package t\np := net.cidr_contains("10.1.2.3", "10.1.2.3")', true),
    (e) => e.code === 'eval_builtin_error' && e.message.includes('invalid CIDR address: 10.1.2.3'),
  );
  assert.throws(
    () => evalP('package t\np := net.cidr_intersects("10.1.2.0/24", "::1")', true),
    (e) => e.code === 'eval_builtin_error' && e.message.includes('invalid CIDR address: ::1'),
  );
});
