// L091-time-layout: Go's Time.Format in UTC. Every element of the layout is replaced by that part of the time and
// the text between the elements is kept. The zone is always `UTC` and its offset zero, which a `Z` element writes
// as `Z`. A fraction of zeros writes that many digits, at most nine; one of nines drops the zeros at its end and,
// with nothing left, its mark too.

import { firstElement } from './chunks.js';
import { DAYS, MONTHS, dateOf } from './civil.js';

const SECOND = 10n ** 9n;
const DAY = 86400n * SECOND;

const zeros = (n, width) => String(n).padStart(width, '0');
const spaces = (n, width) => String(n).padStart(width, ' ');
const twelve = (hour) => hour % 12 || 12;

function offsetText({ zulu, colons, parts }) {
  return zulu ? 'Z' : `+${Array(parts).fill('00').join(colons ? ':' : '')}`;
}

const WRITERS = {
  year: (t) => zeros(t.year % 100, 2),
  longYear: (t) => zeros(t.year, 4),
  month: (t) => MONTHS[t.month - 1].slice(0, 3),
  longMonth: (t) => MONTHS[t.month - 1],
  numMonth: (t) => String(t.month),
  zeroMonth: (t) => zeros(t.month, 2),
  weekday: (t) => DAYS[t.weekday].slice(0, 3),
  longWeekday: (t) => DAYS[t.weekday],
  day: (t) => String(t.day),
  underDay: (t) => spaces(t.day, 2),
  zeroDay: (t) => zeros(t.day, 2),
  underYearDay: (t) => spaces(t.yearDay, 3),
  zeroYearDay: (t) => zeros(t.yearDay, 3),
  hour: (t) => zeros(t.hour, 2),
  hour12: (t) => String(twelve(t.hour)),
  zeroHour12: (t) => zeros(twelve(t.hour), 2),
  minute: (t) => String(t.minute),
  zeroMinute: (t) => zeros(t.minute, 2),
  second: (t) => String(t.second),
  zeroSecond: (t) => zeros(t.second, 2),
  upperHalf: (t) => (t.hour >= 12 ? 'PM' : 'AM'),
  lowerHalf: (t) => (t.hour >= 12 ? 'pm' : 'am'),
  zone: () => 'UTC',
  offset: (t, element) => offsetText(element),
  fixedFraction: (t, { digits, mark }) => mark + zeros(t.nanos, 9).slice(0, digits),
  fraction(t, { digits, mark }) {
    const kept = zeros(t.nanos, 9).slice(0, digits).replace(/0+$/, '');
    return kept === '' ? '' : mark + kept;
  },
};

// The parts of the time `ns` nanoseconds (a bigint) after 1970.
function partsOf(ns) {
  const inDay = ((ns % DAY) + DAY) % DAY;
  const seconds = Number(inDay / SECOND);
  return {
    ...dateOf(Number((ns - inDay) / DAY)),
    hour: Math.floor(seconds / 3600),
    minute: Math.floor(seconds / 60) % 60,
    second: seconds % 60,
    nanos: Number(inDay % SECOND),
  };
}

/** The time `ns` nanoseconds (a bigint) after 1970, written by `layout`. */
export function formatTime(ns, layout) {
  const t = partsOf(ns);
  let out = '';
  let left = layout;
  for (;;) {
    const { prefix, element, rest } = firstElement(left);
    out += prefix;
    if (element === undefined) return out;
    out += WRITERS[element.kind](t, element);
    left = rest;
  }
}
