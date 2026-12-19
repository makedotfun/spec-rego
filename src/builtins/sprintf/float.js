// Go fmt's float verbs over a float64 (L061-sprintf): %e/%E/%f/%F/%g/%G/%x/%X/%b and %v (which is %g).
// A decimal here is {digits, exp}: the value is 0.digits x 10^exp, digits with no trailing zero (the zero
// value is digits "0", exp 1). An explicit precision rounds the float's exact decimal value, ties to even,
// as Go's strconv does, so the exact expansion is built from the double's mantissa with BigInt arithmetic;
// the shortest form (no precision, or %v) takes JavaScript's shortest digits, which are the same digits
// Go's Ryu writes, and lays them out by Go's rules (for %g the exponent form starts below 1e-4 and at
// 1e6 when the precision is the shortest, at 10^precision when one is given).

const view = new DataView(new ArrayBuffer(8));

function bitsOf(x) {
  view.setFloat64(0, x);
  return view.getBigUint64(0);
}

// The exact decimal of |x| (x finite): mantissa m and binary exponent e with |x| = m x 2^e.
function exactDecimal(x) {
  const bits = bitsOf(Math.abs(x));
  const expField = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & ((1n << 52n) - 1n);
  if (expField === 0 && frac === 0n) return { digits: '0', exp: 1 };
  const m = expField === 0 ? frac : frac | (1n << 52n);
  const e = expField === 0 ? -1074 : expField - 1075;
  let text;
  let exp;
  if (e >= 0) {
    text = (m << BigInt(e)).toString();
    exp = text.length;
  } else {
    text = (m * 5n ** BigInt(-e)).toString();
    exp = text.length + e;
  }
  return { digits: text.replace(/0+$/, ''), exp };
}

// The shortest decimal of |x| from JavaScript's own shortest text for it.
function shortestDecimal(x) {
  if (x === 0) return { digits: '0', exp: 1 };
  const s = String(Math.abs(x));
  const [mant, expText] = s.split('e');
  const dot = mant.indexOf('.');
  const whole = dot === -1 ? mant : mant.slice(0, dot);
  const frac = dot === -1 ? '' : mant.slice(dot + 1);
  const digits = (whole + frac).replace(/^0+/, '').replace(/0+$/, '');
  // value = 0.digits x 10^exp: exp counts the digits before the point, less the leading zeros dropped.
  const point = (expText === undefined ? 0 : Number(expText)) + whole.length;
  const zeros = (whole + frac).length - (whole + frac).replace(/^0+/, '').length;
  return { digits, exp: point - zeros };
}

const digitAt = (d, i) => (i < d.digits.length ? d.digits.charCodeAt(i) - 48 : 0);

// d rounded to `sig` significant digits, ties to even on the exact digits; sig may be 0 (round to a
// multiple of the place just above the leading digit: only a value over half of it survives, as "1").
function roundSig(d, sig) {
  if (d.digits === '0' || d.digits.length <= sig) return d;
  if (sig <= 0) {
    const over = d.digits[0] > '5' || (d.digits[0] === '5' && /[1-9]/.test(d.digits.slice(1)));
    return over ? { digits: '1', exp: d.exp + 1 } : { digits: '0', exp: 1 };
  }
  const rest = d.digits.slice(sig);
  const up = rest[0] > '5' || (rest[0] === '5' && (/[1-9]/.test(rest.slice(1)) || digitAt(d, sig - 1) % 2 === 1));
  if (!up) return { digits: d.digits.slice(0, sig).replace(/0+$/, '') || '0', exp: d.exp };
  let i = sig - 1;
  while (i >= 0 && d.digits[i] === '9') i -= 1;
  if (i < 0) return { digits: '1', exp: d.exp + 1 };
  const digits = (d.digits.slice(0, i) + String.fromCharCode(d.digits.charCodeAt(i) + 1)).replace(/0+$/, '');
  return { digits: digits || '0', exp: d.exp };
}

function fmtE(d, prec, upper, sharp) {
  const r = roundSig(d, prec + 1);
  const digits = r.digits.padEnd(prec + 1, '0');
  let out = digits[0];
  if (prec > 0) out += `.${digits.slice(1)}`;
  else if (sharp) out += '.';
  const exp = r.digits === '0' ? 0 : r.exp - 1;
  const abs = Math.abs(exp);
  return `${out}${upper ? 'E' : 'e'}${exp < 0 ? '-' : '+'}${abs < 10 ? '0' : ''}${abs}`;
}

function fmtF(d, prec, sharp) {
  const r = roundSig(d, d.exp + prec);
  const intPart = r.exp > 0 ? r.digits.slice(0, r.exp).padEnd(r.exp, '0') : '0';
  let out = intPart;
  if (prec > 0) {
    let frac = '';
    for (let i = 0; i < prec; i += 1) frac += r.exp + i < 0 ? '0' : String(digitAt(r, r.exp + i));
    out += `.${frac}`;
  } else if (sharp) out += '.';
  return out;
}

// %g: prec null is the shortest form; sharp keeps trailing zeros and the point.
function fmtG(x, prec, upper, sharp) {
  if (prec === null) {
    const d = shortestDecimal(x);
    const exp = d.exp - 1;
    if (x !== 0 && (exp < -4 || exp >= 6)) {
      const sig = sharp ? Math.max(6, d.digits.length) : d.digits.length;
      return fmtE(d, sig - 1, upper, sharp);
    }
    const frac = Math.max((sharp ? Math.max(6, d.digits.length) : d.digits.length) - d.exp, 0);
    return fmtF(d, frac, sharp);
  }
  const p = Math.max(prec, 1);
  const d = roundSig(exactDecimal(x), p);
  const exp = d.exp - 1;
  if (x !== 0 && (exp < -4 || exp >= p)) {
    const keep = sharp ? p : d.digits.length;
    return fmtE(d, keep - 1, upper, sharp);
  }
  const frac = Math.max((sharp ? p : d.digits.length) - d.exp, 0);
  return fmtF(d, x === 0 && sharp ? p - 1 : frac, sharp);
}

// %x/%X: hexadecimal float, prec null is the exact mantissa.
function fmtHex(x, prec, upper, sharp) {
  const bits = bitsOf(Math.abs(x));
  const expField = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & ((1n << 52n) - 1n);
  let lead = '1';
  let exp = expField - 1023;
  if (expField === 0) {
    lead = '0';
    exp = frac === 0n ? 0 : -1022;
  }
  let hex = frac.toString(16).padStart(13, '0');
  if (prec === null) {
    hex = hex.replace(/0+$/, '');
  } else if (prec < 13) {
    // Round half to even at the kept hex digit, on the exact dropped nibble.
    const dropped = BigInt(`0x${hex.slice(prec)}`);
    const half = 1n << BigInt(4 * (13 - prec) - 1);
    const kept = prec === 0 ? BigInt(lead) : BigInt(`0x${lead}${hex.slice(0, prec)}`);
    const up = dropped > half || (dropped === half && kept % 2n === 1n);
    let mant = kept + (up ? 1n : 0n);
    if (prec === 0) {
      if (mant === 2n) { lead = '1'; exp += 1; mant = 1n; } else lead = mant.toString();
      hex = '';
    } else {
      const text = mant.toString(16).padStart(prec + 1, '0');
      if (text.length > prec + 1) { lead = '1'; exp += 1; hex = '0'.repeat(prec); }
      else { lead = text[0]; hex = text.slice(1); }
    }
  } else {
    hex = hex.padEnd(prec, '0');
  }
  let out = `0x${lead}`;
  if (hex.length > 0) out += `.${hex}`;
  else if (sharp) out += '.';
  const abs = Math.abs(exp);
  out += `p${exp < 0 ? '-' : '+'}${abs < 10 ? '0' : ''}${abs}`;
  return upper ? out.toUpperCase() : out;
}

// %b: binary exponent form, an integer mantissa times a power of two.
function fmtB(x) {
  if (x === 0) return '0p+00';
  const bits = bitsOf(Math.abs(x));
  const expField = Number((bits >> 52n) & 0x7ffn);
  let m = expField === 0 ? bits & ((1n << 52n) - 1n) : (bits & ((1n << 52n) - 1n)) | (1n << 52n);
  let e = expField === 0 ? -1074 : expField - 1075;
  while (m % 2n === 0n) { m /= 2n; e += 1; }
  const abs = Math.abs(e);
  return `${m}p${e < 0 ? '-' : '+'}${abs < 10 ? '0' : ''}${abs}`;
}

/**
 * The body (no sign) of a float verb: verb one of e E f F g G x X b v; prec null when no precision was
 * given. %v is %g shortest and ignores sharp (Go's %#v of a float is its plain shortest text).
 */
export function floatBody(x, verb, prec, sharp) {
  const upper = verb === 'E' || verb === 'F' || verb === 'G' || verb === 'X';
  if (verb === 'e' || verb === 'E') return fmtE(exactDecimal(x), prec ?? 6, upper, sharp);
  if (verb === 'f' || verb === 'F') return fmtF(exactDecimal(x), prec ?? 6, sharp);
  if (verb === 'x' || verb === 'X') return fmtHex(x, prec, upper, sharp);
  if (verb === 'b') return fmtB(x);
  if (verb === 'v') return fmtG(x, prec, false, false);
  return fmtG(x, prec, upper, sharp);
}
