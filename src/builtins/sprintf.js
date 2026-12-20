// L061-sprintf: sprintf(format, values), Go's fmt.Sprintf over the values OPA hands it.
// OPA converts each argument first (topdown sprintf): a number whose text is an integer
// becomes an int64, or a *big.Int past int64's range; any other number becomes a float64;
// a string stays itself; every other value becomes its Rego text as a string (true, null,
// [1, "a"], {"a": 1}, set()). Go's fmt then runs on those, bad verbs and all: nothing
// here throws for a bad format, the %!verb(type=value) forms are the output.

import { operandOf } from '../core/operands.js';
import { RegoNumber } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { TYPE_NAMES, badVerb, plainValue, printArg } from './sprintf/print.js';

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

// One argument as Go sees it: {kind: 'int'|'big'|'float'|'string', value}.
function convert(v) {
  if (v instanceof RegoNumber) {
    if (/^-?\d+$/.test(v.text)) {
      const n = BigInt(v.text);
      return { kind: n >= INT64_MIN && n <= INT64_MAX ? 'int' : 'big', value: n };
    }
    return { kind: 'float', value: Number(v.text) };
  }
  if (typeof v === 'string') return { kind: 'string', value: v };
  return { kind: 'string', value: textOf(v) };
}

// Parse "[n]" at i: {index: n - 1, next}, {bad, next} for a bracket that is no index,
// or null when format[i] is no bracket at all.
function parseIndex(format, i) {
  if (format[i] !== '[') return null;
  let j = i + 1;
  let n = 0;
  let digits = 0;
  while (j < format.length && format[j] >= '0' && format[j] <= '9') {
    n = n * 10 + (format.charCodeAt(j) - 48);
    digits += 1;
    j += 1;
    if (n > 1e9) return { bad: true, next: j };
  }
  if (digits === 0 || format[j] !== ']') {
    const close = format.indexOf(']', i);
    return { bad: true, next: close < 0 ? j : close + 1 };
  }
  return { index: n - 1, next: j + 1 };
}

function parseNumber(format, i) {
  let j = i;
  let n = 0;
  while (j < format.length && format[j] >= '0' && format[j] <= '9') {
    n = n * 10 + (format.charCodeAt(j) - 48);
    j += 1;
  }
  return j === i ? null : { value: n, next: j };
}

const FLAG_CHARS = { '#': 'sharp', 0: 'zero', '-': 'minus', '+': 'plus', ' ': 'space' };
const INDEXED_STAR = /^\[\d+\]\*/;

// The int argument a * takes: the next one, or the [n] before the * when present.
function starArg(st, indexed) {
  if (indexed) {
    const idx = parseIndex(st.format, st.i);
    st.i = idx.next + 1; // past the ]
    st.reordered = true;
    if (idx.bad || idx.index < 0 || idx.index >= st.args.length) return { badIndex: true };
    st.argNum = idx.index + 1;
    const arg = st.args[idx.index];
    return arg.kind === 'int' ? { value: Number(arg.value) } : { bad: true };
  }
  st.i += 1; // past the *
  if (st.argNum >= st.args.length) return { bad: true };
  const arg = st.args[st.argNum];
  st.argNum += 1;
  return arg.kind === 'int' ? { value: Number(arg.value) } : { bad: true };
}

const starAhead = (st) => st.format[st.i] === '*' || INDEXED_STAR.test(st.format.slice(st.i));

// Width and precision after the flags; answers whether an index was bad. A bad width or
// precision argument writes its %!(BADWIDTH) / %!(BADPREC) where it stands.
function parseWidthPrec(st, flags) {
  let badIndex = false;
  if (starAhead(st)) {
    const star = starArg(st, st.format[st.i] === '[');
    if (star.badIndex) badIndex = true;
    else if (star.bad) st.out += '%!(BADWIDTH)';
    else flags.width = star.value;
    if (flags.width < 0) {
      flags.minus = true;
      flags.width = -flags.width;
    }
  } else {
    const width = parseNumber(st.format, st.i);
    if (width !== null) {
      flags.width = width.value;
      st.i = width.next;
    }
  }
  if (st.format[st.i] !== '.') return badIndex;
  st.i += 1;
  if (starAhead(st)) {
    const star = starArg(st, st.format[st.i] === '[');
    if (star.badIndex) badIndex = true;
    else if (star.bad || star.value < 0) st.out += '%!(BADPREC)';
    else flags.prec = star.value;
  } else {
    const prec = parseNumber(st.format, st.i);
    flags.prec = prec === null ? 0 : prec.value;
    if (prec !== null) st.i = prec.next;
  }
  return badIndex;
}

// One % directive, st.i just past the %: appends its output, answers false at the end.
function directive(st) {
  const { format } = st;
  if (st.i >= format.length) {
    st.out += '%!(NOVERB)';
    return false;
  }
  const flags = { sharp: false, zero: false, minus: false, plus: false, space: false, width: 0, prec: undefined };
  while (st.i < format.length && FLAG_CHARS[format[st.i]] !== undefined) {
    flags[FLAG_CHARS[format[st.i]]] = true;
    st.i += 1;
  }
  let badIndex = parseWidthPrec(st, flags);
  const idx = parseIndex(format, st.i);
  if (idx !== null) {
    st.i = idx.next;
    st.reordered = true;
    if (idx.bad || idx.index < 0 || idx.index >= st.args.length) badIndex = true;
    else st.argNum = idx.index;
  }
  if (st.i >= format.length) {
    st.out += '%!(NOVERB)';
    return false;
  }
  const verb = String.fromCodePoint(format.codePointAt(st.i));
  st.i += verb.length;
  flags.verb = verb;
  if (verb === '%') {
    st.out += '%';
    return true;
  }
  if (badIndex || st.argNum >= st.args.length) {
    st.out += badIndex ? `%!${verb}(BADINDEX)` : `%!${verb}(MISSING)`;
    st.argNum += 1;
    return true;
  }
  const arg = st.args[st.argNum];
  st.argNum += 1;
  const printed = printArg(arg, flags);
  st.out += printed === null ? badVerb(arg, flags) : printed;
  return true;
}

function sprintf(format, values) {
  const st = { format, args: values.map(convert), out: '', i: 0, argNum: 0, reordered: false };
  while (st.i < format.length) {
    const pct = format.indexOf('%', st.i);
    if (pct < 0) {
      st.out += format.slice(st.i);
      break;
    }
    st.out += format.slice(st.i, pct);
    st.i = pct + 1;
    if (!directive(st)) break;
  }
  if (!st.reordered && st.argNum < st.args.length) {
    const plain = { plus: false, space: false, prec: undefined, sharp: false, verb: 'v' };
    const extra = st.args.slice(st.argNum).map((arg) => `${TYPE_NAMES[arg.kind]}=${plainValue(arg, plain)}`);
    st.out += `%!(EXTRA ${extra.join(', ')})`;
  }
  return st.out;
}

defineBuiltin('sprintf', {
  fn: ([format, values]) => sprintf(operandOf('sprintf', 1, format, 'string'), operandOf('sprintf', 2, values, 'array')),
});
