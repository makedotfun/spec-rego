// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA's internal/semver Parse and Compare. A single leading "v" is stripped. Build metadata (after the
// first "+") and the pre-release (after the first "-") are dot-separated [0-9A-Za-z-] identifiers, none
// empty; a numeric pre-release identifier has no leading zero, while metadata may. The core is exactly
// major.minor.patch, each a decimal int64 with no sign and no leading zero (so a component past
// 9223372036854775807 is invalid, as Go's ParseInt refuses it). Comparison is SemVer precedence:
// core first, a version without a pre-release above the same core with one, then identifier by
// identifier — numeric below alphanumeric, numerics by value (read as Go's Atoi reads them, clamped
// at the int64 ceiling), alphanumerics in ASCII order, and a longer identifier list above a shorter
// one it extends. Metadata never counts.
//
// semver.is_valid answers false for a non-string too, never an error. semver.compare checks both
// operand types before either version, then refuses an invalid version in OPA's words:
// `semver.compare: operand 1: string "1" is not a valid SemVer` (eval_builtin_error; whether that
// stops the query or leaves the call undefined is the evaluator's business).

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const META = /^[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*$/;
const DIGITS = /^[0-9]+$/;
const INT64_MAX = 9223372036854775807n;

// The core component `s` as a bigint, or null: digits only, no leading zero, within int64.
function component(s) {
  if (!DIGITS.test(s) || (s.length > 1 && s[0] === '0')) return null;
  const n = BigInt(s);
  return n <= INT64_MAX ? n : null;
}

// Whether a pre-release's numeric identifiers are all free of leading zeroes.
function preReleaseOk(pre) {
  return pre.split('.').every((id) => !(id.length > 1 && id[0] === '0' && DIGITS.test(id)));
}

// The parsed version {core: [major, minor, patch], pre} of `s`, or null when OPA's Parse refuses it.
function parse(s) {
  let rest = s.startsWith('v') ? s.slice(1) : s;
  const plus = rest.indexOf('+');
  if (plus >= 0) {
    if (!META.test(rest.slice(plus + 1))) return null;
    rest = rest.slice(0, plus);
  }
  let pre = '';
  const dash = rest.indexOf('-');
  if (dash >= 0) {
    pre = rest.slice(dash + 1);
    if (!META.test(pre) || !preReleaseOk(pre)) return null;
    rest = rest.slice(0, dash);
  }
  const parts = rest.split('.');
  if (parts.length !== 3) return null;
  const core = parts.map(component);
  return core.includes(null) ? null : { core, pre };
}

// One pre-release identifier against another: numeric below alphanumeric, numerics by value.
function compareIdentifier(a, b) {
  const aNum = DIGITS.test(a);
  const bNum = DIGITS.test(b);
  if (aNum !== bNum) return aNum ? -1 : 1;
  if (!aNum) return a < b ? -1 : a > b ? 1 : 0;
  const x = BigInt(a) > INT64_MAX ? INT64_MAX : BigInt(a);
  const y = BigInt(b) > INT64_MAX ? INT64_MAX : BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

function compareParsed(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1;
  }
  if (a.pre === b.pre) return 0;
  if (a.pre === '') return 1;
  if (b.pre === '') return -1;
  const xs = a.pre.split('.');
  const ys = b.pre.split('.');
  for (let i = 0; i < Math.min(xs.length, ys.length); i += 1) {
    const c = compareIdentifier(xs[i], ys[i]);
    if (c !== 0) return c;
  }
  return xs.length === ys.length ? 0 : xs.length < ys.length ? -1 : 1;
}

defineBuiltin('semver.is_valid', {
  fn: ([v]) => typeof v === 'string' && parse(v) !== null,
});

defineBuiltin('semver.compare', {
  fn: ([a, b]) => {
    const sa = operandOf('semver.compare', 1, a, 'string');
    const sb = operandOf('semver.compare', 2, b, 'string');
    const va = parse(sa);
    if (va === null) throw builtinError('semver.compare', `operand 1: string ${quote(sa)} is not a valid SemVer`);
    const vb = parse(sb);
    if (vb === null) throw builtinError('semver.compare', `operand 2: string ${quote(sb)} is not a valid SemVer`);
    return num(compareParsed(va, vb));
  },
});
