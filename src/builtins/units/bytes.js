// L080-units: the big.Float arithmetic of units.parse_bytes (topdown/parse_bytes.go): big.Float.SetString at
// precision 64, times the unit's power of two, truncated towards zero to a big.Int, as ast.Number text.

import { bitLen, fromParts, mul } from '../arith/bigfloat.js';
import { bigFloatOf } from './extract.js';

/** The unit factors of units.parse_bytes: `none` (1) and the binary powers, keys as formatString lowercases. */
const FACTORS = new Map([
  ['', 1n], ['kb', 1000n], ['k', 1000n], ['kib', 1024n], ['ki', 1024n],
  ['mb', 1000n ** 2n], ['m', 1000n ** 2n], ['mib', 1024n ** 2n], ['mi', 1024n ** 2n],
  ['gb', 1000n ** 3n], ['g', 1000n ** 3n], ['gib', 1024n ** 3n], ['gi', 1024n ** 3n],
  ['tb', 1000n ** 4n], ['t', 1000n ** 4n], ['tib', 1024n ** 4n], ['ti', 1024n ** 4n],
  ['pb', 1000n ** 5n], ['p', 1000n ** 5n], ['pib', 1024n ** 5n], ['pi', 1024n ** 5n],
  ['eb', 1000n ** 6n], ['e', 1000n ** 6n], ['eib', 1024n ** 6n], ['ei', 1024n ** 6n],
]);

/** The factor for a lowercased unit, or undefined when it is not one of the byte units. */
export const byteFactor = (unit) => FACTORS.get(unit);

/** The integer text of the float `f` truncated towards zero (big.Float.Int). */
function truncText(f) {
  if (f.m === 0n) return '0';
  const mag = f.e >= 0 ? f.m << BigInt(f.e) : f.m >> BigInt(-f.e);
  const text = mag.toString();
  return f.neg && mag !== 0n ? `-${text}` : text;
}

/**
 * ParseFloat(num) times the unit factor `unit` in big.Float's 64-bit precision, then Int: the integer text, or null
 * when the number is none big.Float reads.
 */
export function bytesText(num, unit) {
  const value = bigFloatOf(num);
  if (value === null) return null;
  const factor = fromParts(byteFactor(unit), 0, 64);
  const product = mul(value, factor, 64);
  return truncText(product);
}

export { bitLen };
