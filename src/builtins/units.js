// L080-units: units.parse and units.parse_bytes. Their row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/parse_units.go and v1/topdown/parse_bytes.go (builtinUnits,
// builtinNumBytes, extractNumAndUnit), copyright The OPA Authors, Apache License 2.0 (NOTICE.md).
// Both strip double quotes, refuse an ASCII space, split the text into a numeric prefix and a
// unit by Go's byte scan (an exponent longer than 6 digits, or a number whose binary exponent
// leaves ±100000, is "exponent too large"), lower the unit (units.parse keeps the unit's first
// letter so m and M differ; parse_bytes lowers everything), and apply the unit. units.parse
// multiplies exact rationals and prints an integer plainly or with FloatString(10); the "m"
// factor is float64 0.001 as an exact rational. parse_bytes multiplies 64-bit big.Floats and
// truncates toward zero to an integer. Failures carry OPA's doubled builtin name, as the source
// prefixes the name before the evaluator does.

import { fromParts, mul, parseFloat } from './arith/bigfloat.js';
import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { extractNumAndUnit, simpleLower } from './units/bytes.js';
import { outOfRange, parseDecimal } from './units/number-range.js';
import { MILLI, formatRat, multiplyRat, parseRat } from './units/rat.js';

const rat = (n, d = 1n) => ({ n, d });

const PARSE_UNITS = new Map([
  ['', rat(1n)],
  ['m', MILLI],
  ['k', rat(1000n)],
  ['K', rat(1000n)],
  ['ki', rat(1024n)],
  ['Ki', rat(1024n)],
  ['M', rat(1000000n)],
  ['mi', rat(1048576n)],
  ['Mi', rat(1048576n)],
  ['g', rat(1000000000n)],
  ['G', rat(1000000000n)],
  ['gi', rat(1073741824n)],
  ['Gi', rat(1073741824n)],
  ['t', rat(1000000000000n)],
  ['T', rat(1000000000000n)],
  ['ti', rat(1099511627776n)],
  ['Ti', rat(1099511627776n)],
  ['p', rat(1000000000000000n)],
  ['P', rat(1000000000000000n)],
  ['pi', rat(1125899906842624n)],
  ['Pi', rat(1125899906842624n)],
  ['e', rat(1000000000000000000n)],
  ['E', rat(1000000000000000000n)],
  ['ei', rat(1152921504606846976n)],
  ['Ei', rat(1152921504606846976n)],
]);

const BYTE_UNITS = new Map([
  ['', 1n],
  ['k', 1000n],
  ['kb', 1000n],
  ['ki', 1024n],
  ['kib', 1024n],
  ['m', 1000000n],
  ['mb', 1000000n],
  ['mi', 1048576n],
  ['mib', 1048576n],
  ['g', 1000000000n],
  ['gb', 1000000000n],
  ['gi', 1073741824n],
  ['gib', 1073741824n],
  ['t', 1000000000000n],
  ['tb', 1000000000000n],
  ['ti', 1099511627776n],
  ['tib', 1099511627776n],
  ['p', 1000000000000000n],
  ['pb', 1000000000000000n],
  ['pi', 1125899906842624n],
  ['pib', 1125899906842624n],
  ['e', 1000000000000000000n],
  ['eb', 1000000000000000000n],
  ['ei', 1152921504606846976n],
  ['eib', 1152921504606846976n],
]);

function stringArg(name, value) {
  if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
  return value;
}

function fail(name, message) {
  throw builtinError(name, `${name}: ${message}`);
}

function stripQuotes(text) {
  return text.split('"').join('');
}

function floatTextOf(parsed) {
  const intPart = parsed.intPart === '' ? '0' : parsed.intPart;
  const frac = parsed.fracPart === '' ? '' : `.${parsed.fracPart}`;
  const exp = parsed.hasExp ? `e${parsed.expText}` : '';
  return `${parsed.neg ? '-' : ''}${intPart}${frac}${exp}`;
}

function truncFloat(f) {
  if (f.m === 0n) return 0n;
  const mag = f.e >= 0 ? f.m << BigInt(f.e) : f.m >> BigInt(-f.e);
  return f.neg ? -mag : mag;
}

function parseUnits([value]) {
  const name = 'units.parse';
  const text = stripQuotes(stringArg(name, value));
  if (text.includes(' ')) fail(name, 'spaces not allowed in resource strings');
  const ext = extractNumAndUnit(text);
  if (ext.tooLarge || outOfRange(ext.num)) fail(name, 'exponent too large');
  if (ext.num === '') fail(name, 'no amount provided');
  let unit = ext.unit;
  if (unit.length > 1) unit = unit[0] + simpleLower(unit.slice(1));
  const factor = PARSE_UNITS.get(unit);
  if (factor === undefined) fail(name, `unit ${unit} not recognized`);
  const amount = parseRat(ext.num);
  if (amount === null) fail(name, 'could not parse amount to a number');
  return num(formatRat(multiplyRat(amount, factor)));
}

function parseBytes([value]) {
  const name = 'units.parse_bytes';
  const text = stripQuotes(simpleLower(stringArg(name, value)));
  if (text.includes(' ')) fail(name, 'spaces not allowed in resource strings');
  const ext = extractNumAndUnit(text);
  if (ext.tooLarge || outOfRange(ext.num)) fail(name, 'exponent too large');
  if (ext.num === '') fail(name, 'no byte amount provided');
  const factor = BYTE_UNITS.get(ext.unit);
  if (factor === undefined) fail(name, `byte unit ${ext.unit} not recognized`);
  const parsed = parseDecimal(ext.num);
  if (parsed === null) fail(name, 'could not parse byte amount to a number');
  const f = parseFloat(floatTextOf(parsed), 64);
  const product = mul(f, fromParts(factor, 0, 64), 64);
  return num(truncFloat(product).toString());
}

defineBuiltin('units.parse', { fn: parseUnits });
defineBuiltin('units.parse_bytes', { fn: parseBytes });
