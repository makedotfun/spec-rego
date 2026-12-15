// L088-jwt-decode: io.jwt.decode. Its row is in DESIGN.md "Leaves".
//
// io.jwt.decode(token) answers [header, payload, signature]: the header and payload are the
// JSON objects the token's first two base64url sections decode to (numbers keep their text, a
// repeated key keeps its last value), and the signature is the lowercase hex of the bytes the
// third section decodes to. Nothing is verified. A header with an "enc" member is a JWE and is
// refused; a header whose "cty" is exactly "JWT" marks a nested token, whose payload text
// (quotes trimmed from both ends) is decoded again and that innermost triple answered, the
// outer signature never looked at. Every failure is the eval_builtin_error in OPA v1.23.0's
// words, in OPA's order: period count, header encoding, header JSON, JWE, payload encoding,
// nesting, payload JSON, signature encoding. Self-contained until L070/L067 land: the
// base64url reader (padded or not, CR/LF ignored, Go's corrupt-input byte) and the Go JSON
// syntax wording are written here, over core's JSON reader.

import { JsonSyntaxError, parseJSON } from '../core/json.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isObject } from '../core/value.js';

const NAME = 'io.jwt.decode';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUES = new Map([...ALPHABET].map((ch, i) => [ch, i]));
const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

// Go's base64url decoder, padded or raw: {bytes} or {errorAt}, the input byte (UTF-8 counted,
// CR/LF counted as written) of Go's CorruptInputError. Padding, when required, must complete
// the last quantum exactly; raw takes a final 2- or 3-character quantum and no padding.
function decodeSection(text, padded) {
  const chars = []; // [value, byte index] of each significant character; -1 for '='
  let byte = 0;
  for (const ch of text) {
    const at = byte;
    byte += encoder.encode(ch).length;
    if (ch === '\r' || ch === '\n') continue;
    if (ch === '=' && padded) chars.push([-1, at]);
    else if (VALUES.has(ch)) chars.push([VALUES.get(ch), at]);
    else return { errorAt: at };
  }
  const pads = chars.findIndex(([v]) => v === -1);
  const body = pads < 0 ? chars : chars.slice(0, pads);
  if (pads >= 0) {
    const padCount = chars.length - pads;
    if (padCount > 2 || chars.slice(pads).some(([v]) => v !== -1)
      || chars.length % 4 !== 0 || body.length % 4 !== 4 - padCount) {
      return { errorAt: chars[pads][1] };
    }
  } else if (padded && chars.length % 4 !== 0) {
    return { errorAt: chars[chars.length - (chars.length % 4)][1] };
  } else if (!padded && chars.length % 4 === 1) {
    return { errorAt: chars[chars.length - 1][1] };
  }
  const bytes = [];
  for (let i = 0; i < body.length; i += 4) {
    const q = body.slice(i, i + 4).map(([v]) => v);
    bytes.push((q[0] << 2) | (q[1] >> 4));
    if (q.length > 2) bytes.push(((q[1] & 15) << 4) | (q[2] >> 2));
    if (q.length > 3) bytes.push(((q[2] & 3) << 6) | q[3]);
  }
  return { bytes: new Uint8Array(bytes) };
}

// The bytes of a section, padded or not, or the section's encoding error in OPA's words.
function sectionBytes(text, what) {
  const padded = decodeSection(text, true);
  if (padded.bytes !== undefined) return padded.bytes;
  const raw = decodeSection(text, false);
  if (raw.bytes !== undefined) return raw.bytes;
  const msg = `JWT ${what} had invalid encoding: illegal base64 data at input byte ${raw.errorAt}`;
  throw builtinError(NAME, msg);
}

function goChar(ch) {
  if (ch === undefined) return 'unexpected end of JSON input';
  const code = ch.codePointAt(0);
  if (code < 0x20) return `invalid character '\\x${code.toString(16).padStart(2, '0')}'`;
  return `invalid character '${ch}'`;
}

// Whether the '{' governing the text before `offset` is the innermost open container.
function inObject(text, offset) {
  let depth = 0;
  let inStr = false;
  let lastOpen = '';
  for (let i = 0; i < offset; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{' || c === '[') { depth++; lastOpen = c; }
    else if (c === '}' || c === ']') depth--;
  }
  return depth > 0 && lastOpen === '{';
}

// Go's encoding/json syntax message for the first character that does not fit, by context.
function goMessage(text, offset) {
  if (offset >= text.length) return 'unexpected end of JSON input';
  const ch = text[offset];
  const before = text.slice(0, offset).trimEnd();
  const prev = before[before.length - 1];
  if (prev === undefined || prev === '[' || prev === '{' || prev === ',' || prev === ':') {
    if (prev === '{' || (prev === ',' && inObject(text, offset))) {
      return `${goChar(ch)} looking for beginning of object key string`;
    }
    return `${goChar(ch)} looking for beginning of value`;
  }
  if (prev === '"') return `${goChar(ch)} after object key:value pair`;
  return `${goChar(ch)} after top-level value`;
}

// OPA refuses a JSON number whose decimal exponent magnitude exceeds this bound.
const MAX_EXPONENT = 10000n;

function checkNumbers(value, wrap) {
  const stack = [value];
  while (stack.length > 0) {
    const v = stack.pop();
    if (Array.isArray(v)) stack.push(...v);
    else if (isObject(v)) for (const [, x] of v) stack.push(x);
    else if (v !== null && typeof v === 'object') {
      const m = /[eE]([+-]?[0-9]+)$/.exec(v.text);
      if (m !== null && (BigInt(m[1]) > MAX_EXPONENT || BigInt(m[1]) < -MAX_EXPONENT)) {
        throw wrap('invalid JSON: number exponent out of range');
      }
    }
  }
  return value;
}

// The JSON object of `text`, or OPA's extractJSONObject errors (prefixed for the header).
function jsonObject(text, header) {
  const wrap = (msg) => builtinError(NAME, header ? `bad JWT header: ${msg}` : msg);
  let value;
  try {
    value = checkNumbers(parseJSON(text), wrap);
  } catch (e) {
    if (e instanceof JsonSyntaxError) throw wrap(`invalid JSON: ${goMessage(text, e.offset)}`);
    throw e;
  }
  if (!isObject(value)) throw wrap('decoded JSON type was not an Object');
  return value;
}

function decodeToken(token) {
  if (!token.includes('.')) throw builtinError(NAME, 'encoded JWT had no period separators');
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw builtinError(NAME, `encoded JWT must have 3 sections, found ${parts.length}`);
  }
  const header = jsonObject(decoder.decode(sectionBytes(parts[0], 'header')), true);
  if (header.has('enc')) {
    throw builtinError(NAME, 'JWT is a JWE object, which is not supported');
  }
  const payloadText = decoder.decode(sectionBytes(parts[1], 'payload'));
  if (header.get('cty') === 'JWT') return decodeToken(payloadText.replace(/^"+|"+$/g, ''));
  const payload = jsonObject(payloadText, false);
  const signature = [...sectionBytes(parts[2], 'signature')]
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  return arrayOf([header, payload, signature]);
}

defineBuiltin(NAME, { fn: ([x]) => decodeToken(operandOf(NAME, 1, x, 'string')) });
