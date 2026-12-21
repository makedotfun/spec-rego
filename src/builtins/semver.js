// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// Strict Semantic Versioning 2.0.0, as OPA v1.23.0 checks it: three numeric core parts without leading
// zeroes, dot-separated prerelease identifiers (numeric ones without leading zeroes), build metadata
// allowed and ignored by comparison. semver.is_valid answers false for a non-string; semver.compare
// refuses an invalid operand with OPA's eval_builtin_error naming the operand.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const IDENT = /^[0-9A-Za-z-]+$/;
const NUMERIC = /^[0-9]+$/;

function validIdent(part, prerelease) {
  if (!IDENT.test(part)) return false;
  if (prerelease && NUMERIC.test(part) && part.length > 1 && part[0] === '0') return false;
  return true;
}

// parse(text): {core: [major, minor, patch] as digit strings, pre: [identifiers]} or null.
function parse(text) {
  const plus = text.indexOf('+');
  const main = plus < 0 ? text : text.slice(0, plus);
  const build = plus < 0 ? null : text.slice(plus + 1);
  if (build !== null && !build.split('.').every((part) => validIdent(part, false))) return null;
  const dash = main.indexOf('-');
  const coreText = dash < 0 ? main : main.slice(0, dash);
  const preText = dash < 0 ? null : main.slice(dash + 1);
  const core = coreText.split('.');
  if (core.length !== 3) return null;
  if (!core.every((part) => NUMERIC.test(part) && (part.length === 1 || part[0] !== '0'))) return null;
  let pre = null;
  if (preText !== null) {
    pre = preText.split('.');
    if (!pre.every((part) => validIdent(part, true))) return null;
  }
  return { core, pre };
}

function compareNumeric(a, b) {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a === b ? 0 : (a < b ? -1 : 1);
}

function comparePre(a, b) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (i >= a.length) return -1;
    if (i >= b.length) return 1;
    const x = a[i];
    const y = b[i];
    if (x === y) continue;
    const xn = NUMERIC.test(x);
    const yn = NUMERIC.test(y);
    if (xn && yn) return compareNumeric(x, y);
    if (xn) return -1;
    if (yn) return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

defineBuiltin('semver.is_valid', {
  fn: ([value]) => isString(value) && parse(value) !== null,
});

defineBuiltin('semver.compare', {
  fn: (args) => {
    const parsed = args.map((value, i) => {
      const text = operandOf('semver.compare', i + 1, value, 'string');
      const result = parse(text);
      if (result === null) {
        throw builtinError('semver.compare', `operand ${i + 1}: string ${JSON.stringify(text)} is not a valid SemVer`);
      }
      return result;
    });
    for (let i = 0; i < 3; i += 1) {
      const order = compareNumeric(parsed[0].core[i], parsed[1].core[i]);
      if (order !== 0) return num(BigInt(order));
    }
    return num(BigInt(comparePre(parsed[0].pre, parsed[1].pre)));
  },
});
