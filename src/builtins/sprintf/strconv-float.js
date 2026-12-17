// Go's strconv.FormatFloat(f, fmt, prec, 64) for sprintf's float verbs (internal/strconv/ftoa.go, decimal.go).
// Shortest digits come from JavaScript's own shortest round-trip text (both algorithms give the same shortest
// decimal); fixed-precision results use the exact binary-to-decimal expansion and Go's round-half-even rule.
// Open Policy Agent's fmt calls the Go standard library; sprintf reproduces its answers.

const MASK64 = (1n << 64n) - 1n;
const MASK60 = (1n << 60n) - 1n;

function bitsOf(f) {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, f);
  return view.getBigUint64(0);
}

/** The shortest round-trip digits of a positive finite number: {digits, dp}, trailing zeros trimmed. */
function shortestDigits(absText) {
  const cut = absText.indexOf('e');
  const mantissa = cut < 0 ? absText : absText.slice(0, cut);
  const exponent = cut < 0 ? 0 : Number(absText.slice(cut + 1));
  const dot = mantissa.indexOf('.');
  let digits = dot < 0 ? mantissa : mantissa.slice(0, dot) + mantissa.slice(dot + 1);
  let dp = (dot < 0 ? mantissa.length : dot) + exponent;
  let lead = 0;
  while (lead < digits.length && digits[lead] === '0') {
    lead += 1;
    dp -= 1;
  }
  digits = digits.slice(lead).replace(/0+$/, '');
  return { digits, dp };
}

/** The exact decimal digits of mant * 2^shift (mant > 0): {d, dp, nd}, trailing zeros trimmed. */
function exactDecimal(mant, shift) {
  let whole;
  if (shift >= 0) {
    whole = mant << BigInt(shift);
  } else {
    const k = -shift;
    whole = mant * 5n ** BigInt(k);
  }
  let text = whole.toString();
  const dp = shift >= 0 ? text.length : text.length + shift;
  text = text.replace(/0+$/, '');
  if (text.length === 0) return { d: '', dp: 0, nd: 0 };
  return { d: text, dp, nd: text.length };
}

/** decimal.Round: round half to even at `cut` digits, as Go's decimal does. */
function roundDecimal(dec, cut) {
  if (cut < 0 || cut >= dec.nd) return;
  const up = shouldRoundUp(dec, cut);
  if (!up) {
    let n = cut;
    while (n > 0 && dec.d[n - 1] === '0') n -= 1;
    dec.nd = n;
    dec.d = dec.d.slice(0, n);
    if (n === 0) dec.dp = 0;
    return;
  }
  for (let i = cut - 1; i >= 0; i -= 1) {
    if (dec.d[i] < '9') {
      dec.d = dec.d.slice(0, i) + String(Number(dec.d[i]) + 1);
      dec.nd = i + 1;
      return;
    }
  }
  dec.d = '1';
  dec.nd = 1;
  dec.dp += 1;
}

function shouldRoundUp(dec, cut) {
  const next = dec.d[cut];
  if (next === '5' && cut + 1 === dec.nd) return cut > 0 && Number(dec.d[cut - 1]) % 2 !== 0;
  return next >= '5';
}

/** fmtEFG's g/G choice: which layout and precision ('e'/'E' or 'f') the value gets. */
function chooseG(f, p, dp, nd, shortest) {
  let eprec = p;
  if (eprec > nd && nd >= dp) eprec = nd;
  if (shortest) eprec = 6;
  const exp = dp - 1;
  if (exp < -4 || exp >= eprec) {
    return { f: f === 'g' ? 'e' : 'E', p: (p > nd ? nd : p) - 1 };
  }
  const capped = p > dp ? nd : p;
  return { f: 'f', p: Math.max(capped - dp, 0) };
}

/** The e±dd exponent of %e and %g. */
function exponentText(exp) {
  const signed = exp < 0 ? '-' : '+';
  const mag = Math.abs(exp);
  if (mag < 10) return `${signed}0${mag}`;
  if (mag < 100) return `${signed}${Math.floor(mag / 10)}${mag % 10}`;
  return `${signed}${Math.floor(mag / 100)}${Math.floor(mag / 10) % 10}${mag % 10}`;
}

/** The %e / %E layout of fmtEFG. */
function fmtE(neg, s, dp, nd, prec, upper) {
  let out = neg ? '-' : '';
  out += nd !== 0 ? s[0] : '0';
  if (prec > 0) {
    out += '.';
    let at = 1;
    const end = Math.min(nd, prec + 1);
    if (at < end) {
      out += s.slice(at, end);
      at = end;
    }
    out += '0'.repeat(prec + 1 - at);
  }
  const exp = nd === 0 ? 0 : dp - 1;
  return out + upper + exponentText(exp);
}

/** The %f layout of fmtEFG. */
function fmtF(neg, s, dp, nd, prec) {
  let out = neg ? '-' : '';
  if (dp > 0) {
    const end = Math.min(nd, dp);
    out += s.slice(0, end);
    out += '0'.repeat(dp - end);
  } else out += '0';
  if (prec > 0) {
    out += '.';
    const lead = Math.min(prec, Math.max(0, -dp));
    const off = dp + lead;
    const mid = Math.min(prec - lead, Math.max(0, nd - off));
    out += '0'.repeat(lead);
    out += s.slice(off, off + mid);
    out += '0'.repeat(Math.max(0, prec - lead - mid));
  }
  return out;
}

/** fmtEFG of ftoa.go: the e/E and f layouts, with g/G choosing between them. */
function fmtEFG(neg, s, dp, nd, prec, format, shortest) {
  let f = format;
  let p = prec;
  if (f === 'g' || f === 'G') {
    const chosen = chooseG(f, p, dp, nd, shortest);
    f = chosen.f;
    p = chosen.p;
  }
  if (f === 'e' || f === 'E') return fmtE(neg, s, dp, nd, p, f);
  if (f === 'f') return fmtF(neg, s, dp, nd, p);
  return `%${f}`;
}

/** fmtB of ftoa.go: %b, the binary exponent layout. */
function fmtB(neg, mant, exp) {
  const sign = neg ? '-' : '';
  const expSign = exp >= 0 ? '+' : '';
  return `${sign}${mant}p${expSign}${exp}`;
}

/** fmtX of ftoa.go: %x / %X, the hexadecimal float layout. */
function fmtX(prec, format, neg, mant, exp, mantBits) {
  let m = mant;
  let e = exp;
  if (m === 0n) e = 0;
  m = (m << BigInt(60 - mantBits)) & MASK64;
  while (m !== 0n && (m & (1n << 60n)) === 0n) {
    m = (m << 1n) & MASK64;
    e -= 1;
  }
  if (prec >= 0 && prec < 15) {
    const shift = BigInt(prec * 4);
    const extra = (m << shift) & MASK60;
    m >>= 60n - shift;
    if ((extra | (m & 1n)) > 1n << 59n) m += 1n;
    m = (m << (60n - shift)) & MASK64;
    if ((m & (1n << 61n)) !== 0n) {
      m >>= 1n;
      e += 1;
    }
  }
  const hex = format === 'X' ? '0123456789ABCDEF' : '0123456789abcdef';
  let out = neg ? '-' : '';
  out += `0${format}${(m >> 60n) & 1n}`;
  m = (m << 4n) & MASK64;
  if (prec < 0 && m !== 0n) {
    out += '.';
    while (m !== 0n) {
      out += hex[Number((m >> 60n) & 15n)];
      m = (m << 4n) & MASK64;
    }
  } else if (prec > 0) {
    out += '.';
    for (let i = 0; i < prec; i += 1) {
      out += hex[Number((m >> 60n) & 15n)];
      m = (m << 4n) & MASK64;
    }
  }
  out += format === 'x' ? 'p' : 'P';
  out += e < 0 ? '-' : '+';
  const mag = Math.abs(e);
  if (mag < 100) out += `${Math.floor(mag / 10)}${mag % 10}`;
  else if (mag < 1000) out += `${Math.floor(mag / 100)}${Math.floor(mag / 10) % 10}${mag % 10}`;
  else out += `${Math.floor(mag / 1000)}${Math.floor(mag / 100) % 10}${Math.floor(mag / 10) % 10}${mag % 10}`;
  return out;
}

/** strconv.FormatFloat(f, format, prec, 64): one of b, e, E, f, g, G, x, X. */
export function formatFloat(f, format, prec) {
  const bits = bitsOf(f);
  const neg = (bits >> 63n) !== 0n;
  const expBits = Number((bits >> 52n) & 0x7ffn);
  let mant = bits & ((1n << 52n) - 1n);
  if (expBits === 0x7ff) {
    if (mant !== 0n) return 'NaN';
    return neg ? '-Inf' : '+Inf';
  }
  let exp = expBits;
  if (expBits === 0) exp += 1;
  else mant |= 1n << 52n;
  exp -= 1023;
  if (format === 'b') return fmtB(neg, mant, exp - 52);
  if (format === 'x' || format === 'X') return fmtX(prec, format, neg, mant, exp, 52);
  if (mant === 0n) return fmtEFG(neg, '', 0, 0, prec, format, prec < 0);
  if (prec < 0) {
    const { digits, dp } = shortestDigits(Math.abs(f).toString());
    const nd = digits.length;
    let digitsPrec;
    if (format === 'e' || format === 'E') digitsPrec = Math.max(nd - 1, 0);
    else if (format === 'f') digitsPrec = Math.max(nd - dp, 0);
    else digitsPrec = nd;
    return fmtEFG(neg, digits, dp, nd, digitsPrec, format, true);
  }
  const dec = exactDecimal(mant, exp - 52);
  if (format === 'e' || format === 'E') roundDecimal(dec, prec + 1);
  else if (format === 'f') roundDecimal(dec, dec.dp + prec);
  else {
    if (prec === 0) prec = 1;
    roundDecimal(dec, prec);
  }
  return fmtEFG(neg, dec.d, dec.dp, dec.nd, prec, format, false);
}
