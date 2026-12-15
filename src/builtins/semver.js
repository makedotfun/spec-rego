// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// Strict Semantic Versioning 2.0.0, as OPA's builtin parses it: MAJOR.MINOR.PATCH with no leading zeros
// (and no leading "v"), an optional prerelease of dot-separated alphanumeric/hyphen identifiers (a purely
// numeric one has no leading zero), and optional build metadata of dot-separated alphanumeric/hyphen
// identifiers (leading zeros allowed there). The core numbers fit a uint64, as the Go parser OPA uses
// reads them. Precedence compares the core numbers, then prerelease over no prerelease (a prerelease is
// lower), then identifiers left to right: numeric identifiers compare as numbers and below alphanumeric
// ones, alphanumeric ones in ASCII order, and a shorter identifier list below a longer one it prefixes.
// A numeric identifier too large for a uint64 compares as an alphanumeric one, as that parser's
// comparison does. Build metadata never counts. semver.is_valid takes any value and answers false for a
// non-string; semver.compare's invalid version is an eval_builtin_error naming the operand.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { isString } from '../core/value.js';

const CORE = '(0|[1-9][0-9]*)';
const PRERELEASE_ID = '(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)';
const BUILD_ID = '[0-9A-Za-z-]+';
const SEMVER = new RegExp(
  `^${CORE}\\.${CORE}\\.${CORE}(?:-(${PRERELEASE_ID}(?:\\.${PRERELEASE_ID})*))?(?:\\+${BUILD_ID}(?:\\.${BUILD_ID})*)?$`,
);
const MAX_UINT64 = 2n ** 64n - 1n;
const NUMERIC = /^[0-9]+$/;

// The parsed version {core: [bigint, bigint, bigint], prerelease: [identifier] | null}, or null if invalid.
function parse(s) {
  const m = SEMVER.exec(s);
  if (m === null) return null;
  const core = [BigInt(m[1]), BigInt(m[2]), BigInt(m[3])];
  if (core.some((n) => n > MAX_UINT64)) return null;
  return { core, prerelease: m[4] === undefined ? null : m[4].split('.') };
}

const sign = (n) => (n < 0 ? -1 : n > 0 ? 1 : 0);

// One prerelease identifier against another: numeric (fitting a uint64) below alphanumeric.
function compareIdentifier(a, b) {
  if (a === b) return 0;
  const aNumeric = NUMERIC.test(a) && BigInt(a) <= MAX_UINT64;
  const bNumeric = NUMERIC.test(b) && BigInt(b) <= MAX_UINT64;
  if (aNumeric && bNumeric) return BigInt(a) < BigInt(b) ? -1 : 1;
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return a < b ? -1 : 1;
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1;
  }
  if (a.prerelease === null || b.prerelease === null) {
    return sign((a.prerelease === null) - (b.prerelease === null));
  }
  const len = Math.min(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i++) {
    const c = compareIdentifier(a.prerelease[i], b.prerelease[i]);
    if (c !== 0) return c;
  }
  return sign(a.prerelease.length - b.prerelease.length);
}

function compare([a, b]) {
  operandOf('semver.compare', 1, a, 'string');
  operandOf('semver.compare', 2, b, 'string');
  const va = parse(a);
  if (va === null) throw builtinError('semver.compare', `operand 1: string ${quote(a)} is not a valid SemVer`);
  const vb = parse(b);
  if (vb === null) throw builtinError('semver.compare', `operand 2: string ${quote(b)} is not a valid SemVer`);
  return num(compareVersions(va, vb));
}

defineBuiltin('semver.is_valid', { fn: ([x]) => isString(x) && parse(x) !== null });
defineBuiltin('semver.compare', { fn: compare });
