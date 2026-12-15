// L061-sprintf padding: Go's fmt pads to a width counted in runes (code points), with spaces, or with zeros
// after the sign and prefix of a number when the 0 flag stands and the value is not left-justified.

export const MAX_WIDTH = 1000000;

/** The number of code points in `s`. */
export function runeLen(s) {
  let n = 0;
  for (let i = 0; i < s.length; i += 1) {
    const unit = s.charCodeAt(i);
    if (unit < 0xdc00 || unit > 0xdfff) n += 1;
  }
  return n;
}

/** `s` cut to at most `n` code points. */
export function truncateRunes(s, n) {
  if (n === null || n === undefined) return s;
  let out = '';
  let count = 0;
  for (const ch of s) {
    if (count >= n) break;
    out += ch;
    count += 1;
  }
  return out;
}

const fill = (ch, n) => (n > 0 ? ch.repeat(Math.min(n, MAX_WIDTH)) : '');

/**
 * `s` padded to the spec's width. `zero` says the 0 flag may pad with zeros (string-like verbs and numbers
 * without a precision); a left-justified value always pads with spaces on the right.
 */
export function padString(s, spec, zero = true) {
  if (spec.width === null) return s;
  const missing = spec.width - runeLen(s);
  if (missing <= 0) return s;
  if (spec.flags.minus) return s + fill(' ', missing);
  return fill(zero && spec.flags.zero ? '0' : ' ', missing) + s;
}

/** A number's sign, prefix and digits padded to the spec's width, zeros going after the sign and prefix. */
export function padNumeric(sign, prefix, digits, spec, zero = true) {
  const body = sign + prefix + digits;
  if (spec.width === null) return body;
  const missing = spec.width - runeLen(body);
  if (missing <= 0) return body;
  if (spec.flags.minus) return body + fill(' ', missing);
  if (zero && spec.flags.zero) return sign + prefix + fill('0', missing) + digits;
  return fill(' ', missing) + body;
}
