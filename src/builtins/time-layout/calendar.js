// The proleptic Gregorian calendar in UTC, as Go's time package computes it: nanoseconds since the Unix epoch
// (bigints) to and from civil fields. Go's Date() normalises every field first (month into year, nanosecond into
// second, second into minute, minute into hour, hour into day) and then adds the day of the month, however far out
// of range, to the first of the month; AddDate relies on that (January 31 plus a month is March 3 or 2).

export const NS_PER_SEC = 1000000000n;
export const SEC_PER_DAY = 86400n;
export const MIN_NS = -(1n << 63n);
export const MAX_NS = (1n << 63n) - 1n;

export const LONG_DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const LONG_MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
export const SHORT_DAY_NAMES = LONG_DAY_NAMES.map((d) => d.slice(0, 3));
export const SHORT_MONTH_NAMES = LONG_MONTH_NAMES.map((m) => m.slice(0, 3));

/** Days before the first of each month in a common year (index 0 = January, 12 = the year's end). */
export const DAYS_BEFORE =[0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];

/** floor(a / b) for bigints. */
export function floorDiv(a, b) {
  const q = a / b;
  return (a % b !== 0n && (a < 0n) !== (b < 0n)) ? q - 1n : q;
}

/** a mod b, never negative, for bigints. */
export const floorMod = (a, b) => a - floorDiv(a, b) * b;

/** Whether `year` (a number) is a leap year. */
export const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

/** The days in `month` (1..12) of `year`. */
export function daysIn(month, year) {
  if (month === 2 && isLeap(year)) return 29;
  return DAYS_BEFORE[month] - DAYS_BEFORE[month - 1];
}

/** Days since 1970-01-01 of the first of `month` (1..12) in `year` plus `day - 1`; every argument a bigint. */
export function daysFromCivil(year, month, day) {
  const y = month <= 2n ? year - 1n : year;
  const era = floorDiv(y, 400n);
  const yoe = y - era * 400n;
  const mp = floorMod(month + 9n, 12n);
  const doy = floorDiv(153n * mp + 2n, 5n);
  const doe = yoe * 365n + floorDiv(yoe, 4n) - floorDiv(yoe, 100n) + doy;
  return era * 146097n + doe - 719468n + day - 1n;
}

/** The civil date {year, month, day} (numbers) of the day count `days` (a bigint) since 1970-01-01. */
export function civilFromDays(days) {
  const z = days + 719468n;
  const era = floorDiv(z, 146097n);
  const doe = z - era * 146097n;
  const yoe = floorDiv(doe - floorDiv(doe, 1460n) + floorDiv(doe, 36524n) - floorDiv(doe, 146096n), 365n);
  const doy = doe - (365n * yoe + floorDiv(yoe, 4n) - floorDiv(yoe, 100n));
  const mp = floorDiv(5n * doy + 2n, 153n);
  const day = Number(doy - floorDiv(153n * mp + 2n, 5n) + 1n);
  const month = Number(mp < 10n ? mp + 3n : mp - 9n);
  const year = Number(era * 400n + yoe + (month <= 2 ? 1n : 0n));
  return { year, month, day };
}

/**
 * The UTC civil time of `ns` (a bigint of nanoseconds since the epoch): {year, month, day, hour, minute, second,
 * nanos, weekday, yday}; weekday 0 is Sunday, yday counts from 1.
 */
export function civilOf(ns) {
  const secs = floorDiv(ns, NS_PER_SEC);
  const nanos = Number(ns - secs * NS_PER_SEC);
  const days = floorDiv(secs, SEC_PER_DAY);
  const sod = Number(secs - days * SEC_PER_DAY);
  const { year, month, day } = civilFromDays(days);
  const leapDay = month > 2 && isLeap(year) ? 1 : 0;
  return {
    year, month, day,
    hour: Math.floor(sod / 3600), minute: Math.floor((sod % 3600) / 60), second: sod % 60,
    nanos,
    weekday: Number(floorMod(days + 4n, 7n)),
    yday: DAYS_BEFORE[month - 1] + leapDay + day,
  };
}

// norm: Go's norm(hi, lo, base): carries `lo` into `hi` so that 0 <= lo < base; bigints.
function norm(hi, lo, base) {
  const carry = floorDiv(lo, base);
  return [hi + carry, lo - carry * base];
}

/**
 * Go's Date(year, month, day, hour, min, sec, nsec, UTC) as nanoseconds since the epoch (a bigint): every field a
 * number or bigint, any of them out of range, normalised as Go does.
 */
export function nanosOfCivil(year, month, day, hour, minute, second, nanos) {
  let [y, m] = norm(BigInt(year), BigInt(month) - 1n, 12n);
  let [sec, nsec] = norm(BigInt(second), BigInt(nanos), NS_PER_SEC);
  let min;
  [min, sec] = norm(BigInt(minute), sec, 60n);
  let hr;
  [hr, min] = norm(BigInt(hour), min, 60n);
  let d;
  [d, hr] = norm(BigInt(day), hr, 24n);
  const days = daysFromCivil(y, m + 1n, d);
  return (days * SEC_PER_DAY + hr * 3600n + min * 60n + sec) * NS_PER_SEC + nsec;
}

/** Whether `ns` (a bigint) is within Go's int64 nanosecond range. */
export const inNanoRange = (ns) => ns >= MIN_NS && ns <= MAX_NS;
