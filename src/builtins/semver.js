// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA's semver builtins follow Semantic Versioning 2.0.0: no leading zeroes in the core or in a numeric
// pre-release identifier, build metadata ignored when comparing, and a pre-release sorting before the
// release it precedes.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-((?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

function parse(text) {
  if (!isString(text)) return null;
  const match = SEMVER.exec(text);
  if (match === null) return null;
  return {
    core: [BigInt(match[1]), BigInt(match[2]), BigInt(match[3])],
    pre: match[4] === undefined ? null : match[4].split('.'),
  };
}

function comparePre(a, b) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    const aNum = /^[0-9]+$/.test(a[i]);
    const bNum = /^[0-9]+$/.test(b[i]);
    if (aNum && bNum) {
      const diff = BigInt(a[i]) - BigInt(b[i]);
      if (diff !== 0n) return diff < 0n ? -1 : 1;
    } else if (aNum !== bNum) return aNum ? -1 : 1;
    else if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

defineBuiltin('semver.is_valid', { fn: ([text]) => parse(text) !== null });

defineBuiltin('semver.compare', {
  fn: ([left, right]) => {
    operandOf('semver.compare', 1, left, 'string');
    operandOf('semver.compare', 2, right, 'string');
    const a = parse(left);
    if (a === null) throw builtinError('semver.compare', `operand 1: string ${JSON.stringify(left)} is not a valid SemVer`);
    const b = parse(right);
    if (b === null) throw builtinError('semver.compare', `operand 2: string ${JSON.stringify(right)} is not a valid SemVer`);
    for (let i = 0; i < 3; i++) {
      if (a.core[i] !== b.core[i]) return num(a.core[i] < b.core[i] ? -1 : 1);
    }
    return num(comparePre(a.pre, b.pre));
  },
});
