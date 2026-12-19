// JavaScript implementation of OPA v1.23.0 JSON behavior.
// OPA copyright The OPA Authors. Apache-2.0, see NOTICE.md.
// L067. The JSON grammar and value representation live in core. Syntax
// validity and converting a syntactically valid number to Rego are separate.
import { JsonSyntaxError, parseJSON } from '../core/json.js';
import { decimalOf } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isObject } from '../core/value.js';
import { diagnose } from './json-unmarshal/diagnostics.js';

const NAME = 'json.unmarshal';
const INVALID = 'invalid number: invalid float';
const SIZE = 'invalid number: number too big';

// The float conversion first shifts the integer mantissa by the decimal
// exponent minus the number of fraction digits. This shift must fit int32.
// No power of ten is ever allocated for an untrusted exponent.
function initialShift(mantissa, power) {
  const dot = mantissa.indexOf('.');
  const places = dot === -1 ? 0 : mantissa.length - dot - 1;
  const bits = BigInt(mantissa.replace('.', '').replace('-', '')).toString(2).length;
  return power + BigInt(bits - places);
}

// Compare just the decimal order at ordinary magnitudes. At the two edge
// orders allow half a unit of rounding below the boundary (64-bit precision).
function exceeds({ digits, exp }) {
  if (exp > 30103n) return true;
  if (exp < -30103n) return true;
  if (exp !== 30103n && exp !== -30103n) return false;
  const upper = exp > 0n;
  const cut = (1n << 65n) - 1n;
  const edge = String(upper ? cut << 99935n : cut * 5n ** 100066n);
  const width = Math.max(digits.length, edge.length);
  const below = digits.padEnd(width, '0') < edge.padEnd(width, '0');
  return upper ? !below : below;
}

function numberIssue(number) {
  const [mantissa, exponent] = number.text.split(/[eE]/u);
  if (!exponent) return null;
  const power = BigInt(exponent);
  if (power > 9223372036854775807n || power < -9223372036854775808n) return INVALID;
  if (power > -24000n && power < 24000n && mantissa.length < 1000) return null;
  const dec = decimalOf(number);
  if (dec.sign === 0) return null;
  const shift = initialShift(mantissa, power);
  if (shift > 2147483647n || shift < -2147483648n) return INVALID;
  // An underflow to zero in the reference big float has exponent zero.
  const head = dec.digits.slice(0, 16);
  const binaryOrder = (Number(dec.exp) - head.length) * Math.LOG2E * Math.LN10 + Math.log2(Number(head));
  if (binaryOrder < -2147483649) return null;
  return exceeds(dec) ? SIZE : null;
}

function checked(name, root) {
  const todo = [root];
  while (todo.length) {
    const item = todo.pop();
    if (isNumber(item)) {
      const issue = numberIssue(item);
      if (issue) throw builtinError(name, issue);
    } else if (Array.isArray(item)) {
      for (let i = item.length - 1; i >= 0; --i) todo.push(item[i]);
    } else if (isObject(item)) {
      for (const [, child] of item) todo.push(child);
    }
  }
  return root;
}

/** Read one JSON value preserving numbers, escaped surrogates and duplicate-key semantics. */
export function unmarshal(name, text) {
  operandOf(name, 1, text, 'string');
  let value;
  try {
    value = parseJSON(text);
  } catch (error) {
    if (!(error instanceof JsonSyntaxError)) throw error;
    value = diagnose(name, text);
  }
  return checked(name, value);
}

function isValid([text]) {
  if (typeof text !== 'string') return false;
  try {
    JSON.parse(text);
    return true;
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}

defineBuiltin(NAME, { fn: ([text]) => unmarshal(NAME, text) });
defineBuiltin('json.is_valid', { fn: isValid });
