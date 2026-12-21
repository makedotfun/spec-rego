// L081-semver: semver.is_valid, semver.compare (DESIGN.md "Leaves").
//
// OPA's semver builtins (topdown/builtins.go) parse with Masterminds/semver's
// StrictNewVersion: a Semantic Versioning 2.0.0 version exactly as the
// specification writes it — three numeric core segments without leading
// zeroes, an optional prerelease of dot-separated identifiers (numeric ones
// without leading zeroes), optional build metadata — and no leading `v` or
// missing segment, which the coercive parser would accept. The core segments
// are uint64 in that library, so a segment past 2^64-1 does not parse.
// semver.is_valid answers false for a non-string as well as for a string that
// does not parse, and never throws. semver.compare requires strings (a wrong
// type is the catalogue's eval_type_error) and throws eval_builtin_error
// naming the operand that does not parse.
//
// Precedence is the specification's item 11: core segments numerically, a
// prerelease below the release, prerelease identifiers left to right with
// numeric identifiers below alphanumeric ones and compared numerically, a
// shorter prerelease below a longer one it prefixes, build metadata ignored.
// One library quirk is kept: a numeric prerelease identifier past uint64
// fails its ParseUint and is compared as text, so "99999999999999999999"
// orders above "100000000000000000000" and counts as alphanumeric against a
// numeric identifier that fits.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const UINT64_MAX = 18446744073709551615n;
const CORE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const IDENTIFIER = /^[0-9A-Za-z-]+$/;
const NUMERIC = /^[0-9]+$/;

// The identifiers of a prerelease or build part, or null when the part is not
// dot-separated non-empty identifiers; a numeric prerelease identifier may
// not carry a leading zero, a build identifier may.
function identifiers(part, prerelease) {
  if (part === undefined) return prerelease ? null : [];
  const ids = part.split('.');
  for (const id of ids) {
    if (!IDENTIFIER.test(id)) return null;
    if (prerelease && NUMERIC.test(id) && id.length > 1 && id.startsWith('0')) return null;
  }
  return ids;
}

// The parsed version {core: [bigint, bigint, bigint], pre: [identifier]}, or
// null when `text` is not a strict SemVer version.
function parse(text) {
  const plus = text.indexOf('+');
  const build = plus === -1 ? undefined : text.slice(plus + 1);
  if (identifiers(build, false) === null) return null;
  const rest = plus === -1 ? text : text.slice(0, plus);
  const dash = rest.indexOf('-');
  const core = CORE.exec(dash === -1 ? rest : rest.slice(0, dash));
  if (core === null) return null;
  const segments = core.slice(1).map((segment) => BigInt(segment));
  if (segments.some((segment) => segment > UINT64_MAX)) return null;
  const pre = dash === -1 ? [] : identifiers(rest.slice(dash + 1), true);
  return pre === null ? null : { core: segments, pre };
}

// The uint64 a numeric identifier parses as, or null for an alphanumeric one
// and for a numeric one past uint64 (the library's ParseUint failing alike).
function numericValue(id) {
  if (!NUMERIC.test(id)) return null;
  const value = BigInt(id);
  return value <= UINT64_MAX ? value : null;
}

function compareIdentifier(a, b) {
  if (a === b) return 0;
  const x = numericValue(a);
  const y = numericValue(b);
  if (x !== null && y !== null) return x < y ? -1 : 1;
  if (x !== null) return -1;
  if (y !== null) return 1;
  return a < b ? -1 : 1;
}

function compare(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1;
  }
  if (a.pre.length === 0 || b.pre.length === 0) {
    if (a.pre.length === b.pre.length) return 0;
    return a.pre.length === 0 ? 1 : -1;
  }
  const shared = Math.min(a.pre.length, b.pre.length);
  for (let i = 0; i < shared; i++) {
    const order = compareIdentifier(a.pre[i], b.pre[i]);
    if (order !== 0) return order;
  }
  if (a.pre.length === b.pre.length) return 0;
  return a.pre.length < b.pre.length ? -1 : 1;
}

function operand(pos, value) {
  const text = operandOf('semver.compare', pos, value, 'string');
  const version = parse(text);
  if (version === null) {
    throw builtinError('semver.compare', `operand ${pos}: string ${JSON.stringify(text)} is not a valid SemVer`);
  }
  return version;
}

defineBuiltin('semver.is_valid', { fn: ([value]) => isString(value) && parse(value) !== null });
defineBuiltin('semver.compare', { fn: ([a, b]) => num(BigInt(compare(operand(1, a), operand(2, b)))) });
