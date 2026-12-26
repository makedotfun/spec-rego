// L091-time-layout: Go's layout elements, ported from Go's src/time/format.go (the std constants, nextStdChunk and the
// named layouts OPA accepts, topdown/time.go's acceptedTimeFormats). An element is Go's packed int: its kind in the
// low 16 bits, a fractional second's digit count (masked to 12 bits) above, and its separator in bit 28.
//
// A layout is scanned for ASCII markers only, so the same scan serves a JavaScript string and a string of bytes.

import './license.js';

export const STD = Object.freeze({
  longMonth: 1 + 256,
  month: 2 + 256,
  numMonth: 3 + 256,
  zeroMonth: 4 + 256,
  longWeekDay: 5 + 256,
  weekDay: 6 + 256,
  day: 7 + 256,
  underDay: 8 + 256,
  zeroDay: 9 + 256,
  underYearDay: 10 + 512,
  zeroYearDay: 11 + 512,
  hour: 12 + 1024,
  hour12: 13 + 1024,
  zeroHour12: 14 + 1024,
  minute: 15 + 1024,
  zeroMinute: 16 + 1024,
  second: 17 + 1024,
  zeroSecond: 18 + 1024,
  longYear: 19 + 256,
  year: 20 + 256,
  PM: 21 + 1024,
  pm: 22 + 1024,
  TZ: 23,
  ISO8601TZ: 24,
  ISO8601SecondsTZ: 25,
  ISO8601ShortTZ: 26,
  ISO8601ColonTZ: 27,
  ISO8601ColonSecondsTZ: 28,
  numTZ: 29,
  numSecondsTZ: 30,
  numShortTZ: 31,
  numColonTZ: 32,
  numColonSecondsTZ: 33,
  fracSecond0: 34,
  fracSecond9: 35,
});

export const NEED_DATE = 256;
export const NEED_YDAY = 512;
export const NEED_CLOCK = 1024;
const ARG_SHIFT = 16;
const SEPARATOR_SHIFT = 28;
export const MASK = (1 << ARG_SHIFT) - 1;

/** The digit count of a fractional-second element. */
export const digitsLen = (std) => (std >> ARG_SHIFT) & 0xfff;
/** The separator of a fractional-second element. */
export const separator = (std) => (std >> SEPARATOR_SHIFT === 0 ? '.' : ',');

const fracSecond = (code, n, c) => code | ((n & 0xfff) << ARG_SHIFT) | (c === '.' ? 0 : 1 << SEPARATOR_SHIFT);

const STD0X = [STD.zeroMonth, STD.zeroDay, STD.zeroHour12, STD.zeroMinute, STD.zeroSecond, STD.year];

const isDigitAt = (s, i) => i < s.length && s[i] >= '0' && s[i] <= '9';
const lowerAt = (s, i) => i < s.length && s[i] >= 'a' && s[i] <= 'z';

// The markers that begin with one letter, longest first, each with its element; `word` is false where a lower-case
// letter after the marker makes it plain text (Go's startsWithLowerCase: "Month" is no "Mon").
const MARKERS = {
  J: [['January', STD.longMonth, true], ['Jan', STD.month, false]],
  M: [['Monday', STD.longWeekDay, true], ['Mon', STD.weekDay, false], ['MST', STD.TZ, true]],
  '-': [
    ['-070000', STD.numSecondsTZ, true],
    ['-07:00:00', STD.numColonSecondsTZ, true],
    ['-0700', STD.numTZ, true],
    ['-07:00', STD.numColonTZ, true],
    ['-07', STD.numShortTZ, true],
  ],
  Z: [
    ['Z070000', STD.ISO8601SecondsTZ, true],
    ['Z07:00:00', STD.ISO8601ColonSecondsTZ, true],
    ['Z0700', STD.ISO8601TZ, true],
    ['Z07:00', STD.ISO8601ColonTZ, true],
    ['Z07', STD.ISO8601ShortTZ, true],
  ],
  P: [['PM', STD.PM, true]],
  p: [['pm', STD.pm, true]],
};

// The elements that begin with a digit, _, . or ,: each reader gives [start of element, element, end] or null.
const DIGIT_LED = {
  0: (layout, i) => {
    if (layout[i + 1] >= '1' && layout[i + 1] <= '6') return [i, STD0X[layout.charCodeAt(i + 1) - 49], i + 2];
    return layout.startsWith('002', i) ? [i, STD.zeroYearDay, i + 3] : null;
  },
  1: (layout, i) => (layout[i + 1] === '5' ? [i, STD.hour, i + 2] : [i, STD.numMonth, i + 1]),
  2: (layout, i) => (layout.startsWith('2006', i) ? [i, STD.longYear, i + 4] : [i, STD.day, i + 1]),
  3: (layout, i) => [i, STD.hour12, i + 1],
  4: (layout, i) => [i, STD.minute, i + 1],
  5: (layout, i) => [i, STD.second, i + 1],
  _: (layout, i) => {
    if (layout[i + 1] === '2') {
      // _2006 is a literal _ and then the long year.
      return layout.startsWith('2006', i + 1) ? [i + 1, STD.longYear, i + 5] : [i, STD.underDay, i + 2];
    }
    return layout.startsWith('__2', i) ? [i, STD.underYearDay, i + 3] : null;
  },
  '.': (layout, i) => fraction(layout, i),
  ',': (layout, i) => fraction(layout, i),
};

// The element at `i`, as [start of element, element, end], or null.
function elementAt(layout, i) {
  const c = layout[i];
  for (const [marker, std, word] of MARKERS[c] ?? []) {
    if (layout.startsWith(marker, i) && (word || !lowerAt(layout, i + marker.length))) return [i, std, i + marker.length];
  }
  return Object.hasOwn(DIGIT_LED, c) ? DIGIT_LED[c](layout, i) : null;
}

// ,000 or .000 or ,999 or .999: a run of one digit that no other digit follows.
function fraction(layout, i) {
  const ch = layout[i + 1];
  if (ch !== '0' && ch !== '9') return null;
  let j = i + 1;
  while (j < layout.length && layout[j] === ch) j += 1;
  if (isDigitAt(layout, j)) return null;
  return [i, fracSecond(ch === '0' ? STD.fracSecond0 : STD.fracSecond9, j - (i + 1), layout[i]), j];
}

/** Go's nextStdChunk: [the text before the first element, the element (0 for none), the text after it]. */
export function nextStdChunk(layout) {
  for (let i = 0; i < layout.length; i += 1) {
    const found = elementAt(layout, i);
    if (found !== null) return [layout.slice(0, found[0]), found[1], layout.slice(found[2])];
  }
  return [layout, 0, ''];
}

/** The named layouts OPA's time.parse_ns and time.format accept for a layout operand. */
export const NAMED_LAYOUTS = Object.freeze({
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

export const RFC3339_NANO = NAMED_LAYOUTS.RFC3339Nano;

/** A layout operand: a named layout's own layout, else the operand itself. */
export const layoutOf = (name) => (Object.hasOwn(NAMED_LAYOUTS, name) ? NAMED_LAYOUTS[name] : name);

export const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
