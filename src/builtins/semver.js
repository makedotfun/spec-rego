// L081-semver: semver.is_valid, semver.compare. Its row is in DESIGN.md "Leaves".
//
// OPA's semver builtins (topdown/builtins.go: builtinSemVerIsValid, builtinSemVerCompare) follow Semantic
// Versioning 2.0.0 strictly: three numeric components with no leading zeros, dot-separated pre-release
// identifiers (numeric ones with no leading zeros, alphanumeric ones of [0-9A-Za-z-]), and build metadata of
// dot-separated [0-9A-Za-z-] identifiers (leading zeros allowed), ignored in precedence. is_valid's operand is
// `any` in the catalogue, so a non-string is simply false. compare refuses an invalid operand with
// eval_builtin_error `semver.compare: operand <pos>: string "<text>" is not a valid SemVer`.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const IDENT = '(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)';
const SEMVER = new RegExp(
  `^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)`
  + `(?:-(${IDENT}(?:\\.${IDENT})*))?(?:\\+([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?$`,
);

// The parsed version {core: [bigint, bigint, bigint], pre: [identifier, ...] | null}, or null when invalid.
function parse(text) {
  const m = SEMVER.exec(text);
  if (m === null) return null;
  return {
    core: [BigInt(m[1]), BigInt(m[2]), BigInt(m[3])],
    pre: m[4] === undefined ? null : m[4].split('.'),
  };
}

const NUMERIC = /^[0-9]+$/;

function comparePre(a, b) {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] === b[i]) continue;
    const an = NUMERIC.test(a[i]);
    const bn = NUMERIC.test(b[i]);
    if (an && bn) return BigInt(a[i]) < BigInt(b[i]) ? -1 : 1;
    if (an !== bn) return an ? -1 : 1;
    return a[i] < b[i] ? -1 : 1;
  }
  return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
}

defineBuiltin('semver.is_valid', { fn: ([v]) => isString(v) && parse(v) !== null });

defineBuiltin('semver.compare', {
  fn: ([a, b]) => {
    const parsed = [a, b].map((v, i) => {
      operandOf('semver.compare', i + 1, v, 'string');
      const p = parse(v);
      if (p === null) {
        throw builtinError('semver.compare', `operand ${i + 1}: string ${JSON.stringify(v)} is not a valid SemVer`);
      }
      return p;
    });
    for (let i = 0; i < 3; i += 1) {
      if (parsed[0].core[i] !== parsed[1].core[i]) return num(parsed[0].core[i] < parsed[1].core[i] ? -1 : 1);
    }
    return num(comparePre(parsed[0].pre, parsed[1].pre));
  },
});
