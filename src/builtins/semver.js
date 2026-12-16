// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/semver.go over internal/semver): both builtins parse with the same strict parser.
// An optional leading "v" is stripped; build metadata after the first "+" and the pre-release after the first
// "-" must each be dot-separated [0-9A-Za-z-] identifiers, non-empty; a numeric pre-release identifier may not
// carry a leading zero; the core is exactly major.minor.patch, each a non-negative int64 with no sign and no
// leading zero (so "1", "1.02.3" and a component past 9223372036854775807 are all invalid).
// semver.is_valid takes any value: a non-string, or a string the parser refuses, is false, never an error.
// semver.compare takes two strings (a non-string is the usual operand type error) and refuses an invalid one
// with eval_builtin_error `semver.compare: operand <pos>: string "<text>" is not a valid SemVer`, operand 1
// checked first. Precedence is SemVer 2.0.0 item 11: core numerically, a pre-release below the release, then
// identifier by identifier (numeric below alphanumeric, numerics by value, alphanumerics in ASCII order, a
// longer list above its prefix); build metadata is ignored. OPA compares numeric pre-release identifiers
// through Go's strconv.Atoi and ignores its error, so a value past int64 clamps to the int64 maximum: two
// distinct huge identifiers can compare equal here, exactly as in OPA.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const META = /^[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*$/;
const DIGITS = /^[0-9]+$/;
const MAX_INT64 = 9223372036854775807n;

/** The int64 value of a core component, or null when OPA's parseNumeric refuses it. */
function component(text) {
  if (text === '' || !DIGITS.test(text) || (text.length > 1 && text[0] === '0')) return null;
  const value = BigInt(text);
  return value > MAX_INT64 ? null : value;
}

/** The parsed version {core: [major, minor, patch], pre: [identifier, ...]}, or null when invalid. */
function parse(text) {
  let rest = text.startsWith('v') ? text.slice(1) : text;
  const plus = rest.indexOf('+');
  if (plus >= 0) {
    if (!META.test(rest.slice(plus + 1))) return null;
    rest = rest.slice(0, plus);
  }
  let pre = [];
  const dash = rest.indexOf('-');
  if (dash >= 0) {
    const section = rest.slice(dash + 1);
    if (!META.test(section)) return null;
    pre = section.split('.');
    if (pre.some((id) => id.length > 1 && id[0] === '0' && DIGITS.test(id))) return null;
    rest = rest.slice(0, dash);
  }
  const parts = rest.split('.');
  if (parts.length !== 3) return null;
  const core = parts.map(component);
  return core.includes(null) ? null : { core, pre };
}

const sign = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** One pre-release identifier against another: numeric below alphanumeric, numerics clamped as Go's Atoi. */
function compareIdentifier(a, b) {
  const aNumeric = DIGITS.test(a);
  const bNumeric = DIGITS.test(b);
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  if (!aNumeric) return sign(a, b);
  const clamp = (id) => (BigInt(id) > MAX_INT64 ? MAX_INT64 : BigInt(id));
  return sign(clamp(a), clamp(b));
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) {
    const d = sign(a.core[i], b.core[i]);
    if (d !== 0) return d;
  }
  if (a.pre.length === 0 && b.pre.length === 0) return 0;
  if (a.pre.length === 0) return 1;
  if (b.pre.length === 0) return -1;
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i += 1) {
    const d = compareIdentifier(a.pre[i], b.pre[i]);
    if (d !== 0) return d;
  }
  return sign(a.pre.length, b.pre.length);
}

function operandVersion(name, pos, value) {
  const text = operandOf(name, pos, value, 'string');
  const version = parse(text);
  if (version === null) throw builtinError(name, `operand ${pos}: string ${quote(text)} is not a valid SemVer`);
  return version;
}

defineBuiltin('semver.is_valid', { fn: ([value]) => typeof value === 'string' && parse(value) !== null });
defineBuiltin('semver.compare', {
  fn: ([a, b], { name }) => num(compareVersions(operandVersion(name, 1, a), operandVersion(name, 2, b))),
});
