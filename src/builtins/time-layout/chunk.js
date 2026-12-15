// L091-time-layout: the layout scanner, Go's nextStdChunk. It finds the first reference-time element in a
// layout and answers {prefix, std, text, suffix}: the literal text before the element, the element's kind, the
// element's own text in the layout (the LayoutElem of a parse error), and the layout after it. A fractional
// second also carries `digits` (how many 0s or 9s) and `sep` (the '.' or ',' before them). No element at all is
// std null with the whole layout as prefix. The scan is Go's, quirks included: "Jan" and "Mon" are elements
// only when no lower-case letter follows (so "January" is the long month and "Janx" is literal text), "_2006" is
// a literal underscore before the long year, and a '.' or ',' before a run of 0s or 9s is a fractional second
// only when the run ends the number (".0001" holds a numeric month, not a fraction).

const STD0X = { 1: 'zeroMonth', 2: 'zeroDay', 3: 'zeroHour12', 4: 'zeroMinute', 5: 'zeroSecond', 6: 'year' };

// The zone elements, longest first within each sign family, as Go tries them.
const ZONES = [
  ['-070000', 'numSecondsTZ'],
  ['-07:00:00', 'numColonSecondsTZ'],
  ['-0700', 'numTZ'],
  ['-07:00', 'numColonTZ'],
  ['-07', 'numShortTZ'],
  ['Z070000', 'isoSecondsTZ'],
  ['Z07:00:00', 'isoColonSecondsTZ'],
  ['Z0700', 'isoTZ'],
  ['Z07:00', 'isoColonTZ'],
  ['Z07', 'isoShortTZ'],
];

const startsLower = (s) => s.length > 0 && s[0] >= 'a' && s[0] <= 'z';
const isDigit = (c) => c >= '0' && c <= '9';

/** A word element at layout[i] (January, Jan, Monday, Mon, MST, PM, pm), or null. */
function wordElement(layout, i) {
  const rest = layout.slice(i);
  if (layout[i] === 'J') {
    if (!rest.startsWith('Jan')) return null;
    if (rest.startsWith('January')) return ['longMonth', 7, null];
    return startsLower(rest.slice(3)) ? null : ['month', 3, null];
  }
  if (layout[i] === 'M') {
    if (rest.startsWith('Monday')) return ['longWeekDay', 6, null];
    if (rest.startsWith('Mon') && !startsLower(rest.slice(3))) return ['weekDay', 3, null];
    return rest.startsWith('MST') ? ['tzName', 3, null] : null;
  }
  if (rest.startsWith('PM')) return ['PM', 2, null];
  return rest.startsWith('pm') ? ['pm', 2, null] : null;
}

/** A digit or underscore element at layout[i] (01 to 06, 002, 15, 1, 2006, 2, _2, __2, 3, 4, 5), or null. */
function digitElement(layout, i) {
  const rest = layout.slice(i);
  switch (layout[i]) {
    case '0':
      if (layout[i + 1] >= '1' && layout[i + 1] <= '6') return [STD0X[layout[i + 1]], 2, null];
      return rest.startsWith('002') ? ['zeroYearDay', 3, null] : null;
    case '1':
      return rest.startsWith('15') ? ['hour', 2, null] : ['numMonth', 1, null];
    case '2':
      return rest.startsWith('2006') ? ['longYear', 4, null] : ['day', 1, null];
    case '_':
      if (rest.startsWith('_2006')) return ['longYear', 5, { literal: 1 }];
      if (rest.startsWith('__2')) return ['underYearDay', 3, null];
      return rest.startsWith('_2') ? ['underDay', 2, null] : null;
    case '3':
      return ['hour12', 1, null];
    case '4':
      return ['minute', 1, null];
    case '5':
      return ['second', 1, null];
    default:
      return null;
  }
}

/** A zone or fractional-second element at layout[i], or null. */
function zoneOrFraction(layout, i) {
  const rest = layout.slice(i);
  if (layout[i] === '-' || layout[i] === 'Z') {
    const hit = ZONES.find(([text]) => rest.startsWith(text));
    return hit === undefined ? null : [hit[1], hit[0].length, null];
  }
  const ch = layout[i + 1];
  if (ch !== '0' && ch !== '9') return null;
  let j = i + 1;
  while (layout[j] === ch) j += 1;
  if (isDigit(layout[j])) return null;
  return [ch === '0' ? 'frac0' : 'frac9', j - i, { digits: j - i - 1, sep: layout[i] }];
}

/** The element starting at layout[i] as [std, length, extra], or null when the text there is literal. */
function elementAt(layout, i) {
  const c = layout[i];
  if (c === 'J' || c === 'M' || c === 'P' || c === 'p') return wordElement(layout, i);
  if (c === '-' || c === 'Z' || c === '.' || c === ',') return zoneOrFraction(layout, i);
  return digitElement(layout, i);
}

/** Go's nextStdChunk(layout): the first element of the layout and the literal text before it. */
export function nextChunk(layout) {
  for (let i = 0; i < layout.length; i += 1) {
    const hit = elementAt(layout, i);
    if (hit === null) continue;
    const [std, length, extra] = hit;
    const literal = extra?.literal ?? 0;
    return {
      prefix: layout.slice(0, i + literal),
      std,
      text: layout.slice(i + literal, i + length),
      suffix: layout.slice(i + length),
      digits: extra?.digits ?? 0,
      sep: extra?.sep ?? '.',
    };
  }
  return { prefix: layout, std: null, text: '', suffix: '', digits: 0, sep: '.' };
}

export const LONG_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
export const SHORT_MONTHS = LONG_MONTHS.map((m) => m.slice(0, 3));
export const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const SHORT_DAYS = LONG_DAYS.map((d) => d.slice(0, 3));
