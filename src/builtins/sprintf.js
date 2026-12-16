// L061-sprintf: sprintf, with Go fmt verbs over Rego values.
import { CODES, regoError } from '../core/errors.js'; import { isInteger, num, toBigInt, toFloat } from '../core/number.js'; import { defineBuiltin, defineSyntax } from '../core/registry.js'; import { prepareSpec } from './sprintf/args.js'; import { unicodeValue } from './sprintf/unicode.js'; import { pad } from './sprintf/pad.js'; import { formatEExact, formatFExact, formatGExact, formatXExact, sharpFloat } from './sprintf/float.js'; import { quote, textOf } from '../core/text.js'; import { isArray, isNumber, isString, typeName } from '../core/value.js';
function parseLeadingDecimal(p, token) {
  const digits = p.peek();
  if (digits.type !== 'number' || digits.start !== token.end) throw regoError(CODES.parse, 'unexpected identifier token: expected number'); p.next(); const text = `.${digits.text}`; return { kind: 'Scalar', value: num(`0${text}`), text };
}
function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp); else if (cp < 0x800) bytes.push(0xc0 | cp >> 6, 0x80 | cp & 0x3f);
    else if (cp < 0x10000) bytes.push(0xe0 | cp >> 12, 0x80 | cp >> 6 & 0x3f, 0x80 | cp & 0x3f); else bytes.push(0xf0 | cp >> 18, 0x80 | cp >> 12 & 0x3f, 0x80 | cp >> 6 & 0x3f, 0x80 | cp & 0x3f);
  }
  return bytes;
}
function decimalText(value) { return isNumber(value) ? value.text : textOf(value); } function nativeOf(value) {
  if (isString(value)) return { type: 'string', string: value };
  if (!isNumber(value)) return { type: 'string', string: textOf(value) };
  const integer = isInteger(value) && !/[.eE]/.test(value.text);
  if (integer) {
    const n = toBigInt(value);
    return { type: n !== null && n >= -9223372036854775808n && n <= 9223372036854775807n ? 'int64' : 'big.Int', int: n, float: toFloat(value) };
  }
  const float = toFloat(value);
  return Number.isFinite(float) ? { type: 'float64', float } : { type: 'string', string: value.text };
}
function nativeText(value) { const native = nativeOf(value); return native.type === 'string' ? native.string : native.type !== 'float64' ? native.int.toString() : formatG(native.float); }
function badPrecisionText(native, text, precision, spec) {
  if (precision === null) return text;
  if (native.type === 'string') return [...text].slice(0, precision).join('');
  if (native.type === 'float64') return floatTextG(native.float, precision, spec?.flags.sharp === true);
  const negative = text.startsWith('-');
  if (spec !== null) spec.integerPrecision = true;
  return precision === 0 && text === '0' ? '' : `${negative ? '-' : ''}${(negative ? text.slice(1) : text).padStart(precision, '0')}`;
}
function badNative(verb, value, spec = null) {
  const native = nativeOf(value);
  if (native.type === 'big.Int') return `%!${verb}(big.Int=${native.int.toString()})`;
  const precision = spec?.precision ?? null;
  let text = native.type === 'string' ? native.string : native.type === 'float64' ? floatTextG(native.float, precision, spec?.flags.sharp === true) : native.int?.toString() ?? decimalText(value);
  text = badPrecisionText(native, text, precision, spec);
  if (native.type !== 'string' && text !== '' && !text.startsWith('-') && spec !== null) text = `${spec.flags.plus ? '+' : spec.flags.space ? ' ' : ''}${text}`;
  if (spec !== null && native.type !== 'string') spec.numericPad = true;
  if (spec !== null) text = pad(text, spec);
  return `%!${verb}(${native.type}=${text})`;
}
function floatTextG(value, precision, sharp) {
  const text = formatG(value, precision);
  return sharp ? sharpFloat(text, precision, 'g') : text;
}
function formatG(value, precision = null) {
  if (precision !== null) return formatGExact(value, Math.max(1, precision));
  if (Object.is(value, -0)) return '-0';
  if (value === 0) return '0';
  if (!Number.isFinite(value)) return String(value);
  const abs = Math.abs(value);
  let text = precision === null && (abs < 1e-4 || abs >= 1e6) ? value.toExponential() : precision === null ? String(value) : value.toPrecision(precision);
  const parts = /^(.*?)e([+-]?)([0-9]+)$/.exec(text);
  if (parts !== null) text = `${parts[1]}e${parts[2] === '-' ? '-' : '+'}${parts[3].padStart(2, '0')}`;
  const exp = /(e[+-][0-9]+)$/.exec(text)?.[1] ?? '';
  const mantissa = exp === '' ? text : text.slice(0, -exp.length);
  return `${mantissa.replace(/\.0+$/, '').replace(/(\.[0-9]*?)0+$/, '$1')}${exp}`;
}
function printableRune(code) { return code === 32 || /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u.test(String.fromCodePoint(code)); }
function quoteRuneValue(code, ascii = false) { const invalid = code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff), cp = invalid ? 0xfffd : code, ch = String.fromCodePoint(cp);
  if (cp !== 39 && cp !== 92 && ((!ascii && printableRune(cp)) || (ascii && cp < 0x80 && printableRune(cp)))) return `'${ch}'`;
  const escaped = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 39: "\\'", 92: '\\\\' }[cp];
  if (escaped !== undefined) return `'${escaped}'`;
  if (cp < 32 || cp === 0x7f) return `'\\x${cp.toString(16).padStart(2, '0')}'`;
  return cp < 0x10000 ? `'\\u${cp.toString(16).padStart(4, '0')}'` : `'\\U${cp.toString(16).padStart(8, '0')}'`;
}
function badValue(verb, value, spec = null) { return badNative(verb, value, spec); }
function signedInteger(value, verb, spec = null) {
  const native = nativeOf(value);
  if (native.type !== 'int64' && native.type !== 'big.Int') return badValue(verb, value, spec);
  return native.int.toString();
}
function hexFloat(value, spec) {
  const native = nativeOf(value);
  if (native.type !== 'float64') return badNative(spec.verb, value, spec);
  const text = formatXExact(native.float, spec.precision, spec.verb === 'X');
  return signFloat(spec.flags.sharp ? sharpFloat(text, spec.precision, spec.verb) : text, spec);
}
function hexInteger(value, spec) {
  const native = nativeOf(value);
  if (native.type === 'float64') return hexFloat(value, spec);
  if (native.type !== 'int64' && native.type !== 'big.Int') return badValue(spec.verb, value);
  const n = native.int;
  const upper = spec.verb === 'X';
  const negative = n < 0n;
  let body = (negative ? -n : n).toString(16);
  if (spec.precision !== null) {
    body = spec.precision === 0 && body === '0' ? '' : body.padStart(spec.precision, '0');
    spec.integerPrecision = true;
  }
  if (upper) body = body.toUpperCase();
  if (body === '' && spec.precision !== null) return '';
  const sign = negative ? '-' : spec.flags.plus ? '+' : spec.flags.space ? ' ' : '';
  spec.numericPad = true;
  return `${sign}${spec.flags.sharp ? upper ? '0X' : '0x' : ''}${body}`;
}
function hexString(value, spec) {
  const native = nativeOf(value);
  if (native.type !== 'string') return hexInteger(value, spec);
  const bytes = utf8Bytes(native.string);
  const count = spec.precision === null ? bytes.length : Math.min(spec.precision, bytes.length);
  const parts = bytes.slice(0, count).map((b) => b.toString(16).padStart(2, '0'));
  spec.stringHex = true;
  const hexed = spec.verb === 'X' ? parts.map((x) => x.toUpperCase()) : parts;
  if (spec.flags.space) return hexed.map((x) => `${spec.flags.sharp ? spec.verb === 'X' ? '0X' : '0x' : ''}${x}`).join(' ');
  return `${spec.flags.sharp && hexed.length > 0 ? spec.verb === 'X' ? '0X' : '0x' : ''}${hexed.join('')}`;
}
function signFloat(text, spec) {
  spec.numericPad = true;
  spec.floatPad = true;
  return text.startsWith('-') ? text : `${spec.flags.plus ? '+' : spec.flags.space ? ' ' : ''}${text}`;
}
function fixedFloat(value, spec) {
  const native = nativeOf(value);
  if (native.type !== 'float64') return badNative(spec.verb, value, spec);
  const text = formatFExact(native.float, spec.precision ?? 6);
  return signFloat(spec.flags.sharp ? sharpFloat(text, spec.precision ?? 6, 'f') : text, spec);
}
function exponentFloat(value, spec) {
  const native = nativeOf(value);
  if (native.type !== 'float64') return badNative(spec.verb, value, spec);
  const text = formatEExact(native.float, spec.precision ?? 6, spec.verb === 'E');
  return signFloat(spec.flags.sharp ? sharpFloat(text, spec.precision ?? 6, spec.verb) : text, spec);
}
function generalFloat(value, spec) {
  const native = nativeOf(value);
  if (native.type !== 'float64') return badNative(spec.verb, value, spec);
  const precision = spec.precision === 0 ? 1 : spec.precision ?? null;
  const text = floatTextG(native.float, precision, spec.flags.sharp);
  return signFloat(spec.verb === 'G' ? text.toUpperCase() : text, spec);
}
function stringValue(value, spec) {
  const native = nativeOf(value);
  let text;
  if (spec.verb === 's' && native.type === 'float64') return badNative(spec.verb, value, spec);
  if (spec.verb === 's' && native.type === 'int64') return badNative(spec.verb, value, spec);
  text = native.type === 'string' ? native.string : nativeText(value);
  if (native.type === 'big.Int' && !text.startsWith('-')) text = numericPrefix(spec) + text; if (spec.precision !== null && native.type !== 'big.Int') text = [...text].slice(0, spec.precision).join('');
  return text;
}
function charValue(value, spec) {
  const native = nativeOf(value);
  if (native.type !== 'int64') return badValue(spec.verb, value, spec);
  const cp = Number(native.int);
  if (cp < 0 || cp > 0x10ffff || cp >= 0xd800 && cp <= 0xdfff) return '�';
  return String.fromCodePoint(cp);
}
function integerBase(value, spec, base) {
  const native = nativeOf(value);
  if (native.type !== 'int64' && native.type !== 'big.Int') return badNative(spec.verb, value, spec);
  const negative = native.int < 0n;
  let body = (negative ? -native.int : native.int).toString(base);
  if (spec.precision !== null) {
    body = spec.precision === 0 && body === '0' ? '' : body.padStart(spec.precision, '0');
    spec.integerPrecision = true;
  }
  if (body === '' && spec.precision !== null) return '';
  const octalPrefix = base === 8 && spec.verb === 'O' ? '0o' : '';
  if (base === 8 && spec.flags.sharp && !body.startsWith('0')) body = `0${body}`;
  if (base === 2 && spec.flags.sharp) body = `0b${body}`;
  spec.numericPad = true;
  return `${negative ? '-' : spec.flags.plus ? '+' : spec.flags.space ? ' ' : ''}${octalPrefix}${body}`;
}
function binaryFloat(value, spec) {
  const native = nativeOf(value);
  if (native.type !== 'float64') return badNative(spec.verb, value, spec);
  const buf = new ArrayBuffer(8);
  new Float64Array(buf)[0] = Math.abs(native.float);
  const bits = new BigUint64Array(buf)[0];
  const exponentBits = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  const negative = native.float < 0 || Object.is(native.float, -0);
  const mantissa = exponentBits === 0 ? fraction : (1n << 52n) | fraction;
  const exponent = exponentBits === 0 ? -1074 : exponentBits - 1075;
  spec.numericPad = true;
  return `${negative ? '-' : spec.flags.plus ? '+' : spec.flags.space ? ' ' : ''}${mantissa.toString()}p${exponent < 0 ? '-' : '+'}${Math.abs(exponent)}`;
}
function precisionText(text, precision) {
  return precision === null ? text : [...text].slice(0, precision).join('');
}
function numericPrefix(spec) {
  if (spec.flags.plus) return '+'; return spec.flags.space ? ' ' : '';
}

function valueText(value, spec) {
  const native = nativeOf(value);
  let text;
  if (native.type === 'float64') {
    text = formatG(native.float, spec.precision);
    spec.numericPad = true;
  }
  else if (native.type === 'int64' || native.type === 'big.Int') {
    const negative = native.int < 0n;
    const digits = (negative ? -native.int : native.int).toString();
    const body = spec.precision === null || native.type === 'big.Int' ? digits : spec.precision === 0 && digits === '0' ? '' : digits.padStart(spec.precision, '0');
    if (spec.precision !== null) spec.integerPrecision = true;
    spec.numericPad = true;
    text = `${negative ? '-' : ''}${body}`;
    if (native.type === 'big.Int' && !text.startsWith('-')) text = numericPrefix(spec) + text;
  } else text = precisionText(native.string, spec.precision);
  if (spec.flags.sharp && native.type === 'string') text = quote(text);
  if ((native.type === 'int64' || native.type === 'float64') && !text.startsWith('-') && spec.flags.space) text = ` ${text}`;
  return text;
}
function asciiQuote(text) { let out = '"';
  const short = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' };
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (short[cp] !== undefined) out += short[cp];
    else if (cp >= 0x20 && cp < 0x7f) out += ch;
    else if (cp < 0x80) out += `\\x${cp.toString(16).padStart(2, '0')}`;
    else out += cp > 0xffff ? `\\U${cp.toString(16).padStart(8, '0')}` : `\\u${cp.toString(16).padStart(4, '0')}`;
  }
  return `${out}"`;
}

function quotedFormat(value, spec) {
  const native = nativeOf(value);
  if (native.type === 'int64') return quoteRuneValue(Number(native.int), spec.flags.plus);
  if (native.type !== 'string') return badNative('q', value, spec);
  const text = precisionText(native.string, spec.precision);
  if (spec.flags.sharp && !text.includes('`') && !/[\u0000-\u001f\u007f]/u.test(text)) return `\`${text}\``;
  return spec.flags.plus ? asciiQuote(text) : quote(text);
}
function rawValue(value, spec) {
  const handlers = {
    c: (v, sp) => charValue(v, sp),
    d: (v, sp) => {
      const out = signedInteger(v, sp.verb, sp);
      if (out.startsWith('%!')) return out;
      const negative = out.startsWith('-');
      const digits = negative ? out.slice(1) : out;
      const padded = sp.precision === null ? digits : sp.precision === 0 && digits === '0' ? '' : digits.padStart(sp.precision, '0');
      if (sp.precision !== null) sp.integerPrecision = true;
      if (padded === '' && sp.precision !== null) return '';
      sp.numericPad = true;
      return `${negative ? '-' : sp.flags.plus ? '+' : sp.flags.space ? ' ' : ''}${padded}`;
    },
    b: (v, sp) => (nativeOf(v).type === 'float64' ? binaryFloat(v, sp) : integerBase(v, sp, 2)),
    o: (v, sp) => integerBase(v, sp, 8),
    p: (v, sp) => badValue(sp.verb, v, sp),
    T: (v, sp) => precisionText(nativeOf(v).type === 'big.Int' ? '*big.Int' : nativeOf(v).type, sp.precision),
    e: exponentFloat,
    E: exponentFloat,
    f: fixedFloat,
    F: fixedFloat,
    g: generalFloat,
    G: generalFloat,
    q: (v, sp) => quotedFormat(v, sp),
    s: stringValue,
    t: (v, sp) => badValue(sp.verb, v, sp),
    O: (v, sp) => integerBase(v, sp, 8), U: (v, sp) => unicodeValue(v, sp, nativeOf, badNative, quoteRuneValue),
    v: (x, sp) => valueText(x, sp),
    x: (v, sp) => (nativeOf(v).type === 'string' ? hexString(v, sp) : hexInteger(v, sp)),
    X: (v, sp) => (nativeOf(v).type === 'string' ? hexString(v, sp) : hexInteger(v, sp)),
  };
  return spec.verb === undefined || spec.verb === '' ? `%!${spec.verb ?? ''}(NOVERB)` : handlers[spec.verb]?.(value, spec) ?? badNative(spec.verb, value, spec);
}

function extraText(args, index) {
  if (index >= args.length) return '';
  const parts = args.slice(index).map((value) => {
    const native = nativeOf(value);
    const type = native.type === 'big.Int' ? '*big.Int' : native.type;
    return `${type}=${nativeText(value)}`;
  });
  return `%!(EXTRA ${parts.join(', ')})`; }
function sprintf([format, args]) {
  if (!isString(format)) throw regoError(CODES.evalType, `sprintf: operand 1 must be string but got ${typeName(format)}`);
  if (!isArray(args)) throw regoError(CODES.evalType, `sprintf: operand 2 must be array but got ${typeName(args)}`);
  let out = '';
  let argIndex = 0;
  let reordered = false;
  for (let i = 0; i < format.length; i += 1) {
    if (format[i] !== '%') {
      out += format[i];
      continue;
    }
    const spec = prepareSpec(format, i, args, argIndex);
    reordered ||= spec.reordered;
    i = spec.end - 1;
    if (spec.verb === '%') {
      out += '%';
      argIndex = spec.inputIndex;
      continue;
    }
    const prefix = `${spec.badWidth ? '%!(BADWIDTH)' : ''}${spec.badPrec ? '%!(BADPREC)' : ''}`;
    if (spec.explicitBad) out += `${prefix}%!${spec.verb}(BADINDEX)`;
    else if (spec.missing && spec.verb !== undefined && spec.verb !== '') out += `${prefix}%!${spec.verb}(MISSING)`;
    else out += prefix + pad(rawValue(args[spec.inputIndex], spec), spec);
    argIndex = spec.nextIndex;
  }
  return out + (reordered ? '' : extraText(args, argIndex)); }
defineBuiltin('sprintf', { fn: sprintf });
defineSyntax('term', '.', parseLeadingDecimal);
