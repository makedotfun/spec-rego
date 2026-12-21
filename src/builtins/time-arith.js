// L093-time-arith: time.add_date (Go's normalisation), time.diff. Its row is in DESIGN.md "Leaves".
//
// time.add_date(x, years, months, days) is Go's Time.AddDate in UTC: the counts are added to the civil date and
// the result normalised as Go's Date normalises it, so 31 January plus a month is 3 March (the nonexistent
// 31 February rolling over), and a result outside the int64 nanosecond range is "time outside of valid range".
// time.diff(x, y) is the [years, months, days, hours, minutes, seconds] between the two civil times, the
// earlier first whichever way round they are given, borrowing from the next unit up when a part goes negative
// (the days borrowed are the length of the earlier time's month); nanoseconds take no part. The shared reading
// of a time operand and the calendar are in time-parts/civil.js, with the G04 group.

import { num } from '../core/number.js';
import { builtinError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { MAX_NS, MIN_NS, civilOf, daysFromCivil, intOperand, nsOf, timeOperand } from './time-parts/civil.js';

function addDate([value, years, months, days]) {
  const name = 'time.add_date';
  const t = civilOf(timeOperand(name, value));
  const totalMonths = (BigInt(t.year) + intOperand(name, 2, years)) * 12n
    + BigInt(t.month - 1) + intOperand(name, 3, months);
  const year = totalMonths >= 0n ? totalMonths / 12n : -((-totalMonths + 11n) / 12n);
  const month = totalMonths - year * 12n + 1n;
  const dayCount = daysFromCivil(year, month, 1n) + BigInt(t.day - 1) + intOperand(name, 4, days);
  const result = nsOf(dayCount, t.hour, t.minute, t.second, t.nanos);
  if (result < MIN_NS || result > MAX_NS) throw builtinError(name, 'time outside of valid range');
  return num(result);
}

function diff([a, b]) {
  const name = 'time.diff';
  let [first, second] = [timeOperand(name, a), timeOperand(name, b)];
  if (first > second) [first, second] = [second, first];
  const t1 = civilOf(first);
  const t2 = civilOf(second);
  let [year, month, day] = [t2.year - t1.year, t2.month - t1.month, t2.day - t1.day];
  let [hour, minute, secondOfMinute] = [t2.hour - t1.hour, t2.minute - t1.minute, t2.second - t1.second];
  if (secondOfMinute < 0) { secondOfMinute += 60; minute -= 1; }
  if (minute < 0) { minute += 60; hour -= 1; }
  if (hour < 0) { hour += 24; day -= 1; }
  if (day < 0) {
    // The days in the earlier time's month: the distance to the first of the next month.
    const next = t1.month === 12 ? [t1.year + 1, 1] : [t1.year, t1.month + 1];
    day += Number(daysFromCivil(BigInt(next[0]), BigInt(next[1]), 1n)
      - daysFromCivil(BigInt(t1.year), BigInt(t1.month), 1n));
    month -= 1;
  }
  if (month < 0) { month += 12; year -= 1; }
  return arrayOf([year, month, day, hour, minute, secondOfMinute].map((n) => num(n)));
}

defineBuiltin('time.add_date', { fn: addDate });
defineBuiltin('time.diff', { fn: diff });
