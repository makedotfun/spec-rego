// L093-time-arith: time.add_date (Go's normalisation), time.diff.
// OPA's UTC calendar arithmetic builtins (topdown/time.go): time.add_date normalises overflowed
// months/days like Go's Time.AddDate; time.diff computes [years, months, days, hours, mins, secs].

import { isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isString } from '../core/value.js';

const MIN_INT64 = -9223372036854775808n;
const MAX_INT64 = 9223372036854775807n;
const DAY_NS = 86400000000000n;
const SEC_NS = 1000000000n;

function floorDiv(a, b) {
  const q = a / b;
  return a % b < 0n ? q - 1n : q;
}

function intOperand(name, pos, raw) {
  const val = operandOf(name, pos, raw, 'number');
  if (!isInteger(val)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return toBigInt(val);
}

function parseDiffArg(pos, raw) {
  let nsRaw = raw;
  if (isArray(raw)) {
    if (raw.length !== 2 || !isString(raw[1])) throw operandError('time.diff', pos, 'must be number or [ns, tz]');
    if (raw[1] !== '' && raw[1] !== 'UTC' && raw[1] !== 'Local') {
      throw builtinError('time.diff', `unknown time zone ${raw[1]}`);
    }
    nsRaw = raw[0];
  }
  const ns = intOperand('time.diff', pos, nsRaw);
  if (ns < MIN_INT64 || ns > MAX_INT64) throw builtinError('time.diff', 'timestamp too big');
  return ns;
}

function civilFromNs(ns) {
  const days = floorDiv(ns, DAY_NS);
  const remNs = ns - days * DAY_NS;
  const secs = remNs / SEC_NS;
  const z = days + 719468n;
  const era = floorDiv(z, 146097n);
  const doe = z - era * 146097n;
  const yoe = (doe - doe / 1460n + doe / 36524n - doe / 146096n) / 365n;
  const y = yoe + era * 400n;
  const doy = doe - (365n * yoe + yoe / 4n - yoe / 100n);
  const mp = (5n * doy + 2n) / 153n;
  const day = doy - (153n * mp + 2n) / 5n + 1n;
  const month = mp < 10n ? mp + 3n : mp - 9n;
  const year = month <= 2n ? y + 1n : y;
  return {
    year, month, day,
    hour: secs / 3600n,
    minute: (secs % 3600n) / 60n,
    second: secs % 60n,
    nanos: remNs % SEC_NS,
  };
}

function daysFromCivil(year, month, day) {
  const y = month <= 2n ? year - 1n : year;
  const era = floorDiv(y, 400n);
  const yoe = y - era * 400n;
  const m = month > 2n ? month - 3n : month + 9n;
  const doy = (153n * m + 2n) / 5n + day - 1n;
  const doe = yoe * 365n + yoe / 4n - yoe / 100n + doy;
  return era * 146097n + doe - 719468n;
}

function daysInMonth(year, month) {
  const isLeap = (year % 4n === 0n && year % 100n !== 0n) || year % 400n === 0n;
  const lens = [0n, 31n, isLeap ? 29n : 28n, 31n, 30n, 31n, 30n, 31n, 31n, 30n, 31n, 30n, 31n];
  return lens[Number(month)];
}

function builtinTimeAddDate([rawNs, rawY, rawM, rawD]) {
  const ns = intOperand('time.add_date', 1, rawNs);
  if (ns < MIN_INT64 || ns > MAX_INT64) throw builtinError('time.add_date', 'time outside of valid range');
  const addY = intOperand('time.add_date', 2, rawY);
  const addM = intOperand('time.add_date', 3, rawM);
  const addD = intOperand('time.add_date', 4, rawD);
  const c = civilFromNs(ns);
  const totalMonths = (c.year + addY) * 12n + (c.month - 1n) + addM;
  const normY = floorDiv(totalMonths, 12n);
  const normM = totalMonths - normY * 12n + 1n;
  const totalDays = daysFromCivil(normY, normM, 1n) + (c.day - 1n) + addD;
  const out = totalDays * DAY_NS + (c.hour * 3600n + c.minute * 60n + c.second) * SEC_NS + c.nanos;
  if (out < MIN_INT64 || out > MAX_INT64) throw builtinError('time.add_date', 'time outside of valid range');
  return num(out);
}

function builtinTimeDiff([rawA, rawB]) {
  let ns1 = parseDiffArg(1, rawA);
  let ns2 = parseDiffArg(2, rawB);
  if (ns1 > ns2) [ns1, ns2] = [ns2, ns1];
  const a = civilFromNs(ns1);
  const b = civilFromNs(ns2);
  let y = b.year - a.year;
  let mo = b.month - a.month;
  let d = b.day - a.day;
  let h = b.hour - a.hour;
  let mi = b.minute - a.minute;
  let s = b.second - a.second;
  if (s < 0n) { s += 60n; mi -= 1n; }
  if (mi < 0n) { mi += 60n; h -= 1n; }
  if (h < 0n) { h += 24n; d -= 1n; }
  if (d < 0n) { d += daysInMonth(a.year, a.month); mo -= 1n; }
  if (mo < 0n) { mo += 12n; y -= 1n; }
  return arrayOf([num(y), num(mo), num(d), num(h), num(mi), num(s)]);
}

defineBuiltin('time.add_date', { fn: builtinTimeAddDate });
defineBuiltin('time.diff', { fn: builtinTimeDiff });
