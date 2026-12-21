// Go's Time.Format (time/format.go appendFormat): the layout's literal text copied, each reference chunk replaced
// by the field it stands for; zone chunks print `Z` for UTC in the ISO forms, otherwise a signed offset; fraction
// chunks print as many digits as the layout has, the `9` forms trimmed of trailing zeros.

import { LONG_DAY_NAMES, LONG_MONTH_NAMES, SHORT_DAY_NAMES, SHORT_MONTH_NAMES } from './calendar.js';
import { STD, nextStdChunk } from './layout.js';

// padInt: Go's appendInt: a minus sign for a negative, the digits zero-padded to `width`.
const padInt = (x, width) => (x < 0 ? '-' : '') + String(Math.abs(x)).padStart(width, '0');

const ISO = new Set([STD.ISO8601_TZ, STD.ISO8601_COLON_TZ, STD.ISO8601_SECONDS_TZ, STD.ISO8601_SHORT_TZ,
  STD.ISO8601_COLON_SECONDS_TZ]);
const COLON = new Set([STD.ISO8601_COLON_TZ, STD.NUM_COLON_TZ, STD.ISO8601_COLON_SECONDS_TZ,
  STD.NUM_COLON_SECONDS_TZ]);
const SHORT = new Set([STD.NUM_SHORT_TZ, STD.ISO8601_SHORT_TZ]);
const SECONDS = new Set([STD.ISO8601_SECONDS_TZ, STD.NUM_SECONDS_TZ, STD.NUM_COLON_SECONDS_TZ,
  STD.ISO8601_COLON_SECONDS_TZ]);

// zoneText: a numeric zone chunk for `offset` seconds east of UTC.
function zoneText(std, offset) {
  if (offset === 0 && ISO.has(std)) return 'Z';
  let zone = Math.trunc(offset / 60);
  let abs = offset;
  let out = '+';
  if (zone < 0) {
    out = '-';
    zone = -zone;
    abs = -abs;
  }
  out += padInt(Math.trunc(zone / 60), 2);
  if (COLON.has(std)) out += ':';
  if (!SHORT.has(std)) out += padInt(zone % 60, 2);
  if (SECONDS.has(std)) out += (COLON.has(std) ? ':' : '') + padInt(abs % 60, 2);
  return out;
}

// abbreviationText: the MST chunk: the zone's abbreviation, or `+hhmm` when it has none.
function abbreviationText(t) {
  if (t.abbreviation !== '') return t.abbreviation;
  let zone = Math.trunc(t.offset / 60);
  let out = '+';
  if (zone < 0) {
    out = '-';
    zone = -zone;
  }
  return out + padInt(Math.trunc(zone / 60), 2) + padInt(zone % 60, 2);
}

// fractionText: Go's appendNano: the separator and `digits` digits of the nanoseconds, trimmed for the `9` forms.
function fractionText(nanos, std, digits, separator) {
  const trim = std === STD.FRAC_SECOND9;
  if (trim && (digits === 0 || nanos === 0)) return '';
  let out = separator + padInt(nanos, 9);
  if (digits < 9) out = out.slice(0, out.length - 9 + digits);
  if (trim) {
    out = out.replace(/0+$/, '');
    if (out.endsWith(separator)) out = out.slice(0, -1);
  }
  return out;
}

const hour12 = (t) => t.hour % 12 || 12;

const FIELDS = {
  [STD.YEAR]: (t) => padInt(Math.abs(t.year) % 100, 2),
  [STD.LONG_YEAR]: (t) => padInt(t.year, 4),
  [STD.MONTH]: (t) => SHORT_MONTH_NAMES[t.month - 1],
  [STD.LONG_MONTH]: (t) => LONG_MONTH_NAMES[t.month - 1],
  [STD.NUM_MONTH]: (t) => String(t.month),
  [STD.ZERO_MONTH]: (t) => padInt(t.month, 2),
  [STD.WEEK_DAY]: (t) => SHORT_DAY_NAMES[t.weekday],
  [STD.LONG_WEEK_DAY]: (t) => LONG_DAY_NAMES[t.weekday],
  [STD.DAY]: (t) => String(t.day),
  [STD.UNDER_DAY]: (t) => (t.day < 10 ? ' ' : '') + t.day,
  [STD.ZERO_DAY]: (t) => padInt(t.day, 2),
  [STD.UNDER_YEAR_DAY]: (t) => (t.yday < 100 ? ' ' : '') + (t.yday < 10 ? ' ' : '') + t.yday,
  [STD.ZERO_YEAR_DAY]: (t) => padInt(t.yday, 3),
  [STD.HOUR]: (t) => padInt(t.hour, 2),
  [STD.HOUR12]: (t) => String(hour12(t)),
  [STD.ZERO_HOUR12]: (t) => padInt(hour12(t), 2),
  [STD.MINUTE]: (t) => String(t.minute),
  [STD.ZERO_MINUTE]: (t) => padInt(t.minute, 2),
  [STD.SECOND]: (t) => String(t.second),
  [STD.ZERO_SECOND]: (t) => padInt(t.second, 2),
  [STD.PM]: (t) => (t.hour >= 12 ? 'PM' : 'AM'),
  [STD.pm]: (t) => (t.hour >= 12 ? 'pm' : 'am'),
  [STD.TZ]: (t) => abbreviationText(t),
  [STD.FRAC_SECOND0]: (t, std, digits, separator) => fractionText(t.nanos, std, digits, separator),
  [STD.FRAC_SECOND9]: (t, std, digits, separator) => fractionText(t.nanos, std, digits, separator),
};
for (const std of [...ISO, STD.NUM_TZ, STD.NUM_COLON_TZ, STD.NUM_SHORT_TZ, STD.NUM_SECONDS_TZ,
  STD.NUM_COLON_SECONDS_TZ]) {
  FIELDS[std] = (t) => zoneText(std, t.offset);
}

/**
 * Go's t.Format(layout) for the civil time `t`: civilOf's fields plus `offset` (seconds east of UTC) and
 * `abbreviation` (the zone's name at that instant).
 */
export function formatTime(layout, t) {
  let out = '';
  let rest = layout;
  for (;;) {
    const { prefix, std, suffix, digits, separator } = nextStdChunk(rest);
    out += prefix;
    if (std === 0) return out;
    rest = suffix;
    out += FIELDS[std](t, std, digits, separator);
  }
}
