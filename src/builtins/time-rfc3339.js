// L090-time-rfc3339: time.parse_rfc3339_ns in UTC (DESIGN.md "Leaves").
// Matches OPA v1.23.0's time.Parse(time.RFC3339, s) and UnixNano range check, and exports civilOf(ns).

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const NAME = 'time.parse_rfc3339_ns';
const LAYOUT = '2006-01-02T15:04:05Z07:00';
const NS_PER_SEC = 1000000000n;
const SEC_PER_DAY = 86400n;
const MIN_NS = -9223372036854775808n;
const MAX_NS = 9223372036854775807n;
const DAYS_IN_MONTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_START = [0, 0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

function isLeap(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysIn(year, month) {
  if (month === 2 && isLeap(year)) return 29;
  return DAYS_IN_MONTH[month];
}

function isDigit(code) {
  return code >= 48 && code <= 57;
}

function readDigits(s, pos, count) {
  if (pos + count > s.length) return -1;
  let val = 0;
  for (let i = 0; i < count; i += 1) {
    const code = s.charCodeAt(pos + i);
    if (!isDigit(code)) return -1;
    val = val * 10 + (code - 48);
  }
  return val;
}

function parseErr(raw, rem, elem) {
  return builtinError(
    NAME,
    `parsing time ${quote(raw)} as ${quote(LAYOUT)}: cannot parse ${quote(rem)} as ${quote(elem)}`,
  );
}

function msgErr(raw, detail) {
  return builtinError(NAME, `parsing time ${quote(raw)}: ${detail}`);
}

function expectLit(s, pos, ch) {
  if (pos >= s.length || s[pos] !== ch) throw parseErr(s, s.slice(pos), ch);
  return pos + 1;
}

function expectDigits(s, pos, count, elem) {
  const val = readDigits(s, pos, count);
  if (val < 0) throw parseErr(s, s.slice(pos), elem);
  return val;
}

function readHour(s, pos) {
  if (pos >= s.length || !isDigit(s.charCodeAt(pos))) throw parseErr(s, s.slice(pos), '15');
  const d0 = s.charCodeAt(pos) - 48;
  if (pos + 1 < s.length && isDigit(s.charCodeAt(pos + 1))) {
    return { val: d0 * 10 + (s.charCodeAt(pos + 1) - 48), pos: pos + 2 };
  }
  return { val: d0, pos: pos + 1 };
}

function readFraction(s, pos) {
  if (pos + 1 >= s.length) return { nanos: 0, pos };
  const sep = s[pos];
  if ((sep !== '.' && sep !== ',') || !isDigit(s.charCodeAt(pos + 1))) return { nanos: 0, pos };
  let end = pos + 1;
  while (end < s.length && isDigit(s.charCodeAt(end))) end += 1;
  const digits = s.slice(pos + 1, end);
  const nine = digits.length >= 9 ? digits.slice(0, 9) : digits.padEnd(9, '0');
  return { nanos: Number(nine), pos: end };
}

function readZone(s, pos) {
  if (pos >= s.length) throw parseErr(s, '', 'Z07:00');
  if (s[pos] === 'Z') return { offsetSec: 0, pos: pos + 1, err: null };
  const signChar = s[pos];
  if ((signChar !== '+' && signChar !== '-') || pos + 6 > s.length || s[pos + 3] !== ':') {
    throw parseErr(s, s.slice(pos), 'Z07:00');
  }
  const tzH = readDigits(s, pos + 1, 2);
  const tzM = readDigits(s, pos + 4, 2);
  if (tzH < 0 || tzM < 0) throw parseErr(s, s.slice(pos), 'Z07:00');
  let err = null;
  if (tzM > 60) err = 'time zone offset minute out of range';
  else if (tzH > 24) err = 'time zone offset hour out of range';
  const sign = signChar === '-' ? -1 : 1;
  return { offsetSec: sign * (tzH * 3600 + tzM * 60), pos: pos + 6, err };
}

function daysFromCivil(year, month, day) {
  const y = BigInt(month <= 2 ? year - 1 : year);
  const era = (y >= 0n ? y : y - 399n) / 400n;
  const yoe = y - era * 400n;
  const m = BigInt(month);
  const doy = (153n * (m + (m > 2n ? -3n : 9n)) + 2n) / 5n + BigInt(day) - 1n;
  const doe = yoe * 365n + yoe / 4n - yoe / 100n + doy;
  return era * 146097n + doe - 719468n;
}

function parseRfc3339(s) {
  const year = expectDigits(s, 0, 4, '2006');
  let pos = expectLit(s, 4, '-');
  const month = expectDigits(s, pos, 2, '01');
  if (month < 1 || month > 12) throw msgErr(s, 'month out of range');
  pos = expectLit(s, pos + 2, '-');
  const day = expectDigits(s, pos, 2, '02');
  if (day < 1 || day > 31) throw msgErr(s, 'day out of range');
  pos = expectLit(s, pos + 2, 'T');
  const hr = readHour(s, pos);
  if (hr.val > 23) throw msgErr(s, 'hour out of range');
  pos = expectLit(s, hr.pos, ':');
  const minute = expectDigits(s, pos, 2, '04');
  if (minute > 59) throw msgErr(s, 'minute out of range');
  pos = expectLit(s, pos + 2, ':');
  const second = expectDigits(s, pos, 2, '05');
  if (second > 59) throw msgErr(s, 'second out of range');
  const frac = readFraction(s, pos + 2);
  const zone = readZone(s, frac.pos);
  if (zone.err !== null) throw msgErr(s, zone.err);
  if (zone.pos < s.length) throw msgErr(s, `extra text: ${quote(s.slice(zone.pos))}`);
  if (day > daysIn(year, month)) throw msgErr(s, 'day out of range');
  const totalSec = daysFromCivil(year, month, day) * SEC_PER_DAY
    + BigInt(hr.val * 3600 + minute * 60 + second - zone.offsetSec);
  const ns = totalSec * NS_PER_SEC + BigInt(frac.nanos);
  if (ns < MIN_NS || ns > MAX_NS) throw builtinError(NAME, 'time outside of valid range');
  return num(ns);
}

function floorDivMod(a, b) {
  let q = a / b;
  let r = a % b;
  if (r < 0n) {
    r += b;
    q -= 1n;
  }
  return [q, r];
}

/**
 * The UTC civil time {year, month, day, hour, minute, second, nanos, weekday, yday} of `ns` (a bigint).
 * `month` is 1..12, `day` is 1..31, `weekday` is 0 (Sunday)..6 (Saturday), `yday` is 1..366.
 */
export function civilOf(ns) {
  const [totalSec, nanosBig] = floorDivMod(ns, NS_PER_SEC);
  const [days, secOfDayBig] = floorDivMod(totalSec, SEC_PER_DAY);
  const z = days + 719468n;
  const era = (z >= 0n ? z : z - 146096n) / 146097n;
  const doe = z - era * 146097n;
  const yoe = (doe - doe / 1460n + doe / 36524n - doe / 146096n) / 365n;
  const y = yoe + era * 400n;
  const doy = doe - (365n * yoe + yoe / 4n - yoe / 100n);
  const mp = (5n * doy + 2n) / 153n;
  const day = Number(doy - (153n * mp + 2n) / 5n + 1n);
  const month = Number(mp + (mp < 10n ? 3n : -9n));
  const year = Number(y + (month <= 2 ? 1n : 0n));
  const secOfDay = Number(secOfDayBig);
  const hour = Math.floor(secOfDay / 3600);
  const minute = Math.floor((secOfDay % 3600) / 60);
  const second = secOfDay % 60;
  const weekday = Number(((days + 4n) % 7n + 7n) % 7n);
  const yday = MONTH_START[month] + day + (month > 2 && isLeap(year) ? 1 : 0);
  return { year, month, day, hour, minute, second, nanos: Number(nanosBig), weekday, yday };
}

defineBuiltin(NAME, {
  fn: ([raw]) => parseRfc3339(operandOf(NAME, 1, raw, 'string')),
});
