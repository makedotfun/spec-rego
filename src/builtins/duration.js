// L094-duration: time.parse_duration_ns. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's parseExtendedDuration (v1/topdown/time.go) over Go's time.ParseDuration. A string with none of
// "dwy" in it goes to Go's parser as it stands, errors and all. A string with one of them must first match OPA's
// duration grammar whole: an optional sign, then segments of [0-9.]+ and a unit (ms, us, µs with U+00B5, ns, or
// one lowercase letter); anything else is `time: invalid duration %q`. Each d/w/y segment is then rewritten to
// hours through a float64 (digits parsed as a float, times 24, 168 or 8760, written as Go's
// strconv.FormatFloat(hours, 'f', -1, 64)), the rewritten string goes to Go's parser, and a failure there keeps
// Go's words but names the original string. So "1.2.3s" is a missing unit and "1.2.3d" is invalid, "1μs" (U+03BC)
// parses alone but not beside a day, and a fractional day is rounded by the float64 rewrite before Go sees it.
//
// Go's parser itself: an optional sign, "0" alone is zero, then segments of an integer part and an optional
// fraction (either may be empty, not both) and a unit of ns, us, µs, μs, ms, s, m or h. The integer part may
// reach 2^63; a segment's value may not pass 2^63, the total may not pass 2^63-1, so the least int64 duration
// does not parse. The fraction contributes float64(f) * (float64(unit) / scale) truncated, f and scale stopping
// where Go's leadingFraction stops. Errors quote with Go time's own quote: a byte outside printable ASCII is
// written \xNN, where OPA's %q keeps a printable character and escapes a quote or a backslash.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const NAME = 'time.parse_duration_ns';
const TWO63 = 1n << 63n;
const MAX_TOTAL = TWO63 - 1n;
const LEADING_LIMIT = MAX_TOTAL / 10n;

const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['\u00b5s', 1000n],
  ['\u03bcs', 1000n],
  ['ms', 1000000n],
  ['s', 1000000000n],
  ['m', 60000000000n],
  ['h', 3600000000000n],
]);

const COEFFICIENTS = new Map([['d', 24], ['w', 168], ['y', 8760]]);

// Go time's quote: the string in double quotes, each byte of a character outside printable ASCII as \xNN.
function goQuote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp < 0x80) {
      out += ch;
    } else {
      for (const byte of utf8Bytes(cp)) out += `\\x${byte.toString(16).padStart(2, '0')}`;
    }
  }
  return `${out}"`;
}

function utf8Bytes(cp) {
  if (cp < 0x80) return [cp];
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
}

const isDigit = (ch) => ch >= '0' && ch <= '9';

// Go's leadingInt from s[i]: [x, next] with x at most 2^63, or null on overflow.
function leadingInt(s, i) {
  let x = 0n;
  while (i < s.length && isDigit(s[i])) {
    if (x > LEADING_LIMIT) return null;
    x = x * 10n + BigInt(s.charCodeAt(i) - 48);
    if (x > TWO63) return null;
    i += 1;
  }
  return [x, i];
}

// Go's leadingFraction from s[i]: [f, scale, next], accumulation stopping where Go's does.
function leadingFraction(s, i) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  while (i < s.length && isDigit(s[i])) {
    if (!overflow) {
      if (x > LEADING_LIMIT) {
        overflow = true;
      } else {
        const y = x * 10n + BigInt(s.charCodeAt(i) - 48);
        if (y > TWO63) overflow = true;
        else {
          x = y;
          scale *= 10;
        }
      }
    }
    i += 1;
  }
  return [x, scale, i];
}

// One segment of Go's parser from s[i]: {value, next} in nanoseconds, or {error} in Go's words about orig.
function goSegment(s, i, orig) {
  const invalid = { error: `time: invalid duration ${goQuote(orig)}` };
  if (s[i] !== '.' && !isDigit(s[i])) return invalid;
  const intPart = leadingInt(s, i);
  if (intPart === null) return invalid;
  let [v, j] = intPart;
  const pre = j !== i;
  let f = 0n;
  let scale = 1;
  let post = false;
  if (s[j] === '.') {
    const frac = leadingFraction(s, j + 1);
    [f, scale] = frac;
    post = frac[2] > j + 1;
    j = frac[2];
  }
  if (!pre && !post) return invalid;
  let k = j;
  while (k < s.length && s[k] !== '.' && !isDigit(s[k])) k += 1;
  if (k === j) return { error: `time: missing unit in duration ${goQuote(orig)}` };
  const unitText = s.slice(j, k);
  const unit = UNITS.get(unitText);
  if (unit === undefined) {
    return { error: `time: unknown unit ${goQuote(unitText)} in duration ${goQuote(orig)}` };
  }
  if (v > TWO63 / unit) return invalid;
  v *= unit;
  if (f > 0n) v += BigInt(Math.trunc(Number(f) * (Number(unit) / scale)));
  return { value: v, next: k };
}

// Go's time.ParseDuration: {ns} as a bigint, or {error} with Go's message.
function parseGoDuration(s) {
  let neg = false;
  let i = 0;
  if (s[0] === '-' || s[0] === '+') {
    neg = s[0] === '-';
    i = 1;
  }
  const rest = s.slice(i);
  if (rest === '0') return { ns: 0n };
  if (rest === '') return { error: `time: invalid duration ${goQuote(s)}` };
  let d = 0n;
  while (i < s.length) {
    const segment = goSegment(s, i, s);
    if (segment.error !== undefined) return segment;
    d += segment.value;
    if (d > MAX_TOTAL) return { error: `time: invalid duration ${goQuote(s)}` };
    i = segment.next;
  }
  return { ns: neg ? -d : d };
}

// OPA's duration grammar: {sign, segments} of {digits, unit}, or null when the string does not match whole.
function parseSegments(s) {
  let i = 0;
  let sign = '';
  if (s[0] === '-' || s[0] === '+') {
    sign = s[0];
    i = 1;
  }
  const segments = [];
  while (i < s.length) {
    const start = i;
    while (i < s.length && (isDigit(s[i]) || s[i] === '.')) i += 1;
    if (i === start) return null;
    const digits = s.slice(start, i);
    const unit = ['ms', 'us', '\u00b5s', 'ns'].find((u) => s.startsWith(u, i))
      ?? (s[i] >= 'a' && s[i] <= 'z' ? s[i] : null);
    if (unit === null) return null;
    i += unit.length;
    segments.push({ digits, unit });
  }
  return segments.length === 0 ? null : { sign, segments };
}

// Go's strconv.FormatFloat(x, 'f', -1, 64) for x >= 0: the shortest digits that read back as x, no exponent.
function formatHours(x) {
  if (!Number.isFinite(x)) return '+Inf';
  const text = String(x);
  const e = text.indexOf('e');
  if (e === -1) return text;
  const mantissa = text.slice(0, e).replace('.', '');
  const point = 1 + Number(text.slice(e + 1));
  if (point <= 0) return `0.${'0'.repeat(-point)}${mantissa}`;
  if (point >= mantissa.length) return mantissa + '0'.repeat(point - mantissa.length);
  return `${mantissa.slice(0, point)}.${mantissa.slice(point)}`;
}

// A d/w/y segment rewritten to hours, or null when its digits are no float64 (Go's strconv.ParseFloat refuses
// them, or they overflow it).
function rewriteSegment({ digits, unit }) {
  const coeff = COEFFICIENTS.get(unit);
  if (coeff === undefined) return digits + unit;
  if (!/^[0-9]*\.?[0-9]*$/.test(digits) || !/[0-9]/.test(digits)) return null;
  const value = Number(digits);
  if (!Number.isFinite(value)) return null;
  return `${formatHours(value * coeff)}h`;
}

// OPA's parseExtendedDuration: {ns} as a bigint, or {error} with OPA's message.
function parseExtendedDuration(s) {
  if (s === '') return { error: `time: invalid duration ${quote(s)}` };
  if (!/[dwy]/.test(s)) return parseGoDuration(s);
  const parsed = parseSegments(s);
  if (parsed === null) return { error: `time: invalid duration ${quote(s)}` };
  const parts = [parsed.sign];
  for (const segment of parsed.segments) {
    const rewritten = rewriteSegment(segment);
    if (rewritten === null) return { error: `time: invalid duration ${quote(s)}` };
    parts.push(rewritten);
  }
  const result = parseGoDuration(parts.join(''));
  if (result.error === undefined) return result;
  const cut = result.error.lastIndexOf(' ');
  const head = cut === -1 ? result.error : result.error.slice(0, cut);
  return { error: `${head} ${quote(s)}` };
}

defineBuiltin(NAME, {
  fn: (args) => {
    const text = operandOf(NAME, 1, args[0], 'string');
    const result = parseExtendedDuration(text);
    if (result.error !== undefined) throw builtinError(NAME, result.error);
    return num(result.ns);
  },
});
