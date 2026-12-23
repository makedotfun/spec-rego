// L094-duration: time.parse_duration_ns. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/time.go parseExtendedDuration) is Go's time.ParseDuration plus the extended
// units d, w and y, and the extension is a rewrite, not a second parser:
//
// - A string with no d, w or y anywhere goes to Go's parser as it stands: an optional sign, then one or
//   more <number><unit> segments (ns, us, µs U+00B5, μs U+03BC, ms, s, m, h), a number being digits with
//   an optional fraction (`.5s` and `5.s` both read). The one bare number allowed is `0`, signed or not.
//   The magnitude accumulates in a uint64 capped at 2^63, so the positive maximum is 9223372036854775807
//   and `-9223372036854775808ns` is the one value past it. A segment's fraction contributes
//   trunc(float64(f) * (float64(unit) / scale)) nanoseconds, with f and scale stopping at the precision
//   Go's leadingFraction keeps, so a long run of 9s can round up to the next whole unit.
// - A string containing d, w or y must match OPA's durationparser grammar whole: an optional sign, then
//   segments of [0-9.]+ and a unit (ms, us, µs, ns, or any one lowercase letter). Each d/w/y segment is
//   rewritten to hours through a float64 (d = 24h, w = 168h, y = 8760h, so a year is 365 days):
//   strconv.ParseFloat of its digits, times the coefficient, written back with
//   strconv.FormatFloat(hours, 'f', -1, 64). Other segments pass through unchanged, and the rewritten
//   string goes to Go's parser. So `1.5d` is `36h`, a fractional extended segment keeps only float64
//   precision, Greek μs stops reading once a d/w/y is present, and an unknown one-letter unit is only
//   refused by Go's parser, after the rewrite.
// - Errors are eval_builtin_error `time.parse_duration_ns: <error>`. Go's own errors quote with the time
//   package's quote (every non-ASCII or control byte as \xNN): `time: invalid duration "-"`,
//   `time: missing unit in duration "1.5"`, `time: unknown unit "x" in duration "1x"`. On the extended
//   path OPA replaces the quoted rewritten string with the original, quoted as Go's %q quotes it
//   (strconv.Quote, core/text.js), and a grammar or ParseFloat failure is that same
//   `time: invalid duration <original>`.
// - A non-string operand is eval_type_error
//   `time.parse_duration_ns: operand 1 must be string but got <type>`.
//
// Whether an error stops the query or only leaves the call undefined is the evaluator's business.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const NAME = 'time.parse_duration_ns';
// 2^63: the magnitude cap Go accumulates against, one past the largest positive duration.
const LIMIT = 9223372036854775808n;
const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n], // U+00B5, the micro sign
  ['μs', 1000n], // U+03BC, Greek small mu; Go takes both, OPA's grammar only the first
  ['ms', 1000000n],
  ['s', 1000000000n],
  ['m', 60000000000n],
  ['h', 3600000000000n],
]);
// The extended units as hours, OPA's durationCoefficients.
const COEFFICIENTS = new Map([
  ['d', 24],
  ['w', 7 * 24],
  ['y', 365 * 24],
]);

const isDigit = (ch) => ch >= '0' && ch <= '9';

/** The UTF-8 bytes of one code point, for the time package's quoting. */
function utf8Bytes(cp) {
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
}

/**
 * `s` as Go's time.quote writes it: printable ASCII as itself (a quote or backslash escaped), and every
 * other byte of its UTF-8 as \xNN. Not strconv.Quote: a printable é is "\xc3\xa9" here.
 */
function timeQuote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x80) {
      for (const byte of utf8Bytes(cp)) out += `\\x${byte.toString(16).padStart(2, '0')}`;
    } else if (cp < 0x20) {
      out += `\\x${cp.toString(16).padStart(2, '0')}`;
    } else {
      if (ch === '"' || ch === '\\') out += '\\';
      out += ch;
    }
  }
  return `${out}"`;
}

/** A Go parse failure: the whole `time: ...` message, for the caller to wrap or rewrite. */
class DurationError extends Error {}

const invalid = (orig) => new DurationError(`time: invalid duration ${timeQuote(orig)}`);

/** Go's leadingInt at s[i:]: the integer and the index past it, or null past the 2^63 cap. */
function leadingInt(s, i) {
  let x = 0n;
  while (i < s.length && isDigit(s[i])) {
    if (x > LIMIT / 10n) return null;
    x = x * 10n + BigInt(s[i]);
    if (x > LIMIT) return null;
    i += 1;
  }
  return [x, i];
}

/**
 * Go's leadingFraction at s[i:] (just past the point): the fraction digits as an integer f, the float64
 * scale they were read at, and the index past them. Digits past the cap are consumed but not kept, and
 * the scale stops growing with them; a long run of zeros still grows the scale, to +Infinity in the end.
 */
function leadingFraction(s, i) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  while (i < s.length && isDigit(s[i])) {
    if (!overflow) {
      const y = x * 10n + BigInt(s[i]);
      if (x > (LIMIT - 1n) / 10n || y > LIMIT) overflow = true;
      else {
        x = y;
        scale *= 10;
      }
    }
    i += 1;
  }
  return [x, scale, i];
}

/** One segment's value in nanoseconds, or null when it overflows the cap. */
function segmentValue(v, f, scale, unit) {
  if (v > LIMIT / unit) return null;
  let value = v * unit;
  if (f > 0n) {
    value += BigInt(Math.trunc(Number(f) * (Number(unit) / scale)));
    if (value > LIMIT) return null;
  }
  return value;
}

/** Go's time.ParseDuration: the signed nanoseconds of `orig`, or a DurationError in Go's words. */
function parseGo(orig) {
  let i = 0;
  let neg = false;
  if (orig[0] === '-' || orig[0] === '+') {
    neg = orig[0] === '-';
    i = 1;
  }
  const rest = orig.slice(i);
  if (rest === '0') return 0n;
  if (rest === '') throw invalid(orig);
  let d = 0n;
  while (i < orig.length) {
    if (orig[i] !== '.' && !isDigit(orig[i])) throw invalid(orig);
    const whole = leadingInt(orig, i);
    if (whole === null) throw invalid(orig);
    const [v, afterWhole] = whole;
    const pre = afterWhole !== i;
    i = afterWhole;
    let f = 0n;
    let scale = 1;
    let post = false;
    if (orig[i] === '.') {
      const frac = leadingFraction(orig, i + 1);
      [f, scale] = frac;
      post = frac[2] !== i + 1;
      i = frac[2];
    }
    if (!pre && !post) throw invalid(orig);
    let j = i;
    while (j < orig.length && orig[j] !== '.' && !isDigit(orig[j])) j += 1;
    if (j === i) throw new DurationError(`time: missing unit in duration ${timeQuote(orig)}`);
    const unitText = orig.slice(i, j);
    const unit = UNITS.get(unitText);
    if (unit === undefined) {
      throw new DurationError(`time: unknown unit ${timeQuote(unitText)} in duration ${timeQuote(orig)}`);
    }
    const value = segmentValue(v, f, scale, unit);
    if (value === null) throw invalid(orig);
    d += value;
    if (d > LIMIT) throw invalid(orig);
    i = j;
  }
  if (neg) return -d;
  if (d > LIMIT - 1n) throw invalid(orig);
  return d;
}

/**
 * OPA's durationparser grammar over `s`: the sign and the [digits, unit] segments, or null when the
 * whole string is not sign? segment+. A unit is ms, us, µs (U+00B5 only) or ns, else one lowercase
 * letter, known or not; the digits are any run of digits and points.
 */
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
    let unit = null;
    for (const two of ['ms', 'us', 'µs', 'ns']) {
      if (s.startsWith(two, i)) unit = two;
    }
    if (unit === null && s[i] >= 'a' && s[i] <= 'z') unit = s[i];
    if (unit === null) return null;
    i += unit.length;
    segments.push([digits, unit]);
  }
  return segments.length === 0 ? null : { sign, segments };
}

/**
 * A float64 as strconv.FormatFloat(x, 'f', -1, 64) writes it: the shortest digits that read back as x,
 * never in exponent form. String(x) has the same digits; only its exponent form needs spreading out.
 */
function formatFloatF(x) {
  const text = String(x);
  const e = text.indexOf('e');
  if (e === -1) return text;
  const exp = Number(text.slice(e + 1));
  const mantissa = text.slice(0, e).replace('.', '');
  const point = 1 + exp; // where the decimal point falls among the mantissa digits
  if (point <= 0) return `0.${'0'.repeat(-point)}${mantissa}`;
  if (point >= mantissa.length) return mantissa + '0'.repeat(point - mantissa.length);
  return `${mantissa.slice(0, point)}.${mantissa.slice(point)}`;
}

/**
 * One segment rewritten for Go's parser, or null when an extended segment's digits are not a float64
 * strconv.ParseFloat accepts (more than one point, no digit, or past the largest float64), or when the
 * hours themselves overflow: Go writes that segment as +Infh, which its parser refuses as the same
 * invalid duration. Number() reads the same digits to the same double, and answers NaN or Infinity
 * exactly where ParseFloat errs; an underflow to zero is no error in either.
 */
function rewriteSegment([digits, unit]) {
  const coeff = COEFFICIENTS.get(unit);
  if (coeff === undefined) return digits + unit;
  const hours = Number(digits) * coeff;
  if (!Number.isFinite(hours)) return null;
  return `${formatFloatF(hours)}h`;
}

/** OPA's parseExtendedDuration: the signed nanoseconds of `s`, or a DurationError in OPA's words. */
function parseExtended(s) {
  if (s === '') throw new DurationError('time: invalid duration ""');
  if (!/[dwy]/.test(s)) return parseGo(s);
  const parsed = parseSegments(s);
  const rewritten = parsed?.segments.map(rewriteSegment);
  if (rewritten === undefined || rewritten.includes(null)) {
    throw new DurationError(`time: invalid duration ${quote(s)}`);
  }
  try {
    return parseGo(parsed.sign + rewritten.join(''));
  } catch (err) {
    if (!(err instanceof DurationError)) throw err;
    // OPA cuts the rewritten string out of Go's message and quotes the original in its place. The
    // rewritten string holds no space, so the last space of the message is the one before it.
    const msg = err.message.slice(0, err.message.lastIndexOf(' '));
    throw new DurationError(`${msg} ${quote(s)}`);
  }
}

defineBuiltin(NAME, {
  fn: (args) => {
    const s = operandOf(NAME, 1, args[0], 'string');
    try {
      return num(parseExtended(s));
    } catch (err) {
      if (err instanceof DurationError) throw builtinError(NAME, err.message);
      throw err;
    }
  },
});
