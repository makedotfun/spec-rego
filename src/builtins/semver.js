// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// Strict Semantic Versioning 2.0.0, as OPA v1.23.0 checks it: a version is
// MAJOR.MINOR.PATCH with no leading zero in any of the three numbers, then an
// optional pre-release of dot-separated identifiers ([0-9A-Za-z-], none
// empty, a purely numeric one with no leading zero), then optional build
// metadata of dot-separated identifiers (none empty, leading zeros allowed).
// Anything else -- a missing part, a "v" prefix, an empty section, a stray
// character -- is not a version. OPA stores the three numbers as Go int64
// (internal/semver Version), so a core number above 9223372036854775807
// fails to parse there and is not a version either; pre-release identifiers
// stay strings, so a huge numeric one is still valid.
//
// semver.is_valid takes any value (its catalogue declaration is
// (any) => boolean): a non-string, or a string that is not a version, is
// simply false, never an error. semver.compare takes two strings; one that
// is not a version is OPA's eval_builtin_error naming the operand, thrown
// always (whether it stops the query is the evaluator's strict switch).
// Precedence is the specification's: the three numbers first, a version
// with a pre-release before the same version without, pre-release
// identifiers compared left to right (numeric ones numerically and below
// alphanumeric ones, alphanumeric ones in ASCII order, a shorter list
// below a longer one it prefixes), and build metadata ignored. One OPA
// quirk, from its coreos/go-semver lineage: an identifier counts as
// numeric for comparison only when it fits in a Go int64. A purely numeric
// identifier above 9223372036854775807 is compared as alphanumeric --
// ASCII order against everything, above every int64 numeric -- so
// 1.0.0-9223372036854775808 precedes 1.0.0-10000000000000000000 in
// neither direction by magnitude: '9' > '1' decides.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { isString } from '../core/value.js';

const CORE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const IDENTIFIER = /^[0-9A-Za-z-]+$/;
const NUMERIC = /^[0-9]+$/;
const MAX_INT64 = '9223372036854775807';

/** The identifiers of one dot-separated section, or null when any is empty or holds a stray character. */
function identifiers(section) {
  const parts = section.split('.');
  return parts.every((part) => IDENTIFIER.test(part)) ? parts : null;
}

/**
 * `text` parsed as a strict SemVer: {core: [major, minor, patch] as digit
 * strings, pre: pre-release identifiers or null}, or null when it is not one.
 */
function parse(text) {
  let rest = text;
  const plus = rest.indexOf('+');
  if (plus !== -1) {
    if (identifiers(rest.slice(plus + 1)) === null) return null;
    rest = rest.slice(0, plus);
  }
  let pre = null;
  const dash = rest.indexOf('-');
  if (dash !== -1) {
    pre = identifiers(rest.slice(dash + 1));
    if (pre === null) return null;
    if (pre.some((id) => NUMERIC.test(id) && id.length > 1 && id[0] === '0')) return null;
    rest = rest.slice(0, dash);
  }
  const core = CORE.exec(rest);
  if (core === null) return null;
  const parts = [core[1], core[2], core[3]];
  // Go int64 range, as OPA's parser enforces: longer than 19 digits, or
  // 19 digits past the maximum, does not parse.
  if (parts.some((part) => compareDigits(part, MAX_INT64) > 0)) return null;
  return { core: parts, pre };
}

/** Two digit strings with no leading zero, compared as numbers of any size. */
function compareDigits(a, b) {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** Whether `id` is numeric for comparison: purely digits and within Go int64. */
function isNumericForCompare(id) {
  return NUMERIC.test(id) && compareDigits(id, MAX_INT64) <= 0;
}

/** Two pre-release identifiers: numeric below alphanumeric, each kind in its own order. */
function compareIdentifier(a, b) {
  const aNumeric = isNumericForCompare(a);
  const bNumeric = isNumericForCompare(b);
  if (aNumeric && bNumeric) return compareDigits(a, b);
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** -1, 0 or 1 as parsed version `a` precedes, equals or follows `b`; build metadata never reaches here. */
function compareParsed(a, b) {
  for (let i = 0; i < 3; i += 1) {
    const c = compareDigits(a.core[i], b.core[i]);
    if (c !== 0) return c;
  }
  if (a.pre === null || b.pre === null) {
    if (a.pre === b.pre) return 0;
    return a.pre === null ? 1 : -1;
  }
  const len = Math.min(a.pre.length, b.pre.length);
  for (let i = 0; i < len; i += 1) {
    const c = compareIdentifier(a.pre[i], b.pre[i]);
    if (c !== 0) return c;
  }
  return Math.sign(a.pre.length - b.pre.length);
}

/** Operand `pos` of semver.compare as a parsed version, or OPA's builtin error naming it. */
function versionOperand(pos, text) {
  const parsed = parse(text);
  if (parsed === null) {
    throw builtinError('semver.compare', `operand ${pos}: string ${quote(text)} is not a valid SemVer`);
  }
  return parsed;
}

defineBuiltin('semver.is_valid', {
  fn: ([value]) => isString(value) && parse(value) !== null,
});

defineBuiltin('semver.compare', {
  // Both operand types are checked before either string is parsed, as OPA
  // validates a builtin's declared argument types before running it: a
  // non-string second operand is an eval_type_error even when the first
  // string is not a version. Two invalid strings name operand 1 first.
  fn: ([a, b]) => {
    const left = operandOf('semver.compare', 1, a, 'string');
    const right = operandOf('semver.compare', 2, b, 'string');
    return num(BigInt(compareParsed(versionOperand(1, left), versionOperand(2, right))));
  },
});
