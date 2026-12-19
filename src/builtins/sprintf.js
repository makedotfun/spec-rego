// L061-sprintf: sprintf(format, values), Go's fmt.Sprintf over Rego values. Its row is in DESIGN.md "Leaves".
//
// OPA (topdown/strings.go builtinSprintf) pre-processes each value before handing the format to Go's fmt:
// a number whose text has a point or exponent is a float64 (or, when that overflows or underflows to zero,
// the number's own text as a string, so sprintf("%v", [2e308]) is "2e308"); any other number is an int64,
// or a big.Int past int64 (so %s prints a big integer but is a bad verb for a small one, and %T names
// int64, float64 or *big.Int); a string is itself; everything else is its Rego text (textOf) as a string,
// so true prints "true", a set "{1, 2}", and %T of any of them is "string". This module is that
// pre-processing plus Go's fmt itself: flags (#, 0, -, +, space), width and precision (numbers, *, [n]*),
// explicit argument indexes [n], and the verbs v t b c d o O q x X U e E f F g G s %, with Go's bad-verb,
// missing-argument, extra-argument and bad-index annotations. Width and precision count code points,
// except %x/%X precision on a string, which counts bytes. A non-string format or non-array values is
// eval_type_error; strict mode raises it, non-strict leaves the call undefined (DESIGN.md "Builtin errors").

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote, textOf } from '../core/text.js';
import { isArray, isBoolean, isNumber, isString } from '../core/value.js';
import { floatBody } from './sprintf/float.js';

const MAX_PAD = 100000;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

// One pre-processed argument: {kind: 'string'|'int'|'float', type: Go type name, s|v|big}.
function convert(value) {
  if (isString(value)) return { kind: 'string', type: 'string', s: value };
  if (isBoolean(value)) return { kind: 'string', type: 'string', s: String(value) };
  if (!isNumber(value)) return { kind: 'string', type: 'string', s: textOf(value) };
  const text = value.text;
  if (/[.eE]/.test(text)) {
    const f = Number(text);
    const underflow = f === 0 && /[1-9]/.test(text);
    if (Number.isFinite(f) && !underflow) return { kind: 'float', type: 'float64', v: f };
    return { kind: 'string', type: 'string', s: text };
  }
  const v = BigInt(text);
  const big = v < INT64_MIN || v > INT64_MAX;
  return { kind: 'int', type: big ? '*big.Int' : 'int64', v, big };
}

const runes = (s) => [...s];
const runeLen = (s) => runes(s).length;
const truncRunes = (s, prec) => (prec === null ? s : runes(s).slice(0, prec).join(''));

// Pad `body` to spec.width runes; zero padding goes after `prefix` (a sign or 0x), spaces outside it.
function pad(prefix, body, spec, zeroOk = true) {
  const width = Math.min(spec.width ?? 0, MAX_PAD);
  const len = runeLen(prefix) + runeLen(body);
  if (width <= len) return prefix + body;
  const fill = ' '.repeat(width - len);
  if (spec.minus) return prefix + body + fill;
  if (spec.zero && zeroOk) return prefix + '0'.repeat(width - len) + body;
  return fill + prefix + body;
}

function signOf(negative, spec) {
  if (negative) return '-';
  if (spec.plus) return '+';
  if (spec.space) return ' ';
  return '';
}

function valueText(arg) {
  if (arg.kind === 'string') return arg.s;
  if (arg.kind === 'int') return arg.v.toString();
  return `${Object.is(arg.v, -0) ? '-' : ''}${floatBody(arg.v, 'v', null, false)}`;
}

function badVerb(verb, arg) {
  return `%!${verb}(${arg.type}=${valueText(arg)})`;
}

const SHORT_ESCAPES = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' };

// Go's strconv.QuoteToASCII, for %+q.
function quoteASCII(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (SHORT_ESCAPES[cp] !== undefined) out += SHORT_ESCAPES[cp];
    else if (cp >= 0x20 && cp < 0x7f) out += ch;
    else if (cp < 0x80) out += `\\x${cp.toString(16).padStart(2, '0')}`;
    else if (cp <= 0xffff) out += `\\u${cp.toString(16).padStart(4, '0')}`;
    else out += `\\U${cp.toString(16).padStart(8, '0')}`;
  }
  return `${out}"`;
}

// Whether Go's strconv.CanBackquote allows `s` between backquotes.
function canBackquote(s) {
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (ch === '`' || ch === '\r') return false;
    if (cp === 0x09) continue;
    if (cp < 0x20 || cp === 0x7f) return false;
    if (cp > 0x7e && !/^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u.test(ch)) return false;
  }
  return true;
}

function quoteString(s, spec) {
  if (spec.sharp && canBackquote(s)) return `\`${s}\``;
  return spec.plus ? quoteASCII(s) : quote(s);
}

// The UTF-8 bytes of `s`, for %x/%X on a string (precision counts these bytes).
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

function formatStringArg(arg, verb, spec) {
  if (verb === 'v') {
    const s = truncRunes(arg.s, spec.prec);
    return pad('', spec.sharp ? quoteString(s, { ...spec, sharp: false }) : s, spec);
  }
  if (verb === 's') return pad('', truncRunes(arg.s, spec.prec), spec);
  if (verb === 'q') return pad('', quoteString(truncRunes(arg.s, spec.prec), spec), spec);
  if (verb === 'x' || verb === 'X') {
    let bytes = utf8Bytes(arg.s);
    if (spec.prec !== null) bytes = bytes.slice(0, spec.prec);
    const parts = bytes.map((b) => b.toString(16).padStart(2, '0'));
    let body = parts.join(spec.space ? ' ' : '');
    if (verb === 'X') body = body.toUpperCase();
    return pad(spec.sharp ? (verb === 'X' ? '0X' : '0x') : '', body, spec);
  }
  return badVerb(verb, arg);
}

const BASES = { b: 2, o: 8, O: 8, d: 10, v: 10, s: 10, x: 16, X: 16 };

function intPrefix(verb, spec, v) {
  if (verb === 'O') return '0o';
  if (!spec.sharp || v === 0n) return verb === 'o' && spec.sharp ? '0' : '';
  return { b: '0b', o: '0', x: '0x', X: '0X' }[verb] ?? '';
}

function formatIntDigits(arg, verb, spec) {
  const v = arg.v;
  let digits = (v < 0n ? -v : v).toString(BASES[verb]);
  if (verb === 'X') digits = digits.toUpperCase();
  if (spec.prec !== null) {
    if (spec.prec === 0 && v === 0n) digits = '';
    else digits = digits.padStart(Math.min(spec.prec, MAX_PAD), '0');
  }
  let prefix = intPrefix(verb, spec, v);
  if (verb === 'o' && spec.sharp && digits.startsWith('0')) prefix = '';
  const zeroOk = spec.prec === null;
  return pad(signOf(v < 0n, spec) + prefix, digits, spec, zeroOk);
}

function runeOf(v) {
  if (v < 0n || v > 0x10ffffn || (v >= 0xd800n && v <= 0xdfffn)) return '\ufffd';
  return String.fromCodePoint(Number(v));
}

function formatIntArg(arg, verb, spec) {
  if (verb in BASES && (verb !== 's' || arg.big)) return formatIntDigits(arg, verb, spec);
  if (verb === 'c') return pad('', runeOf(arg.v), spec);
  if (verb === 'q') {
    const ch = runeOf(arg.v);
    let body;
    if (spec.sharp && ch !== '\ufffd' && canBackquote(ch) && ch !== "'") body = `\`${ch}\``;
    else if (ch === "'") body = "'\\''";
    else body = `'${quoteString(ch, { ...spec, sharp: false }).slice(1, -1)}'`;
    return pad('', body, spec);
  }
  if (verb === 'U') {
    const v = arg.v < 0n && !arg.big ? BigInt.asUintN(64, arg.v) : arg.v;
    let digits = (v < 0n ? -v : v).toString(16).toUpperCase().padStart(spec.prec ?? 4, '0');
    if (digits.length < 4) digits = digits.padStart(4, '0');
    let body = digits;
    if (spec.sharp && arg.v >= 0n && runeOf(arg.v) !== '\ufffd') body += ` '${runeOf(arg.v)}'`;
    return pad(`${arg.v < 0n && arg.big ? '-' : ''}U+`, body, spec, spec.prec === null);
  }
  return badVerb(verb, arg);
}

function formatFloatArg(arg, verb, spec) {
  if (!'eEfFgGxXbv'.includes(verb)) return badVerb(verb, arg);
  const negative = arg.v < 0 || Object.is(arg.v, -0);
  const body = floatBody(arg.v, verb, spec.prec, spec.sharp);
  return pad(signOf(negative, spec), body, spec);
}

function formatArg(arg, verb, spec) {
  if (verb === 'T') return pad('', arg.type, spec);
  if (arg.kind === 'string') return formatStringArg(arg, verb, spec);
  if (arg.kind === 'int') return formatIntArg(arg, verb, spec);
  return formatFloatArg(arg, verb, spec);
}

// Parse "[n]" at format[i]; returns [n, nextI] or null.
function parseIndex(format, i) {
  if (format[i] !== '[') return null;
  let j = i + 1;
  while (j < format.length && format[j] >= '0' && format[j] <= '9') j += 1;
  if (j === i + 1 || format[j] !== ']') return null;
  return [Number(format.slice(i + 1, j)), j + 1];
}

function sprintf([format, values]) {
  operandOf('sprintf', 1, format, 'string');
  operandOf('sprintf', 2, values, 'array');
  const args = values.map(convert);
  let out = '';
  let next = 0;
  let reordered = false;
  let i = 0;
  while (i < format.length) {
    const pct = format.indexOf('%', i);
    if (pct === -1) { out += format.slice(i); break; }
    out += format.slice(i, pct);
    i = pct + 1;
    if (i >= format.length) { out += '%!(NOVERB)'; break; }
    const spec = { sharp: false, zero: false, minus: false, plus: false, space: false, width: null, prec: null };
    let explicit = null;
    const head = parseIndex(format, i);
    if (head !== null) { explicit = head[0] - 1; i = head[1]; reordered = true; }
    while (i < format.length && '#0+- '.includes(format[i])) {
      if (format[i] === '#') spec.sharp = true;
      else if (format[i] === '0') spec.zero = true;
      else if (format[i] === '-') spec.minus = true;
      else if (format[i] === '+') spec.plus = true;
      else spec.space = true;
      i += 1;
    }
    // Width: digits, or * (taking the explicit index if one headed the directive, else the next argument).
    let badWidth = false;
    const takeStar = (index) => {
      const at = index ?? next;
      next = at + 1;
      const arg = args[at];
      if (arg === undefined || arg.kind !== 'int' || arg.big) { badWidth = true; return null; }
      return Number(arg.v);
    };
    if (format[i] === '*') {
      i += 1;
      const w = takeStar(explicit);
      explicit = null;
      if (w !== null) {
        if (w < 0) { spec.minus = true; spec.width = -w; } else spec.width = w;
      }
    } else {
      const start = i;
      while (i < format.length && format[i] >= '0' && format[i] <= '9') i += 1;
      if (i > start) spec.width = Number(format.slice(start, i));
    }
    if (format[i] === '.') {
      i += 1;
      const precIndex = parseIndex(format, i);
      if (precIndex !== null) { i = precIndex[1]; reordered = true; }
      if (format[i] === '*') {
        i += 1;
        const p = takeStar(precIndex === null ? null : precIndex[0] - 1);
        spec.prec = p === null || p < 0 ? null : p;
      } else {
        const start = i;
        while (i < format.length && format[i] >= '0' && format[i] <= '9') i += 1;
        spec.prec = i > start ? Number(format.slice(start, i)) : 0;
      }
    }
    // "[n]" immediately before the verb selects the argument (Go fmt:
    // "%[3]*.[2]*[1]f", "%#[1]x"); a head index already consumed as the
    // width argument above leaves explicit null for this.
    const verbIndex = parseIndex(format, i);
    if (verbIndex !== null) { explicit = verbIndex[0] - 1; i = verbIndex[1]; reordered = true; }
    if (i >= format.length) { out += '%!(NOVERB)'; break; }
    const verb = String.fromCodePoint(format.codePointAt(i));
    i += verb.length;
    if (badWidth) { out += '%!(NOVERB)'; continue; }
    if (verb === '%') { out += pad('', '%', spec); continue; }
    const at = explicit ?? next;
    next = at + 1;
    if (at < 0 || at >= args.length) {
      out += explicit !== null ? '%!(BADINDEX)' : `%!${verb}(MISSING)`;
      continue;
    }
    out += formatArg(args[at], verb, spec);
  }
  if (!reordered && next < args.length) {
    const extra = args.slice(next).map((arg) => `${arg.type}=${valueText(arg)}`);
    out += `%!(EXTRA ${extra.join(', ')})`;
  }
  return out;
}

defineBuiltin('sprintf', { fn: sprintf });
