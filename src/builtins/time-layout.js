// L091-time-layout: time.parse_ns and time.format with Go's reference layouts, in UTC (DESIGN.md "Leaves").
//
// The behaviour is OPA v1.23.0's, which is Go's time.Parse / Time.Format plus OPA's own wrapping:
//   - a layout that is exactly one of the ten accepted constant names (ANSIC, UnixDate, RubyDate, RFC822,
//     RFC822Z, RFC850, RFC1123, RFC1123Z, RFC3339, RFC3339Nano) stands for that Go layout, in both builtins;
//     every other string is a reference layout as it stands (so "Kitchen" is literal text, not a constant);
//   - time.parse_ns(layout, value) is Go's time.Parse: fields the layout omits default to year 0, January 1,
//     midnight; a two-digit year 69..99 is 19NN and 00..68 is 20NN; the weekday is checked for syntax and
//     otherwise ignored; a fractional second may follow the seconds field even when the layout has none; a
//     zone name (MST) other than UTC/GMT±h records a zero offset, as Go does for an unknown abbreviation; the
//     result must fit an int64 of nanoseconds, else `time outside of valid range`;
//   - time.format(x) takes ns, [ns, tz] or [ns, tz, layout]; the layout defaults to RFC3339Nano (an empty
//     layout string also defaults); ns must be an exact integer in int64 range, else `timestamp too big`.
// Time zones other than UTC are out of scope (DESIGN.md): "" and "UTC" (and "Local", which the oracle runs as
// UTC) are UTC; any other zone name is Go's LoadLocation error, `unknown time zone <name>`.
//
// The calendar is the proleptic Gregorian calendar, computed here from first principles (days-from-civil and
// its inverse) so the leaf does not depend on the parent leaf's civilOf being landed first; nanoseconds are
// BigInt throughout, so the int64 extremes are exact.

import { num, toBigInt, RegoNumber } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const PARSE = 'time.parse_ns';
const FORMAT = 'time.format';

const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;
const NS_PER_SEC = 1000000000n;
const SEC_PER_DAY = 86400n;

// OPA's acceptedTimeFormats: the only layout names either builtin expands.
const LAYOUT_CONSTANTS = Object.freeze({
  ANSIC: 'Mon Jan _2 15:04:05 2006',
  UnixDate: 'Mon Jan _2 15:04:05 MST 2006',
  RubyDate: 'Mon Jan 02 15:04:05 -0700 2006',
  RFC822: '02 Jan 06 15:04 MST',
  RFC822Z: '02 Jan 06 15:04 -0700',
  RFC850: 'Monday, 02-Jan-06 15:04:05 MST',
  RFC1123: 'Mon, 02 Jan 2006 15:04:05 MST',
  RFC1123Z: 'Mon, 02 Jan 2006 15:04:05 -0700',
  RFC3339: '2006-01-02T15:04:05Z07:00',
  RFC3339Nano: '2006-01-02T15:04:05.999999999Z07:00',
});

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_BEFORE_MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];

const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const daysInMonth = (month, year) => (month === 2 && isLeap(year) ? 29 : DAYS_BEFORE_MONTH[month] - DAYS_BEFORE_MONTH[month - 1]);

// Days since 1970-01-01 of a civil date, and the inverse. The era arithmetic floors, so year 0 and negative
// years (which a layout can only reach through defaults) behave as Go's proleptic calendar does.
function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400; // [0, 399]
  const mp = month > 2 ? month - 3 : month + 9; // March is 0
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z) {
  const zz = z + 719468;
  const era = Math.floor(zz / 146097);
  const doe = zz - era * 146097; // [0, 146096]
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  ); // [0, 399]
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153); // March is 0
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

// Go's quote() for parse errors: printable ASCII as it stands (with " and \ escaped); every other character
// as the \xNN of each of its UTF-8 bytes.
function quote(s) {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c >= 0x80 || c < 0x20) {
      for (const b of new TextEncoder().encode(ch)) out += `\\x${b.toString(16).padStart(2, '0')}`;
    } else {
      if (ch === '"' || ch === '\\') out += '\\';
      out += ch;
    }
  }
  return `${out}"`;
}

// A Go *time.ParseError's message, as OPA surfaces it after the builtin's name.
function parseError(layout, value, layoutElem, valueElem, message) {
  const text = message === ''
    ? `parsing time ${quote(value)} as ${quote(layout)}: cannot parse ${quote(valueElem)} as ${quote(layoutElem)}`
    : `parsing time ${quote(value)}${message}`;
  return builtinError(PARSE, text);
}

// The layout scanner: the first reference element in `layout`, as Go's nextStdChunk finds it. Returns
// {prefix, std, suffix}; std is null when the rest is all literal, else {kind, text} with, for a fractional
// second, {digits, sep} and, for a zone offset, {iso, colon, seconds, short}.
function nextChunk(layout) {
  const at = (i, s) => layout.startsWith(s, i);
  const startsLower = (i) => i < layout.length && layout[i] >= 'a' && layout[i] <= 'z';
  const chunk = (i, kind, len, extra = {}) => ({
    prefix: layout.slice(0, i),
    std: { kind, text: layout.slice(i, i + len), ...extra },
    suffix: layout.slice(i + len),
  });
  const ZERO_KINDS = ['zeroMonth', 'zeroDay', 'zeroHour12', 'zeroMinute', 'zeroSecond', 'year2'];
  const OFFSETS = [
    ['070000', { colon: false, seconds: true, short: false }],
    ['07:00:00', { colon: true, seconds: true, short: false }],
    ['0700', { colon: false, seconds: false, short: false }],
    ['07:00', { colon: true, seconds: false, short: false }],
    ['07', { colon: false, seconds: false, short: true }],
  ];
  for (let i = 0; i < layout.length; i++) {
    const c = layout[i];
    if (c === 'J') {
      if (at(i, 'January')) return chunk(i, 'longMonth', 7);
      if (at(i, 'Jan') && !startsLower(i + 3)) return chunk(i, 'month', 3);
    } else if (c === 'M') {
      if (at(i, 'Monday')) return chunk(i, 'longWeekday', 6);
      if (at(i, 'Mon') && !startsLower(i + 3)) return chunk(i, 'weekday', 3);
      if (at(i, 'MST')) return chunk(i, 'zoneName', 3);
    } else if (c === '0') {
      if (i + 1 < layout.length && layout[i + 1] >= '1' && layout[i + 1] <= '6') {
        return chunk(i, ZERO_KINDS[layout.charCodeAt(i + 1) - 49], 2);
      }
      if (at(i, '002')) return chunk(i, 'zeroYearDay', 3);
    } else if (c === '1') {
      if (at(i, '15')) return chunk(i, 'hour', 2);
      return chunk(i, 'numMonth', 1);
    } else if (c === '2') {
      if (at(i, '2006')) return chunk(i, 'longYear', 4);
      return chunk(i, 'day', 1);
    } else if (c === '_') {
      if (at(i, '_2006')) {
        // A literal underscore, then the long year.
        return { prefix: layout.slice(0, i + 1), std: { kind: 'longYear', text: '2006' }, suffix: layout.slice(i + 5) };
      }
      if (at(i, '__2')) return chunk(i, 'underYearDay', 3);
      if (at(i, '_2')) return chunk(i, 'underDay', 2);
    } else if (c === '3') {
      return chunk(i, 'hour12', 1);
    } else if (c === '4') {
      return chunk(i, 'minute', 1);
    } else if (c === '5') {
      return chunk(i, 'second', 1);
    } else if (c === 'P') {
      if (at(i, 'PM')) return chunk(i, 'pmUpper', 2);
    } else if (c === 'p') {
      if (at(i, 'pm')) return chunk(i, 'pmLower', 2);
    } else if (c === '-' || c === 'Z') {
      for (const [tail, shape] of OFFSETS) {
        if (at(i + 1, tail)) return chunk(i, 'zoneOffset', 1 + tail.length, { iso: c === 'Z', ...shape });
      }
    } else if (c === '.' || c === ',') {
      const d = layout[i + 1];
      if (d === '0' || d === '9') {
        let j = i + 1;
        while (j < layout.length && layout[j] === d) j++;
        const after = layout[j];
        if (after === undefined || after < '0' || after > '9') {
          return chunk(i, d === '0' ? 'frac0' : 'frac9', j - i, { digits: j - i - 1, sep: c });
        }
      }
    }
  }
  return { prefix: layout, std: null, suffix: '' };
}

const isDigitAt = (s, i) => i < s.length && s[i] >= '0' && s[i] <= '9';

// One or two digits (exactly two when fixed), as Go's getnum. Returns [n, rest] or null.
function getnum(s, fixed) {
  if (!isDigitAt(s, 0)) return null;
  if (!isDigitAt(s, 1)) return fixed ? null : [s.charCodeAt(0) - 48, s.slice(1)];
  return [(s.charCodeAt(0) - 48) * 10 + (s.charCodeAt(1) - 48), s.slice(2)];
}

// One to three digits (exactly three when fixed), as Go's getnum3.
function getnum3(s, fixed) {
  let n = 0;
  let i = 0;
  while (i < 3 && isDigitAt(s, i)) {
    n = n * 10 + (s.charCodeAt(i) - 48);
    i++;
  }
  if (i === 0 || (fixed && i !== 3)) return null;
  return [n, s.slice(i)];
}

// Go's atoi for a short field: an optional sign, then digits and nothing else. Null on failure.
function atoi(s) {
  const m = /^([+-]?)([0-9]+)$/.exec(s);
  if (m === null) return null;
  const n = Number(m[2]);
  return m[1] === '-' ? -n : n;
}

// A month or weekday name at the head of `value`, matched case-insensitively as Go's lookup does.
// Returns [index, rest] or null.
function lookupName(table, value) {
  const head = value.toLowerCase();
  for (let i = 0; i < table.length; i++) {
    if (head.startsWith(table[i].toLowerCase())) return [i, value.slice(table[i].length)];
  }
  return null;
}

// Skip a literal prefix, treating runs of spaces as equivalent (a layout space needs a value space, but any
// run matches any run), as Go's skip does. Returns the rest, or null with `at` the value where it failed.
function skipLiteral(value, prefix) {
  let v = value;
  let p = prefix;
  while (p.length > 0) {
    if (p[0] === ' ') {
      if (v.length > 0 && v[0] !== ' ') return { rest: null, at: v };
      p = p.replace(/^ +/, '');
      v = v.replace(/^ +/, '');
      continue;
    }
    if (v.length === 0 || v[0] !== p[0]) return { rest: null, at: v };
    p = p.slice(1);
    v = v.slice(1);
  }
  return { rest: v, at: v };
}

// The fractional second in value[0:nbytes] ('.' or ',' then digits, truncated past nanosecond precision),
// as Go's parseNanoseconds. Returns {nsec}, {range: 'fractional second'}, or null for a bad value. The digits
// go through atoi, so a sign is read as Go reads it: ".+12" is 120ms and ".-12" is out of range.
function parseNanoseconds(value, nbytes) {
  if (value[0] !== '.' && value[0] !== ',') return null;
  const take = Math.min(nbytes, 10);
  const n = atoi(value.slice(1, take));
  if (n === null) return null;
  if (n < 0) return { range: 'fractional second' };
  return { nsec: n * 10 ** (10 - take) };
}

// A signed zone offset like "+03" at the head of `value` (Go's parseSignedOffset): the sign and the whole
// run of digits, whose value must be at most 23. Its length, or 0.
function signedOffsetLength(value) {
  if (value[0] !== '+' && value[0] !== '-') return 0;
  let i = 1;
  let n = 0;
  while (isDigitAt(value, i)) {
    n = n * 10 + (value.charCodeAt(i) - 48);
    if (n > 23) return 0;
    i++;
  }
  return i === 1 ? 0 : i;
}

// The length of the zone abbreviation at the head of `value` (Go's parseTimeZone), or 0 when there is none:
// ChST/MeST, GMT with an optional signed hour, a signed offset, or a run of 3-5 capitals ending in T when
// longer than three (WITA excepted).
function zoneNameLength(value) {
  if (value.length < 3) return 0;
  if (value.startsWith('ChST') || value.startsWith('MeST')) return 4;
  if (value.startsWith('GMT')) {
    const rest = value.slice(3);
    return rest.length === 0 ? 3 : 3 + signedOffsetLength(rest);
  }
  if (value[0] === '+' || value[0] === '-') return signedOffsetLength(value);
  let n = 0;
  while (n < 6 && n < value.length && value[n] >= 'A' && value[n] <= 'Z') n++;
  if (n === 3) return 3;
  if (n === 4 && (value[3] === 'T' || value.startsWith('WITA'))) return 4;
  if (n === 5 && value[4] === 'T') return 5;
  return 0;
}

// Go's time.Parse(layout, value) as nanoseconds since the epoch (a BigInt, not yet range-checked), throwing
// the ParseError OPA would surface. Zone handling follows Go with a UTC local zone: a numeric offset shifts
// the instant, "UTC" and a Z offset pin it to UTC (and win over a numeric offset elsewhere in the layout),
// GMT±h shifts by whole hours, and any other abbreviation (or a bare signed offset read as a name) records a
// zero offset. Go's -1 sentinel for "no offset seen" is kept, so an offset of exactly -1 second is read as
// no offset at all.
function parseLayout(layout, value) {
  const origLayout = layout;
  const origValue = value;
  let rest = value;
  let lay = layout;
  let year = 0;
  let month = -1;
  let day = -1;
  let yday = -1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let nsec = 0;
  let amSet = false;
  let pmSet = false;
  let utcPinned = false;
  let zoneOffset = -1; // seconds east of UTC; -1 is Go's "none seen" sentinel
  let zoneName = '';

  for (;;) {
    const { prefix, std, suffix } = nextChunk(lay);
    const skipped = skipLiteral(rest, prefix);
    if (skipped.rest === null) throw parseError(origLayout, origValue, prefix, skipped.at, '');
    rest = skipped.rest;
    if (std === null) {
      if (rest.length !== 0) throw parseError(origLayout, origValue, '', rest, `: extra text: ${quote(rest)}`);
      break;
    }
    lay = suffix;
    const hold = rest;
    let bad = false;
    let range = '';

    switch (std.kind) {
      case 'year2': {
        if (rest.length < 2) { bad = true; break; }
        const n = atoi(rest.slice(0, 2));
        if (n === null) { bad = true; break; }
        rest = rest.slice(2);
        year = n >= 69 ? n + 1900 : n + 2000;
        break;
      }
      case 'longYear': {
        if (rest.length < 4 || !isDigitAt(rest, 0)) { bad = true; break; }
        const n = atoi(rest.slice(0, 4));
        if (n === null) { bad = true; break; }
        rest = rest.slice(4);
        year = n;
        break;
      }
      case 'month':
      case 'longMonth': {
        const hit = lookupName(std.kind === 'month' ? SHORT_MONTHS : LONG_MONTHS, rest);
        if (hit === null) { bad = true; break; }
        month = hit[0] + 1;
        rest = hit[1];
        break;
      }
      case 'numMonth':
      case 'zeroMonth': {
        const hit = getnum(rest, std.kind === 'zeroMonth');
        if (hit === null) { bad = true; break; }
        [month, rest] = hit;
        if (month <= 0 || month > 12) range = 'month';
        break;
      }
      case 'weekday':
      case 'longWeekday': {
        const hit = lookupName(std.kind === 'weekday' ? SHORT_DAYS : LONG_DAYS, rest);
        if (hit === null) { bad = true; break; }
        rest = hit[1]; // checked for syntax, otherwise ignored
        break;
      }
      case 'day':
      case 'underDay':
      case 'zeroDay': {
        if (std.kind === 'underDay' && rest[0] === ' ') rest = rest.slice(1);
        const hit = getnum(rest, std.kind === 'zeroDay');
        if (hit === null) { bad = true; break; }
        [day, rest] = hit;
        break;
      }
      case 'underYearDay':
      case 'zeroYearDay': {
        for (let i = 0; i < 2; i++) {
          if (std.kind === 'underYearDay' && rest[0] === ' ') rest = rest.slice(1);
        }
        const hit = getnum3(rest, std.kind === 'zeroYearDay');
        if (hit === null) { bad = true; break; }
        [yday, rest] = hit;
        break;
      }
      case 'hour': {
        const hit = getnum(rest, false);
        if (hit === null) { bad = true; break; }
        [hour, rest] = hit;
        if (hour >= 24) range = 'hour';
        break;
      }
      case 'hour12':
      case 'zeroHour12': {
        const hit = getnum(rest, std.kind === 'zeroHour12');
        if (hit === null) { bad = true; break; }
        [hour, rest] = hit;
        if (hour > 12) range = 'hour';
        break;
      }
      case 'minute':
      case 'zeroMinute': {
        const hit = getnum(rest, std.kind === 'zeroMinute');
        if (hit === null) { bad = true; break; }
        [minute, rest] = hit;
        if (minute >= 60) range = 'minute';
        break;
      }
      case 'second':
      case 'zeroSecond': {
        const hit = getnum(rest, std.kind === 'zeroSecond');
        if (hit === null) { bad = true; break; }
        [second, rest] = hit;
        if (second >= 60) { range = 'second'; break; }
        // A fractional second the layout does not mention is still read, maximal digits, either separator.
        if (rest.length >= 2 && (rest[0] === '.' || rest[0] === ',') && isDigitAt(rest, 1)) {
          const next = nextChunk(lay).std;
          if (next === null || (next.kind !== 'frac0' && next.kind !== 'frac9')) {
            let n = 2;
            while (isDigitAt(rest, n)) n++;
            const frac = parseNanoseconds(rest, n);
            if (frac === null) bad = true;
            else if (frac.range) range = frac.range;
            else nsec = frac.nsec;
            rest = rest.slice(n);
          }
        }
        break;
      }
      case 'pmUpper':
      case 'pmLower': {
        if (rest.length < 2) { bad = true; break; }
        const p = rest.slice(0, 2);
        rest = rest.slice(2);
        const [am, pm] = std.kind === 'pmUpper' ? ['AM', 'PM'] : ['am', 'pm'];
        if (p === pm) pmSet = true;
        else if (p === am) amSet = true;
        else bad = true;
        break;
      }
      case 'zoneOffset': {
        if (std.iso && rest[0] === 'Z') {
          rest = rest.slice(1);
          utcPinned = true;
          break;
        }
        const width = std.short ? 3 : std.seconds ? (std.colon ? 9 : 7) : std.colon ? 6 : 5;
        if (rest.length < width) { bad = true; break; }
        if (std.colon && (rest[3] !== ':' || (std.seconds && rest[6] !== ':'))) { bad = true; break; }
        const sign = rest[0];
        const hh = getnum(rest.slice(1, 3), true);
        const mm = std.short ? [0] : getnum(rest.slice(std.colon ? 4 : 3, std.colon ? 6 : 5), true);
        const ss = !std.seconds ? [0] : getnum(rest.slice(std.colon ? 7 : 5, std.colon ? 9 : 7), true);
        rest = rest.slice(width);
        if (hh === null || mm === null || ss === null) { bad = true; break; }
        if (hh[0] > 24) range = 'time zone offset hour';
        if (mm[0] > 60) range = 'time zone offset minute';
        if (ss[0] > 60) range = 'time zone offset second';
        zoneOffset = (hh[0] * 60 + mm[0]) * 60 + ss[0];
        if (sign === '-') zoneOffset = -zoneOffset;
        else if (sign !== '+') bad = true;
        break;
      }
      case 'zoneName': {
        if (rest.startsWith('UTC')) {
          utcPinned = true;
          rest = rest.slice(3);
          break;
        }
        const n = zoneNameLength(rest);
        if (n === 0) { bad = true; break; }
        zoneName = rest.slice(0, n);
        rest = rest.slice(n);
        break;
      }
      case 'frac0': {
        const ndigit = 1 + std.digits;
        if (rest.length < ndigit) { bad = true; break; }
        const frac = parseNanoseconds(rest, ndigit);
        if (frac === null) bad = true;
        else if (frac.range) range = frac.range;
        else nsec = frac.nsec;
        rest = rest.slice(ndigit);
        break;
      }
      case 'frac9': {
        if (rest.length < 2 || (rest[0] !== '.' && rest[0] !== ',') || !isDigitAt(rest, 1)) break; // omitted
        let n = 1;
        while (isDigitAt(rest, n)) n++;
        const frac = parseNanoseconds(rest, n);
        if (frac === null) bad = true;
        else if (frac.range) range = frac.range;
        else nsec = frac.nsec;
        rest = rest.slice(n);
        break;
      }
      default:
        bad = true;
    }

    if (range !== '') throw parseError(origLayout, origValue, std.text, rest, `: ${range} out of range`);
    if (bad) throw parseError(origLayout, origValue, std.text, hold, '');
  }

  if (pmSet && hour < 12) hour += 12;
  else if (amSet && hour === 12) hour = 0;

  if (yday >= 0) {
    let m = 0;
    let d = 0;
    let yd = yday;
    if (isLeap(year)) {
      if (yd === 60) { m = 2; d = 29; }
      else if (yd > 60) yd--;
    }
    if (yd < 1 || yd > 365) {
      throw parseError(origLayout, origValue, '', rest, ': day-of-year out of range');
    }
    if (m === 0) {
      m = Math.floor((yd - 1) / 31) + 1;
      if (DAYS_BEFORE_MONTH[m] < yd) m++;
      d = yd - DAYS_BEFORE_MONTH[m - 1];
    }
    if (month >= 0 && month !== m) {
      throw parseError(origLayout, origValue, '', rest, ': day-of-year does not match month');
    }
    month = m;
    if (day >= 0 && day !== d) {
      throw parseError(origLayout, origValue, '', rest, ': day-of-year does not match day');
    }
    day = d;
  } else {
    if (month < 0) month = 1;
    if (day < 0) day = 1;
  }

  if (day < 1 || day > daysInMonth(month, year)) {
    throw parseError(origLayout, origValue, '', rest, ': day out of range');
  }

  let offset = 0;
  if (!utcPinned) {
    if (zoneOffset !== -1) offset = zoneOffset;
    else if (zoneName.length > 3 && zoneName.startsWith('GMT')) offset = (atoi(zoneName.slice(3)) ?? 0) * 3600;
  }
  const days = BigInt(daysFromCivil(year, month, day));
  const secs = days * SEC_PER_DAY + BigInt(hour * 3600 + minute * 60 + second - offset);
  return secs * NS_PER_SEC + BigInt(nsec);
}

// Go's appendInt: the decimal form, zero-padded to `width` digits (the sign, if any, stands before the pad).
function appendInt(x, width) {
  const digits = String(Math.abs(x));
  return `${x < 0 ? '-' : ''}${digits.padStart(width, '0')}`;
}

const hour12 = (hour) => (hour % 12 === 0 ? 12 : hour % 12);

// Go's appendNano: a fractional second of `digits` places. Fixed (.000) keeps trailing zeros; trimmed (.999)
// drops them, and drops the separator too when nothing is left. More than nine places still print nine.
function appendNano(nanosec, std) {
  const trim = std.kind === 'frac9';
  if (trim && nanosec === 0) return '';
  let frac = String(nanosec).padStart(9, '0');
  if (std.digits < 9) frac = frac.slice(0, std.digits);
  if (trim) frac = frac.replace(/0+$/, '');
  return frac === '' ? '' : std.sep + frac;
}

// Go's Time.Format(layout) for a UTC instant given as int64 nanoseconds.
function formatLayout(ns, layout) {
  const sec = ns >= 0n || ns % NS_PER_SEC === 0n ? ns / NS_PER_SEC : ns / NS_PER_SEC - 1n;
  const nanosec = Number(ns - sec * NS_PER_SEC);
  const days = sec >= 0n || sec % SEC_PER_DAY === 0n ? sec / SEC_PER_DAY : sec / SEC_PER_DAY - 1n;
  const sod = Number(sec - days * SEC_PER_DAY);
  const { year, month, day } = civilFromDays(Number(days));
  const hour = Math.floor(sod / 3600);
  const minute = Math.floor((sod % 3600) / 60);
  const second = sod % 60;
  const weekday = ((Number(days) + 4) % 7 + 7) % 7; // 1970-01-01 was a Thursday
  const yday = Number(days) - daysFromCivil(year, 1, 1) + 1;

  let out = '';
  let lay = layout;
  for (;;) {
    const { prefix, std, suffix } = nextChunk(lay);
    out += prefix;
    if (std === null) break;
    lay = suffix;
    switch (std.kind) {
      case 'year2': out += appendInt(Math.abs(year) % 100, 2); break;
      case 'longYear': out += appendInt(year, 4); break;
      case 'month': out += SHORT_MONTHS[month - 1]; break;
      case 'longMonth': out += LONG_MONTHS[month - 1]; break;
      case 'numMonth': out += appendInt(month, 0); break;
      case 'zeroMonth': out += appendInt(month, 2); break;
      case 'weekday': out += SHORT_DAYS[weekday]; break;
      case 'longWeekday': out += LONG_DAYS[weekday]; break;
      case 'day': out += appendInt(day, 0); break;
      case 'underDay': out += `${day < 10 ? ' ' : ''}${day}`; break;
      case 'zeroDay': out += appendInt(day, 2); break;
      case 'underYearDay': out += `${yday < 100 ? (yday < 10 ? '  ' : ' ') : ''}${yday}`; break;
      case 'zeroYearDay': out += appendInt(yday, 3); break;
      case 'hour': out += appendInt(hour, 2); break;
      case 'hour12': out += appendInt(hour12(hour), 0); break;
      case 'zeroHour12': out += appendInt(hour12(hour), 2); break;
      case 'minute': out += appendInt(minute, 0); break;
      case 'zeroMinute': out += appendInt(minute, 2); break;
      case 'second': out += appendInt(second, 0); break;
      case 'zeroSecond': out += appendInt(second, 2); break;
      case 'pmUpper': out += hour >= 12 ? 'PM' : 'AM'; break;
      case 'pmLower': out += hour >= 12 ? 'pm' : 'am'; break;
      case 'zoneName': out += 'UTC'; break;
      case 'zoneOffset': {
        if (std.iso) { out += 'Z'; break; }
        out += '+00';
        if (!std.short) out += `${std.colon ? ':' : ''}00`;
        if (std.seconds) out += `${std.colon ? ':' : ''}00`;
        break;
      }
      case 'frac0':
      case 'frac9': out += appendNano(nanosec, std); break;
      default: break;
    }
  }
  return out;
}

const expandLayout = (layout) => LAYOUT_CONSTANTS[layout] ?? layout;

function stringOperand(name, pos, value) {
  if (typeof value !== 'string') throw operandTypeError(name, pos, value, 'string');
  return value;
}

defineBuiltin(PARSE, {
  fn: (args) => {
    const layout = stringOperand(PARSE, 1, args[0]);
    const value = stringOperand(PARSE, 2, args[1]);
    const ns = parseLayout(expandLayout(layout), value);
    if (ns < MIN_NS || ns > MAX_NS) throw builtinError(PARSE, 'time outside of valid range');
    return num(ns);
  },
});

defineBuiltin(FORMAT, {
  fn: (args) => {
    const x = args[0];
    let nsValue;
    let layout = '';
    if (Array.isArray(x)) {
      if (x.length === 0) {
        throw operandTypeError(FORMAT, 1, x, 'either number (ns) or [number (ns), string (tz)]');
      }
      if (!(x[0] instanceof RegoNumber)) throw operandTypeError(FORMAT, 1, x[0], 'number');
      nsValue = x[0];
      if (x.length > 1) {
        const tz = stringOperand(FORMAT, 1, x[1]);
        if (tz !== '' && tz !== 'UTC' && tz !== 'Local') {
          throw builtinError(FORMAT, `unknown time zone ${tz}`);
        }
      }
      if (x.length > 2) layout = stringOperand(FORMAT, 1, x[2]);
    } else if (x instanceof RegoNumber) {
      nsValue = x;
    } else {
      throw operandTypeError(FORMAT, 1, x, 'either number (ns) or [number (ns), string (tz)]');
    }
    // OPA reads ns through a big.Float and demands an exact int64: a fraction, or a magnitude past int64,
    // is `timestamp too big` either way.
    const ns = toBigInt(nsValue);
    if (ns === null || ns < MIN_NS || ns > MAX_NS) throw builtinError(FORMAT, 'timestamp too big');
    return formatLayout(ns, layout === '' ? LAYOUT_CONSTANTS.RFC3339Nano : expandLayout(layout));
  },
});
