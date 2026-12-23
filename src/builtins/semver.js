// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/semver.go over internal/semver) is strict Semantic Versioning 2.0.0:
// - exactly MAJOR.MINOR.PATCH, each a non-negative integer with no leading zero (a lone 0 is fine)
//   and no `v` prefix; OPA holds each in an int64, so a core number above 9223372036854775807 is
//   not a valid SemVer either;
// - an optional `-` pre-release of dot-separated identifiers over [0-9A-Za-z-], none empty, a
//   purely numeric one with no leading zero (an alphanumeric one may start with 0, and a lone
//   `-` is an identifier);
// - an optional `+` build of dot-separated identifiers over the same set, none empty, leading
//   zeros allowed. Build metadata is validated and then ignored in precedence.
//
// semver.is_valid takes any value: a string that parses is true, every other value (a non-string
// included) is false, and it never errors. semver.compare checks both operands are strings
// first, then parses them in order; a string that does not parse is an eval_builtin_error
// `operand <pos>: string "<text>" is not a valid SemVer`, the text Go-quoted. Precedence is
// SemVer section 11: core numbers numerically, a pre-release below its release, identifiers left
// to right with numeric ones compared numerically and below alphanumeric ones (compared in ASCII
// order), and a shorter identifier list below a longer one it prefixes. The answer is -1, 0 or 1
// as a Rego number. Numeric identifiers are compared by length then digits, so a pre-release
// number of any size compares exactly.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const MAX_CORE = '9223372036854775807'; // the largest int64, OPA's core-number bound

const isDigit = (ch) => ch >= '0' && ch <= '9';
const isIdentChar = (ch) => isDigit(ch) || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '-';
const allDigits = (s) => [...s].every(isDigit);

/** A core number: digits, no leading zero unless it is 0 itself, and within int64. */
function coreNumber(s) {
  if (s === '' || !allDigits(s)) return false;
  if (s.length > 1 && s[0] === '0') return false;
  return s.length < MAX_CORE.length || (s.length === MAX_CORE.length && s <= MAX_CORE);
}

/**
 * The identifiers of a `-` or `+` section: dot-separated, none empty, over [0-9A-Za-z-]. In a
 * pre-release (`numericStrict`) a purely numeric identifier may not have a leading zero.
 */
function identifiers(section, numericStrict) {
  const parts = section.split('.');
  for (const part of parts) {
    if (part === '' || ![...part].every(isIdentChar)) return null;
    if (numericStrict && part.length > 1 && part[0] === '0' && allDigits(part)) return null;
  }
  return parts;
}

/** The parsed version `{core, pre}` of `text` (pre null when absent), or null when invalid. */
function parseVersion(text) {
  const plus = text.indexOf('+');
  const main = plus < 0 ? text : text.slice(0, plus);
  if (plus >= 0 && identifiers(text.slice(plus + 1), false) === null) return null;
  const dash = main.indexOf('-');
  const core = (dash < 0 ? main : main.slice(0, dash)).split('.');
  if (core.length !== 3 || !core.every(coreNumber)) return null;
  const pre = dash < 0 ? null : identifiers(main.slice(dash + 1), true);
  return dash >= 0 && pre === null ? null : { core, pre };
}

/** Two digit strings with no leading zero, by value: the longer is the larger. */
function compareDigits(a, b) {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** Two pre-release identifiers: numeric below alphanumeric, each kind in its own order. */
function compareIdentifier(a, b) {
  const aNumeric = allDigits(a);
  const bNumeric = allDigits(b);
  if (aNumeric && bNumeric) return compareDigits(a, b);
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** Two parsed versions by SemVer precedence: -1, 0 or 1. Build metadata never reaches here. */
function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) {
    const order = compareDigits(a.core[i], b.core[i]);
    if (order !== 0) return order;
  }
  if (a.pre === null || b.pre === null) {
    if (a.pre === b.pre) return 0;
    return a.pre === null ? 1 : -1;
  }
  const shared = Math.min(a.pre.length, b.pre.length);
  for (let i = 0; i < shared; i += 1) {
    const order = compareIdentifier(a.pre[i], b.pre[i]);
    if (order !== 0) return order;
  }
  if (a.pre.length === b.pre.length) return 0;
  return a.pre.length < b.pre.length ? -1 : 1;
}

defineBuiltin('semver.is_valid', {
  fn: (args) => typeof args[0] === 'string' && parseVersion(args[0]) !== null,
});

defineBuiltin('semver.compare', {
  fn: (args) => {
    const texts = [operandOf('semver.compare', 1, args[0], 'string'),
      operandOf('semver.compare', 2, args[1], 'string')];
    const versions = texts.map((text, i) => {
      const version = parseVersion(text);
      if (version === null) {
        throw builtinError('semver.compare',
          `operand ${i + 1}: string ${quote(text)} is not a valid SemVer`);
      }
      return version;
    });
    return num(compareVersions(versions[0], versions[1]));
  },
});
