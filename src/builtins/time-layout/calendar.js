// L091-time-layout: the proleptic Gregorian calendar both directions, over the int64 nanosecond range
// (1677-09-21 to 2262-04-11) and the years a layout can name (0000 to 9999). Day counts are plain numbers:
// a few million either way, exact in a double. Only the nanosecond count itself needs a bigint.

export const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

const MONTH_LENGTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Days in `month` (1 to 12) of `year`. */
export const daysInMonth = (year, month) => MONTH_LENGTH[month - 1] + (month === 2 && isLeap(year) ? 1 : 0);

/** Days before each month in a common year, January first, with the whole year last (Go's daysBefore). */
export const DAYS_BEFORE = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];

/** Days from 1970-01-01 to year-month-day (Howard Hinnant's algorithm). */
export function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month > 2 ? month - 3 : month + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
}

/** The civil date of `days` days after 1970-01-01, as {year, month, day} (Hinnant's inverse). */
export function civilFromDays(days) {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

/**
 * The UTC civil fields of `ns` nanoseconds since the epoch (a bigint): the date, the clock, the nanosecond
 * within the second, Go's Weekday (0 for Sunday) and Go's YearDay (1 for January 1).
 */
export function civilOfNs(ns) {
  const perDay = 86400000000000n;
  let days = ns / perDay;
  let within = ns % perDay;
  if (within < 0n) {
    days -= 1n;
    within += perDay;
  }
  const seconds = Number(within / 1000000000n);
  const date = civilFromDays(Number(days));
  return {
    ...date,
    hour: Math.floor(seconds / 3600),
    minute: Math.floor(seconds / 60) % 60,
    second: seconds % 60,
    nanos: Number(within % 1000000000n),
    weekday: Number(((days + 4n) % 7n + 7n) % 7n), // 1970-01-01 was a Thursday
    yday: Number(days) - daysFromCivil(date.year, 1, 1) + 1,
  };
}
