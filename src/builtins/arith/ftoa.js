// The text of a computed number, as Go's math/big Float.Text(format, -1) writes it (math/big/ftoa.go), which is
// what OPA's builtins.FloatToNumber answers: 'f' for an integral Float, 'g' otherwise, each with the fewest digits
// that read back as the same Float at its precision (roundShortest). A decimal here is {mant, exp}: mant its digits
// with no trailing zero ('' for zero), and value = 0.mant x 10^exp, as Go's decimal type.

const bitLength = (n) => (n === 0n ? 0 : n.toString(2).length);

/** The exact decimal of m x 2^shift (Go's decimal.init). */
function decimalOf(m, shift) {
  if (m === 0n) return { mant: '', exp: 0 };
  let digits;
  let point;
  if (shift >= 0) {
    digits = (m << BigInt(shift)).toString();
    point = digits.length;
  } else {
    digits = (m * 5n ** BigInt(-shift)).toString();
    point = digits.length + shift;
  }
  return { mant: digits.replace(/0+$/, ''), exp: point };
}

const at = (d, i) => (i >= 0 && i < d.mant.length ? d.mant[i] : '0');

function trimmed(mant, exp) {
  const t = mant.replace(/0+$/, '');
  return t === '' ? { mant: '', exp: 0 } : { mant: t, exp };
}

function roundUp(d, n) {
  if (n < 0 || n >= d.mant.length) return d;
  let k = n;
  while (k > 0 && d.mant[k - 1] >= '9') k -= 1;
  if (k === 0) return { mant: '1', exp: d.exp + 1 };
  const digit = String.fromCharCode(d.mant.charCodeAt(k - 1) + 1);
  return { mant: d.mant.slice(0, k - 1) + digit, exp: d.exp };
}

function roundDown(d, n) {
  if (n < 0 || n >= d.mant.length) return d;
  return trimmed(d.mant.slice(0, n), d.exp);
}

function roundNearest(d, n) {
  if (n < 0 || n >= d.mant.length) return d;
  let up = d.mant[n] >= '5';
  if (d.mant[n] === '5' && n + 1 === d.mant.length) up = n > 0 && (d.mant.charCodeAt(n - 1) - 48) % 2 === 1;
  return up ? roundUp(d, n) : roundDown(d, n);
}

/** The fewest digits of `d` (the exact decimal of the Float x) that still read back as x (Go's roundShortest). */
function roundShortest(d, x) {
  if (d.mant === '') return d;
  const lift = x.prec + 1 - bitLength(x.mant);
  const mant = x.mant << BigInt(lift);
  const exp = x.exp - lift;
  const lower = decimalOf(mant - 1n, exp);
  const upper = decimalOf(mant + 1n, exp);
  const inclusive = (mant & 2n) === 0n;
  for (let i = 0; i < d.mant.length; i += 1) {
    const m = d.mant[i];
    const l = at(lower, i);
    const u = at(upper, i);
    const okdown = l !== m || (inclusive && i + 1 === lower.mant.length);
    const okup = m !== u && (inclusive || m.charCodeAt(0) + 1 < u.charCodeAt(0) || i + 1 < upper.mant.length);
    if (okdown && okup) return roundNearest(d, i + 1);
    if (okdown) return roundDown(d, i + 1);
    if (okup) return roundUp(d, i + 1);
  }
  return d;
}

/** Go's fmtF: the integer digits (zero-padded) and `prec` fraction digits. */
function fmtF(d, prec) {
  let out = d.exp > 0 ? d.mant.slice(0, d.exp).padEnd(d.exp, '0') : '0';
  if (prec > 0) {
    let frac = '';
    for (let i = 0; i < prec; i += 1) frac += at(d, d.exp + i);
    out += `.${frac}`;
  }
  return out;
}

/** Go's fmtE: one digit, `prec` more after the point, then e, a sign and at least two exponent digits. */
function fmtE(d, prec) {
  let out = d.mant === '' ? '0' : d.mant[0];
  if (prec > 0) out += `.${d.mant.slice(1, prec + 1).padEnd(prec, '0')}`;
  const exp = d.mant === '' ? 0 : d.exp - 1;
  const sign = exp < 0 ? '-' : '+';
  return `${out}e${sign}${String(Math.abs(exp)).padStart(2, '0')}`;
}

/** Float.Text('f', -1) for an integral `x` and Float.Text('g', -1) otherwise: OPA's builtins.FloatToNumber. */
export function floatText(x, integral) {
  const d = roundShortest(decimalOf(x.mant, x.exp), x);
  let body;
  if (integral) body = fmtF(d, Math.max(d.mant.length - d.exp, 0));
  else {
    const prec = d.mant.length;
    const exp = d.exp - 1;
    if (exp < -4 || exp >= 6) body = fmtE(d, prec - 1);
    else body = fmtF(d, Math.max(prec - d.exp, 0));
  }
  return (x.neg ? '-' : '') + body;
}
