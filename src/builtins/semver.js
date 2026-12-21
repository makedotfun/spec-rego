// L081-semver: semver.is_valid and semver.compare. OPA accepts the SemVer 2.0 core, prerelease and build
// identifiers, with an optional leading v. Build metadata does not affect ordering.

import { builtinError, operandOf } from '../core/operands.js';
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';

function parse(text) {
  const match = /^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(text);
  if (!match) return null;
  const pre = match[4]?.split('.') ?? [];
  if (pre.some((x) => /^0[0-9]+$/.test(x))) return null;
  return { core: match.slice(1, 4).map(BigInt), pre };
}

function compareId(a, b) {
  const an = /^[0-9]+$/.test(a);
  const bn = /^[0-9]+$/.test(b);
  if (an && bn) return BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0;
  if (an !== bn) return an ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function compare(a, b) {
  for (let i = 0; i < 3; i += 1) if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1;
  if (!a.pre.length || !b.pre.length) return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1;
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i += 1) {
    const c = compareId(a.pre[i], b.pre[i]);
    if (c) return c;
  }
  return Math.sign(a.pre.length - b.pre.length);
}

defineBuiltin('semver.is_valid', { fn: ([value]) => parse(operandOf('semver.is_valid', 1, value, 'string')) !== null });
defineBuiltin('semver.compare', { fn: ([left, right]) => {
  const a = parse(operandOf('semver.compare', 1, left, 'string'));
  const b = parse(operandOf('semver.compare', 2, right, 'string'));
  if (!a || !b) throw builtinError('semver.compare', 'invalid version');
  return num(compare(a, b));
} });
