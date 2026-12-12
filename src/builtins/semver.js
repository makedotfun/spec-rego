// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's semver builtins (v1/topdown/semver.go) sit on OPA's own `internal/semver` package (a fork of
// coreos/go-semver), not on Masterminds/semver, so the strictness here is that package's `Parse` and `Compare`,
// not a reading of semver 2.0.0: an optional lowercase `v` is accepted, core numbers are int64 (at most
// 9223372036854775807), a numeric prerelease identifier must not have a leading zero, and a prerelease identifier
// of any size is valid. Every one of those was probed against the OPA v1.23.0 binary before this was written; see
// docs/leaves/L081-semver.md. Two of its quirks are load-bearing here:
//
// - A numeric prerelease identifier is compared through Go's `strconv.Atoi`, which clamps an overflowing value
//   to the largest int64, so two identifiers above that ceiling compare equal (and, when that tie is the last
//   word, OPA's comparison loop never ends — this code returns 0 there instead of hanging).
// - `semver.compare` of an invalid version is an `eval_builtin_error`, not undefined: in non-strict mode the call
//   is undefined, in strict mode the query's answer is the error, with the bad string Go-%q-quoted.
//
// `semver.is_valid` takes any value and answers false for a non-string; `semver.compare` takes two strings. A
// non-string operand of compare is OPA's runtime type error (`semver.compare: operand 1 must be string but got
// number`); compare returns -1, 0 or 1, never a difference, and build metadata never takes part in the comparison.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

/** The largest core number OPA accepts, and the clamp of an overflowing prerelease number: int64's maximum. */
const INT64_MAX = '9223372036854775807';

/**
 * OPA's version grammar (`internal/semver.Parse`): an optional lowercase `v`; three core numbers with no leading
 * zero; an optional prerelease of dot-separated identifiers, each of `[0-9A-Za-z-]`, a purely numeric one with no
 * leading zero; an optional build of dot-separated identifiers of `[0-9A-Za-z-]`, leading zeros allowed. Groups
 * 1-3 are the core, group 4 the prerelease without its `-`, group 5 the build without its `+`.
 */
const VERSION_RE =
  /^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-((?:0|[1-9][0-9]*|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

/** Whether `s` is all digits. */
const NUMERIC_RE = /^[0-9]+$/;

/** The hex digits, for Go's `\xNN` escapes. */
const HEX = '0123456789abcdef';

/** Whether `digits` (no leading zero) fits in an int64. */
function int64Ok(digits) {
  return digits.length < INT64_MAX.length || (digits.length === INT64_MAX.length && digits <= INT64_MAX);
}

/** The parsed version of `text`, or null when it is not one: `{core, pre}` with the core as digit strings and the
 * prerelease as its identifiers, or null for no prerelease. The build is parsed only to be ignored. */
function parseVersion(text) {
  const m = VERSION_RE.exec(text);
  if (m === null) return null;
  if (!int64Ok(m[1]) || !int64Ok(m[2]) || !int64Ok(m[3])) return null;
  return { core: [m[1], m[2], m[3]], pre: m[4] === undefined ? null : m[4].split('.') };
}

/** Two digit strings with no leading zero, numerically: the longer is larger, else the lexicographic order. */
function compareDigits(a, b) {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** The int64-clamped value of a numeric prerelease identifier, as Go's `strconv.Atoi` reads it: an overflowing
 * value is the largest int64, so it ties with that number and beats anything smaller. */
function clampedDigits(digits) {
  if (digits.length > INT64_MAX.length) return INT64_MAX;
  if (digits.length === INT64_MAX.length && digits > INT64_MAX) return INT64_MAX;
  return digits;
}

/** Semver 2.0.0 section 11: a numeric identifier is smaller than an alphanumeric one, numerics compare by value,
 * alphanumerics by ASCII order, and fewer identifiers (a shared prefix) is smaller. */
function comparePrerelease(a, b) {
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i += 1) {
    const x = a[i];
    const y = b[i];
    if (x === y) continue;
    const xNum = NUMERIC_RE.test(x);
    const yNum = NUMERIC_RE.test(y);
    let c;
    if (xNum && yNum) c = compareDigits(clampedDigits(x), clampedDigits(y));
    else if (xNum) c = -1;
    else if (yNum) c = 1;
    else c = x < y ? -1 : 1;
    if (c !== 0) return c;
  }
  if (a.length === b.length) return 0;
  return a.length < b.length ? -1 : 1;
}

/** -1, 0 or 1 for two parsed versions: core first, then a version without a prerelease is larger than one with. */
function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) {
    const c = compareDigits(a.core[i], b.core[i]);
    if (c !== 0) return c;
  }
  if (a.pre === null && b.pre === null) return 0;
  if (a.pre === null) return 1;
  if (b.pre === null) return -1;
  return comparePrerelease(a.pre, b.pre);
}

/** `s` double-quoted as Go's `%q` writes it: the escapes OPA's error message uses for the bad version string. */
function goQuote(s) {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code === 0x07) out += '\\a';
    else if (code === 0x08) out += '\\b';
    else if (code === 0x0c) out += '\\f';
    else if (code === 0x0b) out += '\\v';
    else if (code < 0x20 || code === 0x7f) out += `\\x${HEX[code >> 4]}${HEX[code & 15]}`;
    else if (code >= 0x80 && code <= 0x9f) out += `\\u00${HEX[code >> 4]}${HEX[code & 15]}`;
    else out += ch;
  }
  return `${out}"`;
}

defineBuiltin('semver.is_valid', {
  fn: ([value]) => typeof value === 'string' && parseVersion(value) !== null,
});

defineBuiltin('semver.compare', {
  fn: ([a, b]) => {
    const left = operandOf('semver.compare', 1, a, 'string');
    const right = operandOf('semver.compare', 2, b, 'string');
    const va = parseVersion(left);
    if (va === null) {
      throw builtinError('semver.compare', `operand 1: string ${goQuote(left)} is not a valid SemVer`);
    }
    const vb = parseVersion(right);
    if (vb === null) {
      throw builtinError('semver.compare', `operand 2: string ${goQuote(right)} is not a valid SemVer`);
    }
    return num(compareVersions(va, vb));
  },
});
