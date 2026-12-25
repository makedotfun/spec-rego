// Go's time.ParseDuration, step for step: a possibly signed sequence of decimal numbers, each with an optional
// fraction and a unit (ns, us, µs, μs, ms, s, m, h), summed in an unsigned 64-bit count of nanoseconds that may not
// pass 2^63 (2^63 - 1 unless negative). Each number's fraction adds uint64(float64(f) * (float64(unit) / scale)), as
// Go computes it. The errors are Go's, each naming the text in Go's time.quote (bytes from 0x80 and controls as \xNN).

const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n],
  ['μs', 1000n],
  ['ms', 1000000n],
  ['s', 1000000000n],
  ['m', 60000000000n],
  ['h', 3600000000000n],
]);
const LIMIT = 1n << 63n;
const isDigit = (c) => c >= '0' && c <= '9';

/** A failure of ParseDuration: Go's message, and the unknown unit when that is the failure. */
export class DurationError extends Error {
  constructor(message, unit) {
    super(message);
    this.unit = unit;
  }
}

/** The UTF-8 bytes of one code point (an unpaired surrogate as U+FFFD). */
function utf8Of(cp) {
  const c = cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp;
  if (c < 0x800) return [0xc0 | (c >> 6), 0x80 | (c & 0x3f)];
  if (c < 0x10000) return [0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)];
  return [0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)];
}

/** Go's time.quote: in double quotes, `"` and `\` escaped, every byte of a non-ASCII rune or control as \xNN. */
export function goQuote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x20) out += `\\x${cp.toString(16).padStart(2, '0')}`;
    else if (cp >= 0x80) out += utf8Of(cp).map((b) => `\\x${b.toString(16)}`).join('');
    else out += ch === '"' || ch === '\\' ? `\\${ch}` : ch;
  }
  return `${out}"`;
}

const invalid = (orig) => new DurationError(`time: invalid duration ${goQuote(orig)}`);

/** The leading [0-9]* of s as {x, rest}; null when it passes 2^63. */
function leadingInt(s) {
  let x = 0n;
  let i = 0;
  for (; i < s.length && isDigit(s[i]); i++) {
    if (x > LIMIT / 10n) return null;
    x = x * 10n + BigInt(s.charCodeAt(i) - 48);
    if (x > LIMIT) return null;
  }
  return { x, rest: s.slice(i) };
}

/** The leading [0-9]* of a fraction as {f, scale, rest}: past 2^63 it stops gathering precision. */
function leadingFraction(s) {
  let f = 0n;
  let scale = 1;
  let overflow = false;
  let i = 0;
  for (; i < s.length && isDigit(s[i]); i++) {
    if (overflow) continue;
    const y = f * 10n + BigInt(s.charCodeAt(i) - 48);
    if (f > (LIMIT - 1n) / 10n || y > LIMIT) {
      overflow = true;
      continue;
    }
    f = y;
    scale *= 10;
  }
  return { f, scale, rest: s.slice(i) };
}

/** One number and its unit from the front of `s`: {ns, rest}. */
function component(s, orig) {
  if (!(s[0] === '.' || isDigit(s[0]))) throw invalid(orig);
  const lead = leadingInt(s);
  if (lead === null) throw invalid(orig);
  let rest = lead.rest;
  const pre = rest.length !== s.length;
  let frac = { f: 0n, scale: 1 };
  let post = false;
  if (rest[0] === '.') {
    frac = leadingFraction(rest.slice(1));
    post = frac.rest.length !== rest.length - 1;
    rest = frac.rest;
  }
  if (!pre && !post) throw invalid(orig);
  let i = 0;
  while (i < rest.length && rest[i] !== '.' && !isDigit(rest[i])) i++;
  if (i === 0) throw new DurationError(`time: missing unit in duration ${goQuote(orig)}`);
  const name = rest.slice(0, i);
  const unit = UNITS.get(name);
  if (unit === undefined) throw new DurationError(`time: unknown unit ${goQuote(name)} in duration ${goQuote(orig)}`, name);
  if (lead.x > LIMIT / unit) throw invalid(orig);
  let ns = lead.x * unit;
  if (frac.f > 0n) {
    ns += BigInt(Math.trunc(Number(frac.f) * (Number(unit) / frac.scale)));
    if (ns > LIMIT) throw invalid(orig);
  }
  return { ns, rest: rest.slice(i) };
}

/** time.ParseDuration(orig) in nanoseconds (a bigint); throws DurationError. */
export function parseGoDuration(orig) {
  let s = orig;
  let neg = false;
  if (s[0] === '-' || s[0] === '+') {
    neg = s[0] === '-';
    s = s.slice(1);
  }
  if (s === '0') return 0n;
  if (s === '') throw invalid(orig);
  let d = 0n;
  while (s !== '') {
    const c = component(s, orig);
    d += c.ns;
    if (d > LIMIT) throw invalid(orig);
    s = c.rest;
  }
  if (neg) return -d;
  if (d > LIMIT - 1n) throw invalid(orig);
  return d;
}
