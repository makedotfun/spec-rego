// L061-sprintf: sprintf(format, values), OPA v1.23.0 over Go's fmt.Sprintf. OPA converts each
// value first: a float-text number becomes float64 (its text when that overflows or underflows),
// an integer-text number int64 or *big.Int, a string itself, and every other value (boolean,
// null, array, object, set) its Rego text as a plain string. So %s of true is "true", %t of
// true is %!t(string=true), and %v of a composite is its Rego text. The format then runs
// through Go's doPrintf: flags, width, precision, [n] indexes, * operands, and Go's error
// forms (%!verb(type=value), %!verb(MISSING), %!verb(BADINDEX), %!(BADWIDTH), %!(BADPREC),
// %!(NOVERB), %!(EXTRA ...)) in place of failures.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { isNumber } from '../core/value.js';
import { fmtBig, fmtFloat, fmtInt64 } from './sprintf/num.js';
import { fmtString, padStr, runes } from './sprintf/str.js';

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/** A Rego value as the Go argument OPA passes to fmt.Sprintf: {kind, value}. */
function convert(v) {
  if (typeof v === 'string') return { kind: 'string', value: v };
  if (!isNumber(v)) return { kind: 'string', value: textOf(v) };
  const text = v.text;
  if (/[.eE]/.test(text)) {
    const f = Number(text);
    const nonzero = /[1-9]/.test(text.split(/[eE]/)[0]);
    if (Number.isFinite(f) && !(f === 0 && nonzero)) return { kind: 'float64', value: f };
    return { kind: 'string', value: text };
  }
  const n = BigInt(text);
  return n >= INT64_MIN && n <= INT64_MAX ? { kind: 'int64', value: n } : { kind: 'big', value: n };
}

const typeName = (arg) => (arg.kind === 'big' ? '*big.Int' : arg.kind);

/** One argument under one verb and spec, Go's printArg; bad verbs render %!verb(type=value). */
function render(arg, verb, spec) {
  if (verb === 'T') return padStr(truncateType(typeName(arg), spec), spec);
  if (verb === 'p' && arg.kind === 'big') return padStr('0x0', spec);
  let out = null;
  if (arg.kind === 'string') out = fmtString(arg.value, verb, spec);
  else if (arg.kind === 'int64') out = fmtInt64(arg.value, verb, spec);
  else if (arg.kind === 'float64') out = fmtFloat(arg.value, verb, spec);
  else if (verb !== 'w') out = fmtBig(arg.value, verb, spec);
  if (out !== null) return out;
  // Go's badVerb prints the value with %v under the same flags, width and precision.
  const vSpec = verb === 'w' ? spec : { ...spec, sharpV: false, plusV: false };
  const shown = arg.kind === 'big' ? String(arg.value) : render(arg, 'v', vSpec);
  return `%!${verb}(${typeName(arg)}=${shown})`;
}

function truncateType(s, spec) {
  if (!spec.precP) return s;
  const rs = runes(s);
  return rs.length <= spec.prec ? s : rs.slice(0, spec.prec).join('');
}

const blankSpec = () => ({
  minus: false, plus: false, sharp: false, space: false, zero: false,
  wid: 0, widP: false, prec: 0, precP: false, sharpV: false, plusV: false,
});

/** Go's parsenum: digits at format[start:end]; a value past 1e6 mid-scan consumes the rest. */
function parsenum(format, start, end) {
  if (start >= end) return { num: 0, isnum: false, next: end };
  let num = 0;
  let isnum = false;
  let i = start;
  for (; i < end && format[i] >= '0' && format[i] <= '9'; i++) {
    if (num > 1000000) return { num: 0, isnum: false, next: end };
    num = num * 10 + (format.charCodeAt(i) - 48);
    isnum = true;
  }
  return { num, isnum, next: i };
}

/** Go's parseArgNumber on format[i:] where format[i] is '[': {index, width, ok}. */
function parseArgNumber(format, i) {
  const rest = format.slice(i);
  if (rest.length < 3) return { index: 0, width: 1, ok: false };
  for (let j = 1; j < rest.length; j++) {
    if (rest[j] === ']') {
      const p = parsenum(rest, 1, j);
      if (!p.isnum || p.next !== j) return { index: 0, width: j + 1, ok: false };
      return { index: p.num - 1, width: j + 1, ok: true };
    }
  }
  return { index: 0, width: 1, ok: false };
}

/** Go's intFromArg: the width/precision operand, an int64 of magnitude at most 1e6. */
function intFromArg(args, argNum) {
  if (argNum >= args.length) return { num: 0, isInt: false, argNum };
  const arg = args[argNum];
  let num = 0;
  let isInt = false;
  if (arg.kind === 'int64' && arg.value >= -1000000n && arg.value <= 1000000n) {
    num = Number(arg.value);
    isInt = true;
  }
  return { num, isInt, argNum: argNum + 1 };
}

/** Go's argNumber: an explicit [n] at ctx.i, when present. Returns {found, good}. */
function argNumber(ctx) {
  if (ctx.i >= ctx.format.length || ctx.format[ctx.i] !== '[') return { found: false, good: true };
  ctx.reordered = true;
  const p = parseArgNumber(ctx.format, ctx.i);
  ctx.i += p.width;
  if (p.ok && p.index >= 0 && p.index < ctx.args.length) {
    ctx.argNum = p.index;
    return { found: true, good: true };
  }
  return { found: p.ok, good: false };
}

function parseFlags(ctx, spec) {
  const flags = { '#': 'sharp', 0: 'zero', '+': 'plus', '-': 'minus', ' ': 'space' };
  while (ctx.i < ctx.format.length && flags[ctx.format[ctx.i]] !== undefined) {
    spec[flags[ctx.format[ctx.i]]] = true;
    ctx.i++;
  }
}

/** The width step of doPrintf; returns {afterIndex, good} for the precision step. */
function parseWidth(ctx, spec, afterIndex) {
  if (ctx.format[ctx.i] === '*') {
    ctx.i++;
    const w = intFromArg(ctx.args, ctx.argNum);
    ctx.argNum = w.argNum;
    spec.wid = w.num;
    spec.widP = w.isInt;
    if (!w.isInt) ctx.out += '%!(BADWIDTH)';
    if (spec.wid < 0) { spec.wid = -spec.wid; spec.minus = true; spec.zero = false; }
    return { afterIndex: false, good: true };
  }
  const p = parsenum(ctx.format, ctx.i, ctx.format.length);
  spec.wid = p.num;
  spec.widP = p.isnum;
  ctx.i = p.next;
  return { afterIndex, good: !(afterIndex && spec.widP) };
}

/** The precision step of doPrintf; returns {afterIndex, good}. */
function parsePrec(ctx, spec, afterIndex) {
  if (!(ctx.i + 1 < ctx.format.length && ctx.format[ctx.i] === '.')) return { afterIndex, good: true };
  ctx.i++;
  let good = !afterIndex;
  const step = argNumber(ctx);
  good = good && step.good;
  if (ctx.format[ctx.i] === '*') {
    ctx.i++;
    const pr = intFromArg(ctx.args, ctx.argNum);
    ctx.argNum = pr.argNum;
    spec.prec = pr.num;
    spec.precP = pr.isInt;
    if (spec.prec < 0) { spec.prec = 0; spec.precP = false; }
    if (!spec.precP) ctx.out += '%!(BADPREC)';
    return { afterIndex: false, good };
  }
  const p = parsenum(ctx.format, ctx.i, ctx.format.length);
  spec.prec = p.isnum ? p.num : 0;
  spec.precP = true;
  ctx.i = p.next;
  return { afterIndex: step.found, good };
}

/** One whole directive after the '%'; returns false when the format ends without a verb. */
function directive(ctx) {
  const spec = blankSpec();
  parseFlags(ctx, spec);
  let step = argNumber(ctx);
  let good = step.good;
  step = parseWidth(ctx, spec, step.found);
  good = step.good && good;
  step = parsePrec(ctx, spec, step.afterIndex);
  good = step.good && good;
  if (!step.afterIndex) good = argNumber(ctx).good && good;
  if (ctx.i >= ctx.format.length) { ctx.out += '%!(NOVERB)'; return false; }
  const verb = String.fromCodePoint(ctx.format.codePointAt(ctx.i));
  ctx.i += verb.length;
  if (!good) ctx.out += `%!${verb}(BADINDEX)`;
  else if (verb === '%') ctx.out += '%';
  else if (ctx.argNum >= ctx.args.length) ctx.out += `%!${verb}(MISSING)`;
  else {
    if (verb === 'v' || verb === 'w') {
      spec.sharpV = spec.sharp;
      spec.sharp = false;
      spec.plusV = spec.plus;
      spec.plus = false;
    }
    ctx.out += render(ctx.args[ctx.argNum], verb, spec);
    ctx.argNum++;
  }
  return true;
}

/** Go's doPrintf over the converted arguments. */
function goSprintf(format, args) {
  const ctx = { format, args, out: '', argNum: 0, reordered: false, i: 0 };
  while (ctx.i < format.length) {
    const pct = format.indexOf('%', ctx.i);
    if (pct === -1) { ctx.out += format.slice(ctx.i); break; }
    ctx.out += format.slice(ctx.i, pct);
    ctx.i = pct + 1;
    if (!directive(ctx)) break;
  }
  if (!ctx.reordered && ctx.argNum < args.length) {
    const extra = args.slice(ctx.argNum).map((a) => `${typeName(a)}=${render(a, 'v', blankSpec())}`);
    ctx.out += `%!(EXTRA ${extra.join(', ')})`;
  }
  return ctx.out;
}

defineBuiltin('sprintf', {
  fn: ([format, values]) => {
    operandOf('sprintf', 1, format, 'string');
    operandOf('sprintf', 2, values, 'array');
    return goSprintf(format, values.map(convert));
  },
});
