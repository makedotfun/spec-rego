// L061-sprintf: integers as Go's fmt writes them. An integer that fits in int64 is formatted as fmt formats an int64
// (format.go fmtInteger, fmtC, fmtQc, fmtUnicode); a larger one is a *big.Int, which formats itself (math/big
// intconv.go Format) and names any other verb as `%!c(big.Int=<digits>)`.

import { canBackquote, isPrint, quoteRune } from './strings.js';

const MAX_RUNE = 0x10ffff;
const UINT64 = 2n ** 64n;

// The int64 `n` as Go's uint64(n).
const unsigned = (n) => (n < 0n ? n + UINT64 : n);

// The rune Go's rune(uint64) and utf8 make of `u`: U+FFFD for no valid rune.
function runeOf(u) {
  if (u > BigInt(MAX_RUNE)) return 0xfffd;
  const r = Number(u);
  return r >= 0xd800 && r <= 0xdfff ? 0xfffd : r;
}

/** The int64 `n` in base `base` (digits upper case when `upper`), as fmtInteger writes it for `verb`. */
export function fmtInteger(f, n, base, verb, upper = false) {
  const negative = n < 0n;
  const u = negative ? -n : n;
  let prec = 0;
  if (f.precPresent) {
    prec = f.prec;
    if (prec === 0 && u === 0n) {
      const zero = f.zero;
      f.zero = false;
      f.writePadding(f.wid);
      f.zero = zero;
      return;
    }
  } else if (f.zero && !f.minus && f.widPresent) {
    prec = negative || f.plus || f.space ? f.wid - 1 : f.wid;
  }
  let s = u.toString(base);
  if (upper) s = s.toUpperCase();
  f.padSpaces(signed(f, negative, prefixed(f, s.padStart(prec, '0'), base, verb, upper)));
}

// The digits `s` with the base's prefix: with #, 0b, 0 (unless they start with 0) or 0x / 0X; for %O, 0o.
function prefixed(f, s, base, verb, upper) {
  let t = s;
  if (f.sharp) {
    if (base === 2) t = `0b${t}`;
    else if (base === 8 && t[0] !== '0') t = `0${t}`;
    else if (base === 16) t = `0${upper ? 'X' : 'x'}${t}`;
  }
  return verb === 'O' ? `0o${t}` : t;
}

// `s` after its sign: -, or + with the + flag, or a space with the space flag.
function signed(f, negative, s) {
  if (negative) return `-${s}`;
  if (f.plus) return `+${s}`;
  return f.space ? ` ${s}` : s;
}

/** %c: the rune of `n`. */
export function fmtC(f, n) {
  f.pad(String.fromCodePoint(runeOf(unsigned(n))));
}

/** %q: the rune of `n` single-quoted (as it is with # when it needs no escape), ASCII only with the + flag. */
export function fmtQc(f, n) {
  const r = runeOf(unsigned(n));
  const ch = String.fromCodePoint(r);
  if (f.sharp && canBackquote(ch)) f.pad(`'${ch}'`);
  else f.pad(`'${quoteRune(r, "'", f.plus)}'`);
}

/** %U: U+XXXX, at least the precision's digits; with # and a printable rune, the rune too. */
export function fmtUnicode(f, n) {
  const u = unsigned(n);
  const prec = f.precPresent && f.prec > 4 ? f.prec : 4;
  let s = `U+${u.toString(16).toUpperCase().padStart(prec, '0')}`;
  if (f.sharp && u <= BigInt(MAX_RUNE) && isPrint(Number(u))) s += ` '${String.fromCodePoint(Number(u))}'`;
  f.padSpaces(s);
}

/** An int64 `n` under `verb`; false when the verb is not one for integers. */
export function printInt64(f, n, verb) {
  const bases = { v: 10, d: 10, b: 2, o: 8, O: 8, x: 16, X: 16 };
  if (bases[verb] !== undefined) fmtInteger(f, n, bases[verb], verb, verb === 'X');
  else if (verb === 'c') fmtC(f, n);
  else if (verb === 'q') fmtQc(f, n);
  else if (verb === 'U') fmtUnicode(f, n);
  else return false;
  return true;
}

const BIG_BASES = { b: 2, o: 8, O: 8, d: 10, s: 10, v: 10, x: 16, X: 16 };
const BIG_PREFIX = { b: '0b', o: '0', x: '0x', X: '0X' };

/** A *big.Int `n` under `verb`, as its Format method writes it. */
export function printBigInt(f, n, verb) {
  const base = BIG_BASES[verb];
  if (base === undefined) {
    f.write(`%!${verb}(big.Int=${n})`);
    return;
  }
  let sign = '';
  if (n < 0n) sign = '-';
  else if (f.flag('+')) sign = '+';
  else if (f.flag(' ')) sign = ' ';
  let prefix = f.flag('#') ? (BIG_PREFIX[verb] ?? '') : '';
  if (verb === 'O') prefix = '0o';
  let digits = (n < 0n ? -n : n).toString(base);
  if (verb === 'X') digits = digits.toUpperCase();
  let zeros = f.precPresent && digits.length < f.prec ? f.prec - digits.length : 0;
  let left = 0;
  let right = 0;
  const length = sign.length + prefix.length + zeros + digits.length;
  if (f.widPresent && length < f.wid) {
    const d = f.wid - length;
    if (f.flag('-')) right = d;
    else if (f.flag('0') && !f.precPresent) zeros = d;
    else left = d;
  }
  f.write(`${' '.repeat(left)}${sign}${prefix}${'0'.repeat(zeros)}${digits}${' '.repeat(right)}`);
}
