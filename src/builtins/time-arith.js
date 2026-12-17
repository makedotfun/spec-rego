// L093-time-arith: time.add_date (Go's normalisation), time.diff. Their row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/time.go (builtinAddDate, builtinDiff, tzTime, toSafeUnixNano): add_date takes
// Go's IntOperand (exact integer text, 1.0 accepted, 1.5 rejected) and hands the civil time to
// time.Date's normalisation (month and day overflow roll over); diff takes the calendar difference
// between two instants in the first operand's location, normalising negative fields. UTC only, as
// the design fixes these builtins; the calendar comes from L090-time-rfc3339.

import { RegoNumber, num } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { parseInstant } from './time-parts.js';
import { civilOf, daysFromCivil } from './time-rfc3339.js';

const MIN_NS = -(1n << 63n);
const MAX_NS = (1n << 63n) - 1n;

// util.Atoi64: digits with at most one decimal point and only zeros after it, up to 19 chars.
function atoi64(text) {
  let s = text;
  let negative = false;
  if (s[0] === '-' || s[0] === '+') {
    negative = s[0] === '-';
    s = s.slice(1);
  }
  if (s.length === 0 || s.length > 19) return null;
  let fraction = false;
  let n = 0n;
  for (const ch of s) {
    if (ch === '.') {
      if (fraction) return null;
      fraction = true;
      continue;
    }
    if (fraction) {
      if (ch === '0') continue;
      return null;
    }
    if (ch < '0' || ch > '9') return null;
    n = n * 10n + BigInt(ch);
  }
  if (!negative && n > 9223372036854775807n) return null;
  if (negative && n > 9223372036854775808n) return null;
  return negative ? -n : n;
}

function intOperand(value, pos, name) {
  if (!(value instanceof RegoNumber)) throw operandTypeError(name, pos, value, 'number');
  const v = atoi64(value.text);
  if (v === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return v;
}

const U64 = 1n << 64n;
const MASK64 = U64 - 1n;
const SIGN64 = 1n << 63n;
const ABSOLUTE_TO_UNIX = -9223372028741760000n;

function wrapU64(v) {
  return v & MASK64;
}

function wrapI64(v) {
  const r = v & MASK64;
  return r >= SIGN64 ? r - U64 : r;
}

// Go time.norm: move lo into [0, base) with int64 wrapping arithmetic.
function norm(hi, lo, base) {
  if (lo < 0n) {
    const n = wrapI64(-lo - 1n) / base + 1n;
    hi = wrapI64(hi - n);
    lo = wrapI64(lo + n * base);
  }
  if (lo >= base) {
    const n = lo / base;
    hi = wrapI64(hi + n);
    lo = wrapI64(lo - n * base);
  }
  return [hi, lo];
}

// Go time.dateToAbsDays, including uint64/int64 wrapping for out-of-range fields.
function dateToAbsDays(year, month, day) {
  const janFeb = month < 3 ? 1 : 0;
  const amonth = month + 12 * janFeb;
  const ayday = Math.floor((979 * amonth - 2919) / 32);
  const y = wrapU64(wrapU64(year) - BigInt(janFeb) + 292277022400n);
  const century = y / 100n;
  const cyear = Number(y % 100n);
  const cday = Math.floor(1461 * cyear / 4);
  const centurydays = wrapU64(wrapU64(146097n * century)) / 4n;
  const inner = wrapI64(wrapI64(BigInt(cday + ayday)) + day - 1n);
  return wrapU64(centurydays + wrapU64(inner));
}

function addDateInstant(ns, years, months, days) {
  const p = civilOf(ns);
  let year = wrapI64(BigInt(p.year) + years);
  let month = wrapI64(BigInt(p.month) + months);
  let day = wrapI64(BigInt(p.day) + days);
  let hour = BigInt(p.hour);
  let min = BigInt(p.minute);
  let sec = BigInt(p.second);
  let nsec = BigInt(p.nanos);
  let mm = wrapI64(month - 1n);
  [year, mm] = norm(year, mm, 12n);
  month = wrapI64(mm + 1n);
  [sec, nsec] = norm(sec, nsec, 1000000000n);
  [min, sec] = norm(min, sec, 60n);
  [hour, min] = norm(hour, min, 60n);
  [day, hour] = norm(day, hour, 24n);
  const absDays = dateToAbsDays(year, Number(month), day);
  const daySec = wrapI64(wrapI64(absDays) * 86400n);
  const clockSec = wrapI64(hour * 3600n + min * 60n + sec);
  const unix = wrapI64(wrapI64(daySec + clockSec) + ABSOLUTE_TO_UNIX);
  const out = unix * 1000000000n + nsec;
  return out < MIN_NS || out > MAX_NS ? null : out;
}

defineBuiltin('time.add_date', {
  fn: (operands) => {
    const name = 'time.add_date';
    const ns = parseInstant(operands[0], name);
    const years = intOperand(operands[1], 2, name);
    const months = intOperand(operands[2], 3, name);
    const days = intOperand(operands[3], 4, name);
    const out = addDateInstant(ns, years, months, days);
    if (out === null) throw builtinError(name, 'time outside of valid range');
    return num(out.toString());
  },
});

function monthDays(year, month) {
  if (month === 12) return daysFromCivil(year + 1, 1, 1) - daysFromCivil(year, 12, 1);
  return daysFromCivil(year, month + 1, 1) - daysFromCivil(year, month, 1);
}

defineBuiltin('time.diff', {
  fn: (operands) => {
    const name = 'time.diff';
    let a = parseInstant(operands[0], name);
    let b = parseInstant(operands[1], name);
    if (a > b) [a, b] = [b, a];
    const p1 = civilOf(a);
    const p2 = civilOf(b);
    let year = p2.year - p1.year;
    let month = p2.month - p1.month;
    let day = p2.day - p1.day;
    let hour = p2.hour - p1.hour;
    let min = p2.minute - p1.minute;
    let sec = p2.second - p1.second;
    if (sec < 0) {
      sec += 60;
      min -= 1;
    }
    if (min < 0) {
      min += 60;
      hour -= 1;
    }
    if (hour < 0) {
      hour += 24;
      day -= 1;
    }
    if (day < 0) {
      day += monthDays(p1.year, p1.month);
      month -= 1;
    }
    if (month < 0) {
      month += 12;
      year -= 1;
    }
    return arrayOf([num(year), num(month), num(day), num(hour), num(min), num(sec)]);
  },
});
