// L061-sprintf: sprintf(format, args), Go's fmt verbs, flags, width and precision over Rego values, as OPA's
// builtin presents them. Its row is in DESIGN.md "Leaves"; the operand model is in sprintf/values.js. This
// module is the format string itself: literal text, %% and each directive's flags, width and precision (either
// may come from an argument with *), explicit argument indexes (%[2]d, %[3]*.[2]*[1]f) and Go's reports for a
// missing argument (%!d(MISSING)), a bad index (%!(BADINDEX)), an unknown or ill-typed verb (%!d(string=hi))
// and arguments left over (%!(EXTRA string=hi)). A wrong operand type is the usual eval_type_error.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote, textOf } from '../core/text.js';
import { floatText, formatFloat } from './sprintf/float.js';
import { formatC, formatInt, formatQRune, formatU } from './sprintf/int.js';
import { MAX_WIDTH, padString, truncateRunes } from './sprintf/pad.js';
import { formatHexString, formatQ, formatS } from './sprintf/string.js';
import { classify, fitsInt64, integerValue, textValue } from './sprintf/values.js';

const BAD_INDEX = '%!(BADINDEX)';

// How a bad-verb or extra-argument report names an argument, in Go's type words.
function typeValue(arg) {
  if (arg.kind === 'string') return `string=${arg.v}`;
  if (arg.kind === 'bool') return `bool=${arg.v}`;
  if (arg.kind === 'null') return '<nil>';
  if (arg.kind === 'int') return `${fitsInt64(arg.big) ? 'int64' : '*big.Int'}=${arg.big}`;
  if (arg.kind === 'float') return `*big.Float=${floatText(arg)}`;
  return `string=${textOf(arg.v)}`;
}

const badVerb = (verb, arg) => `%!${verb}(${typeValue(arg)})`;

// %v and its + and # forms: the value's Rego text, a string itself unless # quotes it; a precision truncates
// the text by runes, but for a number it is the precision of %g (a float) or a minimum digit count (an int).
function formatV(arg, spec) {
  if (spec.prec !== null && arg.kind === 'float') return formatFloat(arg, { ...spec, verb: 'g' });
  if (spec.prec !== null && arg.kind === 'int') return formatInt(arg, { ...spec, verb: 'd' });
  const text = arg.kind === 'string' && spec.flags.hash ? quote(arg.v) : textValue(arg);
  return padString(truncateRunes(text, spec.prec), spec);
}

function formatBool(arg, spec) {
  return arg.kind === 'bool' ? padString(String(arg.v), spec) : badVerb(spec.verb, arg);
}

// The integer and float verbs, %x/%X serving an integer, a float and a string's bytes.
function formatNumeric(arg, spec) {
  const verb = spec.verb;
  if (verb === 'x' || verb === 'X') {
    if (arg.kind === 'string') return formatHexString(arg, spec);
    if (arg.kind === 'int') return formatInt(arg, spec);
    if (arg.kind === 'float') return formatFloat(arg, spec);
    return badVerb(verb, arg);
  }
  if ('bdoO'.includes(verb)) {
    const big = integerValue(arg);
    return big !== null ? formatInt({ ...arg, big }, spec) : badVerb(verb, arg);
  }
  return arg.kind === 'int' || arg.kind === 'float' ? formatFloat(arg, spec) : badVerb(verb, arg);
}

function formatRuneVerb(arg, spec) {
  const big = integerValue(arg);
  if (big === null) return badVerb(spec.verb, arg);
  const intArg = { ...arg, big };
  if (spec.verb === 'c') return formatC(intArg, spec);
  if (spec.verb === 'U') return formatU(intArg, spec);
  return formatQRune(intArg, spec);
}

// One directive with its argument, by verb.
function formatArg(arg, spec) {
  const verb = spec.verb;
  if (verb === 'v') return formatV(arg, spec);
  if (verb === 't') return formatBool(arg, spec);
  if (verb === 's') return formatS(arg, spec);
  if (verb === 'q') return arg.kind === 'string' ? formatQ(arg, spec) : formatRuneVerb(arg, spec);
  if (verb === 'c' || verb === 'U') return formatRuneVerb(arg, spec);
  if ('bdoOxXeEfFgG'.includes(verb)) return formatNumeric(arg, spec);
  return badVerb(verb, arg);
}

const INDEX = /^\[([0-9]+)\]/;
const DIGITS = /^[0-9]+/;

// The format-string machine. `state` carries the arguments, the next argument's place and whether an explicit
// index has reordered them (which silences the extra-argument report, as in Go).
function createFormatter(args) {
  const state = { args, next: 0, reordered: false, out: '' };

  // An explicit [n] at `pos`, or null: it moves the next argument's place to n-1.
  function takeIndex(format, pos) {
    const m = INDEX.exec(format.slice(pos));
    if (m === null) return null;
    state.next = Number(m[1]) - 1;
    state.reordered = true;
    return pos + m[0].length;
  }

  // A * width or precision: the argument at the next place when it is an integer, else Go's bad-index report
  // and no value, the argument left for the verb itself.
  function takeStar() {
    const arg = state.args[state.next];
    const value = arg === undefined ? null : integerValue(arg);
    if (value === null) {
      state.out += BAD_INDEX;
      return null;
    }
    state.next += 1;
    return value;
  }

  // A width or precision written in the format or taken from an argument, at `pos`.
  function takeMeasure(format, pos, star) {
    if (star) return { value: takeStar(), pos };
    const m = DIGITS.exec(format.slice(pos));
    if (m === null) return { value: null, pos };
    return { value: BigInt(m[0]), pos: pos + m[0].length };
  }

  // The flags, width and precision of one directive, from just after its % (and any leading index).
  function parseSpec(format, pos) {
    const spec = { flags: {}, width: null, prec: null, verb: '' };
    while (pos < format.length && '+-# 0'.includes(format[pos])) {
      const flag = format[pos];
      if (flag === '+') spec.flags.plus = true;
      else if (flag === '-') spec.flags.minus = true;
      else if (flag === '#') spec.flags.hash = true;
      else if (flag === ' ') spec.flags.space = true;
      else spec.flags.zero = true;
      pos += 1;
    }
    let starPos = takeIndex(format, pos);
    const widthStar = format[starPos ?? pos] === '*';
    if (widthStar) pos = (starPos ?? pos) + 1;
    const width = takeMeasure(format, pos, widthStar);
    pos = width.pos;
    if (width.value !== null) {
      if (width.value < 0n) spec.flags.minus = true;
      const magnitude = width.value < 0n ? -width.value : width.value;
      spec.width = magnitude > BigInt(MAX_WIDTH) ? MAX_WIDTH : Number(magnitude);
    }
    if (format[pos] === '.') {
      pos += 1;
      starPos = takeIndex(format, pos);
      const precStar = format[starPos ?? pos] === '*';
      if (precStar) pos = (starPos ?? pos) + 1;
      const prec = takeMeasure(format, pos, precStar);
      pos = prec.pos;
      if (prec.value === null && !precStar) spec.prec = 0;
      else if (prec.value !== null && prec.value >= 0n) {
        spec.prec = prec.value > 200000n ? 200000 : Number(prec.value);
      }
    }
    const verbIndex = takeIndex(format, pos);
    if (verbIndex !== null) pos = verbIndex;
    return { spec, pos, explicit: verbIndex !== null };
  }

  // One directive from its % at `pos`; answers the place just past its verb.
  function directive(format, pos) {
    pos += 1;
    const leadIndex = takeIndex(format, pos);
    if (leadIndex !== null) pos = leadIndex;
    const parsed = parseSpec(format, pos);
    const spec = parsed.spec;
    pos = parsed.pos;
    if (pos >= format.length) {
      state.out += '%!(NOVERB)';
      return pos;
    }
    const verb = String.fromCodePoint(format.codePointAt(pos));
    spec.verb = verb;
    pos += verb.length;
    if (verb === '%') {
      state.out += padString('%', spec);
      return pos;
    }
    const arg = state.args[state.next];
    if (arg === undefined) {
      state.out += leadIndex !== null || parsed.explicit ? BAD_INDEX : `%!${verb}(MISSING)`;
      state.next += 1;
      return pos;
    }
    state.next += 1;
    state.out += formatArg(arg, spec);
    return pos;
  }

  function run(format) {
    let pos = 0;
    while (pos < format.length) {
      const pct = format.indexOf('%', pos);
      if (pct === -1) {
        state.out += format.slice(pos);
        break;
      }
      state.out += format.slice(pos, pct);
      pos = directive(format, pct);
    }
    if (!state.reordered && state.next < state.args.length) {
      const extra = state.args.slice(state.next).map(typeValue).join(', ');
      state.out += `%!(EXTRA ${extra})`;
    }
    return state.out;
  }

  return { run };
}

function sprintf(args) {
  const format = operandOf('sprintf', 1, args[0], 'string');
  const list = operandOf('sprintf', 2, args[1], 'array');
  return createFormatter(list.map(classify)).run(format);
}

defineBuiltin('sprintf', { fn: sprintf });
