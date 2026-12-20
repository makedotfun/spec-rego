// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// A valid version is the strict SemVer 2.0.0 shape MAJOR.MINOR.PATCH, with an optional
// hyphen-led pre-release and optional plus-led build metadata, each a dot-separated list of
// non-empty identifiers over ASCII letters, digits and hyphens. The core numbers and any
// all-digit pre-release identifier carry no leading zero (a lone zero is fine); build
// identifiers may. There is no leading "v", no partial core and no empty section or
// identifier. OPA holds the core numbers in Go int64s, so a core number past that range is
// not a valid version either. semver.is_valid answers false for a non-string rather than
// refusing it; semver.compare refuses a non-string operand as a type error and an invalid
// string as a builtin error naming the operand, in OPA's words.
//
// Precedence is SemVer's: the core numbers numerically, a pre-release before the release it
// leads to, then pre-release identifiers left to right, numeric ones numerically and below
// alphanumeric ones, alphanumeric ones in ASCII order, and a longer list above a shorter
// one it extends. Build metadata never counts. An all-digit pre-release identifier too
// large for a Go int64 is read the way OPA's comparison reads it, as an alphanumeric
// identifier, since its numeric parse fails.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const MAX_INT64 = '9223372036854775807';
const DIGITS = /^[0-9]+$/;
const IDENTIFIER = /^[0-9A-Za-z-]+$/;

const hasLeadingZero = (s) => s.length > 1 && s[0] === '0';
const fitsInt64 = (s) => s.length < MAX_INT64.length || (s.length === MAX_INT64.length && s <= MAX_INT64);
const sign = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The dot-separated identifiers of one section, or null when one is empty, holds a
// character outside the SemVer set, or (pre-release only) is numeric with a leading zero.
function identifiers(section, preRelease) {
  const parts = section.split('.');
  for (const part of parts) {
    if (!IDENTIFIER.test(part)) return null;
    if (preRelease && DIGITS.test(part) && hasLeadingZero(part)) return null;
  }
  return parts;
}

// The parsed version {core, pre} of a string, or null when it is not a valid version;
// a non-string is null too. Build metadata is checked, then dropped.
function parse(value) {
  if (typeof value !== 'string') return null;
  let rest = value;
  const plus = rest.indexOf('+');
  if (plus >= 0) {
    if (identifiers(rest.slice(plus + 1), false) === null) return null;
    rest = rest.slice(0, plus);
  }
  let pre = null;
  const dash = rest.indexOf('-');
  if (dash >= 0) {
    pre = identifiers(rest.slice(dash + 1), true);
    if (pre === null) return null;
    rest = rest.slice(0, dash);
  }
  const core = rest.split('.');
  if (core.length !== 3) return null;
  for (const part of core) {
    if (!DIGITS.test(part) || hasLeadingZero(part) || !fitsInt64(part)) return null;
  }
  return { core, pre };
}

// Two digit strings with no leading zeros, compared as numbers: longer is larger.
const compareNumeric = (a, b) => sign(a.length, b.length) || sign(a, b);

function compareIdentifier(a, b) {
  const aNumeric = DIGITS.test(a) && fitsInt64(a);
  const bNumeric = DIGITS.test(b) && fitsInt64(b);
  if (aNumeric && bNumeric) return compareNumeric(a, b);
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return sign(a, b);
}

function compareVersions(a, b) {
  for (let i = 0; i < a.core.length; i += 1) {
    const order = compareNumeric(a.core[i], b.core[i]);
    if (order !== 0) return order;
  }
  if (a.pre === null || b.pre === null) return a.pre === b.pre ? 0 : a.pre === null ? 1 : -1;
  const shared = Math.min(a.pre.length, b.pre.length);
  for (let i = 0; i < shared; i += 1) {
    const order = compareIdentifier(a.pre[i], b.pre[i]);
    if (order !== 0) return order;
  }
  return sign(a.pre.length, b.pre.length);
}

function parsedOperand(pos, value) {
  const version = parse(value);
  if (version === null) {
    throw builtinError('semver.compare', `operand ${pos}: string ${quote(value)} is not a valid SemVer`);
  }
  return version;
}

defineBuiltin('semver.is_valid', {
  fn: ([value]) => parse(value) !== null,
});

defineBuiltin('semver.compare', {
  fn: ([a, b]) => {
    const left = operandOf('semver.compare', 1, a, 'string');
    const right = operandOf('semver.compare', 2, b, 'string');
    return num(compareVersions(parsedOperand(1, left), parsedOperand(2, right)));
  },
});
