// L091-time-layout: Go's time layout tokens (time/format.go nextStdChunk, quote, getnum,
// lookup and the reference layout constants), used by ./parse.js and ./format.js.

export const LAYOUTS = {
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
};

export const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const LONG_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const ZERO_CODES = ['zeroMonth', 'zeroDay', 'zeroHour12', 'zeroMinute', 'zeroSecond', 'year'];

function startsLower(text) {
  return text.length > 0 && text[0] >= 'a' && text[0] <= 'z';
}

function fractionToken(layout, i, sep, prefix) {
  if (i + 1 >= layout.length || (layout[i + 1] !== '0' && layout[i + 1] !== '9')) return null;
  const ch = layout[i + 1];
  let j = i + 1;
  while (j < layout.length && layout[j] === ch) j += 1;
  if (j < layout.length && layout[j] >= '0' && layout[j] <= '9') return null;
  const code = ch === '9' ? 'frac9' : 'frac0';
  return { prefix, code, suffix: layout.slice(j), digits: j - (i + 1), sep };
}

function zoneToken(layout, i, prefix) {
  const rest = layout.slice(i);
  const table = [
    ['Z070000', 'iso8601SecondsTZ'],
    ['Z07:00:00', 'iso8601ColonSecondsTZ'],
    ['Z0700', 'iso8601TZ'],
    ['Z07:00', 'iso8601ColonTZ'],
    ['Z07', 'iso8601ShortTZ'],
    ['-070000', 'numSecondsTz'],
    ['-07:00:00', 'numColonSecondsTZ'],
    ['-0700', 'numTZ'],
    ['-07:00', 'numColonTZ'],
    ['-07', 'numShortTZ'],
  ];
  for (const [pat, code] of table) {
    if (rest.startsWith(pat)) return { prefix, code, suffix: layout.slice(i + pat.length) };
  }
  return null;
}

function letterToken(layout, i) {
  const rest = layout.slice(i);
  if (layout[i] === 'J' && rest.startsWith('Jan')) {
    if (rest.startsWith('January')) return { code: 'longMonth', len: 7 };
    if (!startsLower(layout.slice(i + 3))) return { code: 'month', len: 3 };
  }
  if (layout[i] === 'M' && rest.startsWith('Mon')) {
    if (rest.startsWith('Monday')) return { code: 'longWeekDay', len: 6 };
    if (!startsLower(layout.slice(i + 3))) return { code: 'weekDay', len: 3 };
  }
  if (layout[i] === 'M' && rest.startsWith('MST')) return { code: 'tz', len: 3 };
  if (layout[i] === 'P' && rest.startsWith('PM')) return { code: 'PM', len: 2 };
  if (layout[i] === 'p' && rest.startsWith('pm')) return { code: 'pm', len: 2 };
  return null;
}

function numericToken(layout, i) {
  const c = layout[i];
  const rest = layout.slice(i);
  if (c === '0') {
    if (layout[i + 1] >= '1' && layout[i + 1] <= '6') return { code: ZERO_CODES[layout.charCodeAt(i + 1) - 49], len: 2 };
    if (rest.startsWith('002')) return { code: 'zeroYearDay', len: 3 };
  }
  if (c === '1') return rest.startsWith('15') ? { code: 'hour', len: 2 } : { code: 'numMonth', len: 1 };
  if (c === '2') return rest.startsWith('2006') ? { code: 'longYear', len: 4 } : { code: 'day', len: 1 };
  if (c === '3') return { code: 'hour12', len: 1 };
  if (c === '4') return { code: 'minute', len: 1 };
  if (c === '5') return { code: 'second', len: 1 };
  if (c === '_') {
    if (layout[i + 1] === '2') {
      if (rest.startsWith('_2006')) return { code: 'longYear', len: 5, keep: 1 };
      return { code: 'underDay', len: 2 };
    }
    if (rest.startsWith('__2')) return { code: 'underYearDay', len: 3 };
  }
  return null;
}

function tokenAt(layout, i) {
  const c = layout[i];
  if (c === 'J' || c === 'M' || c === 'P' || c === 'p') {
    const found = letterToken(layout, i);
    if (!found) return null;
    const start = found.keep ? i + 1 : i;
    return { prefix: layout.slice(0, start), code: found.code, suffix: layout.slice(i + found.len) };
  }
  if ('012345_'.includes(c)) {
    const found = numericToken(layout, i);
    if (!found) return null;
    const start = found.keep ? i + found.keep : i;
    return { prefix: layout.slice(0, start), code: found.code, suffix: layout.slice(i + found.len) };
  }
  if (c === 'Z' || c === '-') return zoneToken(layout, i, layout.slice(0, i));
  if (c === '.' || c === ',') return fractionToken(layout, i, c, layout.slice(0, i));
  return null;
}

/** nextStdChunk: { prefix, code, suffix } with code null when no token remains. */
export function nextStdChunk(layout) {
  for (let i = 0; i < layout.length; i += 1) {
    const tok = tokenAt(layout, i);
    if (tok) return tok;
  }
  return { prefix: layout, code: null, suffix: '' };
}

export function isDigit(text, i) {
  if (i >= text.length) return false;
  const c = text[i];
  return c >= '0' && c <= '9';
}

export function getnum(text, fixed) {
  if (!isDigit(text, 0)) return { val: 0, rest: text, err: true };
  if (!isDigit(text, 1)) {
    if (fixed) return { val: 0, rest: text, err: true };
    return { val: text.charCodeAt(0) - 48, rest: text.slice(1), err: false };
  }
  return { val: (text.charCodeAt(0) - 48) * 10 + (text.charCodeAt(1) - 48), rest: text.slice(2), err: false };
}

export function getnum3(text, fixed) {
  let n = 0;
  let i = 0;
  for (; i < 3 && isDigit(text, i); i += 1) n = n * 10 + text.charCodeAt(i) - 48;
  if (i === 0 || (fixed && i !== 3)) return { val: 0, rest: text, err: true };
  return { val: n, rest: text.slice(i), err: false };
}

export function atoi(text) {
  const sign = text[0] === '-' ? -1 : 1;
  const digits = text[0] === '-' || text[0] === '+' ? text.slice(1) : text;
  if (digits.length === 0) return { val: 0, err: true };
  let x = 0;
  for (const c of digits) {
    if (c < '0' || c > '9') return { val: 0, err: true };
    x = x * 10 + (c.charCodeAt(0) - 48);
  }
  return { val: sign * x, err: false };
}

export function skipValue(value, prefix) {
  let v = value;
  let p = prefix;
  while (p.length > 0) {
    if (p[0] === ' ') {
      if (v.length > 0 && v[0] !== ' ') return { value: v, err: true };
      while (p.length > 0 && p[0] === ' ') p = p.slice(1);
      while (v.length > 0 && v[0] === ' ') v = v.slice(1);
      continue;
    }
    if (v.length === 0 || v[0] !== p[0]) return { value: v, err: true };
    p = p.slice(1);
    v = v.slice(1);
  }
  return { value: v, err: false };
}

function asciiMatch(s1, s2) {
  if (s1.length !== s2.length) return false;
  for (let i = 0; i < s1.length; i += 1) {
    let a = s1.charCodeAt(i);
    let b = s2.charCodeAt(i);
    if (a !== b) {
      a |= 32;
      b |= 32;
      if (a !== b || a < 97 || a > 122) return false;
    }
  }
  return true;
}

export function lookup(table, value) {
  for (let i = 0; i < table.length; i += 1) {
    const name = table[i];
    if (value.length >= name.length && asciiMatch(value.slice(0, name.length), name)) {
      return { index: i, rest: value.slice(name.length) };
    }
  }
  return { index: -1, rest: value, err: true };
}

const HEX = '0123456789abcdef';
const hexByte = (b) => HEX.charAt(b >> 4) + HEX.charAt(b & 15);

/** Go time's ParseError quote (time/format.go quote), over UTF-8 bytes. */
export function quoteGo(text) {
  let out = '"';
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) {
      if (cp < 0x20) out += `\\x${hexByte(cp)}`;
      else if (cp === 34 || cp === 92) out += `\\${String.fromCharCode(cp)}`;
      else out += String.fromCharCode(cp);
      continue;
    }
    const bytes = [];
    if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    for (const b of bytes) out += `\\x${hexByte(b)}`;
  }
  return `${out}"`;
}
