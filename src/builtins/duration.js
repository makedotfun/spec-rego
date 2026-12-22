// L094-duration: OPA v1.23.0 v1/topdown/time.go and Go's time.ParseDuration.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const NAME = 'time.parse_duration_ns';
const LIMIT = 1n << 63n;
const UNITS = new Map([
  ['ns', 1n], ['us', 1000n], ['µs', 1000n], ['μs', 1000n], ['ms', 1000000n],
  ['s', 1000000000n], ['m', 60000000000n], ['h', 3600000000000n],
]);
const HOURS = new Map([['d', 24], ['w', 168], ['y', 8760]]);

// The time package escapes control and non-ASCII characters byte by byte, unlike strconv.Quote.
function timeQuote(s) {
  let out = '"';
  for (const ch of s) {
    if (ch < ' ' || ch > '\x7f') out += encodeURIComponent(ch).toLowerCase().replaceAll('%', '\\x');
    else if (ch === '"' || ch === '\\') out += '\\' + ch;
    else out += ch;
  }
  return out + '"';
}

// OPA rewrites extended units with FormatFloat(hours, 'f', -1, 64). Expand the exponent
// in the shortest round-tripping decimal so even tiny values have a valid hour suffix.
function fixed(hours) {
  const [mantissa, exponent] = String(hours).split('e');
  if (!exponent) return mantissa;
  const digits = mantissa.replace('.', '');
  const point = 1 + Number(exponent);
  if (point <= 0) return '0.' + '0'.repeat(-point) + digits;
  return digits.padEnd(point, '0');
}

function rewrite(body, fail) {
  // durationparser/duration.peg applies to the entire input when d, w or y occurs.
  const segment = /([0-9.]+)(ms|us|µs|ns|[a-z])/y;
  let out = '';
  while (segment.lastIndex < body.length) {
    const match = segment.exec(body);
    if (!match) fail();
    const [raw, digits, unit] = match;
    const factor = HOURS.get(unit);
    if (!factor) {
      out += raw;
      continue;
    }
    const value = Number(digits);
    if (!Number.isFinite(value)) fail();
    out += fixed(value * factor) + 'h';
  }
  return out;
}

// Go's leadingFraction stops accumulating at overflow, then multiplies by the
// scaled unit in float64. Discard partial nanoseconds separately for each segment.
function fractionalNanos(digits, unit) {
  let value = 0n;
  let scale = 1;
  for (const digit of digits) {
    const next = value * 10n + BigInt(digit);
    if (next > LIMIT) break;
    value = next;
    scale *= 10;
  }
  return BigInt(Math.trunc(Number(value) * (Number(unit) / scale)));
}

function nanos(whole, fraction, suffix, fail) {
  if (!whole && !fraction) fail();
  const digits = whole.replace(/^0+/, '');
  if (digits.length > 19) fail();
  const value = BigInt(digits);
  if (value > LIMIT) fail();
  if (!suffix) fail('missing unit in duration');
  const unit = UNITS.get(suffix);
  if (!unit) fail(`unknown unit ${timeQuote(suffix)} in duration`);
  const result = value * unit + fractionalNanos(fraction, unit);
  if (result > LIMIT) fail();
  return result;
}

function parseDuration([arg]) {
  const s = operandOf(NAME, 1, arg, 'string');
  const negative = s.startsWith('-');
  const body = negative || s.startsWith('+') ? s.slice(1) : s;
  if (body === '0') return num(0);
  const extended = /[dwy]/.test(body);
  function fail(reason = 'invalid duration') {
    const original = extended ? quote(s) : timeQuote(s);
    throw builtinError(NAME, `time: ${reason} ${original}`);
  }
  if (!body) fail();
  const text = extended ? rewrite(body, fail) : body;
  const part = /(\d*)(?:\.(\d*))?([^\d.]*)/y;
  let total = 0n;
  while (part.lastIndex < text.length) {
    const [, whole, fraction = '', suffix] = part.exec(text);
    const amount = nanos(whole, fraction, suffix, fail);
    total = BigInt.asUintN(64, total + amount);
    if (total > LIMIT) fail();
  }
  if (!negative && total === LIMIT) fail();
  return num(negative ? -total : total);
}

defineBuiltin(NAME, { fn: parseDuration });
