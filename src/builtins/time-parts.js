// L092-time-parts: time.date, time.clock, time.weekday. Its row is in DESIGN.md "Leaves".
//
// Each takes a time operand -- nanoseconds since the epoch, or [nanoseconds, time zone] -- and answers its UTC
// civil parts: [year, month, day], [hour, minute, second], or the weekday's English name. The shared reading of
// the operand and the calendar are in time-parts/civil.js, with the G04 group.

import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { civilOf, timeOperand } from './time-parts/civil.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parts(name, value) {
  return civilOf(timeOperand(name, value));
}

defineBuiltin('time.date', {
  fn: ([value]) => {
    const { year, month, day } = parts('time.date', value);
    return arrayOf([num(year), num(month), num(day)]);
  },
});

defineBuiltin('time.clock', {
  fn: ([value]) => {
    const { hour, minute, second } = parts('time.clock', value);
    return arrayOf([num(hour), num(minute), num(second)]);
  },
});

defineBuiltin('time.weekday', {
  fn: ([value]) => {
    // 1970-01-01, day 0, was a Thursday.
    const { days } = parts('time.weekday', value);
    return WEEKDAYS[Number(((days % 7n) + 11n) % 7n)];
  },
});
