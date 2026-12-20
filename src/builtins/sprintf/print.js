// L061-sprintf: one converted argument under one verb, Go's fmt printArg for the four
// kinds OPA hands it (int64 and *big.Int as bigint, float64, string). Null is a bad verb.

import { floatBody } from './float.js';
import { canBackquote, intBody, quoteRune, quoteString, runeChar, unicodeBody } from './int.js';

export const TYPE_NAMES = { int: 'int64', big: '*big.Int', float: 'float64', string: 'string' };

// The value as %v prints it (also the value inside %!verb(type=value) and %!(EXTRA ...)).
export function plainValue(arg, flags) {
  if (arg.kind === 'int' || arg.kind === 'big') {
    const sign = arg.value < 0n ? '-' : flags.plus ? '+' : flags.space ? ' ' : '';
    const mag = arg.value < 0n ? -arg.value : arg.value;
    return sign + mag.toString();
  }
  if (arg.kind === 'float') {
    const sign = arg.value < 0 || Object.is(arg.value, -0) ? '-' : flags.plus ? '+' : flags.space ? ' ' : '';
    return sign + floatBody(arg.value, 'g', flags.prec, flags.sharp);
  }
  return arg.value;
}

const runes = (s) => [...s].length;

// Go's pad: width counts runes; minus pads right with spaces, zero pads left with zeros
// (after a sign or prefix the caller has split off), else spaces on the left.
function pad(body, flags, zeroAfter = 0) {
  const missing = flags.width - runes(body);
  if (missing <= 0) return body;
  if (flags.minus) return body + ' '.repeat(missing);
  if (flags.zero) return body.slice(0, zeroAfter) + '0'.repeat(missing) + body.slice(zeroAfter);
  return ' '.repeat(missing) + body;
}

// The plus flag signs every numeric verb but %v, where only a *big.Int honours it
// (big.Int formats itself); the space flag signs %v too.
function signOf(negative, flags, big = false) {
  if (negative) return '-';
  if (flags.plus && (flags.verb !== 'v' || big || flags.forcePlus)) return '+';
  if (flags.space) return ' ';
  return '';
}

// An integer argument under a verb, or null when the verb is not an integer's.
function printInt(arg, flags) {
  const { verb, prec, sharp } = flags;
  if (verb === 's' && arg.kind === 'big') {
    const sign = signOf(arg.value < 0n, flags, true);
    const mag = arg.value < 0n ? -arg.value : arg.value;
    return pad(sign + mag.toString(), flags, sign.length);
  }
  if (verb === 'c' || verb === 'q' || verb === 'U') {
    if (arg.kind === 'big') return null;
    if (verb === 'c') return pad(runeChar(arg.value), flags);
    if (verb === 'U') return pad(unicodeBody(arg.value, sharp, prec), { ...flags, zero: false });
    const cp = arg.value >= 0n && arg.value <= 0x10ffffn ? Number(arg.value) : 0xfffd;
    return pad(quoteRune(cp, flags.plus), flags);
  }
  const body = intBody(arg.value, verb, prec, sharp, arg.kind === 'big');
  if (body === null) return null;
  const sign = body.digits === '' ? ''
    : flags.badVerb && arg.kind === 'big'
      ? (arg.value < 0n ? '-' : '')
      : signOf(arg.value < 0n, flags, arg.kind === 'big');
  const zero = flags.zero && prec === undefined && !flags.minus;
  if (zero) {
    // Zero padding fills the digits to the width (sign counted, prefix not).
    const digits = body.digits.padStart(Math.max(flags.width - sign.length, 0), '0');
    return sign + body.prefix + digits;
  }
  return pad(sign + body.prefix + body.digits, { ...flags, zero: false });
}

function printFloat(arg, flags) {
  const body = floatBody(arg.value, flags.verb, flags.prec, flags.sharp && (flags.verb !== 'v' || flags.badVerb));
  if (body === null) return null;
  const negative = arg.value < 0 || Object.is(arg.value, -0);
  const sign = signOf(negative, flags);
  // Zero padding goes after the sign, before any 0x prefix.
  return pad(sign + body, flags, sign.length);
}


// The UTF-8 bytes of a string, for %x: each code point in one to four bytes.
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

function truncateRunes(s, prec) {
  if (prec === undefined) return s;
  return [...s].slice(0, prec).join('');
}

function printString(arg, flags) {
  const { verb, prec, sharp } = flags;
  const s = arg.value;
  if (verb === 'v' || verb === 's') {
    const body = sharp && verb === 'v' && !flags.badVerb ? quoteString(truncateRunes(s, prec), false) : truncateRunes(s, prec);
    return pad(body, flags);
  }
  if (verb === 'q') {
    const cut = truncateRunes(s, prec);
    const body = sharp && canBackquote(cut) ? `\`${cut}\`` : quoteString(cut, flags.plus);
    return pad(body, flags);
  }
  if (verb === 'x' || verb === 'X') {
    const bytes = utf8Bytes(s);
    const cut = prec === undefined ? bytes : bytes.slice(0, prec);
    const parts = [...cut].map((b) => b.toString(16).padStart(2, '0'));
    let body = parts.join(flags.space ? ' ' : '');
    if (verb === 'X') body = body.toUpperCase();
    if (sharp && body !== '') body = (verb === 'X' ? '0X' : '0x') + body;
    return pad(body, flags);
  }
  return null;
}

// One argument under one verb: the printed text, or null for a bad verb.
export function printArg(arg, flags) {
  if (flags.verb === 'T') return pad(truncateRunes(TYPE_NAMES[arg.kind], flags.prec), flags);
  if (arg.kind === 'int' || arg.kind === 'big') return printInt(arg, flags);
  if (arg.kind === 'float') return printFloat(arg, flags);
  return printString(arg, flags);
}

export function badVerb(arg, flags) {
  const type = arg.kind === 'big' ? 'big.Int' : TYPE_NAMES[arg.kind];
  const value = printArg(arg, { ...flags, verb: 'v', forcePlus: arg.kind !== 'big', badVerb: true });
  return `%!${flags.verb}(${type}=${value})`;
}

