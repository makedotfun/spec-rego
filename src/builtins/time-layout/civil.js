// L091-time-layout: the proleptic Gregorian calendar by Julian day numbers, and the names Go gives months and days.

const EPOCH = 2440588;

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const div = (a, b) => Math.floor(a / b);

export const leap = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** The days of a month, 1 to 12. */
export const monthLength = (month, year) => [31, leap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

/** The days from 1970-01-01 to the day. */
export function dayCount(year, month, day) {
  const shift = div(14 - month, 12);
  const y = year + 4800 - shift;
  const m = month + 12 * shift - 3;
  return day + div(153 * m + 2, 5) + 365 * y + div(y, 4) - div(y, 100) + div(y, 400) - 32045 - EPOCH;
}

/** `{year, month, day, weekday, yearDay}` of a count of days from 1970-01-01. */
export function dateOf(count) {
  const a = count + EPOCH + 32044;
  const b = div(4 * a + 3, 146097);
  const c = a - div(146097 * b, 4);
  const d = div(4 * c + 3, 1461);
  const e = c - div(1461 * d, 4);
  const m = div(5 * e + 2, 153);
  const year = 100 * b + d - 4800 + div(m, 10);
  return {
    year,
    month: m + 3 - 12 * div(m, 10),
    day: e - div(153 * m + 2, 5) + 1,
    weekday: (((count + 4) % 7) + 7) % 7,
    yearDay: count - dayCount(year, 1, 1) + 1,
  };
}
