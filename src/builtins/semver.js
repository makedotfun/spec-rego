// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA's semver builtins (topdown/semver.go) parse with a strict SemVer 2.0.0 reading: exactly
// major.minor.patch, no leading zeros in the core or in a numeric pre-release identifier, no empty
// pre-release or build identifier, no "v" prefix and no surrounding space. Build metadata is kept
// out of precedence. Pre-release precedence follows SemVer 2.0.0 section 11: a version with a
// pre-release is lower than the same version without one; identifiers compare left to right,
// numeric identifiers numerically and below alphanumeric ones, alphanumeric ones in ASCII order,
// and a shorter list is lower when it is a prefix of the longer.
//
// semver.is_valid answers false for a non-string as well as for an invalid string. semver.compare
// refuses a non-string operand with the usual operand type error, and an invalid string with
// eval_builtin_error `semver.compare: operand <pos>: string "<text>" is not a valid SemVer`,
// checking operand 1 before operand 2.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const IDENT = String.raw`(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)`;
const SEMVER = new RegExp(
  `^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)` +
    `(?:-(${IDENT}(?:\\.${IDENT})*))?` +
    `(?:\\+([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?$`,
);
const MAX_UINT64 = 2n ** 64n - 1n;
const NUMERIC = /^[0-9]+$/;

/** The parsed strict SemVer of `text`, or null when `text` is not one. */
function parseSemver(text) {
  const m = SEMVER.exec(text);
  if (m === null) return null;
  const core = [BigInt(m[1]), BigInt(m[2]), BigInt(m[3])];
  if (core.some((part) => part > MAX_UINT64)) return null;
  return { core, prerelease: m[4] === undefined ? null : m[4].split('.') };
}

/**
 * One pre-release identifier against another: -1, 0 or 1. OPA's parser (Masterminds/semver)
 * reads a numeric identifier with strconv.ParseUint(..., 64): one past uint64 fails that parse
 * and is compared as an alphanumeric identifier instead, in ASCII order and above every numeric
 * one, so two such identifiers order by their text, not by their value.
 */
function compareIdent(a, b) {
  if (a === b) return 0;
  const aNumeric = NUMERIC.test(a) && BigInt(a) <= MAX_UINT64;
  const bNumeric = NUMERIC.test(b) && BigInt(b) <= MAX_UINT64;
  if (aNumeric && bNumeric) return BigInt(a) < BigInt(b) ? -1 : 1;
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return a < b ? -1 : 1;
}

/** The precedence of parsed version `a` against `b`: -1, 0 or 1. Build metadata never counts. */
function compareParsed(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1;
  }
  if (a.prerelease === null || b.prerelease === null) {
    if (a.prerelease === b.prerelease) return 0;
    return a.prerelease === null ? 1 : -1;
  }
  const shared = Math.min(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < shared; i += 1) {
    const order = compareIdent(a.prerelease[i], b.prerelease[i]);
    if (order !== 0) return order;
  }
  if (a.prerelease.length === b.prerelease.length) return 0;
  return a.prerelease.length < b.prerelease.length ? -1 : 1;
}

/** Operand `pos` of semver.compare as a parsed version, or OPA's error for it. */
function versionOperand(pos, value) {
  const text = operandOf('semver.compare', pos, value, 'string');
  const parsed = parseSemver(text);
  if (parsed === null) {
    throw builtinError('semver.compare', `operand ${pos}: string ${quote(text)} is not a valid SemVer`);
  }
  return parsed;
}

defineBuiltin('semver.is_valid', {
  fn: ([x]) => typeof x === 'string' && parseSemver(x) !== null,
});

defineBuiltin('semver.compare', {
  fn: ([a, b]) => num(compareParsed(versionOperand(1, a), versionOperand(2, b))),
});
