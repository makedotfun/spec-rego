// L094-duration: the time.parse_duration_ns builtin: Go's time.ParseDuration, extended by OPA's parseExtendedDuration
// with day, week and year segments (topdown/time.go, topdown/durationparser). A string with no d, w or y goes to
// Go's parser as it is. One with any of them is read as a sign and segments of [0-9.]+ and a unit (ms, us, µs, ns or
// one lowercase letter), each d/w/y segment rewritten to `hourFloat h` (hours as Go's shortest float text), then
// Go's parser over the rewritten string; its refusal is cut at its last space and reworded with the original.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { goDuration } from './duration/go-duration.js';
import { quoteStrconv } from './duration/quote.js';

const NAME = 'time.parse_duration_ns';
const EXTENDED = new Map([['d', 24], ['w', 168], ['y', 8760]]);
const SHORT = ['ms', 'us', 'µs', 'ns'];
const isDigit = (c) => c >= '0' && c <= '9';

const invalid = (s) => `time: invalid duration ${quoteStrconv(s)}`;

/** Go's FormatFloat(x, 'f', -1, 64): the shortest round-trip decimal, never in exponent form. */
function floatF(x) {
  const s = String(x);
  if (!s.includes('e')) return s;
  const [mant, expText] = s.split('e');
  const exp = Number(expText);
  const neg = mant.startsWith('-');
  const [ip, fp = ''] = (neg ? mant.slice(1) : mant).split('.');
  const digits = ip + fp;
  const point = ip.length + exp;
  if (point <= 0) return `${neg ? '-' : ''}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${neg ? '-' : ''}${digits}${'0'.repeat(point - digits.length)}`;
  return `${neg ? '-' : ''}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** One segment's unit at `at`: a two-letter one of SHORT, or a single lowercase letter; null when none. */
function unitAt(s, at) {
  for (const u of SHORT) if (s.startsWith(u, at)) return u;
  return /^[a-z]$/.test(s[at] ?? '') ? s[at] : null;
}

/** OPA's durationparser: {sign, segments: [{digits, unit}]} or null when the text does not match the grammar. */
function parseSegments(s) {
  let at = 0;
  let sign = '';
  if (s[0] === '+' || s[0] === '-') {
    sign = s[0];
    at = 1;
  }
  const segments = [];
  while (at < s.length) {
    const start = at;
    while (at < s.length && (isDigit(s[at]) || s[at] === '.')) at += 1;
    if (at === start) return null;
    const digits = s.slice(start, at);
    const unit = unitAt(s, at);
    if (unit === null) return null;
    segments.push({ digits, unit });
    at += unit.length;
  }
  return segments.length === 0 ? null : { sign, segments };
}

/** rewriteDuration: each d/w/y segment as hours, its float text, then `h`; null when a digits text is no float. */
function rewrite(segments) {
  let out = '';
  for (const { digits, unit } of segments) {
    const coeff = EXTENDED.get(unit);
    if (coeff === undefined) {
      out += digits + unit;
      continue;
    }
    const val = Number(digits);
    if (!Number.isFinite(val)) return null;
    out += `${floatF(val * coeff)}h`;
  }
  return out;
}

/** OPA's parseExtendedDuration(s): nanoseconds (bigint) or {error} with the message OPA reports. */
export function extendedDuration(s) {
  if (s === '') return { error: invalid(s) };
  if (!/[dwy]/.test(s)) return goDuration(s);
  const parsed = parseSegments(s);
  const rewritten = parsed === null ? null : parsed.sign + rewrite(parsed.segments);
  if (rewritten === null) return { error: invalid(s) };
  const result = goDuration(rewritten);
  if (result.error === undefined) return result;
  const cut = result.error.lastIndexOf(' ');
  const head = cut === -1 ? result.error : result.error.slice(0, cut);
  return { error: `${head} ${quoteStrconv(s)}` };
}

function parseDurationNanos(args) {
  const s = operandOf(NAME, 1, args[0], 'string');
  const result = extendedDuration(s);
  if (result.error !== undefined) throw builtinError(NAME, result.error);
  return num(result.ns.toString());
}

defineBuiltin(NAME, { fn: parseDurationNanos });
