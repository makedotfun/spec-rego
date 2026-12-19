// L061-sprintf: numeric formatting, following Go's fmt format.go (fmtInteger, fmtFloat, fmtC, fmtQc,
// fmtUnicode), math/big's Int.Format and strconv.FormatFloat. Integers arrive as bigint, floats as
// JS numbers (the same IEEE-754 double Go's float64 holds).

import { isPrint, padSpaces, padStr, quoteRuneGo } from './str.js';

const BASES = { b: 2, o: 8, O: 8, d: 10, v: 10, x: 16, X: 16 };
const signOf = (neg, spec) => (neg ? '-' : spec.plus ? '+' : spec.space ? ' ' : '');

/** Go's fmtC: the code point, U+FFFD when out of range or a surrogate. */
function fmtC(val, spec) {
  const ok = val >= 0n && val <= 0x10ffffn && !(val >= 0xd800n && val <= 0xdfffn);
  return padStr(ok ? String.fromCodePoint(Number(val)) : '\ufffd', spec);
}

/** Go's fmtUnicode: U+XXXX (precision at least 4), %#U adds the quoted character when printable. */
function fmtUnicode(val, spec) {
  const u = BigInt.asUintN(64, val);
  const prec = Math.max(4, spec.precP ? spec.prec : 0);
  let body = `U+${u.toString(16).toUpperCase().padStart(prec, '0')}`;
  if (spec.sharp && val >= 0n && val <= 0x10ffffn) {
    const ch = String.fromCodePoint(Number(val));
    if (isPrint(ch)) body += ` '${ch}'`;
  }
  return padSpaces(body, spec);
}

function intPrefix(verb, spec, digits) {
  if (verb === 'O') return `0o${spec.sharp && digits[0] !== '0' ? '0' : ''}`;
  if (!spec.sharp) return '';
  if (verb === 'b') return '0b';
  if (verb === 'o') return digits[0] !== '0' ? '0' : '';
  if (verb === 'x') return '0x';
  if (verb === 'X') return '0X';
  return '';
}

/**
 * A Go int64 under `verb`, or null for a bad verb. Zero padding acts as precision (so a # prefix
 * makes %#08x wider than 8, as in Go); an explicit precision disables the zero flag; precision 0
 * of zero prints only padding. %+v/%#v arrive with plus/sharp already cleared by the caller.
 */
export function fmtInt64(val, verb, spec) {
  if (verb === 'c') return fmtC(val, spec);
  if (verb === 'q') return padStr(quoteRuneGo(Number(val), spec.plus), spec);
  if (verb === 'U') return fmtUnicode(val, spec);
  const base = BASES[verb];
  if (base === undefined) return null;
  const neg = val < 0n;
  const sign = signOf(neg, spec);
  if (spec.precP && spec.prec === 0 && val === 0n) return padSpaces('', spec);
  let prec = 0;
  if (spec.precP) prec = spec.prec;
  else if (spec.zero && !spec.minus && spec.widP) prec = spec.wid - sign.length;
  let digits = (neg ? -val : val).toString(base);
  if (verb === 'X') digits = digits.toUpperCase();
  digits = digits.padStart(Math.max(prec, 0), '0');
  return padSpaces(sign + intPrefix(verb, spec, digits) + digits, spec);
}

/**
 * A Go *big.Int under `verb` (math/big Int.Format): only b, o, d, s, v, x, X; anything else is
 * %!verb(big.Int=value). No 0b prefix; %#o always prefixes 0; zero padding fills to the width.
 * Flag('+')/Flag('#') see plusV/sharpV, so %+v of a big integer carries a sign.
 */
export function fmtBig(val, verb, spec) {
  const base = { b: 2, o: 8, d: 10, s: 10, v: 10, x: 16, X: 16 }[verb];
  if (base === undefined) return `%!${verb}(big.Int=${val})`;
  const sharp = spec.sharp || spec.sharpV;
  const sign = signOf(val < 0n, { plus: spec.plus || spec.plusV, space: spec.space });
  const prefix = sharp ? { o: '0', x: '0x', X: '0X' }[verb] ?? '' : '';
  let digits = (val < 0n ? -val : val).toString(base);
  if (verb === 'X') digits = digits.toUpperCase();
  let zeros = spec.precP ? Math.max(0, spec.prec - digits.length) : 0;
  let left = 0;
  let right = 0;
  const length = sign.length + prefix.length + zeros + digits.length;
  if (spec.widP && length < spec.wid) {
    const d = spec.wid - length;
    if (spec.minus) right = d;
    else if (spec.zero && !spec.precP) zeros += d;
    else left = d;
  }
  return ' '.repeat(left) + sign + prefix + '0'.repeat(zeros) + digits + ' '.repeat(right);
}

// --- float64 ---

/** The double's parts: sign, significand m and exponent e with |x| = m * 2^e (m 0 for zero). */
function parts(x) {
  const neg = x < 0 || Object.is(x, -0);
  const ax = Math.abs(x);
  if (ax === 0) return { neg, m: 0n, e: -1074, exp: 0 };
  if (ax < 2 ** -1022) {
    const m = BigInt(ax * 2 ** 512 * 2 ** 512 * 2 ** 50);
    return { neg, m, e: -1074, exp: 0 };
  }
  let y = ax;
  let e = 0;
  for (const k of [512, 256, 128, 64, 32, 16, 8, 4, 2, 1]) {
    if (y >= 2 ** k) { y /= 2 ** k; e += k; }
  }
  for (const k of [512, 256, 128, 64, 32, 16, 8, 4, 2, 1]) {
    if (y < 2 ** (1 - k)) { y *= 2 ** k; e -= k; }
  }
  return { neg, m: BigInt(y * 2 ** 52), e: e - 52, exp: e + 1023 };
}

/**
 * The exact decimal digits of |x| (x finite, nonzero): {digits, exp10} with
 * |x| = digits[0].digits[1:] * 10^exp10, trailing zeros trimmed.
 */
function exactDigits(x) {
  const { m, e } = parts(x);
  let digits;
  let exp10;
  if (e >= 0) {
    digits = (m << BigInt(e)).toString();
    exp10 = digits.length - 1;
  } else {
    digits = (m * 5n ** BigInt(-e)).toString();
    exp10 = digits.length - 1 + e;
  }
  return { digits: digits.replace(/0+$/, ''), exp10 };
}

/** The shortest round-trip digits of |x| (x finite, nonzero), as exactDigits shapes them. */
function shortestDigits(x) {
  const s = String(Math.abs(x));
  const [mant, expPart] = s.split('e');
  const dot = mant.indexOf('.');
  const digits = mant.replace('.', '').replace(/^0+/, '');
  const intLen = dot === -1 ? mant.length : dot;
  const leadZeros = mant.replace('.', '').length - digits.length;
  const exp10 = intLen - 1 - leadZeros + (expPart ? Number(expPart) : 0);
  return { digits: digits.replace(/0+$/, ''), exp10 };
}

/** Round {digits, exp10} to n significant digits, half to even on the exact digits. */
function roundSig(d, n) {
  if (d.digits.length <= n) return { digits: d.digits.padEnd(n, '0'), exp10: d.exp10 };
  const kept = d.digits.slice(0, n);
  const rest = d.digits.slice(n);
  const up = rest[0] > '5' || (rest[0] === '5' && (/[1-9]/.test(rest.slice(1)) || kept[n - 1] % 2 === 1));
  if (!up) return { digits: kept, exp10: d.exp10 };
  const bumped = (BigInt(kept) + 1n).toString();
  if (bumped.length > n) return { digits: bumped.slice(0, n), exp10: d.exp10 + 1 };
  return { digits: bumped.padStart(n, '0'), exp10: d.exp10 };
}

const expSuffix = (letter, exp10) => `${letter}${exp10 < 0 ? '-' : '+'}${String(Math.abs(exp10)).padStart(2, '0')}`;

function eBody(d, prec, upper) {
  const r = roundSig(d, prec + 1);
  const mant = prec === 0 ? r.digits[0] : `${r.digits[0]}.${r.digits.slice(1)}`;
  return mant + expSuffix(upper ? 'E' : 'e', r.exp10);
}

function fBody(d, prec) {
  const sigNeeded = d.exp10 + 1 + prec;
  if (sigNeeded < 0) return prec === 0 ? '0' : `0.${'0'.repeat(prec)}`;
  if (sigNeeded === 0) {
    const up = d.digits[0] > '5' || (d.digits[0] === '5' && /[1-9]/.test(d.digits.slice(1)));
    if (!up) return prec === 0 ? '0' : `0.${'0'.repeat(prec)}`;
    return prec === 0 ? '1' : `0.${'0'.repeat(prec - 1)}1`;
  }
  const r = roundSig(d, sigNeeded);
  const intLen = r.exp10 + 1;
  const int = intLen > 0 ? r.digits.slice(0, intLen).padEnd(intLen, '0') : '0';
  if (prec === 0) return int;
  const frac = (intLen > 0 ? r.digits.slice(intLen) : '0'.repeat(-intLen) + r.digits).padEnd(prec, '0');
  return `${int}.${frac.slice(0, prec)}`;
}

const trimZeros = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);

function gBody(x, prec, upper) {
  if (prec === -1) {
    const d = shortestDigits(x);
    if (d.exp10 < -4 || d.exp10 >= 6) {
      const mant = d.digits.length === 1 ? d.digits : `${d.digits[0]}.${d.digits.slice(1)}`;
      return mant + expSuffix(upper ? 'E' : 'e', d.exp10);
    }
    return fBody({ digits: d.digits, exp10: d.exp10 }, Math.max(0, d.digits.length - 1 - d.exp10));
  }
  const p = prec === 0 ? 1 : prec;
  const r = roundSig(exactDigits(x), p);
  if (r.exp10 < -4 || r.exp10 >= p) {
    const e = eBody(r, p - 1, upper);
    const at = e.search(/[eE]/);
    return trimZeros(e.slice(0, at)) + e.slice(at);
  }
  return trimZeros(fBody(r, p - 1 - r.exp10));
}

function hexBody(x, prec, upper) {
  const { m, e, exp } = parts(x);
  if (m === 0n) return prec > 0 ? `0x0.${'0'.repeat(prec)}p+00` : '0x0p+00';
  const lead = exp === 0 ? '0' : '1';
  const pExp = exp === 0 ? -1022 : exp - 1023;
  let frac = (m & ((1n << 52n) - 1n)).toString(16).padStart(13, '0');
  let head = lead;
  if (prec === -1) frac = frac.replace(/0+$/, '');
  else if (prec < 13) {
    const kept = frac.slice(0, prec);
    const rest = frac.slice(prec);
    const half = `8${'0'.repeat(rest.length - 1)}`;
    const up = rest > half || (rest === half && prec > 0 && parseInt(kept[prec - 1], 16) % 2 === 1)
      || (rest === half && prec === 0 && lead === '1');
    const all = (BigInt(`0x${lead}${kept || '0'}`) + (up ? 1n : 0n)).toString(16).padStart(prec + 1, '0');
    head = all.slice(0, all.length - prec);
    frac = prec === 0 ? '' : all.slice(all.length - prec);
  } else frac = frac.padEnd(prec, '0');
  const body = `0x${head}${frac ? `.${frac}` : ''}${expSuffix('p', pExp)}`;
  return upper ? body.replace('0x', '0X').replace('p', 'P').replace(/[a-f]/g, (c) => c.toUpperCase()) : body;
}

function binBody(x) {
  const { m, e } = parts(x);
  return m === 0n ? '0p-1022' : `${m}p${e < 0 ? '-' : '+'}${Math.abs(e)}`;
}

/** Go fmtFloat's # handling: force a decimal point, restore trailing zeros for g/G/x/v. */
function sharpFloat(body, verb, prec) {
  let digits = 0;
  if (verb === 'v' || verb === 'g' || verb === 'G' || verb === 'x') digits = prec === -1 ? 6 : prec;
  let tail = '';
  let num = body;
  let hasPoint = false;
  let sawNonzero = false;
  for (let i = 0; i < num.length; i++) {
    const c = num[i];
    if (c === '.') hasPoint = true;
    else if (c === 'p' || c === 'P' || ((c === 'e' || c === 'E') && verb !== 'x' && verb !== 'X')) {
      tail = num.slice(i);
      num = num.slice(0, i);
      break;
    } else {
      if (c !== '0') sawNonzero = true;
      if (sawNonzero) digits--;
    }
  }
  if (!hasPoint) {
    if (num === '0') digits--;
    num += '.';
  }
  if (digits > 0) num += '0'.repeat(digits);
  return num + tail;
}

function floatBody(x, verb, prec) {
  if (x === 0) {
    if (verb === 'b') return binBody(x);
    if (verb === 'x' || verb === 'X') return hexBody(x, prec, verb === 'X');
    const d = { digits: '0', exp10: 0 };
    if (verb === 'e' || verb === 'E') return eBody(d, prec, verb === 'E');
    if (verb === 'f' || verb === 'F') return fBody(d, prec);
    return prec === -1 || prec === 0 ? '0' : `0.${'0'.repeat(prec - 1)}`.replace(/\.$/, '');
  }
  switch (verb) {
    case 'b': return binBody(x);
    case 'x': case 'X': return hexBody(x, prec, verb === 'X');
    case 'e': case 'E': return eBody(exactDigits(x), prec, verb === 'E');
    case 'f': case 'F': return fBody(exactDigits(x), prec);
    default: return gBody(x, prec, verb === 'G');
  }
}

/**
 * A Go float64 under `verb`, or null for a bad verb. Default precision 6 for e/E/f/F, -1
 * (smallest necessary) for g/G/b/x/X and %v; an explicit precision overrules. Inf always
 * carries a sign; NaN only with + or space; neither zero-pads.
 */
export function fmtFloat(x, verb, spec) {
  if (!'vbgGxXfeEF'.includes(verb)) return null;
  const prec = spec.precP ? spec.prec : ('eEfF'.includes(verb) ? 6 : -1);
  const neg = x < 0 || Object.is(x, -0);
  if (!Number.isFinite(x)) {
    const body = Number.isNaN(x) ? 'NaN' : 'Inf';
    const sign = neg ? '-' : spec.plus ? '+' : spec.space ? ' ' : body === 'Inf' ? '+' : '';
    return padSpaces(sign + body, spec);
  }
  let body = floatBody(Math.abs(x), verb, prec);
  if (spec.sharp && verb !== 'b') body = sharpFloat(body, verb, prec);
  const sign = signOf(neg, spec);
  const total = sign.length + body.length;
  if (spec.widP && spec.wid > total && !spec.minus) {
    const pad = spec.wid - total;
    return spec.zero ? sign + '0'.repeat(pad) + body : ' '.repeat(pad) + sign + body;
  }
  return padSpaces(sign + body, spec);
}
