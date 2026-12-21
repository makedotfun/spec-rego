// L091-time-layout: a Go layout cut into the text between its elements and the elements themselves. An element is
// one of the reference time's parts (Mon Jan 2 15:04:05 MST 2006, and their other spellings); the leftmost one is
// taken, and where two start at one place the first of the list below. `Jan` and `Mon` are no element before a
// lower-case letter, `_2006` is an underscore and a year, and a `.` or `,` with zeros or nines is a fraction only
// where no other digit follows them. Texts are byte strings: one character a UTF-8 byte.

const ELEMENT =
  /January|Jan(?![a-z])|Monday|Mon(?![a-z])|MST|0[1-6]|002|15|1|2006|2|_2(?!006)|__2|3|4|5|PM|pm|-070000|-07:00:00|-0700|-07:00|-07|Z070000|Z07:00:00|Z0700|Z07:00|Z07|[.,](?:0+|9+)(?![0-9])/;

const KINDS = {
  January: 'longMonth',
  Jan: 'month',
  Monday: 'longWeekday',
  Mon: 'weekday',
  MST: 'zone',
  '01': 'zeroMonth',
  '02': 'zeroDay',
  '03': 'zeroHour12',
  '04': 'zeroMinute',
  '05': 'zeroSecond',
  '06': 'year',
  '002': 'zeroYearDay',
  15: 'hour',
  1: 'numMonth',
  2006: 'longYear',
  2: 'day',
  _2: 'underDay',
  __2: 'underYearDay',
  3: 'hour12',
  4: 'minute',
  5: 'second',
  PM: 'upperHalf',
  pm: 'lowerHalf',
};

// An offset element: how its hours, minutes and seconds are written.
function offsetKind(text) {
  const colons = text.includes(':');
  const digits = text.replace(/[^0-9]/g, '').length;
  return { kind: 'offset', zulu: text[0] === 'Z', colons, parts: digits / 2 };
}

function kindOf(text) {
  if (KINDS[text] !== undefined) return { kind: KINDS[text] };
  if (text[0] === '-' || text[0] === 'Z') return offsetKind(text);
  return { kind: text[1] === '0' ? 'fixedFraction' : 'fraction', digits: text.length - 1, mark: text[0] };
}

/** `{prefix, element, text, rest}`: the text before the first element, the element and what follows; no element: `{prefix}`. */
export function firstElement(layout) {
  const found = ELEMENT.exec(layout);
  if (found === null) return { prefix: layout };
  const text = found[0];
  return { prefix: layout.slice(0, found.index), element: kindOf(text), text, rest: layout.slice(found.index + text.length) };
}
