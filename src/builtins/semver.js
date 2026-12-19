// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// Strict SemVer as OPA checks it (Masterminds/semver's StrictNewVersion): an optional leading "v", then
// MAJOR.MINOR.PATCH with no leading zeros, an optional pre-release of dot-separated [0-9A-Za-z-] identifiers
// (a purely numeric one has no leading zero), and optional build metadata of dot-separated [0-9A-Za-z-]
// identifiers (leading zeros allowed). No section may be empty and the core numbers fit a uint64.
// semver.is_valid answers false for anything else, a non-string operand included, and never errors.
// semver.compare answers -1, 0 or 1 by SemVer precedence: core numbers numerically, a version with a
// pre-release below the same core without one, pre-release identifiers left to right (numeric below
// alphanumeric, numeric numerically, alphanumeric in ASCII order, a shorter list below a longer one it
// prefixes), build metadata ignored. An operand that is not a valid SemVer string is eval_builtin_error
// naming its position; strict mode raises it, non-strict mode leaves the call undefined (DESIGN.md
// "Builtin errors").

import { num } from '../core/number.js';
import { builtinError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { isString } from '../core/value.js';

const IDENT = /^[0-9A-Za-z-]+$/;
const NUMERIC = /^[0-9]+$/;
const CORE = /^(0|[1-9][0-9]*)$/;
const UINT64_MAX = (1n << 64n) - 1n;

// The parsed version {core: [bigint, bigint, bigint], pre: [identifier, ...]}, or null when `s` is no
// strict SemVer string.
function parse(s) {
  if (!isString(s)) return null;
  const text = s.startsWith('v') ? s.slice(1) : s;
  const plus = text.indexOf('+');
  const head = plus === -1 ? text : text.slice(0, plus);
  const build = plus === -1 ? null : text.slice(plus + 1);
  if (build !== null && !build.split('.').every((id) => IDENT.test(id))) return null;
  const dash = head.indexOf('-');
  const coreText = dash === -1 ? head : head.slice(0, dash);
  const preText = dash === -1 ? null : head.slice(dash + 1);
  const parts = coreText.split('.');
  if (parts.length !== 3 || !parts.every((part) => CORE.test(part))) return null;
  const core = parts.map((part) => BigInt(part));
  if (core.some((part) => part > UINT64_MAX)) return null;
  let pre = [];
  if (preText !== null) {
    pre = preText.split('.');
    const bad = pre.some((id) => !IDENT.test(id) || (NUMERIC.test(id) && id.length > 1 && id[0] === '0'));
    if (bad) return null;
  }
  return { core, pre };
}

function comparePre(a, b) {
  if (a.length === 0 || b.length === 0) return a.length === b.length ? 0 : (a.length === 0 ? 1 : -1);
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] === b[i]) continue;
    const aNum = NUMERIC.test(a[i]);
    const bNum = NUMERIC.test(b[i]);
    if (aNum && bNum) return BigInt(a[i]) < BigInt(b[i]) ? -1 : 1;
    if (aNum !== bNum) return aNum ? -1 : 1;
    return a[i] < b[i] ? -1 : 1;
  }
  if (a.length === b.length) return 0;
  return a.length < b.length ? -1 : 1;
}

function operand(value, pos) {
  const parsed = parse(value);
  if (parsed === null) {
    const shown = isString(value) ? `string ${quote(value)}` : 'value';
    throw builtinError('semver.compare', `operand ${pos}: ${shown} is not a valid SemVer`);
  }
  return parsed;
}

defineBuiltin('semver.is_valid', { fn: ([value]) => parse(value) !== null });
defineBuiltin('semver.compare', {
  fn: ([a, b]) => {
    const left = operand(a, 1);
    const right = operand(b, 2);
    for (let i = 0; i < 3; i += 1) {
      if (left.core[i] !== right.core[i]) return num(left.core[i] < right.core[i] ? -1n : 1n);
    }
    return num(BigInt(comparePre(left.pre, right.pre)));
  },
});
