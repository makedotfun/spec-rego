// L073-re2: character classes, POSIX/Perl groups and Unicode properties translated to
// JavaScript regular expression source with the u flag. Intervals are Go's rune ranges; the
// JavaScript engine runs with u (code point) matching, as Go matches UTF-8 runes.

const MAX_CP = 0x10ffff;

export const PERL_GROUPS = new Map([
  ['d', [[0x30, 0x39]]],
  ['s', [[0x09, 0x0a], [0x0c, 0x0d], [0x20, 0x20]]],
  ['w', [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]]],
]);

export const POSIX_GROUPS = new Map([
  ['alnum', [[0x30, 0x39], [0x41, 0x5a], [0x61, 0x7a]]],
  ['alpha', [[0x41, 0x5a], [0x61, 0x7a]]],
  ['ascii', [[0x00, 0x7f]]],
  ['blank', [[0x09, 0x09], [0x20, 0x20]]],
  ['cntrl', [[0x00, 0x1f], [0x7f, 0x7f]]],
  ['digit', [[0x30, 0x39]]],
  ['graph', [[0x21, 0x7e]]],
  ['lower', [[0x61, 0x7a]]],
  ['print', [[0x20, 0x7e]]],
  ['punct', [[0x21, 0x2f], [0x3a, 0x40], [0x5b, 0x60], [0x7b, 0x7e]]],
  ['space', [[0x09, 0x0d], [0x20, 0x20]]],
  ['upper', [[0x41, 0x5a]]],
  ['word', [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]]],
  ['xdigit', [[0x30, 0x39], [0x41, 0x46], [0x61, 0x66]]],
]);

const CATEGORIES = new Set([
  'C', 'Cc', 'Cf', 'Co', 'Cs', 'L', 'Ll', 'Lm', 'Lo', 'Lt', 'Lu', 'M', 'Mc', 'Me', 'Mn',
  'N', 'Nd', 'Nl', 'No', 'P', 'Pc', 'Pd', 'Pe', 'Pf', 'Pi', 'Po', 'Ps', 'S', 'Sc', 'Sk',
  'Sm', 'So', 'Z', 'Zl', 'Zp', 'Zs',
]);
const scriptCache = new Map();
const hex = (cp) => cp.toString(16);

export function literalSource(cp) {
  return `\\u{${hex(cp)}}`;
}

export function literalClassSource(cp) {
  return `\\u{${hex(cp)}}`;
}

/** complementIntervals(intervals): the runes in [0, MAX_CP] outside the sorted, disjoint intervals. */
export function complementIntervals(intervals) {
  const out = [];
  let at = 0;
  for (const [lo, hi] of intervals) {
    if (lo > at) out.push([at, lo - 1]);
    at = Math.max(at, hi + 1);
  }
  if (at <= MAX_CP) out.push([at, MAX_CP]);
  return out;
}

export function mergeIntervals(intervals) {
  const sorted = intervals.map((x) => [x[0], x[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [];
  for (const [lo, hi] of sorted) {
    if (out.length > 0 && lo <= out[out.length - 1][1] + 1) {
      out[out.length - 1][1] = Math.max(out[out.length - 1][1], hi);
    } else out.push([lo, hi]);
  }
  return out;
}

export function intervalsSource(intervals) {
  let out = '';
  for (const [lo, hi] of intervals) {
    out += literalClassSource(lo);
    if (hi !== lo) out += `-${literalClassSource(hi)}`;
  }
  return out;
}

export function intervalsAtom(intervals, negated) {
  return `[${negated ? '^' : ''}${intervalsSource(intervals)}]`;
}

export function perlAtom(letter, negative) {
  const base = PERL_GROUPS.get(letter.toLowerCase());
  const intervals = letter === letter.toUpperCase() ? complementIntervals(base) : base;
  return intervalsAtom(intervals, negative);
}

export function perlClassContent(letter) {
  const negative = letter === letter.toUpperCase();
  const base = PERL_GROUPS.get(letter.toLowerCase());
  // Inside a class a negative shorthand is a union with its complement; JavaScript supports
  // the corresponding class escape directly for ASCII classes.
  return intervalsSource(negative ? complementIntervals(base) : base);
}

function canonicalProperty(name) {
  if (CATEGORIES.has(name)) return `\\p{${name}}`;
  if (scriptCache.has(name)) return scriptCache.get(name);
  let token = null;
  try {
    const script = `Script=${name}`;
    // Validate against the runtime's Unicode tables; this is construction, not matching.
    const probe = new RegExp(`\\p{${script}}`, 'u');
    if (probe !== null) token = `\\p{${script}}`;
  } catch {
    token = null;
  }
  scriptCache.set(name, token);
  return token;
}

/** unicodeAtom(name, negative): Go's \p{name}/\P{name} as a JavaScript atom/class fragment. */
export function unicodeAtom(name, negative) {
  if (name === 'Any') return intervalsAtom([[0, MAX_CP]], negative);
  if (name === 'ASCII') return intervalsAtom([[0, 0x7f]], negative);
  const token = canonicalProperty(name);
  if (token === null) return null;
  return negative ? `\\P${token.slice(2)}` : token;
}
