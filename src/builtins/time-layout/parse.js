// L091-time-layout: Go's time.Parse(layout, value) in UTC, as nanoseconds since the epoch (a bigint), or a
// thrown Error whose message is Go's ParseError text letter for letter. The walk is Go's: literal layout text
// is skipped with runs of spaces treated as one, each element reads its field, a range error (month, hour,
// minute, second, a zone offset part, a negative fraction) is raised the moment its field is read and beats a
// syntax error in the same element, and the day of the month and the day of the year are validated last, after
// any extra text. Fields the layout omits are zero, or one where zero is impossible (January 1, year 0); a
// two-digit year is 19NN from 69 and 20NN below it; the weekday is checked for syntax and otherwise ignored; a
// fractional second may follow the seconds even when the layout does not name one. A zone abbreviation is UTC
// for "UTC", its signed hour for "GMT+3" and the like, and a zero offset for anything else Go accepts as a
// zone name (the local zone of the oracle is UTC, so no other abbreviation has an offset there); a numeric
// offset of exactly -1 second is, as in Go, indistinguishable from no offset at all.

import { DAYS_BEFORE, daysFromCivil, daysInMonth, isLeap } from './calendar.js';
import { LONG_DAYS, LONG_MONTHS, SHORT_DAYS, SHORT_MONTHS, nextChunk } from './chunk.js';
import { atoi, getnum, getnum3, isDigit, lookup, parseNanoseconds, quote, skip, timeZoneLength } from './read.js';

// How each numeric zone element slices its value: [total length, hour at, minute at, second at], -1 for a
// part the element does not carry, with ':' required before the minute and second parts of the colon forms.
const ZONE_SHAPES = {
  isoTZ: [5, 1, 3, -1],
  numTZ: [5, 1, 3, -1],
  isoShortTZ: [3, 1, -1, -1],
  numShortTZ: [3, 1, -1, -1],
  isoColonTZ: [6, 1, 4, -1],
  numColonTZ: [6, 1, 4, -1],
  isoSecondsTZ: [7, 1, 3, 5],
  numSecondsTZ: [7, 1, 3, 5],
  isoColonSecondsTZ: [9, 1, 4, 7],
  numColonSecondsTZ: [9, 1, 4, 7],
};

/** One numeric zone element (or an ISO element that did not read "Z"): mutates the state, answers ok. */
function readZone(state, std) {
  const [length, hourAt, minuteAt, secondAt] = ZONE_SHAPES[std];
  const value = state.value;
  if (value.length < length) return false;
  if (minuteAt === 4 && value[3] !== ':') return false;
  if (secondAt === 7 && value[6] !== ':') return false;
  const part = (at) => (at < 0 ? 0 : getnum(value.slice(at, at + 2), true)?.[0] ?? null);
  const hr = part(hourAt);
  const mm = hr === null ? null : part(minuteAt);
  const ss = mm === null ? null : part(secondAt);
  if ((hr ?? 0) > 24) state.range = 'time zone offset hour';
  if ((mm ?? 0) > 60) state.range = 'time zone offset minute';
  if ((ss ?? 0) > 60) state.range = 'time zone offset second';
  state.zoneOffset = ((hr ?? 0) * 60 + (mm ?? 0)) * 60 + (ss ?? 0);
  state.value = value.slice(length);
  if (value[0] === '-') state.zoneOffset = -state.zoneOffset;
  return value[0] === '+' || value[0] === '-';
}

/** The seconds element, with Go's unnamed fractional second behind it. Answers ok. */
function readSecond(state, chunk, layout) {
  const hit = getnum(state.value, chunk.std === 'zeroSecond');
  if (hit === null) return false;
  [state.second, state.value] = hit;
  if (state.second >= 60) {
    state.range = 'second';
    return true;
  }
  const value = state.value;
  if (value.length < 2 || (value[0] !== '.' && value[0] !== ',') || !isDigit(value[1])) return true;
  const next = nextChunk(layout).std;
  if (next === 'frac0' || next === 'frac9') return true;
  let n = 2;
  while (n < value.length && isDigit(value[n])) n += 1;
  const [nsec, range, ok] = parseNanoseconds(value, n);
  state.nsec = nsec;
  if (range !== '') state.range = range;
  state.value = value.slice(n);
  return ok;
}

/** A fractional-second element: fixed width for frac0, any width (or absent) for frac9. Answers ok. */
function readFraction(state, chunk) {
  if (chunk.std === 'frac0') {
    const ndigit = 1 + chunk.digits;
    if (state.value.length < ndigit) return false;
    const [nsec, range, ok] = parseNanoseconds(state.value, ndigit);
    state.nsec = nsec;
    if (range !== '') state.range = range;
    state.value = state.value.slice(ndigit);
    return ok;
  }
  const value = state.value;
  if (value.length < 2 || (value[0] !== '.' && value[0] !== ',') || !isDigit(value[1])) return true;
  let i = 0;
  while (i + 1 < value.length && isDigit(value[i + 1])) i += 1;
  const [nsec, range, ok] = parseNanoseconds(value, 1 + i);
  state.nsec = nsec;
  if (range !== '') state.range = range;
  state.value = value.slice(1 + i);
  return ok;
}

/** The year elements: "06" with its 69 pivot (a sign is read, as Go's atoi reads it), and "2006". */
function readYear(state, chunk) {
  if (chunk.std === 'year') {
    if (state.value.length < 2) return false;
    const year = atoi(state.value.slice(0, 2));
    if (year === null) return false;
    state.value = state.value.slice(2);
    state.year = year + (year >= 69 ? 1900 : 2000);
    return true;
  }
  if (state.value.length < 4 || !isDigit(state.value[0])) return false;
  const year = atoi(state.value.slice(0, 4));
  if (year === null) return false;
  state.value = state.value.slice(4);
  state.year = year;
  return true;
}

const NAME_FIELDS = { month: SHORT_MONTHS, longMonth: LONG_MONTHS, weekDay: SHORT_DAYS, longWeekDay: LONG_DAYS };
// The state field each numeric element fills, and its range error as [field, limit] (the value reaching the
// limit, or a month of zero, is out of range), where Go checks one as the field is read.
const NUMERIC_FIELDS = {
  numMonth: ['month', 'month', 13],
  zeroMonth: ['month', 'month', 13],
  day: ['day', null, 0],
  underDay: ['day', null, 0],
  zeroDay: ['day', null, 0],
  underYearDay: ['yday', null, 0],
  zeroYearDay: ['yday', null, 0],
  hour: ['hour', 'hour', 24],
  hour12: ['hour', 'hour', 13],
  zeroHour12: ['hour', 'hour', 13],
  minute: ['minute', 'minute', 60],
  zeroMinute: ['minute', 'minute', 60],
};

/** A name element (month or weekday) or an AM/PM element. Answers ok. */
function readNameOrMeridiem(state, chunk) {
  if (NAME_FIELDS[chunk.std] !== undefined) {
    const hit = lookup(NAME_FIELDS[chunk.std], state.value);
    if (hit === null) return false;
    if (chunk.std === 'month' || chunk.std === 'longMonth') state.month = hit[0] + 1;
    state.value = hit[1];
    return true;
  }
  const p = state.value.slice(0, 2);
  if (p.length < 2) return false;
  state.value = state.value.slice(2);
  if (p === (chunk.std === 'PM' ? 'PM' : 'pm')) state.pmSet = true;
  else if (p === (chunk.std === 'PM' ? 'AM' : 'am')) state.amSet = true;
  else return false;
  return true;
}

/** The plain numeric fields: month, day, day of year, hour, minute. Answers ok. */
function readField(state, chunk) {
  if (NUMERIC_FIELDS[chunk.std] === undefined) return readNameOrMeridiem(state, chunk);
  const under = chunk.std === 'underDay' ? 1 : chunk.std === 'underYearDay' ? 2 : 0;
  let rest = state.value;
  for (let i = 0; i < under && rest[0] === ' '; i += 1) rest = rest.slice(1);
  const hit = chunk.std.endsWith('YearDay') ? getnum3(rest, chunk.std === 'zeroYearDay') : getnum(rest, chunk.std.startsWith('zero'));
  if (hit === null) return false;
  const [n, after] = hit;
  state.value = after;
  const [field, range, limit] = NUMERIC_FIELDS[chunk.std];
  state[field] = n;
  if (range !== null && (n >= limit || (range === 'month' && n === 0))) state.range = range;
  return true;
}

/** The zone-name element "MST", and an ISO element reading "Z". Answers ok. */
function readZoneName(state, chunk) {
  if (chunk.std !== 'tzName') {
    if (state.value[0] !== 'Z') return readZone(state, chunk.std);
    state.value = state.value.slice(1);
    state.utc = true;
    return true;
  }
  if (state.value.startsWith('UTC')) {
    state.value = state.value.slice(3);
    state.utc = true;
    return true;
  }
  const n = timeZoneLength(state.value);
  if (n === 0) return false;
  state.zoneName = state.value.slice(0, n);
  state.value = state.value.slice(n);
  return true;
}

/** One element of the layout against the state; `layout` is what follows the element. Answers ok. */
function readElement(state, chunk, layout) {
  if (chunk.std === 'year' || chunk.std === 'longYear') return readYear(state, chunk);
  if (chunk.std === 'second' || chunk.std === 'zeroSecond') return readSecond(state, chunk, layout);
  if (chunk.std === 'frac0' || chunk.std === 'frac9') return readFraction(state, chunk);
  if (ZONE_SHAPES[chunk.std] !== undefined || chunk.std === 'tzName') return readZoneName(state, chunk);
  return readField(state, chunk);
}

/** The day-of-year conversion and its checks, as Go's: answers an error message suffix or ''. */
function settleYday(state) {
  let { yday } = state;
  let month = 0;
  let day = 0;
  if (isLeap(state.year)) {
    if (yday === 60) {
      month = 2;
      day = 29;
    } else if (yday > 60) yday -= 1;
  }
  if (yday < 1 || yday > 365) return ': day-of-year out of range';
  if (month === 0) {
    month = Math.floor((yday - 1) / 31) + 1;
    if (DAYS_BEFORE[month] < yday) month += 1;
    day = yday - DAYS_BEFORE[month - 1];
  }
  if (state.month >= 0 && state.month !== month) return ': day-of-year does not match month';
  state.month = month;
  if (state.day >= 0 && state.day !== day) return ': day-of-year does not match day';
  state.day = day;
  return '';
}

/** Go's time.Parse(layout, value) as nanoseconds since the epoch (a bigint); throws Go's ParseError text. */
export function parseLayout(layout, value) {
  const state = {
    value, year: 0, month: -1, day: -1, yday: -1, hour: 0, minute: 0, second: 0, nsec: 0,
    amSet: false, pmSet: false, utc: false, zoneOffset: -1, zoneName: '', range: '',
  };
  const fail = (message) => {
    throw new Error(message);
  };
  let rest = layout;
  for (;;) {
    const chunk = nextChunk(rest);
    const [afterPrefix, skipped] = skip(state.value, chunk.prefix);
    if (!skipped) {
      fail(`parsing time ${quote(value)} as ${quote(layout)}: cannot parse ${quote(afterPrefix)} as ${quote(chunk.prefix)}`);
    }
    state.value = afterPrefix;
    if (chunk.std === null) {
      if (state.value.length !== 0) fail(`parsing time ${quote(value)}: extra text: ${quote(state.value)}`);
      break;
    }
    rest = chunk.suffix;
    const hold = state.value;
    const ok = readElement(state, chunk, rest);
    if (state.range !== '') fail(`parsing time ${quote(value)}: ${state.range} out of range`);
    if (!ok) {
      fail(`parsing time ${quote(value)} as ${quote(layout)}: cannot parse ${quote(hold)} as ${quote(chunk.text)}`);
    }
  }
  if (state.pmSet && state.hour < 12) state.hour += 12;
  else if (state.amSet && state.hour === 12) state.hour = 0;
  if (state.yday >= 0) {
    const problem = settleYday(state);
    if (problem !== '') fail(`parsing time ${quote(value)}${problem}`);
  } else {
    if (state.month < 0) state.month = 1;
    if (state.day < 0) state.day = 1;
  }
  if (state.day < 1 || state.day > daysInMonth(state.year, state.month)) {
    fail(`parsing time ${quote(value)}: day out of range`);
  }
  let offset = 0;
  if (!state.utc && state.zoneOffset !== -1) offset = state.zoneOffset;
  else if (!state.utc && state.zoneName.length > 3 && state.zoneName.startsWith('GMT')) {
    offset = atoi(state.zoneName.slice(3)) * 3600;
  }
  const seconds =
    BigInt(daysFromCivil(state.year, state.month, state.day)) * 86400n +
    BigInt(state.hour * 3600 + state.minute * 60 + state.second - offset);
  return seconds * 1000000000n + BigInt(state.nsec);
}
