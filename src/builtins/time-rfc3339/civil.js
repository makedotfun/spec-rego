// L090-time-rfc3339: proleptic Gregorian UTC civil time, and Go time.Parse(time.RFC3339, ...)
// ported from Go's time/format.go (parse, skip, getnum, parseNanoseconds, quote) as OPA's
// time.parse_rfc3339_ns calls it. All error text matches Go's time.ParseError.

const LAYOUT_BYTES = [...'2006-01-02T15:04:05Z07:00'].map((c) => c.charCodeAt(0));
const MIN_NS = -(1n << 63n);
const MAX_NS = (1n << 63n) - 1n;
const HEX = '0123456789abcdef';

function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp <= 0x7f) bytes.push(cp);
    else if (cp <= 0x7ff) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp <= 0xffff) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

// Go time's ParseError quote: every byte below space or at/above 0x80 becomes \xNN.
function goQuote(value) {
  const bytes = typeof value === 'string' ? [...value].map((c) => c.charCodeAt(0)) : value;
  let out = '"';
  for (const b of bytes) {
    if (b >= 0x80 || b < 0x20) out += `\\x${HEX[b >> 4]}${HEX[b & 15]}`;
    else if (b === 34 || b === 92) out += `\\${String.fromCharCode(b)}`;
    else out += String.fromCharCode(b);
  }
  return `${out}"`;
}

function cannot(orig, elem, rest) {
  return `parsing time ${goQuote(orig)} as ${goQuote(LAYOUT_BYTES)}: cannot parse ${goQuote(rest)} as ${goQuote(elem)}`;
}

function outOfRange(orig, field) {
  return `parsing time ${goQuote(orig)}: ${field} out of range`;
}

function extraText(orig, rest) {
  return `parsing time ${goQuote(orig)}: extra text: ${goQuote(rest)}`;
}

const digit = (bytes, at) => at < bytes.length && bytes[at] >= 48 && bytes[at] <= 57;

function twoDigits(bytes, pos) {
  if (!digit(bytes, pos) || !digit(bytes, pos + 1)) return null;
  return (bytes[pos] - 48) * 10 + (bytes[pos + 1] - 48);
}

function fourDigits(bytes, pos) {
  for (let i = 0; i < 4; i += 1) if (!digit(bytes, pos + i)) return null;
  let n = 0;
  for (let i = 0; i < 4; i += 1) n = n * 10 + (bytes[pos + i] - 48);
  return n;
}

const isLeap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function daysInMonth(month, year) {
  return month === 2 && isLeap(year) ? 29 : MONTH_DAYS[month - 1];
}

export function daysFromCivil(year, month, day) {
  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function civilFromDays(z0) {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  let year = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp + (mp < 10 ? 3 : -9);
  year += month <= 2 ? 1 : 0;
  return { year, month, day };
}

/** civilOf(ns): the UTC civil time of the bigint nanoseconds `ns`. */
export function civilOf(ns) {
  let sec;
  let nanos;
  if (ns >= 0n) {
    sec = ns / 1000000000n;
    nanos = Number(ns % 1000000000n);
  } else {
    sec = -((-ns + 999999999n) / 1000000000n);
    nanos = Number(ns - sec * 1000000000n);
  }
  let days = sec / 86400n;
  let rem = sec - days * 86400n;
  if (rem < 0n) {
    rem += 86400n;
    days -= 1n;
  }
  const daysNum = Number(days);
  const { year, month, day } = civilFromDays(daysNum);
  const hour = Number(rem / 3600n);
  const minute = Number((rem % 3600n) / 60n);
  const second = Number(rem % 60n);
  const weekday = (((daysNum + 4) % 7) + 7) % 7;
  const yday = daysFromCivil(year, month, day) - daysFromCivil(year, 1, 1) + 1;
  return { year, month, day, hour, minute, second, nanos, weekday, yday };
}

function consume(st, code) {
  if (st.pos >= st.len || st.orig[st.pos] !== code) return false;
  st.pos += 1;
  return true;
}

function parseDate(st) {
  const orig = st.orig;
  const year = fourDigits(orig, st.pos);
  if (year === null) return cannot(orig, '2006', orig.slice(st.pos));
  st.pos += 4;
  if (!consume(st, 45)) return cannot(orig, '-', orig.slice(st.pos));
  const monthAt = st.pos;
  const month = twoDigits(orig, monthAt);
  if (month === null) return cannot(orig, '01', orig.slice(monthAt));
  st.pos += 2;
  if (month <= 0 || month > 12) return outOfRange(orig, 'month');
  if (!consume(st, 45)) return cannot(orig, '-', orig.slice(st.pos));
  const dayAt = st.pos;
  const day = twoDigits(orig, dayAt);
  if (day === null) return cannot(orig, '02', orig.slice(dayAt));
  st.pos += 2;
  st.year = year;
  st.month = month;
  st.day = day;
  return null;
}

function parseHour(st) {
  const orig = st.orig;
  const at = st.pos;
  if (!digit(orig, at)) return { error: cannot(orig, '15', orig.slice(at)) };
  if (digit(orig, at + 1)) {
    st.pos = at + 2;
    st.hour = (orig[at] - 48) * 10 + (orig[at + 1] - 48);
  } else {
    st.pos = at + 1;
    st.hour = orig[at] - 48;
  }
  if (st.hour >= 24) return { error: outOfRange(orig, 'hour') };
  return null;
}

function parseClock(st) {
  const orig = st.orig;
  if (!consume(st, 84)) return cannot(orig, 'T', orig.slice(st.pos));
  const h = parseHour(st);
  if (h !== null) return h.error;
  if (!consume(st, 58)) return cannot(orig, ':', orig.slice(st.pos));
  const minAt = st.pos;
  const minute = twoDigits(orig, minAt);
  if (minute === null) return cannot(orig, '04', orig.slice(minAt));
  st.pos += 2;
  if (minute >= 60) return outOfRange(orig, 'minute');
  if (!consume(st, 58)) return cannot(orig, ':', orig.slice(st.pos));
  const secAt = st.pos;
  const second = twoDigits(orig, secAt);
  if (second === null) return cannot(orig, '05', orig.slice(secAt));
  st.pos += 2;
  if (second >= 60) return outOfRange(orig, 'second');
  st.minute = minute;
  st.second = second;
  return null;
}

function parseFraction(st) {
  const orig = st.orig;
  const at = st.pos;
  if (at + 1 >= st.len) return 0;
  const sep = orig[at];
  if (sep !== 46 && sep !== 44) return 0;
  if (!digit(orig, at + 1)) return 0;
  let end = at + 2;
  while (end < st.len && digit(orig, end)) end += 1;
  const frac = orig.slice(at, Math.min(end, at + 10));
  let n = 0;
  for (let i = 1; i < frac.length; i += 1) n = n * 10 + (frac[i] - 48);
  for (let i = frac.length; i < 10; i += 1) n *= 10;
  st.pos = end;
  return n;
}

function parseZone(st) {
  const orig = st.orig;
  if (st.pos < st.len && orig[st.pos] === 90) {
    st.pos += 1;
    st.zoneOffset = 0;
    return null;
  }
  const start = st.pos;
  if (st.len - start < 6 || orig[start + 3] !== 58) return cannot(orig, 'Z07:00', orig.slice(start));
  const sign = orig[start];
  let hr = 0;
  let mm = 0;
  let bad = false;
  const h = twoDigits(orig, start + 1);
  if (h === null) bad = true;
  else hr = h;
  if (!bad) {
    const m = twoDigits(orig, start + 4);
    if (m === null) bad = true;
    else mm = m;
  }
  let rangeField = '';
  if (hr > 24) rangeField = 'time zone offset hour';
  if (mm > 60) rangeField = 'time zone offset minute';
  let offset = hr * 3600 + mm * 60;
  if (sign !== 43 && sign !== 45) bad = true;
  else if (sign === 45) offset = -offset;
  st.zoneOffset = offset;
  st.pos = start + 6;
  if (rangeField !== '') return outOfRange(orig, rangeField);
  if (bad) return cannot(orig, 'Z07:00', orig.slice(start));
  return null;
}

/** parseRFC3339(text): the UTC nanosecond bigint of a Go RFC3339 parse, or { error }. */
export function parseRFC3339(text) {
  const orig = utf8Bytes(text);
  const st = { orig, len: orig.length, pos: 0, year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0, zoneOffset: 0 };
  const dateErr = parseDate(st);
  if (dateErr !== null) return { error: dateErr };
  const clockErr = parseClock(st);
  if (clockErr !== null) return { error: clockErr };
  const nanos = parseFraction(st);
  const zoneErr = parseZone(st);
  if (zoneErr !== null) return { error: zoneErr };
  if (st.pos !== st.len) return { error: extraText(orig, orig.slice(st.pos)) };
  if (st.day < 1 || st.day > daysInMonth(st.month, st.year)) return { error: outOfRange(orig, 'day') };
  const secOfDay = st.hour * 3600 + st.minute * 60 + st.second - st.zoneOffset;
  const total = BigInt(daysFromCivil(st.year, st.month, st.day)) * 86400n + BigInt(secOfDay);
  const ns = total * 1000000000n + BigInt(nanos);
  if (ns < MIN_NS || ns > MAX_NS) return { error: 'time outside of valid range' };
  return { ns };
}
