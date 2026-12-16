import { quote } from '../../core/text.js';
import { floatDigits } from './float.js';

function pad(text, spec, numeric = false) {
  const n = spec.width - [...text].length;
  if (!(n > 0)) return text;
  if (spec.left) return text + ' '.repeat(n);
  if (!spec.zero) return ' '.repeat(n) + text;
  const at = numeric && /^[+ -]/.test(text) ? 1 : 0;
  return text.slice(0, at) + '0'.repeat(n) + text.slice(at);
}

function truncate(text, precision) {
  return precision === undefined ? text : [...text].slice(0, precision).join('');
}

function asciiEscape(ch) {
  const cp = ch.codePointAt(0);
  const hex = cp.toString(16);
  return cp > 65535 ? '\\U' + hex.padStart(8, '0') : '\\u' + hex.padStart(4, '0');
}

function quoted(s, spec) {
  if (spec.sharp && !/[\x00-\x08\x0a-\x1f\x60\x7f\uFEFF]/u.test(s)) return String.fromCharCode(96) + s + String.fromCharCode(96);
  const text = quote(s);
  return spec.plus ? text.replace(/[^\x00-\x7f]/gu, asciiEscape) : text;
}

// Hex precision applies to bytes and can end in the middle of one rune.
function* bytes(s) {
  for (const ch of s) {
    const n = ch.codePointAt(0);
    if (n < 128) yield n;
    else {
      const count = n < 2048 ? 1 : n < 65536 ? 2 : 3;
      yield [0, 192, 224, 240][count] | (n >> (6 * count));
      for (let i = count - 1; i >= 0; i--) yield 128 | ((n >> (6 * i)) & 63);
    }
  }
}

function hexString(s, spec) {
  const parts = [];
  for (const b of bytes(s)) {
    if (parts.length === spec.precision) break;
    const prefix = spec.sharp && (spec.space || !parts.length) ? '0x' : '';
    parts.push(prefix + b.toString(16).padStart(2, '0'));
  }
  return parts.join(spec.space ? ' ' : '');
}

function stringArg(value, verb, spec) {
  if (verb === 'x' || verb === 'X') {
    const hex = hexString(value, spec);
    return pad(verb === 'X' ? hex.toUpperCase() : hex, spec);
  }
  const s = truncate(value, spec.precision);
  return pad(verb === 'q' ? quoted(s, spec) : s, spec);
}

function rune(n, verb, spec) {
  const valid = n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff);
  const ch = valid ? String.fromCodePoint(Number(n)) : '\ufffd';
  if (verb === 'c') return pad(ch, spec);
  if (verb === 'q') {
    const escaped = quoted(ch, { plus: spec.plus }).slice(1, -1);
    const body = ch === "'" ? "\\'" : ch === '"' ? ch : escaped;
    return pad("'" + body + "'", spec);
  }
  const digits = BigInt.asUintN(64, n).toString(16).toUpperCase();
  const text = 'U+' + digits.padStart(Math.max(4, spec.precision ?? 0), '0');
  const printable = valid && /^[ \p{L}\p{M}\p{N}\p{P}\p{S}]$/u.test(ch);
  return pad(spec.sharp && printable ? text + " '" + ch + "'" : text, { ...spec, zero: false });
}

function sign(negative, spec) {
  if (negative) return '-';
  if (spec.plus) return '+';
  return spec.space ? ' ' : '';
}

function prefix(verb, digits, sharp) {
  const octal = sharp && digits[0] !== '0' ? '0' : '';
  if (verb === 'O') return '0o' + octal;
  if (verb === 'o') return octal;
  return sharp && 'bxX'.includes(verb) ? '0' + verb : '';
}

function integer(n, verb, spec, big) {
  const radix = { b: 2, o: 8, O: 8, x: 16, X: 16 }[verb] ?? 10;
  const lead = sign(n < 0n, spec);
  let digits = (n < 0n ? -n : n).toString(radix);
  if (verb === 'X') digits = digits.toUpperCase();
  const plain = { ...spec, zero: false };
  if (n === 0n && spec.precision === 0) return pad('', plain);
  const zeroWidth = spec.zero && !spec.left ? spec.width - lead.length : 0;
  digits = digits.padStart(spec.precision ?? (big ? 0 : zeroWidth), '0');
  const base = prefix(verb, digits, spec.sharp && !(big && verb === 'O'));
  if (big && spec.precision === undefined) digits = digits.padStart(zeroWidth - base.length, '0');
  return pad(lead + base + digits, plain);
}

function floating(n, verb, spec) {
  const lead = sign(n < 0 || Object.is(n, -0), spec);
  return pad(lead + floatDigits(Math.abs(n), verb, spec), spec, true);
}

function badVerb(verb, type, text) {
  return '%!' + verb + '(' + type + '=' + text + ')';
}

function bigArg(n, verb, spec) {
  if ('vbodOxXs'.includes(verb)) return integer(n, verb, spec, true);
  if (verb !== 'w') return badVerb(verb, 'big.Int', String(n));
  const words = [];
  for (let v = n < 0n ? -n : n; v; v >>= 64n) words.push(BigInt.asUintN(64, v));
  const negative = pad(String(n < 0n), spec);
  const parts = words.map(word => integer(word, spec.sharp ? 'x' : 'd', { ...spec, plus: false }, false));
  let body = negative + ' [' + parts.join(' ') + ']';
  if (spec.plus) body = 'neg:' + negative + ' abs:[' + parts.join(' ') + ']';
  if (spec.sharp) body = 'neg:' + negative + ', abs:big.nat{' + parts.join(', ') + '}';
  return badVerb(verb, '*big.Int', (spec.sharp ? '&big.Int{' : '&{') + body + '}');
}

export function render({ value, type }, verb, spec) {
  if (verb === 'T') return pad(truncate(type, spec.precision), spec);
  if (type === '*big.Int') return bigArg(value, verb, spec);
  if (verb === 'w') return badVerb(verb, type, render({ type, value }, 'v', spec));
  if (verb === 'v') {
    const normal = { ...spec, plus: false, sharp: false };
    if (type === 'string') return stringArg(value, spec.sharp ? 'q' : 's', normal);
    if (type === 'float64') return floating(value, 'g', normal);
    return integer(value, 'd', normal, false);
  }
  if (type === 'string' && 'sqxX'.includes(verb)) return stringArg(value, verb, spec);
  if (type === 'float64' && 'bfeEgGxXF'.includes(verb)) return floating(value, verb, spec);
  if (type === 'int64' && 'cUq'.includes(verb)) return rune(value, verb, spec);
  if (type === 'int64' && 'bdoxOX'.includes(verb)) return integer(value, verb, spec, false);
  const fallback = { string: 's', int64: 'd', float64: 'g' }[type];
  return badVerb(verb, type, render({ value, type }, fallback, spec));
}
