// Behavior checked against Open Policy Agent v1.23.0.
// OPA copyright The OPA Authors, Apache-2.0. See NOTICE.md.
// L090. UTC and numeric offsets. Matches the observable behavior of
// OPA v1.23.0 time.parse_rfc3339_ns, including Go's reference-layout errors.
import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_rfc3339_ns';
const LAYOUT = '2006-01-02T15:04:05Z07:00';
const NS = 1000000000n;
const SECONDS = 86400;
const ORIGIN = 719468; // days from 0000-03-01 to 1970-01-01

// Put February at the end of a year. March through July and August
// through December are identical 153-day blocks.
function serial(year, month, day) {
  const y = year - Number(month < 3);
  const m = (month + 9) % 12;
  const leaps = Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400);
  return 365 * y + leaps + Math.floor((153 * m + 2) / 5) + day - 1 - ORIGIN;
}

function divide(ns, size) {
  const q = ns / size;
  return ns % size < 0n ? q - 1n : q;
}

/** UTC fields, with January=1, Sunday=0 and January 1 at yday=1. */
export function civilOf(ns) {
  const days = divide(ns, NS * BigInt(SECONDS));
  const remainder = ns - days * NS * BigInt(SECONDS);
  const d = Number(days);
  let year = 1970 + Math.floor(d / 365.2425);
  if (serial(year, 1, 1) > d) year--;
  if (serial(year + 1, 1, 1) <= d) year++;
  let month = 1;
  while (month < 12 && serial(year, month + 1, 1) <= d) month++;
  const clock = Number(remainder / NS);
  return {
    year, month, day: 1 + d - serial(year, month, 1),
    hour: Math.floor(clock / 3600), minute: Math.floor(clock / 60) % 60,
    second: clock % 60, nanos: Number(remainder % NS),
    weekday: ((d + 4) % 7 + 7) % 7, yday: d - serial(year, 1, 1) + 1,
  };
}

// Layout diagnostics use escaped UTF-8 bytes, even for a printable
// non-ASCII character. Escape the original string exactly once.
function quoted(value) {
  const body = value.toWellFormed().replace(/[^\x20-\x7f]|["\\]/gu, (ch) => {
    if (ch === '"' || ch === '\\') return '\\' + ch;
    return encodeURIComponent(ch).toLowerCase().replaceAll('%', '\\x');
  });
  return '"' + body + '"';
}

function reader(text) {
  let cursor = 0;
  const rest = () => text.slice(cursor);
  const prefix = 'parsing time ' + quoted(text);
  function problem(message) {
    throw builtinError(NAME, prefix + ': ' + message);
  }
  function mismatch(layout) {
    throw builtinError(NAME, prefix + ' as "' + LAYOUT + '": cannot parse ' + quoted(rest()) + ' as "' + layout + '"');
  }
  function take(n) {
    cursor += n;
    return text.slice(cursor - n, cursor);
  }
  function literal(token) {
    if (!text.startsWith(token, cursor)) mismatch(token);
    take(token.length);
  }
  function limit(n, name, lo, hi) {
    if (n < lo || n > hi) problem(name + ' out of range');
    return n;
  }
  function field(token, name, lo, hi) {
    const width = token === '15' && !/\d/.test(text[cursor + 1] ?? '') ? 1 : token.length;
    const piece = text.slice(cursor, cursor + width);
    if (piece.length < width || !/^\d+$/.test(piece)) mismatch(token);
    return limit(Number(take(width)), name, lo, hi);
  }
  function fraction() {
    const piece = /^[.,](\d+)/.exec(rest());
    if (!piece) return 0n;
    take(piece[0].length);
    return BigInt(piece[1].slice(0, 9).padEnd(9, '0'));
  }
  function zone() {
    if (text[cursor] === 'Z') {
      take(1);
      return 0;
    }
    const piece = /^([+-])(\d\d):(\d\d)/.exec(rest());
    if (!piece) mismatch('Z07:00');
    take(6);
    const minute = limit(Number(piece[3]), 'time zone offset minute', 0, 60);
    const hour = limit(Number(piece[2]), 'time zone offset hour', 0, 24);
    return (hour * 60 + minute) * (piece[1] === '-' ? -60 : 60);
  }
  return { field, literal, fraction, zone, rest, problem };
}

function parse([value]) {
  const { field, literal, fraction, zone, rest, problem } = reader(operandOf(NAME, 1, value, 'string'));
  const y = field('2006', 'year', 0, 9999);
  literal('-');
  const m = field('01', 'month', 1, 12);
  literal('-');
  const d = field('02', 'day', 0, 99);
  literal('T');
  const h = field('15', 'hour', 0, 23);
  literal(':');
  const min = field('04', 'minute', 0, 59);
  literal(':');
  const sec = field('05', 'second', 0, 59);
  const nanos = fraction();
  const offset = zone();
  if (rest()) problem('extra text: ' + quoted(rest()));
  const day = serial(y, m, d);
  const next = m === 12 ? serial(y + 1, 1, 1) : serial(y, m + 1, 1);
  if (!d || day >= next) problem('day out of range');
  // The entire civil instant in seconds fits a safe integer. Multiply only
  // after moving to bigint so the last digit survives near both boundaries.
  const stamp = BigInt(day * SECONDS + h * 3600 + min * 60 + sec - offset) * NS + nanos;
  if (BigInt.asIntN(64, stamp) !== stamp) throw builtinError(NAME, 'time outside of valid range');
  return num(stamp);
}

defineBuiltin(NAME, { fn: parse });
