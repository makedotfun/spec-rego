// Go's reference layouts (time/format.go): a layout is cut into literal text and standard chunks by nextStdChunk,
// each chunk a field of the reference time Mon Jan 2 15:04:05 MST 2006. The chunk codes, the names Go's time
// package matches, and its own quote() for error messages, shared by the parser and the formatter.

export const STD = Object.freeze({
  LONG_MONTH: 1, MONTH: 2, NUM_MONTH: 3, ZERO_MONTH: 4, LONG_WEEK_DAY: 5, WEEK_DAY: 6, DAY: 7, UNDER_DAY: 8,
  ZERO_DAY: 9, UNDER_YEAR_DAY: 10, ZERO_YEAR_DAY: 11, HOUR: 12, HOUR12: 13, ZERO_HOUR12: 14, MINUTE: 15,
  ZERO_MINUTE: 16, SECOND: 17, ZERO_SECOND: 18, LONG_YEAR: 19, YEAR: 20, PM: 21, pm: 22, TZ: 23, ISO8601_TZ: 24,
  ISO8601_SECONDS_TZ: 25, ISO8601_SHORT_TZ: 26, ISO8601_COLON_TZ: 27, ISO8601_COLON_SECONDS_TZ: 28, NUM_TZ: 29,
  NUM_SECONDS_TZ: 30, NUM_SHORT_TZ: 31, NUM_COLON_TZ: 32, NUM_COLON_SECONDS_TZ: 33, FRAC_SECOND0: 34,
  FRAC_SECOND9: 35,
});

const ZERO_X = [STD.ZERO_MONTH, STD.ZERO_DAY, STD.ZERO_HOUR12, STD.ZERO_MINUTE, STD.ZERO_SECOND, STD.YEAR];

/** A chunk: {prefix, std, digits, separator, suffix}; std 0 when the layout holds no more fields. */
const chunk = (layout, i, std, len, extra = {}) => ({
  prefix: layout.slice(0, i), std, suffix: layout.slice(i + len), digits: 0, separator: '.', ...extra,
});

const lower = (s) => s.length > 0 && s[0] >= 'a' && s[0] <= 'z';
const isDigit = (s, i) => i < s.length && s[i] >= '0' && s[i] <= '9';

// The zone chunks of one leading letter (`-` or `Z`), longest spelling first.
const ZONE_FORMS = (lead, codes) => [
  [`${lead}070000`, codes[0]], [`${lead}07:00:00`, codes[1]], [`${lead}0700`, codes[2]], [`${lead}07:00`, codes[3]],
  [`${lead}07`, codes[4]],
];
const NUM_ZONES = ZONE_FORMS('-', [STD.NUM_SECONDS_TZ, STD.NUM_COLON_SECONDS_TZ, STD.NUM_TZ, STD.NUM_COLON_TZ,
  STD.NUM_SHORT_TZ]);
const ISO_ZONES = ZONE_FORMS('Z', [STD.ISO8601_SECONDS_TZ, STD.ISO8601_COLON_SECONDS_TZ, STD.ISO8601_TZ,
  STD.ISO8601_COLON_TZ, STD.ISO8601_SHORT_TZ]);

function zoneChunk(layout, i, forms) {
  for (const [text, std] of forms) {
    if (layout.startsWith(text, i)) return chunk(layout, i, std, text.length);
  }
  return null;
}

function fractionChunk(layout, i) {
  const ch = layout[i + 1];
  if (ch !== '0' && ch !== '9') return null;
  let j = i + 1;
  while (j < layout.length && layout[j] === ch) j += 1;
  if (isDigit(layout, j)) return null;
  const std = ch === '9' ? STD.FRAC_SECOND9 : STD.FRAC_SECOND0;
  return chunk(layout, i, std, j - i, { digits: j - (i + 1), separator: layout[i] });
}

// The chunk starting at a letter: J (Jan, January), M (Mon, Monday, MST), P (PM), p (pm).
function letterChunk(layout, i) {
  const c = layout[i];
  if (c === 'J' && layout.startsWith('Jan', i)) {
    if (layout.startsWith('January', i)) return chunk(layout, i, STD.LONG_MONTH, 7);
    if (!lower(layout.slice(i + 3))) return chunk(layout, i, STD.MONTH, 3);
  } else if (c === 'M') {
    if (layout.startsWith('Monday', i)) return chunk(layout, i, STD.LONG_WEEK_DAY, 6);
    if (layout.startsWith('Mon', i) && !lower(layout.slice(i + 3))) return chunk(layout, i, STD.WEEK_DAY, 3);
    if (layout.startsWith('MST', i)) return chunk(layout, i, STD.TZ, 3);
  } else if (c === 'P' && layout[i + 1] === 'M') {
    return chunk(layout, i, STD.PM, 2);
  } else if (c === 'p' && layout[i + 1] === 'm') {
    return chunk(layout, i, STD.pm, 2);
  }
  return null;
}

// The chunk starting at a digit or underscore: 01..06, 002, 15, 1, 2006, 2, _2, _2006, __2, 3, 4, 5.
function digitChunk(layout, i) {
  const c = layout[i];
  if (c === '0') {
    if (layout[i + 1] >= '1' && layout[i + 1] <= '6') return chunk(layout, i, ZERO_X[layout.charCodeAt(i + 1) - 49], 2);
    if (layout.startsWith('002', i)) return chunk(layout, i, STD.ZERO_YEAR_DAY, 3);
  } else if (c === '1') {
    return layout[i + 1] === '5' ? chunk(layout, i, STD.HOUR, 2) : chunk(layout, i, STD.NUM_MONTH, 1);
  } else if (c === '2') {
    return layout.startsWith('2006', i) ? chunk(layout, i, STD.LONG_YEAR, 4) : chunk(layout, i, STD.DAY, 1);
  } else if (c === '_') {
    if (layout[i + 1] === '2') {
      if (layout.startsWith('2006', i + 1)) return chunk(layout, i + 1, STD.LONG_YEAR, 4);
      return chunk(layout, i, STD.UNDER_DAY, 2);
    }
    if (layout.startsWith('__2', i)) return chunk(layout, i, STD.UNDER_YEAR_DAY, 3);
  } else if (c === '3') {
    return chunk(layout, i, STD.HOUR12, 1);
  } else if (c === '4') {
    return chunk(layout, i, STD.MINUTE, 1);
  } else if (c === '5') {
    return chunk(layout, i, STD.SECOND, 1);
  }
  return null;
}

/** Go's nextStdChunk: the literal `prefix`, the first field `std` (0 when none) and the rest of `layout`. */
export function nextStdChunk(layout) {
  for (let i = 0; i < layout.length; i += 1) {
    const c = layout[i];
    let found = null;
    if (c === '-') found = zoneChunk(layout, i, NUM_ZONES);
    else if (c === 'Z') found = zoneChunk(layout, i, ISO_ZONES);
    else if (c === '.' || c === ',') found = fractionChunk(layout, i);
    else if (/[JMPp]/.test(c)) found = letterChunk(layout, i);
    else if (/[0-5_]/.test(c)) found = digitChunk(layout, i);
    if (found !== null) return found;
  }
  return { prefix: layout, std: 0, suffix: '', digits: 0, separator: '.' };
}

/** Go's time package quote(): printable ASCII kept (`"` and `\` escaped), every other byte as \xNN. */
export function goQuote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x80 || cp < 0x20) {
      out += encodeURIComponent(ch).replace(/%([0-9A-F]{2})/g, (_, h) => `\\x${h.toLowerCase()}`);
    } else {
      out += (ch === '"' || ch === '\\' ? '\\' : '') + ch;
    }
  }
  return `${out}"`;
}

/** Go's named layouts, as OPA's acceptedTimeFormats maps them. */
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

/** The layout `name` stands for when it is one of Go's constant names, else `name` itself as a layout. */
export const layoutOf = (name) => (Object.hasOwn(NAMED_LAYOUTS, name) ? NAMED_LAYOUTS[name] : name);
