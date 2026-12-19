// Semantic Versioning builtins, following OPA. A version is
// MAJOR.MINOR.PATCH[-PRERELEASE][+BUILD] with an optional leading "v".
// Numeric core components have no leading zeroes and fit in a signed 64-bit
// integer; prerelease and build identifiers are non-empty dot-separated
// [0-9A-Za-z-] runs, and a numeric prerelease identifier has no leading
// zeroes. Precedence follows SemVer section 11; build metadata is ignored.

import { defineBuiltin } from '../core/registry.js';
import { operandOf, builtinError } from '../core/operands.js';
import { num } from '../core/number.js';

const MAX_CORE = '9223372036854775807';
const IDENTIFIER = /^[0-9A-Za-z-]+$/;
const DIGITS = /^[0-9]+$/;

/** Whether `s` is a numeric component without leading zeroes. */
function isPlainNumber(s) {
  return DIGITS.test(s) && (s.length === 1 || s[0] !== '0');
}

/** The identifiers of a prerelease or build part, or null if malformed. */
function identifiers(part, numericPlain) {
  if (part === '') return null;
  const ids = part.split('.');
  for (const id of ids) {
    if (!IDENTIFIER.test(id)) return null;
    if (numericPlain && DIGITS.test(id) && !isPlainNumber(id)) return null;
  }
  return ids;
}

/**
 * The parsed version {core, prerelease} of `s`, or null if `s` is not a
 * valid semantic version. Core components stay digit strings so comparison
 * is exact past double precision.
 */
function parseVersion(s) {
  let rest = s.startsWith('v') ? s.slice(1) : s;
  const plus = rest.indexOf('+');
  if (plus >= 0) {
    if (identifiers(rest.slice(plus + 1), false) === null) return null;
    rest = rest.slice(0, plus);
  }
  let prerelease = null;
  const dash = rest.indexOf('-');
  if (dash >= 0) {
    prerelease = identifiers(rest.slice(dash + 1), true);
    if (prerelease === null) return null;
    rest = rest.slice(0, dash);
  }
  const core = rest.split('.');
  if (core.length !== 3) return null;
  for (const part of core) {
    if (!isPlainNumber(part)) return null;
    if (part.length > MAX_CORE.length) return null;
    if (part.length === MAX_CORE.length && part > MAX_CORE) return null;
  }
  return { core, prerelease };
}

/** -1, 0 or 1 comparing two digit strings without leading zeroes. */
function compareDigits(a, b) {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** -1, 0 or 1 comparing two prerelease identifier lists (null: a release). */
function comparePrerelease(a, b) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i++) {
    if (a[i] === b[i]) continue;
    const aNumeric = DIGITS.test(a[i]);
    const bNumeric = DIGITS.test(b[i]);
    if (aNumeric && bNumeric) return compareDigits(a[i], b[i]);
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a[i] < b[i] ? -1 : 1;
  }
  if (a.length === b.length) return 0;
  return a.length < b.length ? -1 : 1;
}

/** -1, 0 or 1 as parsed version `a` precedes, equals or follows `b`. */
function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) {
    const order = compareDigits(a.core[i], b.core[i]);
    if (order !== 0) return order;
  }
  return comparePrerelease(a.prerelease, b.prerelease);
}

defineBuiltin('semver.is_valid', {
  fn: ([value]) => typeof value === 'string' && parseVersion(value) !== null,
});

defineBuiltin('semver.compare', {
  fn: (args) => {
    const texts = [
      operandOf('semver.compare', 1, args[0], 'string'),
      operandOf('semver.compare', 2, args[1], 'string'),
    ];
    const parsed = texts.map((text) => parseVersion(text));
    for (let i = 0; i < 2; i++) {
      if (parsed[i] === null) {
        throw builtinError('semver.compare', `invalid semantic version: ${texts[i]}`);
      }
    }
    return num(compareVersions(parsed[0], parsed[1]));
  },
});
