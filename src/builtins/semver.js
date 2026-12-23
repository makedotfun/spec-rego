// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's internal/semver Parse, letter for letter: an optional leading "v", then
// major.minor.patch of int64 numeric identifiers with no sign and no leading zero, an optional
// "-prerelease" and "+metadata" of dot-separated [0-9A-Za-z-] identifiers (numeric prerelease
// identifiers also free of leading zeroes). Metadata is cut first, so a "-" inside metadata is
// metadata. semver.is_valid answers false for every non-string and every unparsable string and
// never throws. semver.compare throws eval_type_error for a non-string operand and
// eval_builtin_error `operand <pos>: string <text> is not a valid SemVer` for an unparsable one;
// otherwise SemVer section 11 precedence, metadata ignored, numeric prerelease identifiers by
// value (OPA reads them with strconv.Atoi, so one past int64 reads as 0).

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

const META = /^[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*$/;
const INT64_MAX = 9223372036854775807n;

function numeric(text) {
  if (text === '' || text[0] === '+' || text[0] === '-') return null;
  if (text.length > 1 && text[0] === '0') return null;
  if (!/^[0-9]+$/.test(text)) return null;
  const value = BigInt(text);
  return value <= INT64_MAX ? value : null;
}

function validPreRelease(pre) {
  return pre.split('.').every((id) => !(id.length > 1 && id[0] === '0' && /^[0-9]+$/.test(id)));
}

function parse(text) {
  let rest = text.startsWith('v') ? text.slice(1) : text;
  const plus = rest.indexOf('+');
  if (plus >= 0) {
    if (!META.test(rest.slice(plus + 1))) return null;
    rest = rest.slice(0, plus);
  }
  let pre = '';
  const dash = rest.indexOf('-');
  if (dash >= 0) {
    pre = rest.slice(dash + 1);
    if (!META.test(pre) || !validPreRelease(pre)) return null;
    rest = rest.slice(0, dash);
  }
  const parts = rest.split('.');
  if (parts.length !== 3) return null;
  const core = parts.map(numeric);
  if (core.includes(null)) return null;
  return { core, pre };
}

function comparePre(a, b) {
  if (a === b) return 0;
  if (a === '') return 1;
  if (b === '') return -1;
  const as = a.split('.');
  const bs = b.split('.');
  for (let i = 0; i < Math.max(as.length, bs.length); i += 1) {
    if (i >= as.length) return -1;
    if (i >= bs.length) return 1;
    const x = as[i];
    const y = bs[i];
    const xNum = /^[0-9]+$/.test(x);
    const yNum = /^[0-9]+$/.test(y);
    if (xNum && !yNum) return -1;
    if (!xNum && yNum) return 1;
    if (xNum && yNum) {
      const xv = BigInt(x) <= INT64_MAX ? BigInt(x) : 0n;
      const yv = BigInt(y) <= INT64_MAX ? BigInt(y) : 0n;
      if (xv !== yv) return xv > yv ? 1 : -1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

defineBuiltin('semver.is_valid', {
  fn: ([v]) => typeName(v) === 'string' && parse(v) !== null,
});

defineBuiltin('semver.compare', {
  fn: ([a, b]) => {
    const left = operandOf('semver.compare', 1, a, 'string');
    const right = operandOf('semver.compare', 2, b, 'string');
    const va = parse(left);
    if (va === null) {
      throw builtinError('semver.compare', `operand 1: string ${left} is not a valid SemVer`);
    }
    const vb = parse(right);
    if (vb === null) {
      throw builtinError('semver.compare', `operand 2: string ${right} is not a valid SemVer`);
    }
    for (let i = 0; i < 3; i += 1) {
      if (va.core[i] !== vb.core[i]) return num(va.core[i] > vb.core[i] ? 1 : -1);
    }
    return num(comparePre(va.pre, vb.pre));
  },
});
