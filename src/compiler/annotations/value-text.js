// The text Go gives a YAML number: strconv.FormatFloat(f, 'g', -1, 64) for a `custom` or `labels` float, the
// encoding/json form for a float that went through a JSON round trip; and the error OPA's conversion raises.
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors) and Go (BSD-3-Clause, Copyright The Go Authors).

/** Raised for a value OPA's conversion refuses (an unsupported Go type); `message` is OPA's text after the field. */
export class ConversionError extends Error {}

function digitsOf(f) {
  const [mantissa, exponent] = Math.abs(f).toExponential().split('e');
  return { digits: mantissa.replace('.', ''), exp: Number(exponent) };
}

/** strconv.FormatFloat(f, 'g', -1, 64) of a finite float. */
export function formatG(f) {
  if (f === 0) return Object.is(f, -0) ? '-0' : '0';
  const { digits, exp } = digitsOf(f);
  const sign = f < 0 ? '-' : '';
  if (exp < -4 || exp >= 6) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${mantissa}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  }
  return sign + plain(digits, exp);
}

function plain(digits, exp) {
  const dp = exp + 1;
  if (dp <= 0) return `0.${'0'.repeat(-dp)}${digits}`;
  if (dp >= digits.length) return digits + '0'.repeat(dp - digits.length);
  return `${digits.slice(0, dp)}.${digits.slice(dp)}`;
}

/** encoding/json's text of a float64: the 'f' format, or 'e' (cleaned of its zero padding) outside 1e-6 to 1e21. */
export function formatJsonFloat(f) {
  if (f === 0) return Object.is(f, -0) ? '-0' : '0';
  const { digits, exp } = digitsOf(f);
  const sign = f < 0 ? '-' : '';
  if (exp < -6 || exp >= 21) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${mantissa}e${exp < 0 ? '-' : '+'}${Math.abs(exp) < 10 ? Math.abs(exp) : String(Math.abs(exp))}`.replace(/e-(\d)$/, 'e-$1');
  }
  return sign + plain(digits, exp);
}
