// L094-duration: time.parse_duration_ns. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's parseExtendedDuration over Go's time.ParseDuration: a signed sequence of
// decimal numbers (fraction allowed) each with a unit ns, us, µs (U+00B5), μs (U+03BC), ms,
// s, m or h; the bare "0" needs no unit. OPA adds d (24h), w (7d) and y (365d): a string
// holding any of d, w or y is first read as sign plus number-unit segments, each extended
// segment rewritten to hours through float64 (digits * coefficient, shortest decimal), and
// the rewritten string handed to Go's parser, with any error re-quoted against the original.
// Errors are Go's words: `time: invalid duration "<text>"`, `time: missing unit in duration
// "<text>"`, `time: unknown unit "<unit>" in duration "<text>"`, all eval_builtin_error.
// Overflow past int64 nanoseconds, in either direction, is the invalid-duration error.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_duration_ns';
const MAX = 9223372036854775807n;
const UNITS = {
  ns: 1n, us: 1000n, 'µs': 1000n, 'μs': 1000n, ms: 1000000n,
  s: 1000000000n, m: 60000000000n, h: 3600000000000n,
};
const COEFF = { d: 24, w: 168, y: 8760 };

const quote = (text) => JSON.stringify(text);
const invalid = (orig) => builtinError(NAME, `time: invalid duration ${quote(orig)}`);

function leadingInt(s) {
  let i = 0;
  let x = 0n;
  while (i < s.length && s[i] >= '0' && s[i] <= '9') {
    if (x > MAX / 10n) return { x: 0n, rem: s, ok: false };
    x = x * 10n + BigInt(s[i]);
    i += 1;
  }
  return i === 0 ? { x: 0n, rem: s, ok: false } : { x, rem: s.slice(i), ok: true };
}

function leadingFraction(s) {
  if (s[0] !== '.') return { f: 0n, scale: 1, rem: s };
  let rest = s.slice(1);
  let f = 0n;
  let scale = 1;
  let overflow = false;
  let i = 0;
  while (i < rest.length && rest[i] >= '0' && rest[i] <= '9') {
    if (!overflow) {
      if (f > MAX / 10n) overflow = true;
      else {
        f = f * 10n + BigInt(rest[i]);
        scale *= 10;
      }
    }
    i += 1;
  }
  rest = rest.slice(i);
  return { f, scale, rem: rest };
}

// Go's time.ParseDuration, returning signed nanoseconds as a BigInt.
function parseGo(orig) {
  let s = orig;
  let neg = false;
  if (s !== '' && (s[0] === '-' || s[0] === '+')) {
    neg = s[0] === '-';
    s = s.slice(1);
  }
  if (s === '' ) throw invalid(orig);
  if (s === '0') return 0n;
  let d = 0n;
  while (s !== '') {
    if (!((s[0] >= '0' && s[0] <= '9') || s[0] === '.')) throw invalid(orig);
    const head = leadingInt(s);
    const frac = leadingFraction(head.rem);
    s = frac.rem;
    if (!head.ok && frac.f === 0n) throw invalid(orig);
    let i = 0;
    while (i < s.length && !(s[i] >= '0' && s[i] <= '9') && s[i] !== '.') i += 1;
    if (i === 0) throw builtinError(NAME, `time: missing unit in duration ${quote(orig)}`);
    const unitText = s.slice(0, i);
    const unit = UNITS[unitText];
    if (unit === undefined) {
      throw builtinError(NAME, `time: unknown unit ${quote(unitText)} in duration ${quote(orig)}`);
    }
    if (head.x > MAX / unit) throw invalid(orig);
    let v = head.x * unit;
    if (frac.f > 0n) v += BigInt(Math.trunc(Number(frac.f) * (Number(unit) / frac.scale)));
    if (v > MAX) throw invalid(orig);
    d += v;
    if (d > MAX) throw invalid(orig);
    s = s.slice(i);
  }
  return neg ? -d : d;
}

// Go's strconv.FormatFloat(hours, 'f', -1, 64): shortest decimal, never an exponent.
function formatHours(hours) {
  const text = String(hours);
  if (!text.includes('e')) return text;
  const [mantissa, expText] = text.split('e');
  const exp = Number(expText);
  const digits = mantissa.replace('.', '').replace('-', '');
  const sign = mantissa.startsWith('-') ? '-' : '';
  if (exp >= 0) return sign + digits + '0'.repeat(Math.max(0, exp - (digits.length - 1)));
  return `${sign}0.${'0'.repeat(-exp - 1)}${digits}`;
}

const SEGMENT = /^([0-9]+(?:\.[0-9]*)?|\.[0-9]+)([^0-9.]+)/;

function parseExtended(orig) {
  if (orig === '') throw invalid(orig);
  if (!/[dwy]/.test(orig)) return parseGo(orig);
  let rest = orig;
  let sign = '';
  if (rest[0] === '-' || rest[0] === '+') {
    sign = rest[0];
    rest = rest.slice(1);
  }
  let rewritten = sign;
  let segments = 0;
  while (rest !== '') {
    const m = SEGMENT.exec(rest);
    if (m === null) throw invalid(orig);
    const [, digits, unit] = m;
    rewritten += COEFF[unit] === undefined
      ? digits + unit
      : `${formatHours(Number(digits) * COEFF[unit])}h`;
    segments += 1;
    rest = rest.slice(m[0].length);
  }
  if (segments === 0) throw invalid(orig);
  try {
    return parseGo(rewritten);
  } catch (err) {
    const message = err && err.message ? err.message : '';
    const body = message.startsWith(`${NAME}: `) ? message.slice(NAME.length + 2) : message;
    const cut = body.lastIndexOf(' ');
    throw builtinError(NAME, `${cut === -1 ? body : body.slice(0, cut)} ${quote(orig)}`);
  }
}

defineBuiltin(NAME, {
  fn: ([v]) => num(parseExtended(operandOf(NAME, 1, v, 'string'))),
});
