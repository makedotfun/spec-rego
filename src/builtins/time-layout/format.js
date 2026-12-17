// L091-time-layout: Go time.Time.Format (time/format.go appendFormat) for a UTC instant.
// Time.Unix(0, ns).In(time.UTC) has a zero zone offset and the zone name "UTC".

import { civilOf } from '../time-rfc3339.js';
import { LONG_DAYS, LONG_MONTHS, SHORT_DAYS, SHORT_MONTHS, nextStdChunk } from './layout.js';

function appendInt(x, width) {
  let s = String(Math.abs(x));
  if (s.length < width) s = '0'.repeat(width - s.length) + s;
  return x < 0 ? `-${s}` : s;
}

function appendNano(nanos, tok) {
  const trim = tok.code === 'frac9';
  const n = tok.digits;
  if (trim && (n === 0 || nanos === 0)) return '';
  let frac = String(nanos).padStart(9, '0');
  if (n < 9) frac = frac.slice(0, n);
  let out = tok.sep + frac;
  if (trim) {
    while (out.length > 0 && out[out.length - 1] === '0') out = out.slice(0, -1);
    if (out.length > 0 && out[out.length - 1] === tok.sep) out = out.slice(0, -1);
  }
  return out;
}

function appendZone(offset, code) {
  if (offset === 0 && code.startsWith('iso8601')) return 'Z';
  let zone = Math.trunc(offset / 60);
  let absoffset = offset;
  let out = '+';
  if (zone < 0) {
    out = '-';
    zone = -zone;
    absoffset = -absoffset;
  }
  out += appendInt(Math.trunc(zone / 60), 2);
  if (code.includes('Colon')) out += ':';
  const short = code === 'numShortTZ' || code === 'iso8601ShortTZ';
  if (!short) out += appendInt(zone % 60, 2);
  const seconds = code === 'iso8601SecondsTZ' || code === 'numSecondsTz'
    || code === 'numColonSecondsTZ' || code === 'iso8601ColonSecondsTZ';
  if (seconds) {
    if (code === 'numColonSecondsTZ' || code === 'iso8601ColonSecondsTZ') out += ':';
    out += appendInt(absoffset % 60, 2);
  }
  return out;
}

function hour12(c) {
  const hr = c.hour % 12;
  return hr === 0 ? 12 : hr;
}

const FORMATTERS = {
  year: (c) => appendInt(Math.abs(c.year) % 100, 2),
  longYear: (c) => appendInt(c.year, 4),
  month: (c) => SHORT_MONTHS[c.month - 1],
  longMonth: (c) => LONG_MONTHS[c.month - 1],
  numMonth: (c) => String(c.month),
  zeroMonth: (c) => appendInt(c.month, 2),
  weekDay: (c) => SHORT_DAYS[c.weekday],
  longWeekDay: (c) => LONG_DAYS[c.weekday],
  day: (c) => String(c.day),
  underDay: (c) => `${c.day < 10 ? ' ' : ''}${c.day}`,
  zeroDay: (c) => appendInt(c.day, 2),
  underYearDay: (c) => `${c.yday < 100 ? ' ' : ''}${c.yday < 10 ? ' ' : ''}${c.yday}`,
  zeroYearDay: (c) => appendInt(c.yday, 3),
  hour: (c) => appendInt(c.hour, 2),
  hour12: (c) => String(hour12(c)),
  zeroHour12: (c) => appendInt(hour12(c), 2),
  minute: (c) => String(c.minute),
  zeroMinute: (c) => appendInt(c.minute, 2),
  second: (c) => String(c.second),
  zeroSecond: (c) => appendInt(c.second, 2),
  PM: (c) => (c.hour >= 12 ? 'PM' : 'AM'),
  pm: (c) => (c.hour >= 12 ? 'pm' : 'am'),
  tz: () => 'UTC',
  frac0: (c, tok) => appendNano(c.nanos, tok),
  frac9: (c, tok) => appendNano(c.nanos, tok),
};

const ZONE_CODES = [
  'iso8601TZ', 'iso8601SecondsTZ', 'iso8601ShortTZ', 'iso8601ColonTZ', 'iso8601ColonSecondsTZ',
  'numTZ', 'numSecondsTz', 'numShortTZ', 'numColonTZ', 'numColonSecondsTZ',
];
for (const code of ZONE_CODES) FORMATTERS[code] = (c, tok) => appendZone(0, tok.code);

function formatToken(tok, c) {
  return FORMATTERS[tok.code](c, tok);
}

/** formatLayout(ns, layout): the UTC Go time formatting of ns with layout. */
export function formatLayout(ns, layout) {
  const civil = civilOf(ns);
  let rest = layout;
  let out = '';
  for (;;) {
    const tok = nextStdChunk(rest);
    out += tok.prefix;
    if (tok.code === null) break;
    out += formatToken(tok, civil);
    rest = tok.suffix;
  }
  return out;
}
