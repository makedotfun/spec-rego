// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA does not use Masterminds/semver or golang.org/x/mod/semver here: its internal/semver package, derived from
// coreos/go-semver, parses a version by splitting off the build metadata at the first '+', the pre-release at the
// first '-' before it, and the core at its two dots, reading each core number as a signed 64-bit integer. So a
// leading 'v' is invalid (it is no digit), a core number past int64 is invalid, and the pre-release and metadata
// sections are otherwise unchecked text: characters outside [0-9A-Za-z-], empty dot-separated identifiers and a
// further '+' in the metadata all pass. What OPA v1.21 added (#9004) is the strictness the examples pin down: no
// leading zero in a core number or in an all-digit pre-release identifier, and neither section may be present but
// empty. Build metadata may carry leading zeroes and never figures in precedence. Pre-release precedence is
// SemVer's: a release outranks its pre-releases, identifiers compare left to right, an identifier Go's Atoi reads
// (an optionally signed integer in int64 range, so a huge digit string is not one) is numeric, ranks below a
// non-numeric one and compares by value, other identifiers compare as Go strings do, by code point, and the
// longer identifier list outranks a prefix of itself. semver.is_valid answers false for every non-string and for
// every string this parse refuses; semver.compare refuses a non-string operand as a type error and an unparsable
// one as a builtin error naming the operand.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const INT64_MAX = 9223372036854775807n;
const INT64_MIN = -9223372036854775808n;
const DIGITS = /^[0-9]+$/;
const SIGNED_DIGITS = /^-?[0-9]+$/;

// The parsed version {core, pre} of `s` (core three BigInts, pre the pre-release text or null), or null when OPA's
// parse refuses it: an empty metadata or pre-release section, a core that is not three dot-separated integers
// without leading zeroes in int64 range, or an all-digit pre-release identifier with a leading zero.
function parseVersion(s) {
  let rest = s;
  const plus = rest.indexOf('+');
  if (plus >= 0) {
    if (plus === rest.length - 1) return null;
    rest = rest.slice(0, plus);
  }
  let pre = null;
  const hyphen = rest.indexOf('-');
  if (hyphen >= 0) {
    pre = rest.slice(hyphen + 1);
    if (pre === '') return null;
    rest = rest.slice(0, hyphen);
  }
  const parts = rest.split('.');
  if (parts.length !== 3) return null;
  const core = [];
  for (const part of parts) {
    if (!DIGITS.test(part) || (part.length > 1 && part[0] === '0')) return null;
    const value = BigInt(part);
    if (value > INT64_MAX) return null;
    core.push(value);
  }
  if (pre !== null) {
    for (const id of pre.split('.')) {
      if (id.length > 1 && id[0] === '0' && DIGITS.test(id)) return null;
    }
  }
  return { core, pre };
}

// The int64 value of a pre-release identifier Go's Atoi would read, or null when it would not: no sign but '-'
// (a '+' would have started the metadata), digits only, and in range.
function numericId(id) {
  if (!SIGNED_DIGITS.test(id)) return null;
  const value = BigInt(id);
  return value >= INT64_MIN && value <= INT64_MAX ? value : null;
}

// Go's string order: by code point, which is UTF-8 byte order, not UTF-16 code unit order.
function compareText(a, b) {
  const ai = a[Symbol.iterator]();
  const bi = b[Symbol.iterator]();
  for (;;) {
    const x = ai.next();
    const y = bi.next();
    if (x.done || y.done) return x.done === y.done ? 0 : x.done ? -1 : 1;
    const d = x.value.codePointAt(0) - y.value.codePointAt(0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
}

function compareId(a, b) {
  if (a === b) return 0;
  const an = numericId(a);
  const bn = numericId(b);
  if (an !== null && bn !== null && an !== bn) return an < bn ? -1 : 1;
  if (an !== null) return -1;
  if (bn !== null) return 1;
  return compareText(a, b);
}

function comparePre(a, b) {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  const as = a.split('.');
  const bs = b.split('.');
  for (let i = 0; i < Math.min(as.length, bs.length); i += 1) {
    const d = compareId(as[i], bs[i]);
    if (d !== 0) return d;
  }
  if (as.length === bs.length) return 0;
  return as.length < bs.length ? -1 : 1;
}

function semverIsValid([arg]) {
  return typeof arg === 'string' && parseVersion(arg) !== null;
}

function semverCompare([a, b]) {
  const name = 'semver.compare';
  const texts = [operandOf(name, 1, a, 'string'), operandOf(name, 2, b, 'string')];
  const versions = texts.map((text, i) => {
    const parsed = parseVersion(text);
    if (parsed === null) {
      throw builtinError(name, `operand ${i + 1}: string ${quote(text)} is not a valid SemVer`);
    }
    return parsed;
  });
  for (let i = 0; i < 3; i += 1) {
    if (versions[0].core[i] !== versions[1].core[i]) {
      return num(versions[0].core[i] < versions[1].core[i] ? -1 : 1);
    }
  }
  return num(comparePre(versions[0].pre, versions[1].pre));
}

defineBuiltin('semver.is_valid', { fn: semverIsValid });
defineBuiltin('semver.compare', { fn: semverCompare });
