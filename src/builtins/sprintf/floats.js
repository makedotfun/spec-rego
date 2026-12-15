// L061-sprintf: float64 as Go's fmt writes it (fmt/format.go fmtFloat over strconv's ftoa.go: fmtEFG, fmtB, fmtX).
// The digits are exact: a fixed precision rounds the double's whole decimal expansion half to even, as strconv's
// decimal does, and no precision takes the shortest digits that read back as the same double.

const MANT_BITS = 52n;
const MASK64 = (1n << 64n) - 1n;

/** The sign, the integer mantissa and the binary exponent of `x` (x = mant * 2^exp), as ftoa64 splits it. */
function split(x) {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const neg = bits >> 63n === 1n;
  let exp = Number((bits >> MANT_BITS) & 0x7ffn);
  let mant = bits & ((1n << MANT_BITS) - 1n);
  if (exp === 0) exp += 1;
  else mant |= 1n << MANT_BITS;
  return { neg, mant, exp: exp - 1023 - Number(MANT_BITS) };
}

// Decimal digits `d` (no leading or trailing zeros) with the point after `dp` of them; d '' is zero.
function trim(d, dp) {
  const t = d.replace(/0+$/, '');
  return { d: t, dp: t === '' ? 0 : dp };
}

/** The exact decimal digits of mant * 2^exp. */
function exactDigits(mant, exp) {
  if (mant === 0n) return { d: '', dp: 0 };
  if (exp >= 0) {
    const s = (mant << BigInt(exp)).toString();
    return trim(s, s.length);
  }
  const s = (mant * 5n ** BigInt(-exp)).toString();
  return trim(s, s.length + exp);
}

/** The shortest digits that read back as the double `x` (not zero). */
function shortestDigits(x) {
  const [m, e] = Math.abs(x).toExponential().split('e');
  return trim(m.replace('.', ''), Number(e) + 1);
}

/** strconv's decimal Round(nd): to `nd` digits, a tie to even; nothing when nd is out of the digits. */
function round(a, nd) {
  if (nd < 0 || nd >= a.d.length) return a;
  const tie = a.d[nd] === '5' && nd + 1 === a.d.length;
  const up = tie ? nd > 0 && Number(a.d[nd - 1]) % 2 === 1 : a.d[nd] >= '5';
  if (!up) return trim(a.d.slice(0, nd), a.dp);
  let i = nd - 1;
  while (i >= 0 && a.d[i] === '9') i -= 1;
  if (i < 0) return { d: '1', dp: a.dp + 1 };
  return { d: a.d.slice(0, i) + String(Number(a.d[i]) + 1), dp: a.dp };
}

// %e body: d.ddddde±dd
function fmtE(a, prec, ch) {
  let s = a.d === '' ? '0' : a.d[0];
  if (prec > 0) s += `.${a.d.slice(1, prec + 1).padEnd(prec, '0')}`;
  let exp = a.d === '' ? 0 : a.dp - 1;
  const sign = exp < 0 ? '-' : '+';
  exp = Math.abs(exp);
  return `${s}${ch}${sign}${String(exp).padStart(2, '0')}`;
}

// %f body: ddd.ddd
function fmtF(a, prec) {
  const nd = a.d.length;
  let s = a.dp > 0 ? a.d.slice(0, a.dp).padEnd(a.dp, '0') : '0';
  if (prec > 0) {
    let frac = '';
    for (let i = 0; i < prec; i += 1) {
      const k = a.dp + i;
      frac += k >= 0 && k < nd ? a.d[k] : '0';
    }
    s += `.${frac}`;
  }
  return s;
}

/** fmtEFG: the digits `a` under e, E, f, g or G with `prec`; `shortest` when no precision was asked for. */
function fmtEFG(a, prec, verb, shortest) {
  const nd = a.d.length;
  let p = prec;
  let v = verb;
  if (v === 'g' || v === 'G') {
    let eprec = p;
    if (eprec > nd && nd >= a.dp) eprec = nd;
    if (shortest) eprec = 6;
    const exp = a.dp - 1;
    if (exp < -4 || exp >= eprec) {
      if (p > nd) p = nd;
      p -= 1;
      v = v === 'g' ? 'e' : 'E';
    } else {
      if (p > a.dp) p = nd;
      p = Math.max(p - a.dp, 0);
      v = 'f';
    }
  }
  return v === 'f' ? fmtF(a, p) : fmtE(a, p, v);
}

/** strconv.FormatFloat(x, verb, prec, 64) for e E f g G with no sign. */
function formatDecimal(x, mant, exp, verb, prec) {
  if (mant === 0n) return fmtEFG({ d: '', dp: 0 }, prec, verb, prec < 0);
  if (prec < 0) {
    const a = shortestDigits(x);
    const nd = a.d.length;
    let p = nd;
    if (verb === 'e' || verb === 'E') p = Math.max(nd - 1, 0);
    else if (verb === 'f') p = Math.max(nd - a.dp, 0);
    return fmtEFG(a, p, verb, true);
  }
  const exact = exactDigits(mant, exp);
  let p = prec;
  let a;
  if (verb === 'e' || verb === 'E') a = round(exact, p + 1);
  else if (verb === 'f') a = round(exact, exact.dp + p);
  else {
    if (p === 0) p = 1;
    a = round(exact, p);
  }
  return fmtEFG(a, p, verb, false);
}

/** fmtB: mantissa p exponent, in decimal. */
const formatB = (mant, exp) => `${mant}p${exp >= 0 ? '+' : ''}${exp}`;

/** fmtX: %x and %X, 0x1.hhhp±dd, with `prec` hex digits (prec < 0: as many as it takes). */
function formatX(mant0, exp0, verb, prec) {
  let mant = mant0;
  let exp = mant === 0n ? 0 : exp0 + Number(MANT_BITS);
  mant <<= 60n - MANT_BITS;
  while (mant !== 0n && (mant & (1n << 60n)) === 0n) {
    mant <<= 1n;
    exp -= 1;
  }
  if (prec >= 0 && prec < 15) {
    const shift = BigInt(prec * 4);
    const extra = (mant << shift) & ((1n << 60n) - 1n);
    mant >>= 60n - shift;
    if ((extra | (mant & 1n)) > 1n << 59n) mant += 1n;
    mant <<= 60n - shift;
    if ((mant & (1n << 61n)) !== 0n) {
      mant >>= 1n;
      exp += 1;
    }
  }
  let s = `0${verb}${(mant >> 60n) & 1n}`;
  mant = (mant << 4n) & MASK64;
  const digit = () => {
    const h = ((mant >> 60n) & 15n).toString(16);
    mant = (mant << 4n) & MASK64;
    return h;
  };
  if (prec < 0 && mant !== 0n) {
    s += '.';
    while (mant !== 0n) s += digit();
  } else if (prec > 0) {
    s += '.';
    for (let i = 0; i < prec; i += 1) s += digit();
  }
  if (verb === 'X') s = s.toUpperCase();
  const sign = exp < 0 ? '-' : '+';
  return `${s}${verb === 'X' ? 'P' : 'p'}${sign}${String(Math.abs(exp)).padStart(2, '0')}`;
}

/** strconv.AppendFloat's text of `x` under `verb` (b e E f g G x X) and `prec`, with its sign always written. */
function formatFloat(x, verb, prec) {
  const { neg, mant, exp } = split(x);
  let body;
  if (verb === 'b') body = formatB(mant, exp);
  else if (verb === 'x' || verb === 'X') body = formatX(mant, exp, verb, prec);
  else body = formatDecimal(x, mant, exp, verb, prec);
  return `${neg ? '-' : '+'}${body}`;
}

// The # flag: keep the point, and for g G x the precision's digits (6 with none), counting from the first
// non-zero digit; an exponent is set aside and put back after.
function sharpen(num, verb, prec) {
  let digits = 0;
  if (verb === 'g' || verb === 'G' || verb === 'x') digits = prec === -1 ? 6 : prec;
  let body = num;
  let tail = '';
  const cut = verb === 'x' || verb === 'X' ? /[pP]/ : /[eEpP]/;
  const at = body.slice(1).search(cut);
  if (at >= 0) {
    tail = body.slice(at + 1);
    body = body.slice(0, at + 1);
  }
  let seen = false;
  for (const ch of body.slice(1)) {
    if (ch === '.') continue;
    if (ch !== '0') seen = true;
    if (seen) digits -= 1;
  }
  if (!body.includes('.')) {
    if (body.length === 2 && body[1] === '0') digits -= 1;
    body += '.';
  }
  if (digits > 0) body += '0'.repeat(digits);
  return body + tail;
}

/** fmt's fmtFloat: the float64 `x` under the verb `verb` (as strconv's) with default precision `prec`. */
export function fmtFloat(f, x, verb, prec0) {
  const prec = f.precPresent ? f.prec : prec0;
  let num = formatFloat(x, verb, prec);
  if (f.space && num[0] === '+' && !f.plus) num = ` ${num.slice(1)}`;
  if (f.sharp && verb !== 'b') num = sharpen(num, verb, prec);
  if (f.plus || num[0] !== '+') {
    if (f.zero && !f.minus && f.widPresent && f.wid > num.length) {
      f.write(num[0]);
      f.writePadding(f.wid - num.length);
      f.write(num.slice(1));
      return;
    }
    f.pad(num);
    return;
  }
  f.pad(num.slice(1));
}

/** A float64 `x` under `verb`; false when the verb is not one for floats. */
export function printFloat(f, x, verb) {
  if (verb === 'v') fmtFloat(f, x, 'g', -1);
  else if ('bgGxX'.includes(verb)) fmtFloat(f, x, verb, -1);
  else if ('feE'.includes(verb)) fmtFloat(f, x, verb, 6);
  else if (verb === 'F') fmtFloat(f, x, 'f', 6);
  else return false;
  return true;
}
