// L067-json-unmarshal: ast.NumberChecked for a JSON number text (v1/ast/term.go NumberChecked,
// checkExponent, smallExponent, validateNumber), copyright The OPA Authors, Apache License 2.0
// (NOTICE.md). Only exponent forms are checked: a small exponent (Atoi, within 25000 by the
// digit-count bound) skips the check; otherwise big.Float.SetString must accept the text (its
// int32 exponent window is "invalid float") and its binary exponent must stay within 100000
// ("number too big").

import { bitLen, parseFloat as parseFloatBig } from '../arith/bigfloat.js';

function exponentValue(expText) {
  if (/^[+-]?[0-9]+$/.test(expText)) {
    const value = BigInt(expText);
    if (value >= -(2n ** 63n) && value <= 2n ** 63n - 1n) return value;
  }
  return null;
}

function smallExponent(index, exp) {
  const opposite = BigInt.asIntN(64, -exp);
  const reach = exp > opposite ? exp : opposite;
  const total = BigInt.asIntN(64, BigInt(index) + reach);
  return total <= 25000n;
}

function invalidFloat() {
  return 'invalid number: invalid float';
}

function validateNumber(text) {
  const parts = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/.exec(text);
  const frac = parts[3] ?? '';
  let exp = 0n;
  if (parts[4] !== undefined) {
    const parsed = exponentValue(parts[4]);
    if (parsed === null) return invalidFloat();
    exp = parsed;
  }
  const mant = BigInt(parts[2] + frac);
  if (mant === 0n) return null;
  const min32 = -(2n ** 31n);
  const max32 = 2n ** 31n - 1n;
  const start = BigInt.asIntN(64, BigInt(bitLen(mant)) + exp - BigInt(frac.length));
  if (start < min32 || start > max32) return invalidFloat();
  const f = parseFloatBig(text, 64);
  const fin = f.e + bitLen(f.m);
  if (fin > max32) return 'invalid number: number too big';
  if (fin < min32) return null;
  if (fin > 100000 || fin < -100000) return 'invalid number: number too big';
  return null;
}

/** The error text NumberChecked gives `text`, or null. */
export function numberCheckError(text) {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 0x65 || text.charCodeAt(i) === 0x45) {
      const exp = exponentValue(text.slice(i + 1));
      if (exp !== null && smallExponent(i, exp)) return null;
      return validateNumber(text);
    }
  }
  return null;
}
