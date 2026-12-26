// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// Matches OPA v1.23.0 (v1/topdown/semver.go over internal/semver/semver.go, a strict SemVer 2.0.0 reader): a
// version is a leading "v", three core numbers, an optional "-pre" section and an optional "+meta" section.
// The corners a quick port gets wrong:
//
// - only a lowercase "v" is dropped, once; "V1.2.3" and "vv1.2.3" have no valid major number;
// - the text is cut at its first "+" for metadata, and only the part before it at its first "-" for pre-release,
//   so "1.2.3+a-b" is valid, "1.2.3+a+b" is not (metadata allows neither "+" nor an empty identifier);
// - metadata and pre-release identifiers are [0-9A-Za-z-]+ joined by single dots; metadata may keep leading
//   zeroes ("1.2.3+01"), a pre-release identifier that is all digits may not ("1.2.3-0a" is fine, "1.2.3-01" is not);
// - each core number is a non-empty all-digit decimal with no leading zero and at most 9223372036854775807;
// - comparing pre-release identifiers: all-digit ones rank below the rest, and Go's strconv.Atoi reads them, so
//   an all-digit identifier past the int64 range clamps to 9223372036854775807 and may compare equal to it;
//   metadata has no say in the order.
//
// A wrong operand type is OPA's ordinary operand error. semver.is_valid's declaration takes any, and OPA answers
// false for a non-string rather than erroring; semver.compare rejects a bad string as a builtin error, naming the
// operand position and the string in Go's quoted form.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const MAX_I64 = 9223372036854775807n;
const DIGITS = /^[0-9]+$/;
const IDENTIFIERS = /^[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*$/;

/** Go's strings.Cut: the text before the first `sep`, the text from after it, and whether `sep` was found. */
function cut(text, sep) {
  const at = text.indexOf(sep);
  return at < 0 ? [text, '', false] : [text.slice(0, at), text.slice(at + sep.length), true];
}

/** Whether an identifier is all digits with a leading zero (a numeric pre-release identifier out of spec). */
const leadingZero = (id) => id.length > 1 && id[0] === '0' && DIGITS.test(id);

/** A core number as Go's parseNumeric reads it, or null: digits, no leading zero, within the signed 64-bit range. */
function coreNumber(text) {
  if (text === '' || !DIGITS.test(text) || (text.length > 1 && text[0] === '0')) return null;
  const value = BigInt(text);
  return value > MAX_I64 ? null : value;
}

/** The parsed version {major, minor, patch, pre}, or null: its metadata is checked but never kept. */
function parseVersion(text) {
  const body = text.startsWith('v') ? text.slice(1) : text;
  const [beforeMeta, metadata, metaCut] = cut(body, '+');
  if (metaCut && !IDENTIFIERS.test(metadata)) return null;
  const [core, pre, preCut] = cut(beforeMeta, '-');
  if (preCut && (!IDENTIFIERS.test(pre) || pre.split('.').some(leadingZero))) return null;
  const fields = core.split('.');
  if (fields.length !== 3) return null;
  const [major, minor, patch] = fields.map(coreNumber);
  if (major === null || minor === null || patch === null) return null;
  return { major, minor, patch, pre };
}

/** Go's strconv.Atoi on an all-digit string: the exact integer inside int64, the int64 maximum for anything past. */
function atoiClamped(digits) {
  const value = BigInt(digits);
  return value > MAX_I64 ? MAX_I64 : value;
}

/** One pre-release identifier against another: -1, 0 or 1 by SemVer item 11 and Go's Atoi comparison. */
function compareIdentifier(left, right) {
  const leftNumeric = DIGITS.test(left);
  const rightNumeric = DIGITS.test(right);
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
  if (!leftNumeric) return left === right ? 0 : (left < right ? -1 : 1);
  const a = atoiClamped(left);
  const b = atoiClamped(right);
  return a === b ? 0 : (a < b ? -1 : 1);
}

/** The pre-release sections: field by field on dots, an absent section ranking above every present one. */
function comparePre(left, right) {
  if (left === right) return 0;
  if (left === '') return 1;
  if (right === '') return -1;
  let [a, aRest] = cut(left, '.');
  let [b, bRest] = cut(right, '.');
  for (;;) {
    const order = compareIdentifier(a, b);
    if (order !== 0) return order;
    if (aRest === '' && bRest === '') return 0;
    if (aRest === '') return -1;
    if (bRest === '') return 1;
    [a, aRest] = cut(aRest, '.');
    [b, bRest] = cut(bRest, '.');
  }
}

/** Two parsed versions in OPA's order: major, minor, patch, then pre-release. */
function compareVersions(left, right) {
  for (const field of ['major', 'minor', 'patch']) {
    if (left[field] !== right[field]) return left[field] < right[field] ? -1 : 1;
  }
  return comparePre(left.pre, right.pre);
}

/** The builtin error for a string operand that does not parse: `operand <pos>: string "<text>" is not a valid SemVer`. */
function invalidVersion(pos, text) {
  return builtinError('semver.compare', `operand ${pos}: string ${quote(text)} is not a valid SemVer`);
}

defineBuiltin('semver.is_valid', {
  fn: ([value]) => typeof value === 'string' && parseVersion(value) !== null,
});

defineBuiltin('semver.compare', {
  fn: (args) => {
    const leftText = operandOf('semver.compare', 1, args[0], 'string');
    const rightText = operandOf('semver.compare', 2, args[1], 'string');
    const left = parseVersion(leftText);
    if (left === null) throw invalidVersion(1, leftText);
    const right = parseVersion(rightText);
    if (right === null) throw invalidVersion(2, rightText);
    return num(compareVersions(left, right));
  },
});
