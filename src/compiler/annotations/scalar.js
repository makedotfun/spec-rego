// L095-annotations: yaml.v3's scalar resolution for a METADATA block's YAML: null, booleans, integers in every
// base, floats and timestamps, and the text a scalar takes coerced into a Go string field. A number is a YamlNumber
// (its Go value's text); a timestamp is its RFC 3339 text.

export class YamlError extends Error {}
export class YamlNumber {
  constructor(text) { this.text = text; }
}

const fail = (why) => { throw new YamlError(why); };

// --- scalar resolution (yaml.v3 resolve.go, the core schema it resolves plain scalars by) ---

const NULLS = new Set(['', '~', 'null', 'Null', 'NULL']);
const BOOLS = new Map([['true', true], ['True', true], ['TRUE', true], ['false', false], ['False', false], ['FALSE', false]]);
const INT_RE = /^[-+]?[0-9][0-9_]*$/;
const FLOAT_RE = /^[-+]?(\.[0-9]+|[0-9][0-9_]*(\.[0-9_]*)?)([eE][-+]?[0-9]+)?$/;
const TIME_RE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})(?:[Tt ]([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?(?: ?(Z|[-+][0-9]{2}(?::[0-9]{2})?))?)?$/;

// A Go float64 as encoding/json writes it: shortest digits, exponent form outside [1e-6, 1e21).
function floatText(x) {
  if (!Number.isFinite(x)) fail('non-finite number');
  if (x === 0) return Object.is(x, -0) ? '-0' : '0';
  const s = String(x);
  if (!s.includes('e')) return s;
  const [mant, exp] = s.split('e');
  const e = Number(exp);
  if (e >= -6 && e < 21) return x.toFixed(Math.max(0, -e + (mant.split('.')[1]?.length ?? 0))).replace(/\.?0+$/, '');
  return `${mant}e${e < 0 ? '-' : '+'}${Math.abs(e)}`;
}

function intValue(text) {
  const t = text.replace(/_/g, '');
  const sign = t.startsWith('-') ? -1n : 1n;
  const body = t.replace(/^[-+]/, '');
  let v;
  if (/^0[xX][0-9a-fA-F]+$/.test(body) || /^0[oO][0-7]+$/.test(body) || /^0[bB][01]+$/.test(body)) v = sign * BigInt(body.toLowerCase());
  else if (/^0[0-7]+$/.test(body)) v = sign * BigInt(parseInt(body, 8));
  else if (INT_RE.test(text)) v = BigInt(t);
  else return null;
  // yaml.v3 resolves an integer that overflows int64/uint64 to a float64.
  if (v > 9223372036854775807n || v < -9223372036854775808n) return new YamlNumber(floatText(Number(v)));
  return new YamlNumber(v.toString());
}

function validDate(y, mo, d) {
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return days !== undefined && d >= 1 && d <= days;
}

function timeValue(text) {
  const m = TIME_RE.exec(text);
  if (m === null) return null;
  const [, y, mo, d, h, mi, s, frac, zone] = m;
  if (!validDate(+y, +mo, +d) || +(h ?? 0) > 23 || +(mi ?? 0) > 59 || +(s ?? 0) > 60) return null;
  const f = frac === undefined ? '' : `.${frac.replace(/0+$/, '')}`.replace(/\.$/, '');
  const z = zone === undefined || zone === 'Z' ? 'Z' : zone.length === 3 ? `${zone}:00` : zone;
  return `${y}-${mo}-${d}T${h ?? '00'}:${mi ?? '00'}:${s ?? '00'}${f}${z}`;
}

/** A plain scalar resolved as yaml.v3 resolves it: null, a boolean, a YamlNumber, a timestamp's text, or a string. */
export function resolvePlain(text) {
  if (NULLS.has(text)) return null;
  if (BOOLS.has(text)) return BOOLS.get(text);
  const lower = text.toLowerCase();
  if (lower === '.inf' || lower === '+.inf' || lower === '-.inf' || lower === '.nan') fail('non-finite number');
  const time = timeValue(text);
  if (time !== null) return time;
  const int = intValue(text);
  if (int !== null) return int;
  if (FLOAT_RE.test(text) && /[.eE]/.test(text)) return new YamlNumber(floatText(Number(text.replace(/_/g, ''))));
  return text;
}

// The text a scalar coerced into a Go string field takes (yaml.v3 sets the resolved value's own spelling).
export function scalarText(v) {
  if (typeof v === 'string') return v;
  if (v instanceof YamlNumber) return v.text;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return null;
}


// A scalar under an explicit tag: !!str keeps its text, the other core tags resolve it as that type.
export function taggedScalar(tag, scalar) {
  if (tag === '!!str') return scalar;
  if (tag === '!!null') return null;
  const value = resolvePlain(scalar);
  const kinds = { '!!int': 'number', '!!float': 'number', '!!bool': 'boolean', '!!timestamp': 'string' };
  if (tag in kinds && typeof value !== kinds[tag] && !(kinds[tag] === 'number' && value !== null && typeof value === 'object')) {
    fail('bad tagged scalar');
  }
  return value;
}
