// L088-jwt-decode: io.jwt.decode(jwt) is [header, payload, signature as hex], as OPA's builtinJWTDecode reads a JWS:
// both sections base64url-decoded and read as JSON objects (a JWE header is refused), a header with `"cty": "JWT"`
// making the payload a nested token, and OPA's messages for each fault. Like OPA, it decodes and reads JSON through
// the base64url.decode and json.unmarshal builtins, and embeds their error text (core/jwt-token.js).

import { callBuiltin, decodedSection, messageOf, sectionBytes, sections } from '../core/jwt-token.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isObject } from '../core/value.js';

const UNMARSHAL = 'json.unmarshal';

const STRAY = '\u{fffd}';

// The byte length of the valid UTF-8 sequence at `i`, or 0 for a stray byte (Go's utf8.DecodeRune).
function sequenceAt(bytes, i) {
  const lead = bytes[i];
  if (lead < 0x80) return 1;
  const size = lead < 0xc2 ? 0 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : lead < 0xf5 ? 4 : 0;
  const low = { 0xe0: 0xa0, 0xf0: 0x90 }[lead] ?? 0x80;
  const high = { 0xed: 0x9f, 0xf4: 0x8f }[lead] ?? 0xbf;
  for (let k = 1; k < size; k++) {
    const b = bytes[i + k] ?? 0;
    if (b < (k === 1 ? low : 0x80) || b > (k === 1 ? high : 0xbf)) return 0;
  }
  return size;
}

// How Go quotes each U+FFFD of the text `bytes` decode to: a stray byte as \xNN, the character itself as it is.
function strayNames(bytes) {
  const names = [];
  for (let i = 0; i < bytes.length; ) {
    const size = sequenceAt(bytes, i);
    if (size === 0) names.push(`\\x${bytes[i].toString(16)}`);
    else if (size === 3 && bytes[i] === 0xef && bytes[i + 1] === 0xbf && bytes[i + 2] === 0xbd) names.push(STRAY);
    i += Math.max(size, 1);
  }
  return names;
}

// Where the JSON `text` goes wrong at a U+FFFD: the first outside its strings, or the first escape in one that is none.
function faultAt(text) {
  for (const m of text.matchAll(/"(?:[^"\\]|\\(?:["\\/bfnrt]|u[0-9A-Fa-f]{4}))*("?)|[^"]/gu)) {
    if (m[0] === STRAY) return m.index;
    if (m[1] === '') return m.index + m[0].length;
  }
  return text.length;
}

// The message json.unmarshal gave for `text`, quoting the section's own bytes where they are not UTF-8, as Go does:
// the builtin was handed a string, in which each such byte is already a U+FFFD.
function inBytes(message, text, section) {
  if (!message.includes(STRAY)) return message;
  const names = strayNames(sectionBytes(section));
  let next = text.slice(0, faultAt(text)).split(STRAY).length - 1;
  return message.replaceAll(STRAY, () => names[next++] ?? STRAY);
}

// OPA's extractJSONObject: the object of the JSON `text` a section decodes to, or a builtin error of bctx.name after
// `prefix`.
function objectOf(bctx, text, section, prefix) {
  let v;
  try {
    v = callBuiltin(UNMARSHAL, [text], bctx);
  } catch (err) {
    if (err?.name !== 'RegoError') throw err;
    throw builtinError(bctx.name, `${prefix}invalid JSON: ${inBytes(messageOf(err, UNMARSHAL), text, section)}`);
  }
  if (!isObject(v)) throw builtinError(bctx.name, `${prefix}decoded JSON type was not an Object`);
  return v;
}

function decode(bctx, token) {
  const [h, p, s] = sections(bctx.name, token);
  const header = objectOf(bctx, decodedSection(bctx, h, 'JWT header had invalid encoding: '), h, 'bad JWT header: ');
  if (header.get('enc') !== undefined) throw builtinError(bctx.name, 'JWT is a JWE object, which is not supported');
  const payload = decodedSection(bctx, p, 'JWT payload had invalid encoding: ');
  if (header.get('cty') === 'JWT') return decode(bctx, payload.replace(/^["']+|["']+$/g, ''));
  const claims = objectOf(bctx, payload, p, '');
  decodedSection(bctx, s, 'JWT signature had invalid encoding: ');
  const hex = sectionBytes(s).map((b) => b.toString(16).padStart(2, '0')).join('');
  return arrayOf([header, claims, hex]);
}

defineBuiltin('io.jwt.decode', { fn: ([jwt], bctx) => decode(bctx, operandOf(bctx.name, 1, jwt, 'string')) });
