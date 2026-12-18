// How yaml.v3 reads a plain scalar's type (resolve.go of go.yaml.in/yaml/v3 v3.0.6; MIT and Apache-2.0, Copyright (c)
// 2011-2019 Canonical Ltd): null, bool, int (as Go's ParseInt and ParseUint read it), float, timestamp or string.
// A resolved value is null, a boolean, a string, `{int: BigInt}`, `{float: number}` or `{time: text}`.

import { fail } from './yaml-reader.js';

export const TAGS = { str: '!!str', int: '!!int', float: '!!float', bool: '!!bool', null: '!!null', timestamp: '!!timestamp', binary: '!!binary', merge: '!!merge', seq: '!!seq', map: '!!map' };
const LONG_PREFIX = 'tag:yaml.org,2002:';

/** The short form of a tag: `tag:yaml.org,2002:str` is `!!str`. */
export const shortTag = (tag) => (tag.startsWith(LONG_PREFIX) ? `!!${tag.slice(LONG_PREFIX.length)}` : tag);

const MAP = new Map();
const add = (value, tag, words) => words.forEach((w) => MAP.set(w, { value, tag }));
add(true, TAGS.bool, ['true', 'True', 'TRUE']);
add(false, TAGS.bool, ['false', 'False', 'FALSE']);
add(null, TAGS.null, ['', '~', 'null', 'Null', 'NULL']);
add({ float: Number.NaN }, TAGS.float, ['.nan', '.NaN', '.NAN']);
add({ float: Infinity }, TAGS.float, ['.inf', '.Inf', '.INF', '+.inf', '+.Inf', '+.INF']);
add({ float: -Infinity }, TAGS.float, ['-.inf', '-.Inf', '-.INF']);
add('<<', TAGS.merge, ['<<']);

const MAX_INT = (1n << 63n) - 1n;
const MIN_INT = -(1n << 63n);
const MAX_UINT = (1n << 64n) - 1n;

// Go's ParseInt/ParseUint with base 0 on text without underscores: a BigInt, or null.
function parseInteger(text, signed) {
  let s = text;
  let negative = false;
  if (s[0] === '+' || s[0] === '-') {
    if (!signed) return null;
    negative = s[0] === '-';
    s = s.slice(1);
  }
  let base = 10;
  const prefix = s.slice(0, 2).toLowerCase();
  if (s.length > 1 && s[0] === '0') {
    const bases = { '0x': 16, '0b': 2, '0o': 8 };
    base = bases[prefix] ?? 8;
    s = base === 8 && !(prefix in bases) ? s.slice(1) : s.slice(2);
  }
  const digits = '0123456789abcdef'.slice(0, base);
  if (s.length === 0 || [...s.toLowerCase()].some((c) => !digits.includes(c))) return null;
  let v = 0n;
  for (const c of s.toLowerCase()) v = v * BigInt(base) + BigInt(digits.indexOf(c));
  if (negative) v = -v;
  return v;
}

const intWithin = (v, signed) => v !== null && (signed ? v >= MIN_INT && v <= MAX_INT : v <= MAX_UINT);

const FLOAT_STYLE = /^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/;
const FLOAT_ANY = /^[-+]?(\.[0-9]+|[0-9]+\.?[0-9]*)([eE][-+]?[0-9]+)?$/;

// Go's ParseFloat of a decimal text: a finite number or null (a syntax error, or out of range).
function parseFloatText(text) {
  if (!FLOAT_ANY.test(text)) return null;
  const f = Number(text);
  return Number.isFinite(f) ? f : null;
}

const daysIn = (y, m) => (m === 2 ? (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);
const TIMESTAMP = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:(?:[Tt]| +)(\d{1,2}):(\d{1,2}):(\d{1,2})(?:[.,](\d+))?(Z|[+-]\d{2}:\d{2})?)?$/;

const p2 = (n) => String(n).padStart(2, '0');

// Whether the fields of a TIMESTAMP match are a real time: the date, the clock, the zone offset.
function validTime(m, [y, mo, d, h, mi, s]) {
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo) || h > 23 || mi > 59 || s > 59) return false;
  // yaml.v3 has separate layouts for T/t with zone and spaces without a zone.
  if (m[4] !== undefined && (m[0].includes(' ') !== (m[8] === undefined))) return false;
  const zone = m[8];
  return zone === undefined || zone === 'Z' || (Number(zone.slice(1, 3)) <= 24 && Number(zone.slice(4)) <= 60);
}

// yaml.v3's parseTimestamp: the text as Go's time.Time marshals it to JSON (RFC 3339 with nanoseconds), or null.
function parseTimestamp(text) {
  const m = TIMESTAMP.exec(text);
  if (m === null) return null;
  const [y, mo, d, h = 0, mi = 0, s = 0] = m.slice(1, 7).map((x) => (x === undefined ? undefined : Number(x)));
  if (!validTime(m, [y, mo, d, h, mi, s])) return null;
  const zone = m[8];
  const fraction = m[7] === undefined ? '' : `.${m[7].slice(0, 9)}`.replace(/\.?0+$/, '');
  const minutes = !zone || zone === 'Z' ? 0 : Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4));
  const offset = minutes === 0 ? 'Z' : `${zone[0]}${p2(Math.floor(minutes / 60))}:${p2(minutes % 60)}`;
  return `${String(y).padStart(4, '0')}-${p2(mo)}-${p2(d)}T${p2(h)}:${p2(mi)}:${p2(s)}${fraction}${offset}`;
}

const HINT_NUMERIC = /^[+\-0-9]/;
const HINT_WORD = /^[yYnNtTfFoO~<]/;

function resolveNumeric(tag, text) {
  if (tag === '' || tag === TAGS.timestamp) {
    const t = parseTimestamp(text);
    if (t !== null) return { tag: TAGS.timestamp, out: { time: t } };
  }
  const plain = text.replaceAll('_', '');
  const signed = parseInteger(plain, true);
  if (intWithin(signed, true)) return { tag: TAGS.int, out: { int: signed } };
  const unsigned = parseInteger(plain, false);
  if (intWithin(unsigned, false)) return { tag: TAGS.int, out: { int: unsigned } };
  if (FLOAT_STYLE.test(plain)) {
    const f = parseFloatText(plain);
    if (f !== null) return { tag: TAGS.float, out: { float: f } };
  }
  return null;
}

/** resolve(tag, text): `{tag, out}`, as yaml.v3 resolves a scalar of that explicit tag ('' for none); fails as it does. */
export function resolve(inTag, text) {
  const tag = shortTag(inTag);
  const resolvable = ['', TAGS.str, TAGS.bool, TAGS.int, TAGS.float, TAGS.null, TAGS.timestamp].includes(tag);
  if (!resolvable) return { tag, out: text };
  let result = { tag: TAGS.str, out: text };
  if (tag !== TAGS.str && tag !== TAGS.binary) {
    if (MAP.has(text)) result = { tag: MAP.get(text).tag, out: MAP.get(text).value };
    else if (text[0] === '.') {
      const f = parseFloatText(text);
      if (f !== null) result = { tag: TAGS.float, out: { float: f } };
    } else if (HINT_NUMERIC.test(text) && !HINT_WORD.test(text)) result = resolveNumeric(tag, text) ?? result;
  }
  if (['', result.tag, TAGS.str, TAGS.binary].includes(tag)) return result;
  if (tag === TAGS.float && result.tag === TAGS.int) return { tag: TAGS.float, out: { float: Number(result.out.int) } };
  return fail(`cannot decode ${result.tag} \`${text}\` as a ${tag}`);
}
