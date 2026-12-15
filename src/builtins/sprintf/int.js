// L061-sprintf integer verbs: %d %b %o %O %x %X over an integer of any size, and %c %U %q of a code point, in
// Go's fmt rules. A negative value keeps its sign before any prefix (`-0x10`, `-10` for %x); # prefixes 0b, a
// leading 0 for octal and 0x/0X for hex; %O prefixes 0o; precision is a minimum digit count and turns the 0
// flag off; precision 0 of zero prints no digits.

import { padNumeric, padString } from './pad.js';
import { isPrintable, quoteRune } from './string.js';

const BASES = { d: 10, b: 2, o: 8, O: 8, x: 16, X: 16 };

function prefixOf(verb, spec, digits) {
  if (verb === 'O') return '0o';
  if (!spec.flags.hash) return '';
  if (verb === 'b') return '0b';
  if (verb === 'x') return '0x';
  if (verb === 'X') return '0X';
  if ((verb === 'o') && digits[0] !== '0') return '0';
  return '';
}

function signOf(negative, spec) {
  if (negative) return '-';
  if (spec.flags.plus) return '+';
  if (spec.flags.space) return ' ';
  return '';
}

/** An integer argument under %d, %b, %o, %O, %x or %X. */
export function formatInt(arg, spec) {
  const verb = spec.verb;
  const negative = arg.big < 0n;
  const magnitude = negative ? -arg.big : arg.big;
  let digits = magnitude.toString(BASES[verb]);
  if (verb === 'X') digits = digits.toUpperCase();
  if (spec.prec !== null) {
    if (spec.prec === 0 && magnitude === 0n) digits = spec.flags.hash && verb === 'o' ? '0' : '';
    else if (digits.length < spec.prec) digits = digits.padStart(Math.min(spec.prec, 200000), '0');
  }
  const prefix = digits === '' ? '' : prefixOf(verb, spec, digits);
  return padNumeric(signOf(negative, spec), prefix, digits, spec, spec.prec === null);
}

const validRune = (cp) => cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);

/** An integer argument under %c: the rune itself, U+FFFD when the value is no code point. */
export function formatC(arg, spec) {
  const cp = arg.big >= 0n && arg.big <= 0x10ffffn ? Number(arg.big) : -1;
  return padString(validRune(cp) ? String.fromCodePoint(cp) : '\ufffd', spec);
}

/** An integer argument under %q: the quoted rune. */
export function formatQRune(arg, spec) {
  const cp = arg.big >= -1n && arg.big <= 0x10ffffn ? Number(arg.big) : -1;
  return padString(quoteRune(cp, spec), spec);
}

/**
 * An integer argument under %U: `U+` and at least four hex digits (precision asks for more), with the quoted
 * rune after it under # when the rune is printable. A negative value in int64 range prints as Go's uint64
 * conversion of it.
 */
export function formatU(arg, spec) {
  let value = arg.big;
  if (value < 0n && value >= -(2n ** 63n)) value = BigInt.asUintN(64, value);
  const negative = value < 0n;
  let digits = (negative ? -value : value).toString(16).toUpperCase();
  const minDigits = Math.max(4, spec.prec ?? 0);
  if (digits.length < minDigits) digits = digits.padStart(Math.min(minDigits, 200000), '0');
  let out = padNumeric(negative ? '-' : signOf(false, spec), 'U+', digits, spec, spec.prec === null);
  if (spec.flags.hash && arg.big >= 0n && arg.big <= 0x10ffffn) {
    const ch = String.fromCodePoint(Number(arg.big));
    if (isPrintable(ch)) out += ` ${quoteRune(Number(arg.big), { flags: {} })}`;
  }
  return out;
}
