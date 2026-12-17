// L081-semver: semver.is_valid and semver.compare, SemVer 2.0.0 as OPA's internal/semver reads it.
// Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/semver.go and internal/semver/semver.go (builtinSemVerCompare,
// builtinSemVerIsValid, Parse, Version.Compare), copyright The OPA Authors / CoreOS, Inc.,
// Apache License 2.0 (NOTICE.md). One leading "v" is dropped; metadata after the first "+" is
// checked but never compared; a pre-release after the first "-" is dot-separated identifiers of
// [0-9A-Za-z-], numeric ones without a leading zero. Major, minor and patch are int64 numbers
// without sign or leading zero. Comparison is numeric on major/minor/patch, then pre-release:
// a version without one is greater; numeric identifiers compare before alphanumeric ones and
// as int64 (Atoi, an overflow clamping to the maximum), otherwise by byte order, and a longer
// list is greater when the shared identifiers are equal. A bad version is
// "operand N: string <Go-quoted> is not a valid SemVer".

import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { isString } from '../core/value.js';

const MAX_INT64 = 9223372036854775807n;

function allDecimals(s) {
  if (s.length === 0) return false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

function validIdentifier(s) {
  if (s.length === 0) return false;
  for (const part of s.split('.')) {
    if (part.length === 0) return false;
    for (let i = 0; i < part.length; i += 1) {
      const c = part.charCodeAt(i);
      const ok = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 45;
      if (!ok) return false;
    }
  }
  return true;
}

function validPreRelease(pre) {
  for (const id of pre.split('.')) {
    if (id.length > 1 && id[0] === '0' && allDecimals(id)) return false;
  }
  return true;
}

function parseNumeric(s) {
  if (s.length === 0 || s[0] === '+' || s[0] === '-' || (s.length > 1 && s[0] === '0')) return null;
  if (!allDecimals(s)) return null;
  const v = BigInt(s);
  return v > MAX_INT64 ? null : v;
}

function cut(text, ch) {
  const at = text.indexOf(ch);
  if (at < 0) return [text, '', false];
  return [text.slice(0, at), text.slice(at + 1), true];
}

function cutDot(text) {
  return cut(text, '.');
}

function parseVersion(input) {
  let version = input.startsWith('v') ? input.slice(1) : input;
  const [beforeMeta, metadata, hasMeta] = cut(version, '+');
  if (hasMeta && !validIdentifier(metadata)) return null;
  version = beforeMeta;
  const [beforePre, pre, hasPre] = cut(version, '-');
  if (hasPre && (!validIdentifier(pre) || !validPreRelease(pre))) return null;
  version = beforePre;
  let dots = 0;
  for (let i = 0; i < version.length; i += 1) if (version[i] === '.') dots += 1;
  if (dots !== 2) return null;
  const [major, afterMajor] = cutDot(version);
  const [minor, patch] = cutDot(afterMajor);
  const parsed = [parseNumeric(major), parseNumeric(minor), parseNumeric(patch)];
  if (parsed.some((x) => x === null)) return null;
  return { major: parsed[0], minor: parsed[1], patch: parsed[2], pre };
}

function atoiClamped(s) {
  // Go strconv.Atoi on an all-digit string: ParseInt returns the clamped maximum on overflow.
  const v = BigInt(s);
  return v > MAX_INT64 ? MAX_INT64 : v;
}

function compareIdentifier(pa, pb) {
  const aInt = allDecimals(pa);
  const bInt = allDecimals(pb);
  if (aInt !== bInt) return aInt ? -1 : 1;
  if (!aInt) return pa === pb ? 0 : pa > pb ? 1 : -1;
  const x = atoiClamped(pa);
  const y = atoiClamped(pb);
  return x === y ? 0 : x > y ? 1 : -1;
}

function comparePre(a, b) {
  if (a === b) return 0;
  if (a === '') return 1;
  if (b === '') return -1;
  let [pa, ra] = cutDot(a);
  let [pb, rb] = cutDot(b);
  for (;;) {
    if (pa === '' && pb !== '') return -1;
    if (pa !== '' && pb === '') return 1;
    const c = compareIdentifier(pa, pb);
    if (c !== 0) return c;
    if ((ra === '') !== (rb === '')) return ra === '' ? -1 : 1;
    [pa, ra] = cutDot(ra);
    [pb, rb] = cutDot(rb);
  }
}

function compareVersions(a, b) {
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] > b[key]) return 1;
    if (a[key] < b[key]) return -1;
  }
  return comparePre(a.pre, b.pre);
}

function stringArg(name, pos, value) {
  if (!isString(value)) throw operandTypeError(name, pos, value, 'string');
  return value;
}

defineBuiltin('semver.is_valid', {
  fn: ([value]) => isString(value) && parseVersion(value) !== null,
});
defineBuiltin('semver.compare', {
  fn: ([a, b]) => {
    const sa = stringArg('semver.compare', 1, a);
    const sb = stringArg('semver.compare', 2, b);
    const va = parseVersion(sa);
    if (va === null) throw builtinError('semver.compare', `operand 1: string ${quote(sa)} is not a valid SemVer`);
    const vb = parseVersion(sb);
    if (vb === null) throw builtinError('semver.compare', `operand 2: string ${quote(sb)} is not a valid SemVer`);
    return num(String(compareVersions(va, vb)));
  },
});
