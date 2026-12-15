// L091-time-layout: Go's Time.Format(layout) for a UTC instant, given as nanoseconds since the epoch (a
// bigint in the int64 range). Every element renders as Go renders it at offset zero with zone name "UTC": the
// ISO zone elements print "Z", the numeric ones "+00", "+0000", "+00:00" and their seconds forms, "MST" prints
// "UTC", a fractional second of 0s keeps its width (at most the nine nanosecond digits) and one of 9s drops
// trailing zeros and itself when nothing is left.

import { civilOfNs } from './calendar.js';
import { LONG_DAYS, LONG_MONTHS, SHORT_DAYS, SHORT_MONTHS, nextChunk } from './chunk.js';

const pad = (n, width) => String(n).padStart(width, '0');
const hour12 = (hour) => (hour % 12 === 0 ? 12 : hour % 12);

const ZONE_TEXT = {
  isoTZ: 'Z',
  isoShortTZ: 'Z',
  isoColonTZ: 'Z',
  isoSecondsTZ: 'Z',
  isoColonSecondsTZ: 'Z',
  numTZ: '+0000',
  numShortTZ: '+00',
  numColonTZ: '+00:00',
  numSecondsTZ: '+000000',
  numColonSecondsTZ: '+00:00:00',
  tzName: 'UTC',
};

const fraction = (t, chunk) => {
  const digits = pad(t.nanos, 9).slice(0, Math.min(chunk.digits, 9));
  if (chunk.std === 'frac0') return chunk.sep + digits;
  const trimmed = digits.replace(/0+$/, '');
  return t.nanos === 0 || trimmed === '' ? '' : chunk.sep + trimmed;
};

// One renderer per element kind, from the civil fields `t`.
const RENDER = {
  year: (t) => pad(Math.abs(t.year) % 100, 2),
  longYear: (t) => pad(t.year, 4),
  month: (t) => SHORT_MONTHS[t.month - 1],
  longMonth: (t) => LONG_MONTHS[t.month - 1],
  numMonth: (t) => String(t.month),
  zeroMonth: (t) => pad(t.month, 2),
  weekDay: (t) => SHORT_DAYS[t.weekday],
  longWeekDay: (t) => LONG_DAYS[t.weekday],
  day: (t) => String(t.day),
  underDay: (t) => `${t.day < 10 ? ' ' : ''}${t.day}`,
  zeroDay: (t) => pad(t.day, 2),
  underYearDay: (t) => String(t.yday).padStart(3, ' '),
  zeroYearDay: (t) => pad(t.yday, 3),
  hour: (t) => pad(t.hour, 2),
  hour12: (t) => String(hour12(t.hour)),
  zeroHour12: (t) => pad(hour12(t.hour), 2),
  minute: (t) => String(t.minute),
  zeroMinute: (t) => pad(t.minute, 2),
  second: (t) => String(t.second),
  zeroSecond: (t) => pad(t.second, 2),
  PM: (t) => (t.hour >= 12 ? 'PM' : 'AM'),
  pm: (t) => (t.hour >= 12 ? 'pm' : 'am'),
  frac0: fraction,
  frac9: fraction,
};

/** One element of the layout rendered from the civil fields `t`. */
const render = (t, chunk) => (RENDER[chunk.std] ?? (() => ZONE_TEXT[chunk.std]))(t, chunk);

/** Go's Time.Format(layout) at UTC for the instant `ns` nanoseconds since the epoch. */
export function formatLayout(ns, layout) {
  const t = civilOfNs(ns);
  let out = '';
  let rest = layout;
  for (;;) {
    const chunk = nextChunk(rest);
    out += chunk.prefix;
    if (chunk.std === null) return out;
    out += render(t, chunk);
    rest = chunk.suffix;
  }
}
