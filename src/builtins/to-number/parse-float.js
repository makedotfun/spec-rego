// Go's strconv.ParseFloat(s, 64) as to_number uses it (strconv/atof.go readFloat, underscoreOK, atofHex): which texts
// it reads, whether the value overflows a float64, and the exact value the text names. ast.Number keeps the text
// itself; a text that is not a JSON number (`+1`, `.5`, `1_000`, `0x1p-2`) is given here as the JSON text of the same
// exact value, so arithmetic and comparison see what OPA's big.Float and big.Rat read from it.
//
// Copyright 2009 The Go Authors. Ported under Go's BSD-style licence, whose full text is in ./go-licence.js.

import './go-licence.js';

const DIGIT = /[0-9]/;
const HEX_DIGIT = /[0-9a-fA-F]/;

// underscoreOK: an underscore only between digits (a base prefix counts as a digit).
function underscoreOK(s) {
  let body = s[0] === '-' || s[0] === '+' ? s.slice(1) : s;
  let saw = '^';
  let hex = false;
  if (body.length >= 2 && body[0] === '0' && 'bBoOxX'.includes(body[1])) {
    hex = body[1] === 'x' || body[1] === 'X';
    body = body.slice(2);
    saw = '0';
  }
  for (const c of body) {
    if (DIGIT.test(c) || (hex && HEX_DIGIT.test(c))) saw = '0';
    else if (c === '_') {
      if (saw !== '0') return false;
      saw = '_';
    } else if (saw === '_') return false;
    else saw = '!';
  }
  return saw !== '_';
}

// The mantissa from `i`: its digits (underscores dropped), how many follow the point, and where it stops.
function readMantissa(s, i, hex) {
  let digits = '';
  let frac = -1;
  let j = i;
  for (; j < s.length; j++) {
    const c = s[j];
    if (c === '.') {
      if (frac >= 0) break;
      frac = 0;
    } else if (DIGIT.test(c) || (hex && HEX_DIGIT.test(c))) {
      digits += c;
      if (frac >= 0) frac++;
    } else if (c !== '_') break;
  }
  return { digits, frac: Math.max(frac, 0), end: j };
}

// The exponent from `i` (just past its marker): its value as written, or null when no digit starts it.
function readExponent(s, i) {
  let j = i;
  let sign = '';
  if (s[j] === '+' || s[j] === '-') sign = s[j++];
  if (j >= s.length || !DIGIT.test(s[j])) return null;
  let digits = '';
  for (; j < s.length && (DIGIT.test(s[j]) || s[j] === '_'); j++) if (s[j] !== '_') digits += s[j];
  return { exp: BigInt(sign + digits), end: j };
}

/** readFloat: {neg, hex, mant (a bigint), exp (a bigint power of 10, or of 2 for hex)}, or null for a bad text. */
export function readGoFloat(s) {
  let i = 0;
  const neg = s[0] === '-';
  if (s[0] === '+' || s[0] === '-') i++;
  const hex = i + 2 < s.length && s[i] === '0' && (s[i + 1] === 'x' || s[i + 1] === 'X');
  if (hex) i += 2;
  const m = readMantissa(s, i, hex);
  if (m.digits === '') return null;
  let exp = 0n;
  let end = m.end;
  if (end < s.length && s[end].toLowerCase() === (hex ? 'p' : 'e')) {
    const e = readExponent(s, end + 1);
    if (e === null) return null;
    exp = e.exp;
    end = e.end;
  } else if (hex) return null;
  if (end !== s.length || (s.includes('_') && !underscoreOK(s))) return null;
  const mant = BigInt((hex ? '0x' : '') + m.digits);
  return { neg, hex, mant, exp: exp - BigInt(m.frac * (hex ? 4 : 1)) };
}

const bitLen = (x) => (x === 0n ? 0 : x.toString(2).length);

// The largest float64 is (2^53 - 1) x 2^971; a value from halfway to 2^1024 up rounds to infinity.
const OVERFLOW = 2n ** 1024n - 2n ** 970n;

/** Whether the read value rounds to an infinite float64 (ParseFloat's "value out of range"). */
export function overflows(f) {
  if (f.mant === 0n) return false;
  if (!f.hex) return !Number.isFinite(Number(`${f.mant}e${f.exp}`));
  const top = bitLen(f.mant) + Number(f.exp);
  if (top <= 1023) return false;
  if (top > 1025) return true;
  return f.mant << f.exp >= OVERFLOW;
}

/** The binary exponent of the value as big.Float MantExp gives it (0 for zero), near enough for the 1e5 bound. */
export function binaryExponent(f) {
  if (f.mant === 0n) return 0;
  if (f.hex) return bitLen(f.mant) + Number(f.exp);
  const digits = f.mant.toString();
  const lead = Number(`0.${digits.slice(0, 17)}`);
  return Math.floor(Math.log2(lead) + (digits.length + Number(f.exp)) * Math.log2(10)) + 1;
}

/** The JSON text of the read value, exactly. */
export function jsonText(f) {
  const sign = f.neg && f.mant !== 0n ? '-' : '';
  if (!f.hex) return `${sign}${f.mant}${f.exp === 0n ? '' : `e${f.exp}`}`;
  if (f.exp >= 0n) return `${sign}${f.mant << f.exp}`;
  const k = -f.exp;
  const digits = (f.mant * 5n ** k).toString().padStart(Number(k) + 1, '0');
  const point = digits.length - Number(k);
  const frac = digits.slice(point).replace(/0+$/, '');
  return `${sign}${digits.slice(0, point)}${frac === '' ? '' : `.${frac}`}`;
}
