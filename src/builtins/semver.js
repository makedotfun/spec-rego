// L081-semver: OPA v1.23.0 internal/semver and v1/topdown/semver.go.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const MAX_INT = '9223372036854775807';
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function exceedsInt(s) {
  return s.length > MAX_INT.length || (s.length === MAX_INT.length && s > MAX_INT);
}

function parse(s) {
  const match = VERSION.exec(s);
  if (!match) return undefined;
  const core = match.slice(1, 4);
  if (core.some(part => /^0\d/.test(part) || exceedsInt(part))) return undefined;
  const pre = match[4]?.split('.') ?? [];
  if (pre.some(part => /^0\d+$/.test(part))) return undefined;
  return { core, pre };
}

function order(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function comparePart(a, b) {
  const left = /^\d+$/.test(a);
  const right = /^\d+$/.test(b);
  if (left !== right) return left ? -1 : 1;
  if (!left) return order(a, b);
  // OPA ignores Atoi's range error for a numeric prerelease field, leaving MaxInt.
  const x = exceedsInt(a) ? MAX_INT : a;
  const y = exceedsInt(b) ? MAX_INT : b;
  return order(x.length, y.length) || order(x, y);
}

function compareFields(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const diff = comparePart(a[i], b[i]);
    if (diff) return diff;
  }
  return order(a.length, b.length);
}

function version(name, pos, s) {
  const result = parse(s);
  if (!result) throw builtinError(name, `operand ${pos}: string ${quote(s)} is not a valid SemVer`);
  return result;
}

function compare([a, b]) {
  const name = 'semver.compare';
  operandOf(name, 1, a, 'string');
  operandOf(name, 2, b, 'string');
  const left = version(name, 1, a);
  const right = version(name, 2, b);
  const core = compareFields(left.core, right.core);
  if (core) return num(core);
  if (!left.pre.length || !right.pre.length) return num(order(right.pre.length, left.pre.length));
  return num(compareFields(left.pre, right.pre));
}

defineBuiltin('semver.is_valid', { fn: ([s]) => typeof s === 'string' && parse(s) !== undefined });
defineBuiltin('semver.compare', { fn: compare });
