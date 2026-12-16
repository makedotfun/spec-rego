// Exact binary-to-decimal significant rounding for sprintf's %g/%G.

function exactDecimal(value) {
  const buf = new ArrayBuffer(8);
  new Float64Array(buf)[0] = value;
  const bits = new BigUint64Array(buf)[0];
  const exponentBits = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  const mantissa = exponentBits === 0 ? fraction : (1n << 52n) | fraction;
  const exponent = exponentBits === 0 ? -1074 : exponentBits - 1075;
  if (exponent >= 0) return { digits: (mantissa << BigInt(exponent)).toString(), point: (mantissa << BigInt(exponent)).toString().length };
  const places = -exponent;
  const scaled = (mantissa * 5n ** BigInt(places)).toString();
  return { digits: scaled, point: scaled.length - places };
}

function significantParts(value) {
  const { digits, point } = exactDecimal(value);
  const first = digits.search(/[1-9]/);
  if (first < 0) return { digits: '0', exponent: 0 };
  return { digits: digits.slice(first).replace(/0+$/, ''), exponent: point - first - 1 };
}

function bumpDigits(kept) {
  let at = kept.length - 1;
  while (at >= 0 && kept[at] === 9) {
    kept[at] = 0;
    at -= 1;
  }
  if (at >= 0) {
    kept[at] += 1;
    return false;
  }
  kept.unshift(1);
  return true;
}

function roundSignificant(digits, exponent, precision) {
  if (digits.length <= precision) return { digits, exponent };
  let kept = digits.slice(0, precision).split('').map(Number);
  const rest = digits.slice(precision);
  const halfway = rest[0] === '5' && !/[1-9]/.test(rest.slice(1));
  const up = rest[0] > '5' || (rest[0] === '5' && (!halfway || kept[kept.length - 1] % 2 === 1));
  if (up && bumpDigits(kept)) {
    exponent += 1;
    return { digits: '1', exponent };
  }
  return { digits: kept.join(''), exponent };
}

function paddedDigits(digits, precision, sharp) {
  if (!sharp) return digits.replace(/0+$/, '') || '0';
  return digits.padEnd(precision, '0');
}

export function formatGExact(value, precision, sharp = false) {
  if (!Number.isFinite(value)) return String(value);
  const sign = value < 0 || Object.is(value, -0) ? '-' : '';
  if (Object.is(value, -0) || value === 0) return `${sign}${sharp ? `0.${'0'.repeat(Math.max(0, precision - 1))}` : '0'}`;
  const parts = significantParts(Math.abs(value));
  const rounded = roundSignificant(parts.digits, parts.exponent, precision);
  const digits = paddedDigits(rounded.digits, precision, sharp);
  const exponent = rounded.exponent;
  if (exponent < -4 || exponent >= precision) {
    const rest = digits.slice(1);
    const point = rest === '' ? sharp ? '.' : '' : `.${rest}`;
    return `${sign}${digits[0]}${point}e${exponent < 0 ? '-' : '+'}${Math.abs(exponent).toString().padStart(2, '0')}`;
  }
  let text;
  if (exponent >= 0) {
    const whole = digits.padEnd(exponent + 1, '0').slice(0, exponent + 1);
    const fraction = digits.slice(exponent + 1);
    text = `${whole}${fraction === '' ? sharp ? '.' : '' : `.${fraction}`}`;
  } else text = `0.${'0'.repeat(-exponent - 1)}${digits}`;
  if (!sharp && text.includes('.')) text = text.replace(/0+$/, '').replace(/\.$/, '');
  return sign + text;
}

function exactPlain(value) {
  const { digits, point } = exactDecimal(value);
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${digits}${'0'.repeat(point - digits.length)}`;
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

function roundFixedPlain(plain, precision) {
  const dot = plain.indexOf('.');
  const whole = dot < 0 ? plain : plain.slice(0, dot);
  const fraction = dot < 0 ? '' : plain.slice(dot + 1);
  if (fraction.length <= precision) return `${whole}${precision === 0 ? '' : `.${fraction.padEnd(precision, '0')}`}`;
  const kept = `${whole}${fraction.slice(0, precision)}`.split('').map(Number);
  const rest = fraction.slice(precision);
  const halfway = rest[0] === '5' && !/[1-9]/.test(rest.slice(1));
  if (rest[0] > '5' || rest[0] === '5' && (!halfway || kept[kept.length - 1] % 2 === 1)) bumpDigits(kept);
  const wholeLength = whole.length;
  const roundedWhole = kept.slice(0, wholeLength).join('').replace(/^0+(?=.)/, '') || '0';
  const roundedFraction = kept.slice(wholeLength).join('').padEnd(precision, '0');
  return `${roundedWhole}${precision === 0 ? '' : `.${roundedFraction}`}`;
}

export function formatFExact(value, precision) {
  if (!Number.isFinite(value)) return String(value);
  const sign = value < 0 || Object.is(value, -0) ? '-' : '';
  return `${sign}${roundFixedPlain(exactPlain(Math.abs(value)), precision)}`;
}

export function formatEExact(value, precision, upper = false) {
  if (!Number.isFinite(value)) return String(value);
  const sign = value < 0 || Object.is(value, -0) ? '-' : '';
  const parts = Object.is(value, -0) || value === 0 ? { digits: '0', exponent: 0 } : significantParts(Math.abs(value));
  const rounded = roundSignificant(parts.digits, parts.exponent, precision + 1);
  const digits = rounded.digits.padEnd(precision + 1, '0');
  const mantissa = `${digits[0]}${precision === 0 ? '' : `.${digits.slice(1)}`}`;
  const text = `${sign}${mantissa}e${rounded.exponent < 0 ? '-' : '+'}${Math.abs(rounded.exponent).toString().padStart(2, '0')}`;
  return upper ? text.toUpperCase() : text;
}

function roundedHexDigits(nibbles, precision) {
  if (precision === null) return { lead: 1, digits: nibbles.map((x) => x.toString(16)).join('').replace(/0+$/, ''), carry: false };
  const kept = [1, ...nibbles.slice(0, precision)];
  if (precision < 13) {
    const rest = nibbles.slice(precision);
    const halfway = rest[0] === 8 && !rest.slice(1).some((x) => x !== 0);
    const up = rest[0] > 8 || rest[0] === 8 && (!halfway || kept[kept.length - 1] % 2 === 1);
    if (up) {
      let at = kept.length - 1;
      while (at >= 0 && kept[at] === 15) {
        kept[at] = 0;
        at -= 1;
      }
      if (at >= 0) kept[at] += 1;
      else kept.unshift(1);
    }
  }
  const carry = kept[0] === 2;
  if (carry) kept[0] = 1;
  return { lead: kept[0], digits: kept.slice(1).map((x) => x.toString(16)).join('').padEnd(precision, '0'), carry };
}

export function formatXExact(value, precision, upper = false) {
  if (!Number.isFinite(value)) return String(value);
  const sign = value < 0 || Object.is(value, -0) ? '-' : '';
  if (Object.is(value, -0) || value === 0) {
    const digits = precision === null || precision === 0 ? '' : `.${'0'.repeat(precision)}`;
    const zero = `${sign}0x0${digits}p+00`;
    return upper ? zero.toUpperCase() : zero;
  }
  const buf = new ArrayBuffer(8);
  new Float64Array(buf)[0] = Math.abs(value);
  const bits = new BigUint64Array(buf)[0];
  const exponentBits = Number((bits >> 52n) & 0x7ffn);
  let mantissa = exponentBits === 0 ? bits & ((1n << 52n) - 1n) : (1n << 52n) | bits & ((1n << 52n) - 1n);
  let exponent = exponentBits === 0 ? -1022 : exponentBits - 1023;
  while (mantissa < 1n << 52n) {
    mantissa <<= 1n;
    exponent -= 1;
  }
  const fraction = mantissa & ((1n << 52n) - 1n);
  const nibbles = [];
  for (let shift = 48; shift >= 0; shift -= 4) nibbles.push(Number((fraction >> BigInt(shift)) & 0xfn));
  const rounded = roundedHexDigits(nibbles, precision);
  if (rounded.carry) exponent += 1;
  const point = rounded.digits === '' ? '' : `.${rounded.digits}`;
  const power = `${exponent < 0 ? '-' : '+'}${Math.abs(exponent).toString().padStart(2, '0')}`;
  const text = `${sign}0x${rounded.lead}${point}p${power}`;
  return upper ? text.toUpperCase() : text;
}

function splitPower(text, power) {
  const at = text.indexOf(power);
  return { body: at < 0 ? text : text.slice(0, at), tail: at < 0 ? '' : text.slice(at) };
}

function sharpHex(text, precision, verb) {
  const power = verb === 'X' ? 'P' : 'p';
  const { body, tail } = splitPower(text, power);
  const point = body.indexOf('.');
  const fraction = point < 0 ? '' : body.slice(point + 1);
  const needed = precision === null && verb === 'x' ? Math.max(0, 4 - fraction.length) : 0;
  return `${point < 0 ? `${body}.` : body}${'0'.repeat(needed)}${tail}`;
}

function significantCount(body) {
  const start = body.startsWith('-') || body.startsWith('+') || body.startsWith(' ') ? 1 : 0;
  const digits = body.slice(start).replace('.', '');
  const first = digits.search(/[1-9]/);
  return first < 0 ? 1 : digits.length - first;
}

function sharpGeneral(text, precision, verb) {
  const power = verb === 'G' ? 'E' : 'e';
  const { body, tail } = splitPower(text, power);
  const dotted = body.includes('.') ? body : `${body}.`;
  return `${dotted}${'0'.repeat(Math.max(0, (precision ?? 6) - significantCount(body)))}${tail}`;
}

export function sharpFloat(text, precision, verb) {
  if (verb === 'x' || verb === 'X') return sharpHex(text, precision, verb);
  if (verb !== 'g' && verb !== 'G') {
    const power = verb === 'E' ? 'E' : 'e';
    const { body, tail } = splitPower(text, power);
    return body.includes('.') ? text : `${body}.${tail}`;
  }
  return sharpGeneral(text, precision, verb);
}
