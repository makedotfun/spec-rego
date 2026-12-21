// L091-time-layout: the small readers Go's time.Parse is made of. Each takes the text left and answers what it
// read and the rest, or BAD where the text does not fit. Texts are byte strings.

export const BAD = Symbol('bad');

/** What is wrong with the whole text and not with one element: `text` follows the quoted value in the message. */
export class Fault {
  constructor(text) {
    this.text = text;
  }
}

/** Go's time package's quoting of a byte string: a byte past ASCII or below a space as \xNN. */
export function quoted(bytes) {
  const one = (c) => (c === '"' || c === '\\' ? `\\${c}` : `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
  return `"${bytes.replace(/["\\]|[^ -\x7f]/g, one)}"`;
}

export const isDigit = (s, i) => s[i] >= '0' && s[i] <= '9';
export const isMark = (ch) => ch === '.' || ch === ',';

/** A number as Go's atoi takes it: a sign and then digits, either of which may be missing. */
export function wholeOf(text) {
  return /^[+-]?[0-9]*$/.test(text) ? Number(text.replace(/^[+-]$/, '0')) || 0 : BAD;
}

/** One or two digits (`fixed`: two). */
export function twoDigits(s, fixed) {
  if (!isDigit(s, 0)) return BAD;
  if (isDigit(s, 1)) return [Number(s.slice(0, 2)), s.slice(2)];
  return fixed ? BAD : [Number(s[0]), s.slice(1)];
}

/** One to three digits (`fixed`: three). */
export function threeDigits(s, fixed) {
  const size = /^[0-9]{0,3}/.exec(s)[0].length;
  if (size === 0 || (fixed && size !== 3)) return BAD;
  return [Number(s.slice(0, size)), s.slice(size)];
}

/** The index of the name the text starts with, letters of either case, and the rest. */
export function nameAt(names, s) {
  const at = names.findIndex((name) => s.slice(0, name.length).toLowerCase() === name.toLowerCase());
  return at < 0 ? BAD : [at, s.slice(names[at].length)];
}

/** A fraction of a second, its mark and digits being the first `size` bytes: the nanoseconds, or BAD. */
export function fractionOf(s, size) {
  if (!isMark(s[0])) return BAD;
  const taken = Math.min(size, 10);
  const whole = wholeOf(s.slice(1, taken));
  if (whole === BAD) return BAD;
  if (whole < 0) throw new Fault(': fractional second out of range');
  return whole * 10 ** (10 - taken);
}

/** The text after `prefix`, a run of spaces in it standing for any run of spaces; where they part: `{bad: the text there}`. */
export function afterPrefix(value, prefix) {
  let rest = value;
  let left = prefix;
  while (left !== '') {
    if (left[0] === ' ') {
      if (rest !== '' && rest[0] !== ' ') return { bad: rest };
      left = left.replace(/^ +/, '');
      rest = rest.replace(/^ +/, '');
    } else {
      if (rest[0] !== left[0]) return { bad: rest };
      left = left.slice(1);
      rest = rest.slice(1);
    }
  }
  return { rest };
}
