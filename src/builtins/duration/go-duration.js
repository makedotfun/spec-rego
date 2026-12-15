// L094-duration: Go's time.ParseDuration (go1.26 src/time/format.go): a signed sum of decimal numbers each with a
// unit of ns, us, µs, μs, ms, s, m or h. The integer part is a uint64 that may not pass 1<<63; a fraction's digits
// and its scale are uint64 and float64; a fraction adds uint64(float64(f) * (float64(unit) / scale)); the sum may
// reach 1<<63, which only a negative duration (MinInt64) may keep. Every refusal is Go's message, the string quoted
// with strconv.Quote.

import { quoteTime } from './quote.js';

const POW63 = 1n << 63n;
const MAX_INT64 = POW63 - 1n;
const UNITS = new Map([
  ['ns', 1n], ['us', 1000n], ['µs', 1000n], ['μs', 1000n], ['ms', 1000000n],
  ['s', 1000000000n], ['m', 60000000000n], ['h', 3600000000000n],
]);
const isDigit = (c) => c >= '0' && c <= '9';

const refusal = (message, original) => `${message} ${quoteTime(original)}`;
const invalid = (original) => refusal('time: invalid duration', original);

/** leadingInt: the leading digits as a uint64, or error when they overrun. */
function leadingInt(s) {
  let x = 0n;
  let i = 0;
  for (; i < s.length && isDigit(s[i]); i += 1) {
    if (x > POW63 / 10n) return { error: true };
    x = x * 10n + BigInt(s[i]);
    if (x > POW63) return { error: true };
  }
  return { x, rest: s.slice(i) };
}

/** leadingFraction: the fraction's digits as a uint64 and its float64 scale; overflow keeps multiplying the scale. */
function leadingFraction(s) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  let i = 0;
  for (; i < s.length && isDigit(s[i]); i += 1) {
    if (overflow) continue;
    if (x > MAX_INT64 / 10n) {
      overflow = true;
      continue;
    }
    const y = x * 10n + BigInt(s[i]);
    if (y > POW63) {
      overflow = true;
      continue;
    }
    x = y;
    scale *= 10;
  }
  return { x, scale, rest: s.slice(i) };
}

/** One number-and-unit piece at the start of `s`: {value, rest} in nanoseconds, or {error}. */
function piece(s, orig) {
  if (!(s[0] === '.' || isDigit(s[0]))) return { error: invalid(orig) };
  const whole = leadingInt(s);
  if (whole.error) return { error: invalid(orig) };
  const pre = whole.rest.length !== s.length;
  let { rest } = whole;
  let f = 0n;
  let scale = 1;
  let post = false;
  if (rest !== '' && rest[0] === '.') {
    const frac = leadingFraction(rest.slice(1));
    post = frac.rest.length !== rest.length - 1;
    ({ x: f, scale, rest } = frac);
  }
  if (!pre && !post) return { error: invalid(orig) };
  let i = 0;
  while (i < rest.length && !(rest[i] === '.' || isDigit(rest[i]))) i += 1;
  if (i === 0) return { error: refusal('time: missing unit in duration', orig) };
  const u = rest.slice(0, i);
  rest = rest.slice(i);
  const unit = UNITS.get(u);
  if (unit === undefined) return { error: refusal(`time: unknown unit ${quoteTime(u)} in duration`, orig) };
  if (whole.x > POW63 / unit) return { error: invalid(orig) };
  let v = whole.x * unit;
  if (f > 0n) {
    v += BigInt(Math.trunc(Number(f) * (Number(unit) / scale)));
    if (v > POW63) return { error: invalid(orig) };
  }
  return { value: v, rest };
}

/** Go's time.ParseDuration(orig): {ns} or {error} carrying Go's message. */
export function goDuration(orig) {
  let s = orig;
  let d = 0n;
  let neg = false;
  if (s !== '' && (s[0] === '-' || s[0] === '+')) {
    neg = s[0] === '-';
    s = s.slice(1);
  }
  if (s === '0') return { ns: 0n };
  if (s === '') return { error: invalid(orig) };
  while (s !== '') {
    const part = piece(s, orig);
    if (part.error !== undefined) return part;
    d += part.value;
    if (d > POW63) return { error: invalid(orig) };
    s = part.rest;
  }
  if (neg) return { ns: -d };
  if (d > MAX_INT64) return { error: invalid(orig) };
  return { ns: d };
}
