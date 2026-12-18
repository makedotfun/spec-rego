// Floating verbs for finite binary64 values. Follow Go 1.27.4 internal/strconv/ftoa.go and
// fmt/format.go (Copyright 2009 The Go Authors, BSD-3-Clause, see scan.js).
// JS supplies the shortest round-trip digits. For requested precision use exact integer scaling
// and ties-to-even, including beyond the limits of toFixed and toPrecision.
function binary(x) {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const e = Number(bits >> 52n);
  const leading = 1n << 52n;
  const m = (bits & (leading - 1n)) + (e ? leading : 0n);
  return { m, e: (e || 1) - 1075 };
}

function nearest(n, unit) {
  const q = n / unit;
  const twice = (n % unit) * 2n;
  return twice > unit || (twice === unit && q % 2n) ? q + 1n : q;
}

const exponent = e => (e < 0 ? '-' : '+') + String(Math.abs(e)).padStart(2, '0');

function hex({ m, e }, prec, sharp, lower) {
  const bits = m.toString(2).length;
  let power = m === 0n ? 0 : e + bits - 1;
  const places = Math.min(13, prec ?? 13);
  const shift = 4 * places - bits + 1;
  let n = shift >= 0 ? m << BigInt(shift) : nearest(m, 1n << BigInt(-shift));
  if (n === 2n << BigInt(4 * places)) {
    n >>= 1n;
    power++;
  }
  const digits = n.toString(16).padStart(1 + places, '0');
  const tail = digits.slice(1);
  let frac = prec === undefined ? tail.replace(/0+$/, '') : tail.padEnd(prec, '0');
  if (sharp && lower && prec === undefined) frac = frac.padEnd(4, '0');
  return '0x' + digits[0] + (frac || sharp ? '.' + frac : '') + 'p' + exponent(power);
}

// Decimal point position counts digits to its left, including those elided as trailing zeros.
function decimal(x, verb, prec) {
  if (x === 0) return { digits: '0', point: 1 };
  if (prec === undefined) {
    const [mant, exp] = x.toExponential().split('e');
    return { digits: mant.replace('.', ''), point: 1 + Number(exp) };
  }
  const { m, e } = binary(x);
  const n = e < 0 ? m * (5n ** BigInt(-e)) : m << BigInt(e);
  const all = String(n);
  let point = all.length + Math.min(0, e);
  const keep = verb === 'f' ? point + prec : verb === 'e' ? prec + 1 : Math.max(1, prec);
  if (keep < 0) return { digits: '0', point: 1 };
  let digits = all;
  if (keep < all.length) {
    digits = String(nearest(n, 10n ** BigInt(all.length - keep)));
    if (digits === '0') return { digits: '0', point: 1 };
    point += digits.length - keep;
  }
  return { digits: digits.replace(/0+$/, ''), point };
}

function baseTen(x, verb, prec, sharp) {
  const { digits, point } = decimal(x, verb, prec);
  const useE = verb === 'e' || (verb === 'g' && (point < -3 || point > Math.max(1, prec ?? 6)));
  const split = useE ? 1 : point;
  const whole = split <= 0 ? '0' : digits.slice(0, split).padEnd(split, '0');
  let frac = split < 0 ? '0'.repeat(-split) + digits : digits.slice(split);
  if (verb !== 'g') frac = frac.padEnd(prec, '0');
  else if (sharp) frac = frac.padEnd((prec ?? 6) - split, '0');
  return whole + (frac || sharp ? '.' + frac : '') + (useE ? 'e' + exponent(point - 1) : '');
}

export function magnitude(x, verb, { prec, sharp }) {
  if (verb === 'b') {
    const { m, e } = binary(x);
    return m + 'p' + (e < 0 ? '' : '+') + e;
  }
  const mode = verb === 'v' ? 'g' : verb.toLowerCase();
  let out;
  if (mode === 'x') {
    // fmt counts the 'x' among significant digits for %#x. Uppercase X only forces the point.
    out = hex(binary(x), prec, sharp, verb === 'x');
  } else {
    out = baseTen(x, mode, prec ?? (mode === 'g' ? undefined : 6), sharp);
  }
  return verb === verb.toUpperCase() ? out.toUpperCase() : out;
}
