// L080-units: decimal text pieces shared by units.parse and units.parse_bytes, and OPA's
// ast.NumberInRange magnitude bound (a valid number whose binary exponent leaves ±100000 is
// out of range; an invalid number is reported as in range, as OPA does).

const DECIMAL = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;
const LOG2_10 = Math.log2(10);
const HIGH = 1n << 100000n;
const LOW_BASE = 1n << 100001n;

/** The parts of a decimal number as Go's big.Float/big.Rat scanners read one, or null. */
export function parseDecimal(text) {
  const m = DECIMAL.exec(text);
  if (m === null) return null;
  const intPart = m[2] ?? '';
  const fracPart = m[2] !== undefined ? m[3] ?? '' : m[4] ?? '';
  const expText = m[5];
  const exp = expText === undefined ? 0 : Number(expText);
  return {
    neg: m[1] === '-',
    intPart,
    fracPart,
    digits: intPart + fracPart,
    fracLen: fracPart.length,
    exp,
    hasExp: expText !== undefined,
    expText: expText ?? '',
  };
}

function exactOutOfRange(digits, e10) {
  const d = BigInt(digits);
  if (e10 >= 0) return d * 10n ** BigInt(e10) >= HIGH;
  const p = 10n ** BigInt(-e10);
  if (d >= HIGH * p) return true;
  return d * LOW_BASE < p;
}

/** Whether Go ast.NumberInRange says the decimal `text` has an out-of-range exponent. */
export function outOfRange(text) {
  const parsed = parseDecimal(text);
  if (parsed === null) return false;
  const digits = parsed.digits.replace(/^0+/, '');
  if (digits === '') return false;
  const e10 = parsed.exp - parsed.fracLen;
  const take = Math.min(15, digits.length);
  const head = Number(digits.slice(0, take)) / 10 ** (take - 1);
  const approx = (digits.length - 1 + e10) * LOG2_10 + Math.log2(head);
  if (approx > 100010) return true;
  if (approx < -100012) return true;
  return exactOutOfRange(digits, e10);
}
