// L081-semver: semver.is_valid, semver.compare (OPA v1.23.0, strict SemVer 2.0.0, optional leading v).
import { operandOf, builtinError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoNumber } from '../core/number.js';

const RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

const INT64_MAX = 9223372036854775807n;
function parse(s) {
  const m = RE.exec(s);
  if (!m) return null;
  const core = [BigInt(m[1]), BigInt(m[2]), BigInt(m[3])];
  if (core.some((n) => n > INT64_MAX)) return null; // OPA parses core into int64
  return { core, pre: m[4] ? m[4].split('.') : null };
}

function comparePre(a, b) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i >= a.length) return -1;
    if (i >= b.length) return 1;
    const x = a[i], y = b[i];
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) { const cap = (v) => (BigInt(v) > INT64_MAX ? INT64_MAX : BigInt(v)); const d = cap(x) - cap(y); if (d !== 0n) return d < 0n ? -1 : 1; }
    else if (xn) return -1;
    else if (yn) return 1;
    else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

defineBuiltin('semver.is_valid', {
  fn: (args) => typeof args[0] === 'string' && parse(args[0]) !== null,
});

defineBuiltin('semver.compare', {
  fn: (args) => {
    const a = operandOf('semver.compare', 1, args[0], 'string');
    const b = operandOf('semver.compare', 2, args[1], 'string');
    const pa = parse(a), pb = parse(b);
    if (!pa) throw builtinError('semver.compare', `operand 1: string ${JSON.stringify(a)} is not a valid SemVer`);
    if (!pb) throw builtinError('semver.compare', `operand 2: string ${JSON.stringify(b)} is not a valid SemVer`);
    for (let i = 0; i < 3; i++) {
      if (pa.core[i] !== pb.core[i]) return new RegoNumber(pa.core[i] < pb.core[i] ? '-1' : '1');
    }
    return new RegoNumber(String(comparePre(pa.pre, pb.pre)));
  },
});
