// L093-time-arith: time.add_date and time.diff, as OPA's topdown/time.go computes them in UTC.
//
// time.add_date(t, years, months, days) is Go's t.AddDate: the civil date's fields are added to and time.Date
// normalises the result (a month past December carries into the year, a day past the month's end into the next month,
// so 2023-01-31 plus a month is 2023-03-03). The counts are OPA's IntOperand (an int64 written with no exponent; "1.0"
// is one, "1.5" and "1e0" are not). The result must lie within int64 nanoseconds ("time outside of valid range").
// Go does all of it in machine integers that wrap (AddDate's sums are ints; time.Date's day count is uint64 and its
// Unix seconds int64), so counts near the int64 limits can wrap back into range: adding 9223372036854775807 years to
// 0 is -31487616000000000. goDate below keeps every one of those wraps, step by step, as the Go 1.27 that built OPA
// v1.23.0 takes them (src/time/time.go: AddDate, Date, norm, dateToAbsDays, unixTime, Before, After, UnixNano).
//
// time.diff(t1, t2) is OPA's port of icza/gox's date difference (Apache 2.0, Copyright 2021 icza): the later time's
// fields less the earlier's, borrowing from the next larger unit, with the days of the earlier time's month.

import { num } from '../core/number.js';
import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { civilTime as civilOf, instantOf, leap } from './time-parts.js';

const NS_MIN = -(2n ** 63n);
const NS_MAX = 2n ** 63n - 1n;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const INTEGER_TEXT = /^(-?)([0-9]+)(?:\.0+)?$/;


// OPA's IntOperand: an int64 by util.Atoi64 (at most 19 characters after the sign, zeros only after a point).
function countOf(name, pos, x) {
  const { text } = operandOf(name, pos, x, 'number');
  const m = text.match(INTEGER_TEXT);
  const v = m !== null && text.length - m[1].length <= 19 ? BigInt(m[1] + m[2]) : null;
  if (v === null || v < NS_MIN || v > NS_MAX) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return v;
}

// Go's int64 and uint64 arithmetic: the value modulo 2^64, read signed or unsigned.
const i64 = (x) => BigInt.asIntN(64, x);
const u64 = (x) => BigInt.asUintN(64, x);
const ABS_YEARS = 292277022400n; // Go's absoluteYears: day 0 is March 1 of year -292277022400
const ABS_TO_UNIX = -9223372028741760000n; // Go's absoluteToUnix, in seconds
const UNIX_TO_INTERNAL = 62135596800n; // Go's unixToInternal, in seconds
// time.Unix(0, math.MinInt64) and time.Unix(0, math.MaxInt64) as [internal seconds, nanoseconds].
const FIRST = [UNIX_TO_INTERNAL - 9223372037n, 145224192n];
const LAST = [UNIX_TO_INTERNAL + 9223372036n, 854775807n];

// Go's norm(hi, lo, base): lo brought into [0, base), the carry moved into hi, in wrapping int arithmetic.
function norm(hi, lo, base) {
  if (lo < 0n) {
    const n = i64(i64(-lo - 1n) / base + 1n);
    return norm(i64(hi - n), i64(lo + n * base), base);
  }
  if (lo < base) return [hi, lo];
  const n = lo / base;
  return [i64(hi + n), i64(lo - n * base)];
}

// Go's dateToAbsDays(year, month, day): days from the absolute epoch, as uint64 arithmetic leaves them.
function absDays(year, month, day) {
  const janFeb = month < 3n ? 1n : 0n;
  const yday = ((979n * (month + 12n * janFeb)) - 2919n) >> 5n;
  const y = u64(u64(year) - janFeb + ABS_YEARS);
  const centuryDays = u64(146097n * (y / 100n)) / 4n;
  const cday = (1461n * (y % 100n)) / 4n;
  return u64(centuryDays + u64(i64(cday + yday + day) - 1n));
}

// Go's Date(year, month, day, ...) of a clock already in range, then UnixNano behind the Before/After range check.
function goDate(year, month, day, clock, nanos) {
  const [y, m] = norm(year, i64(month - 1n), 12n);
  const unix = i64(i64(absDays(y, m + 1n, day)) * 86400n + clock + ABS_TO_UNIX);
  const at = [i64(unix + UNIX_TO_INTERNAL), nanos];
  const before = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  if (before(at, FIRST) || before(LAST, at)) return null;
  return i64((at[0] - UNIX_TO_INTERNAL) * 1000000000n + nanos);
}

function addDate([t, y, m, d], { name }) {
  const c = civilOf(instantOf(name, t).ns);
  const years = countOf(name, 2, y);
  const months = countOf(name, 3, m);
  const days = countOf(name, 4, d);
  const clock = BigInt(c.hour * 3600 + c.minute * 60 + c.second);
  const ns = goDate(i64(BigInt(c.year) + years), i64(BigInt(c.month) + months), i64(BigInt(c.day) + days), clock, BigInt(c.nanos));
  if (ns === null) throw builtinError(name, 'time outside of valid range');
  return num(ns);
}

function diff([a, b], { name }) {
  let t1 = instantOf(name, a).ns;
  let t2 = instantOf(name, b).ns;
  if (t1 > t2) [t1, t2] = [t2, t1];
  const x = civilOf(t1);
  const y = civilOf(t2);
  const out = [y.year - x.year, y.month - x.month, y.day - x.day, y.hour - x.hour, y.minute - x.minute];
  let second = y.second - x.second;
  const borrow = [60, 24];
  if (second < 0) {
    second += 60;
    out[4] -= 1;
  }
  for (let i = 4; i >= 3; i--) {
    if (out[i] < 0) {
      out[i] += borrow[4 - i];
      out[i - 1] -= 1;
    }
  }
  if (out[2] < 0) {
    out[2] += MONTH_DAYS[x.month - 1] + (x.month === 2 && leap(BigInt(x.year)) ? 1 : 0);
    out[1] -= 1;
  }
  if (out[1] < 0) {
    out[1] += 12;
    out[0] -= 1;
  }
  return arrayOf([...out, second].map((v) => num(v)));
}

defineBuiltin('time.add_date', { fn: addDate });
defineBuiltin('time.diff', { fn: diff });
