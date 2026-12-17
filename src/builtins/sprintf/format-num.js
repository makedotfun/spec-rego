// The numeric formatting of Go's fmt for sprintf (fmt/format.go: fmtInteger, fmtFloat, fmtC, fmtQc, fmtUnicode;
// fmt/print.go's fmtInteger/fmtFloat verbs; math/big/intconv.go (*Int).Format). Open Policy Agent's sprintf hands
// converted arguments to Go's fmt.Sprintf; this leaf reproduces those answers.

import { isPrintRune, quoteRune, runeText } from './quote.js';
import { formatFloat } from './strconv-float.js';
import { pad, writePadding } from './format-text.js';

const MASK64 = (1n << 64n) - 1n;
const INT_BASE = { v: 10, d: 10, b: 2, o: 8, O: 8, x: 16, X: 16 };
const BIG_BASE = { b: 2, o: 8, O: 8, d: 10, s: 10, v: 10, x: 16, X: 16 };

function integerPrecision(p, u, negative) {
  if (!p.precPresent) {
    if (!(p.zero && !p.minus && p.widPresent)) return 0;
    return negative || p.plus || p.space ? p.wid - 1 : p.wid;
  }
  if (p.prec !== 0 || u !== 0n) return p.prec;
  const oldZero = p.zero;
  p.zero = false;
  writePadding(p, p.wid);
  p.zero = oldZero;
  return null;
}

function integerSign(p, negative) {
  if (negative) return '-';
  if (p.plus) return '+';
  return p.space ? ' ' : '';
}

function integerPrefix(p, verb, base, text) {
  let prefix = '';
  if (p.sharp && base === 2) prefix = '0b';
  if (p.sharp && base === 8 && text[0] !== '0') prefix = '0';
  if (p.sharp && base === 16) prefix = `0${verb === 'X' ? 'X' : 'x'}`;
  if (verb === 'O') prefix = `0o${prefix}`;
  return prefix;
}

/** fmtInteger: Go's signed integer formatting (int64 arguments are signed). */
export function fmtInteger(p, value, verb) {
  const base = INT_BASE[verb];
  if (base === undefined) {
    p.badVerb(verb);
    return;
  }
  let u = BigInt.asUintN(64, value);
  const negative = value < 0n;
  if (negative) u = (-u) & MASK64;
  const prec = integerPrecision(p, u, negative);
  if (prec === null) return;
  let text = u.toString(base);
  if (verb === 'X') text = text.toUpperCase();
  if (text.length < prec) text = '0'.repeat(prec - text.length) + text;
  const prefix = integerPrefix(p, verb, base, text);
  const oldZero = p.zero;
  p.zero = false;
  pad(p, integerSign(p, negative) + prefix + text);
  p.zero = oldZero;
}

/** fmtC: an integer as one Unicode character. */
function fmtC(p, value) {
  const c = BigInt.asUintN(64, value);
  const cp = c > 0x10ffffn ? 0xfffd : Number(c);
  pad(p, runeText(cp));
}

/** fmtQc: an integer as a single-quoted Go character constant. */
function fmtQc(p, value) {
  const c = BigInt.asUintN(64, value);
  const cp = c > 0x10ffffn ? 0xfffd : Number(c);
  pad(p, quoteRune(cp, p.plus));
}

/** fmtUnicode: %U, U+XXXX with up to the precision's digits. */
function fmtUnicode(p, value) {
  const u = BigInt.asUintN(64, value);
  const udigits = '0123456789ABCDEF';
  let out = '';
  let prec = 4;
  if (p.precPresent && p.prec > 4) prec = p.prec;
  if (p.sharp && u <= 0x10ffffn && isPrintRune(Number(u))) out += ` '${runeText(Number(u))}'`;
  let hex = '';
  let count = 0;
  let at = u;
  while (at >= 16n) {
    hex = udigits[Number(at & 15n)] + hex;
    at >>= 4n;
    count += 1;
  }
  hex = udigits[Number(at)] + hex;
  count += 1;
  if (count < prec) hex = '0'.repeat(prec - count) + hex;
  const oldZero = p.zero;
  p.zero = false;
  pad(p, `U+${hex}${out}`);
  p.zero = oldZero;
}

function floatSpec(verb) {
  if (verb === 'v') return { format: 'g', prec: -1 };
  if (verb === 'F') return { format: 'f', prec: 6 };
  if (verb === 'f' || verb === 'e' || verb === 'E') return { format: verb, prec: 6 };
  if (['b', 'g', 'G', 'x', 'X'].includes(verb)) return { format: verb, prec: -1 };
  return null;
}

function signedFloat(formatted) {
  if (formatted[0] === '-' || formatted[0] === '+') return formatted;
  return `+${formatted}`;
}

function padSpecialFloat(p, adv) {
  const oldZero = p.zero;
  p.zero = false;
  pad(p, adv);
  p.zero = oldZero;
}

function sharpDigits(verb, prec) {
  if (verb !== 'v' && verb !== 'g' && verb !== 'G' && verb !== 'x') return 0;
  return prec === -1 ? 6 : prec;
}

function exponentAt(adv, i, verb) {
  const ch = adv[i];
  if (ch === 'p' || ch === 'P') return true;
  return (ch === 'e' || ch === 'E') && verb !== 'x' && verb !== 'X';
}

function splitExponent(adv, verb) {
  for (let i = 1; i < adv.length; i += 1) {
    if (exponentAt(adv, i, verb)) return { body: adv.slice(0, i), tail: adv.slice(i) };
  }
  return { body: adv, tail: '' };
}

function significantDigits(body, verb, prec) {
  let digits = sharpDigits(verb, prec);
  let hasPoint = false;
  let nonzero = false;
  for (let i = 1; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '.') hasPoint = true;
    else {
      if (ch !== '0') nonzero = true;
      if (nonzero) digits -= 1;
    }
  }
  return { digits, hasPoint };
}

function applySharp(adv, verb, prec) {
  const { body, tail } = splitExponent(adv, verb);
  const { digits, hasPoint } = significantDigits(body, verb, prec);
  let out = body;
  let left = digits;
  if (!hasPoint) {
    if (out.length === 2 && out[1] === '0') left -= 1;
    out += '.';
  }
  if (left > 0) out += '0'.repeat(left);
  return out + tail;
}

function padFloat(p, adv) {
  if (p.plus || adv[0] !== '+') {
    if (p.zero && !p.minus && p.widPresent && p.wid > adv.length) {
      p.buf += adv[0];
      writePadding(p, p.wid - adv.length);
      p.buf += adv.slice(1);
      return;
    }
    pad(p, adv);
    return;
  }
  pad(p, adv.slice(1));
}

/** fmtFloat: floats through Go's strconv formatting, then Go's sign, sharp and padding rules. */
export function fmtFloat(p, v, verb) {
  const spec = floatSpec(verb);
  if (spec === null) {
    p.badVerb(verb);
    return;
  }
  const prec = p.precPresent ? p.prec : spec.prec;
  let adv = signedFloat(formatFloat(v, spec.format, prec));
  if (p.space && adv[0] === '+' && !p.plus) adv = ` ${adv.slice(1)}`;
  if (adv[1] === 'I' || adv[1] === 'N') {
    if (adv[1] === 'N' && !p.space && !p.plus) adv = adv.slice(1);
    padSpecialFloat(p, adv);
    return;
  }
  if (p.sharp && verb !== 'b') adv = applySharp(adv, verb, prec);
  padFloat(p, adv);
}

/** fmtIntArg: fmtInteger plus the verbs fmtInteger handles specially (c, q, U). */
export function fmtIntArg(p, arg, verb) {
  const value = arg.value;
  switch (verb) {
    case 'v':
    case 'd':
    case 'b':
    case 'o':
    case 'O':
    case 'x':
    case 'X':
      fmtInteger(p, value, verb);
      break;
    case 'c':
      fmtC(p, value);
      break;
    case 'q':
      fmtQc(p, value);
      break;
    case 'U':
      fmtUnicode(p, value);
      break;
    default:
      p.badVerb(verb);
  }
}

function bigSign(p, negative) {
  if (negative) return '-';
  if (p.plus) return '+';
  return p.space ? ' ' : '';
}

function bigPrefix(p, verb) {
  if (verb === 'O') return '0o';
  if (!p.sharp) return '';
  if (verb === 'b') return '0b';
  if (verb === 'o') return '0';
  if (verb === 'x') return '0x';
  if (verb === 'X') return '0X';
  return '';
}

function bigField(p, sign, prefix, digits) {
  let zeros = 0;
  const precisionSet = p.precPresent;
  if (precisionSet && digits === '0' && p.prec === 0) return '';
  if (precisionSet && digits.length < p.prec) zeros = p.prec - digits.length;
  let left = 0;
  let right = 0;
  const length = sign.length + prefix.length + zeros + digits.length;
  if (p.widPresent && length < p.wid) {
    const d = p.wid - length;
    if (p.minus) right = d;
    else if (p.zero && !precisionSet) zeros = d;
    else left = d;
  }
  return ' '.repeat(left) + sign + prefix + '0'.repeat(zeros) + digits + ' '.repeat(right);
}

/** math/big's (*Int).Format: a *big.Int argument handles every verb itself. */
export function fmtBigArg(p, arg, verb) {
  const base = BIG_BASE[verb];
  if (base === undefined) {
    p.buf += `%!${verb}(big.Int=${arg.value.toString()})`;
    return;
  }
  const negative = arg.value < 0n;
  const abs = negative ? -arg.value : arg.value;
  let digits = abs.toString(base);
  if (verb === 'X') digits = digits.toUpperCase();
  p.buf += bigField(p, bigSign(p, negative), bigPrefix(p, verb), digits);
}
