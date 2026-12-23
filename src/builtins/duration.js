// L094-duration: time.parse_duration_ns (Go's time.ParseDuration). Its row is in DESIGN.md "Leaves".
//
// OPA's parseExtendedDuration over Go's time.ParseDuration. Without a d, w or y anywhere the string is
// Go's alone: an optional sign, then (number unit)+ with units ns, us, µs (U+00B5), μs (U+03BC), ms,
// s, m, h; a bare "0" (signed or not) is zero, and no other unitless number is. Numbers may be
// fractional (".5s", "1.s"), the fraction read as Go reads it — digits past the uint64 ceiling are
// dropped without growing the scale — and the total is a signed 64-bit nanosecond count: overflow at
// any step is an error, never a wrap, so "-9223372036854775808ns" stands and its positive twin falls.
//
// A string containing d, w or y goes through OPA's durationparser instead: an optional sign and
// (digits unit)+ where digits is [0-9.]+ and a unit is ms, us, µs, ns or one lowercase letter. Each
// d/w/y segment is rewritten to hours (24, 168, 8760 of them) through a float64 — "1.5d" becomes
// "36h", formatted as Go's FormatFloat 'f' with shortest digits — and the rewritten string is then
// Go's to parse, so "1d2h" is 26 hours and a bad standard segment beside a good day still fails.
// The parser's own refusals (a segment with no digits or no unit, "1.5.2d", a Greek μ beside a d)
// and a day count too large for a float64 all read `time: invalid duration "<the original>"`; an
// error from the rewritten parse keeps its words but names the original string, as OPA rewrites it.
// Go's time quote writes a non-ASCII or control character as \xNN per UTF-8 byte in its messages,
// while OPA's own messages quote with %q (strconv.Quote, core/text.js's quote).

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const LIMIT = 1n << 63n;
const UNITS = new Map([['ns', 1n], ['us', 1000n], ['µs', 1000n], ['μs', 1000n], ['ms', 1000000n], ['s', 1000000000n], ['m', 60000000000n], ['h', 3600000000000n]]);
const EXTENDED = new Map([['d', 24], ['w', 168], ['y', 8760]]);
const isDigit = (c) => c >= '0' && c <= '9';

// Go's time quote: printable ASCII as itself (" and \ escaped), anything else \xNN per UTF-8 byte.
function timeQuote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp < 0x80) {
      out += cp === 0x22 || cp === 0x5c ? `\\${ch}` : ch;
    } else {
      const bytes = cp < 0x800 ? [0xc0 | (cp >> 6), 0x80 | (cp & 63)]
        : cp < 0x10000 ? [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)]
          : [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)];
      if (cp < 0x80) bytes.splice(0, bytes.length, cp);
      out += bytes.map((b) => `\\x${b.toString(16).padStart(2, '0')}`).join('');
    }
  }
  return `${out}"`;
}

// Go's leadingInt: the integer at the head of `s` and the rest, or null past the 2^63 ceiling.
function leadingInt(s) {
  let x = 0n;
  let i = 0;
  while (i < s.length && isDigit(s[i])) {
    if (x > LIMIT / 10n) return null;
    x = x * 10n + BigInt(s[i]);
    if (x > LIMIT) return null;
    i += 1;
  }
  return { x, rest: s.slice(i), any: i > 0 };
}

// Go's leadingFraction: the fraction digits at the head of `s` as {x, scale, rest, any}; digits that
// would overflow are consumed but counted neither in x nor in the scale.
function leadingFraction(s) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  let i = 0;
  while (i < s.length && isDigit(s[i])) {
    if (!overflow) {
      if (x > (LIMIT - 1n) / 10n) overflow = true;
      else {
        const y = x * 10n + BigInt(s[i]);
        if (y > LIMIT) overflow = true;
        else {
          x = y;
          scale *= 10;
        }
      }
    }
    i += 1;
  }
  return { x, scale, rest: s.slice(i), any: i > 0 };
}

// The unit at the head of `s`: the run up to the next digit or point, and the rest after it.
function scanUnit(s) {
  let i = 0;
  while (i < s.length && s[i] !== '.' && !isDigit(s[i])) i += 1;
  return { unit: s.slice(0, i), rest: s.slice(i) };
}

// Go's time.ParseDuration: {ns} (a bigint) or {error} in Go's words.
function parseGo(orig) {
  const invalid = { error: `time: invalid duration ${timeQuote(orig)}` };
  let s = orig;
  let neg = false;
  if ('-+'.includes(s[0])) {
    neg = s[0] === '-';
    s = s.slice(1);
  }
  if (s === '0') return { ns: 0n };
  if (s === '') return invalid;
  let d = 0n;
  while (s !== '') {
    if (!(s[0] === '.' || isDigit(s[0]))) return invalid;
    const head = leadingInt(s);
    if (head === null) return invalid;
    let v = head.x;
    s = head.rest;
    let post = false;
    let f = 0n;
    let scale = 1;
    if (s[0] === '.') {
      const frac = leadingFraction(s.slice(1));
      ({ x: f, scale, rest: s, any: post } = frac);
    }
    if (!head.any && !post) return invalid;
    const scanned = scanUnit(s);
    if (scanned.unit === '') return { error: `time: missing unit in duration ${timeQuote(orig)}` };
    const unit = UNITS.get(scanned.unit);
    if (unit === undefined) {
      return { error: `time: unknown unit ${timeQuote(scanned.unit)} in duration ${timeQuote(orig)}` };
    }
    s = scanned.rest;
    if (v > LIMIT / unit) return invalid;
    v *= unit;
    if (f > 0n) {
      v += BigInt(Math.trunc(Number(f) * (Number(unit) / scale)));
      if (v > LIMIT) return invalid;
    }
    d += v;
    if (d > LIMIT) return invalid;
  }
  if (neg) return { ns: -d };
  return d > LIMIT - 1n ? invalid : { ns: d };
}

// Go's FormatFloat(x, 'f', -1, 64) for a finite x >= 0: shortest digits, never an exponent.
function formatHours(x) {
  if (!Number.isFinite(x)) return '+Inf';
  const s = String(x);
  const e = s.indexOf('e');
  if (e < 0) return s;
  const exp = Number(s.slice(e + 1));
  const digits = s.slice(0, e).replace('.', '');
  const point = (s.slice(0, e).split('.')[0].length) + exp;
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return digits + '0'.repeat(point - digits.length);
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

// One extended segment rewritten, or null when its digits are no float64 (OPA's rewriteSegment).
function rewriteSegment(digits, unit) {
  const coeff = EXTENDED.get(unit);
  if (coeff === undefined) return digits + unit;
  if (!/^([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(digits)) return null;
  const val = Number(digits);
  if (!Number.isFinite(val) || (val === 0 && /[1-9]/.test(digits))) return null;
  return `${formatHours(val * coeff)}h`;
}

// OPA's parseExtendedDuration: {ns} or {error} in OPA's words.
function parseExtended(s) {
  if (s === '') return { error: `time: invalid duration ${quote(s)}` };
  if (!/[dwy]/.test(s)) return parseGo(s);
  const invalid = { error: `time: invalid duration ${quote(s)}` };
  let rest = s;
  let sign = '';
  if ('-+'.includes(rest[0])) {
    sign = rest[0];
    rest = rest.slice(1);
  }
  let rewritten = sign;
  let segments = 0;
  while (rest !== '') {
    const m = /^([0-9.]+)(ms|us|µs|ns|[a-z])/.exec(rest);
    if (m === null) return invalid;
    const piece = rewriteSegment(m[1], m[2]);
    if (piece === null) return invalid;
    rewritten += piece;
    rest = rest.slice(m[0].length);
    segments += 1;
  }
  if (segments === 0) return invalid;
  const out = parseGo(rewritten);
  if (out.error === undefined) return out;
  const cut = out.error.lastIndexOf(' ');
  return { error: `${cut >= 0 ? out.error.slice(0, cut) : out.error} ${quote(s)}` };
}

defineBuiltin('time.parse_duration_ns', {
  fn: ([v]) => {
    const s = operandOf('time.parse_duration_ns', 1, v, 'string');
    const out = parseExtended(s);
    if (out.error !== undefined) throw builtinError('time.parse_duration_ns', out.error);
    return num(out.ns);
  },
});
