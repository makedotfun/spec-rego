// L080-units: units.parse and units.parse_bytes (OPA v1.23.0 topdown/parse_units.go, topdown/parse_bytes.go).
// units.parse: `"..."` quotes dropped, no space allowed, the number and unit split, the unit keeping its first
// letter's case and lowercasing the rest (so `m` is milli and `M` mega); the amount is an exact rational times the
// unit's rational, answered as OPA's Number text (an integer's digits, else ten decimal places rounded half away).
// units.parse_bytes: the string lowercased and unquoted, the byte units decimal (kb) or binary (kib), the amount a
// 64-bit-mantissa big.Float times the unit's power of two, truncated to a big.Int. Every refusal is an
// eval_builtin_error (the parse helper's own `<name>: ` prefix included, as OPA's error carries both), and every
// operand not a string an eval_type_error.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { byteFactor, bytesText } from './units/bytes.js';
import { extractNumAndUnit } from './units/extract.js';
import { milli, ratOf, ratText, timesRat } from './units/rat.js';

const PARSE = 'units.parse';
const BYTES = 'units.parse_bytes';

const refuse = (name, message) => builtinError(name, `${name}: ${message}`);

const RATIONAL_UNITS = new Map([
  ['', 1n], ['k', 1000n], ['K', 1000n], ['ki', 1024n], ['Ki', 1024n], ['M', 1000n ** 2n], ['mi', 1024n ** 2n],
  ['Mi', 1024n ** 2n], ['g', 1000n ** 3n], ['G', 1000n ** 3n], ['gi', 1024n ** 3n], ['Gi', 1024n ** 3n],
  ['t', 1000n ** 4n], ['T', 1000n ** 4n], ['ti', 1024n ** 4n], ['Ti', 1024n ** 4n], ['p', 1000n ** 5n],
  ['P', 1000n ** 5n], ['pi', 1024n ** 5n], ['Pi', 1024n ** 5n], ['e', 1000n ** 6n], ['E', 1000n ** 6n],
  ['ei', 1024n ** 6n], ['Ei', 1024n ** 6n],
]);

/** The rational of `unit` in units.parse, or undefined when the unit is not one it knows. */
function rationalUnit(unit) {
  if (unit === 'm') return milli();
  const factor = RATIONAL_UNITS.get(unit);
  return factor === undefined ? undefined : { n: factor, d: 1n };
}

/** The split of `s` for `name`, refusing spaces and an over-long exponent. */
function split(name, s) {
  if (s.includes(' ')) throw refuse(name, 'spaces not allowed in resource strings');
  const parts = extractNumAndUnit(s);
  if (parts.tooLarge) throw refuse(name, 'exponent too large');
  return parts;
}

function parseUnits(args) {
  const raw = operandOf(PARSE, 1, args[0], 'string');
  const s = raw.replaceAll('"', '');
  const { num: amount, unit: found } = split(PARSE, s);
  if (amount === '') throw refuse(PARSE, 'no amount provided');
  const unit = found.length > 1 ? found[0] + found.slice(1).toLowerCase() : found;
  const factor = rationalUnit(unit);
  if (factor === undefined) throw refuse(PARSE, `unit ${unit} not recognized`);
  const rat = ratOf(amount);
  if (rat === null) throw refuse(PARSE, 'could not parse amount to a number');
  return num(ratText(timesRat(rat, factor)));
}

function parseBytes(args) {
  const raw = operandOf(BYTES, 1, args[0], 'string');
  const s = raw.toLowerCase().replaceAll('"', '');
  const { num: amount, unit } = split(BYTES, s);
  if (amount === '') throw refuse(BYTES, 'no byte amount provided');
  if (byteFactor(unit) === undefined) throw refuse(BYTES, `byte unit ${unit} not recognized`);
  const text = bytesText(amount, unit);
  if (text === null) throw refuse(BYTES, 'could not parse byte amount to a number');
  return num(text);
}

defineBuiltin(PARSE, { fn: parseUnits });
defineBuiltin(BYTES, { fn: parseBytes });
