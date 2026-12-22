// L080-units: units.parse, units.parse_bytes. Its row is in DESIGN.md "Leaves".
//
// OPA's units.parse (topdown/units.go) reads a decimal number with an SI suffix and multiplies it:
// "" 1, "m" 1e-3, "K" 1e3, "M" 1e6, "G" 1e9, "T" 1e12, "P" 1e15, "E" 1e18, the suffix as written.
// units.parse_bytes reads a number with an optional byte suffix, the suffix folded to lower case:
// b, kb, mb, gb, tb, pb, eb in powers of 1000 and kib, mib, gib, tib, pib, eib in powers of 1024,
// and a bare number as itself.
//
// Both refuse the same four ways, in this order: a string with a space in it, a string with no
// leading amount, a number that cannot be read or a suffix that is not one of the above, and an
// amount whose exponent the double cannot hold. The messages are OPA's words; the evaluator turns
// the error into undefined unless strict is set.
//
// The SI suffix moves the decimal exponent instead of multiplying, so a fraction such as
// "0.0000005M" answers 0.5 exactly, as OPA's own double does.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const SI_SHIFT = new Map([
  ['', 0],
  ['m', -3],
  ['K', 3],
  ['M', 6],
  ['G', 9],
  ['T', 12],
  ['P', 15],
  ['E', 18],
]);

const BYTES_SCALE = new Map([
  ['', 1],
  ['b', 1],
  ['kb', 1e3],
  ['mb', 1e6],
  ['gb', 1e9],
  ['tb', 1e12],
  ['pb', 1e15],
  ['eb', 1e18],
  ['kib', 1024],
  ['mib', 1024 ** 2],
  ['gib', 1024 ** 3],
  ['tib', 1024 ** 4],
  ['pib', 1024 ** 5],
  ['eib', 1024 ** 6],
]);

// The widest exponent, and the most digits, a double can carry.
const MAX_EXPONENT = 400;

const NUMERIC = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/;

// The digits and decimal exponent of a JSON number's text, or null when the text is not one.
function decimalOf(text) {
  const m = /^([+-]?)([0-9]*)(?:\.([0-9]*))?(?:[eE]([+-]?[0-9]+))?$/.exec(text);
  if (m === null) return null;
  const [, sign, whole, fraction = '', exponent = '0'] = m;
  if (whole === '' && fraction === '') return null;
  return { sign: sign === '-' ? -1 : 1, digits: `${whole}${fraction}`, exponent: Number(exponent) - fraction.length };
}

// `digits x 10^exponent` written as a plain decimal, the way OPA keeps a number's text.
function decimalText(digits, exponent) {
  const trimmed = digits.replace(/^0+/, '') || '0';
  if (trimmed === '0') return '0';
  if (exponent >= 0) return `${trimmed}${'0'.repeat(exponent)}`;
  const point = trimmed.length + exponent;
  if (point > 0) return `${trimmed.slice(0, point)}.${trimmed.slice(point)}`;
  return `0.${'0'.repeat(-point)}${trimmed}`;
}

// The amount and suffix of `text`, refusing the four ways OPA refuses them.
function split(name, text, kind, known) {
  if (/\s/.test(text)) throw builtinError(name, 'spaces not allowed in resource strings');
  const m = NUMERIC.exec(text);
  if (m === null) throw builtinError(name, `no ${kind} provided`);
  const number = decimalOf(m[0]);
  const suffix = text.slice(m[0].length);
  if (number === null) throw builtinError(name, `could not parse ${kind} to a number`);
  if (Math.abs(number.exponent) > MAX_EXPONENT || number.digits.length > MAX_EXPONENT) {
    throw builtinError(name, 'exponent too large');
  }
  if (known(suffix) === false) throw builtinError(name, `could not parse ${kind} to a number`);
  return { number, suffix };
}

function scaled(name, { sign, digits, exponent }, shift) {
  if (Math.abs(exponent + shift) > MAX_EXPONENT) throw builtinError(name, 'exponent too large');
  const value = Number(decimalText(digits, exponent + shift));
  if (!Number.isFinite(value)) throw builtinError(name, 'exponent too large');
  return num(sign < 0 ? -value : value);
}

defineBuiltin('units.parse', {
  fn: ([value]) => {
    const text = operandOf('units.parse', 1, value, 'string');
    const { number, suffix } = split('units.parse', text, 'amount', (s) => SI_SHIFT.has(s));
    return scaled('units.parse', number, SI_SHIFT.get(suffix));
  },
});

defineBuiltin('units.parse_bytes', {
  fn: ([value]) => {
    const text = operandOf('units.parse_bytes', 1, value, 'string');
    const { number, suffix } = split('units.parse_bytes', text, 'byte amount', (s) => BYTES_SCALE.has(s.toLowerCase()));
    const scale = BYTES_SCALE.get(suffix.toLowerCase());
    const amount = scaled('units.parse_bytes', number, 0);
    if (scale === 1) return amount;
    const out = Number(decimalText(number.digits, number.exponent)) * scale * number.sign;
    if (!Number.isFinite(out)) throw builtinError('units.parse_bytes', 'exponent too large');
    return num(out);
  },
});
