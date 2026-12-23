// L081-semver: OPA v1.23.0 version validation and precedence.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const MAX_INT64 = '9223372036854775807';
const NUMBER = '(0|[1-9][0-9]*)';
const IDENTIFIERS = '[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*';
const VERSION = new RegExp(
  '^v?' + NUMBER + '\\.' + NUMBER + '\\.' + NUMBER
    + '(?:-(' + IDENTIFIERS + '))?(?:\\+' + IDENTIFIERS + ')?$',
);
const DECIMAL = /^[0-9]+$/;

function order(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function decimalOrder(a, b) {
  return order(a.length, b.length) || order(a, b);
}

function parse(value) {
  if (typeof value !== 'string') return null;
  const match = VERSION.exec(value);
  if (match === null || match[0].length !== value.length) return null;
  const core = match.slice(1, 4);
  if (core.some(n => decimalOrder(n, MAX_INT64) > 0)) return null;
  const prerelease = match[4]?.split('.') ?? [];
  if (prerelease.some(id => id.length > 1 && id[0] === '0' && DECIMAL.test(id))) return null;
  return { core, prerelease };
}

function prereleaseOrder(a, b) {
  if (!a.length || !b.length) return order(b.length > 0, a.length > 0);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const left = a[i], right = b[i];
    const leftNumeric = DECIMAL.test(left), rightNumeric = DECIMAL.test(right);
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    // OPA's reference uses Go machine integers for comparison. On 64-bit
    // builds an overflowing positive numeric identifier compares as MaxInt64.
    const result = leftNumeric
      ? decimalOrder(capped(left), capped(right))
      : order(left, right);
    if (result !== 0) return result;
  }
  return order(a.length, b.length);
}

function capped(id) {
  return decimalOrder(id, MAX_INT64) > 0 ? MAX_INT64 : id;
}

function compare([left, right]) {
  const name = 'semver.compare';
  operandOf(name, 1, left, 'string');
  operandOf(name, 2, right, 'string');
  const a = parse(left);
  if (a === null) throw builtinError(name, 'operand 1: string ' + quote(left) + ' is not a valid SemVer');
  const b = parse(right);
  if (b === null) throw builtinError(name, 'operand 2: string ' + quote(right) + ' is not a valid SemVer');
  for (let i = 0; i < 3; i++) {
    const result = decimalOrder(a.core[i], b.core[i]);
    if (result !== 0) return num(String(result));
  }
  return num(String(prereleaseOrder(a.prerelease, b.prerelease)));
}

defineBuiltin('semver.compare', { fn: compare });
defineBuiltin('semver.is_valid', { fn: ([value]) => parse(value) !== null });
