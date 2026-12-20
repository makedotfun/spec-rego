// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// Strict Semantic Versioning 2.0.0, as OPA v1.23.0 checks it: three numeric core parts with no
// leading zeroes, an optional pre-release of dot-separated identifiers (numeric ones without
// leading zeroes, alphanumeric ones of [0-9A-Za-z-]), and optional build metadata of dot-separated
// [0-9A-Za-z-] identifiers (leading zeroes allowed, ignored when comparing). semver.is_valid
// answers false for a non-string too, never throwing; semver.compare throws eval_builtin_error
// naming the first operand that is not a valid SemVer, and otherwise answers -1, 0 or 1 by
// SemVer precedence: core parts numerically, a pre-release below the release, pre-release
// identifiers left to right (numeric below alphanumeric, numeric by value, alphanumeric in ASCII
// order, the shorter list below the longer when it is a prefix).

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const CORE = '(0|[1-9]\\d*)';
const PRE_ID = '(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)';
const SEMVER = new RegExp(
  `^${CORE}\\.${CORE}\\.${CORE}(?:-(${PRE_ID}(?:\\.${PRE_ID})*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$`,
);

/** The parsed SemVer {core: [BigInt, BigInt, BigInt], pre: [identifier]} of `text`, or null. */
function parse(text) {
  const m = SEMVER.exec(text);
  if (m === null) return null;
  return { core: [BigInt(m[1]), BigInt(m[2]), BigInt(m[3])], pre: m[4] === undefined ? null : m[4].split('.') };
}

const NUMERIC = /^\d+$/;

/** SemVer precedence of two parsed versions: -1, 0 or 1. Build metadata never reaches here. */
function compareParsed(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1;
  }
  if (a.pre === null || b.pre === null) {
    if (a.pre === b.pre) return 0;
    return a.pre === null ? 1 : -1;
  }
  const shared = Math.min(a.pre.length, b.pre.length);
  for (let i = 0; i < shared; i += 1) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === y) continue;
    const xNum = NUMERIC.test(x);
    const yNum = NUMERIC.test(y);
    if (xNum && yNum) return BigInt(x) < BigInt(y) ? -1 : 1;
    if (xNum !== yNum) return xNum ? -1 : 1;
    return x < y ? -1 : 1;
  }
  if (a.pre.length === b.pre.length) return 0;
  return a.pre.length < b.pre.length ? -1 : 1;
}

function compare(args) {
  const parsed = args.map((value, i) => {
    const text = operandOf('semver.compare', i + 1, value, 'string');
    const version = parse(text);
    if (version === null) {
      throw builtinError('semver.compare', `operand ${i + 1}: string ${JSON.stringify(text)} is not a valid SemVer`);
    }
    return version;
  });
  return num(BigInt(compareParsed(parsed[0], parsed[1])));
}

defineBuiltin('semver.is_valid', { fn: ([value]) => isString(value) && parse(value) !== null });
defineBuiltin('semver.compare', { fn: compare });
