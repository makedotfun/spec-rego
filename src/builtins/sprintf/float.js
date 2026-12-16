// Formatting starts from the exact non-negative IEEE 754 value. Rounding
// its decimal spelling instead would change ties (and large whole numbers).
function binary(n) {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, n);
  const bits = view.getBigUint64(0);
  const exponent = Number(bits >> 52n);
  const fraction = BigInt.asUintN(52, bits);
  return {
    mantissa: exponent ? fraction + (1n << 52n) : fraction,
    power: Math.max(exponent, 1) - 1075,
  };
}

function decimal(n, shortest) {
  if (n === 0) return { digits: '0', exp: 0 };
  if (shortest) {
    const [m, e] = n.toExponential().split('e');
    return { digits: m.replace('.', ''), exp: Number(e) };
  }
  const { mantissa, power } = binary(n);
  const scale = Math.max(-power, 0);
  const integer = (mantissa << BigInt(Math.max(power, 0))) * 5n ** BigInt(scale);
  const digits = String(integer);
  return { digits, exp: digits.length - scale - 1 };
}

// Keep count significant digits, carrying into a new decade when necessary.
function rounded({ digits, exp }, count) {
  if (count < 0) return { digits: '0', exp: 0 };
  if (count >= digits.length) return { digits, exp };
  const lead = digits.slice(0, count);
  const first = digits[count];
  const odd = Number(lead.at(-1)) % 2 === 1;
  const up = first > '5' || (first === '5' && (odd || /[1-9]/.test(digits.slice(count + 1))));
  if (!up && count === 0) return { digits: '0', exp: 0 };
  const next = up ? String(BigInt(lead) + 1n) : lead;
  return next.length > count ? { digits: '1', exp: exp + 1 } : { digits: next, exp };
}

function exponent(n) {
  return (n < 0 ? '-' : '+') + String(Math.abs(n)).padStart(2, '0');
}

function decimalPoint(digits, exp, places, sharp) {
  const whole = exp < 0 ? '0' : digits.slice(0, exp + 1).padEnd(exp + 1, '0');
  const tail = exp < 0 ? '0'.repeat(-exp - 1) + digits : digits.slice(exp + 1);
  const fraction = tail.slice(0, places).padEnd(places, '0');
  return whole + (fraction || sharp ? '.' + fraction : '');
}

function general(n, precision, sharp) {
  const sig = precision === undefined ? undefined : Math.max(1, precision);
  const exact = decimal(n, sig === undefined);
  const { digits, exp } = sig === undefined ? exact : rounded(exact, sig);
  const scientific = exp < -4 || exp >= (sig ?? 6);
  const clean = digits.replace(/0+$/, '') || '0';
  const length = sharp ? Math.max(clean.length, sig ?? 6) : clean.length;
  const point = scientific ? 0 : exp;
  const mantissa = decimalPoint(clean, point, Math.max(0, length - point - 1), sharp);
  return scientific ? mantissa + 'e' + exponent(exp) : mantissa;
}

function fixed(n, scientific, precision = 6, sharp) {
  const exact = decimal(n, false);
  const count = (scientific ? 0 : exact.exp) + 1 + precision;
  const { digits, exp } = rounded(exact, count);
  if (!scientific) return decimalPoint(digits, exp, precision, sharp);
  return decimalPoint(digits, 0, precision, sharp) + 'e' + exponent(exp);
}

function hexDigits(n, precision) {
  if (n === 0) return { digits: '0', exp: 0 };
  const { mantissa, power } = binary(n);
  const top = mantissa.toString(2).length - 1;
  const exp = power + top;
  const places = Math.min(13, precision ?? 13);
  const shift = BigInt(top - 4 * places);
  let head = mantissa >> shift;
  if (shift > 0n) {
    const tail = mantissa - (head << shift);
    const half = 1n << (shift - 1n);
    if (tail > half || (tail === half && head % 2n)) head++;
  }
  if (head >> BigInt(places * 4) === 2n) return { digits: '1', exp: exp + 1 };
  return { digits: head.toString(16), exp };
}

function hexFloat(n, { precision, sharp }, upper) {
  const { digits, exp } = hexDigits(n, precision);
  const tail = digits.slice(1).replace(/0+$/, '');
  const width = precision ?? (sharp && !upper ? 4 : 0);
  const fraction = tail.padEnd(width, '0');
  return '0x' + digits[0] + (fraction || sharp ? '.' + fraction : '') + 'p' + exponent(exp);
}

export function floatDigits(n, verb, spec) {
  if (verb === 'b') {
    const { mantissa, power } = binary(n);
    return mantissa + 'p' + (power >= 0 ? '+' : '') + power;
  }
  const lower = verb.toLowerCase();
  let result;
  if (lower === 'x') result = hexFloat(n, spec, verb === 'X');
  else if (lower === 'g') result = general(n, spec.precision, spec.sharp);
  else result = fixed(n, lower === 'e', spec.precision, spec.sharp);
  return verb === lower ? result : result.toUpperCase();
}
