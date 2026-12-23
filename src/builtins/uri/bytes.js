import { quote } from '../../core/text.js';

export class ParseError extends Error {}

// Represent Go strings as one JS code unit per byte until decoding or quoting.
export function asBytes(text) {
  return encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_, hex) =>
    String.fromCharCode(Number.parseInt(hex, 16)));
}

// A failed UTF-8 sequence consumes one byte, as in Go's utf8.DecodeRuneInString.
const UTF8 = /[\x00-\x7f]+|[\xc2-\xdf][\x80-\xbf]|\xe0[\xa0-\xbf][\x80-\xbf]|[\xe1-\xec\xee-\xef][\x80-\xbf]{2}|\xed[\x80-\x9f][\x80-\xbf]|\xf0[\x90-\xbf][\x80-\xbf]{2}|[\xf1-\xf3][\x80-\xbf]{3}|\xf4[\x80-\x8f][\x80-\xbf]{2}|[\x80-\xff]/g;
const hexByte = (byte) => byte.charCodeAt(0).toString(16).padStart(2, '0');

function utf8Text(bytes, invalid) {
  return bytes.replace(UTF8, (part) => {
    if (part.charCodeAt(0) < 0x80) return part;
    if (part.length === 1) return invalid(part);
    const escaped = Array.from(part, (byte) => '%' + hexByte(byte)).join('');
    return decodeURIComponent(escaped);
  });
}

export function asString(bytes) {
  return utf8Text(bytes, () => '\ufffd');
}

export function quoteBytes(bytes) {
  // Quote valid spans using the shared Go quoting rules. Quote invalid bytes
  // individually so that a truncated escape still prints as \xNN.
  const marker = '\ud800';
  const text = utf8Text(bytes, (byte) => marker + hexByte(byte));
  const spans = text.split(marker);
  let quoted = quote(spans[0]).slice(1, -1);
  for (const span of spans.slice(1)) {
    quoted += '\\x' + span.slice(0, 2) + quote(span.slice(2)).slice(1, -1);
  }
  return '"' + quoted + '"';
}

const HOST_ASCII = /^[a-zA-Z0-9_.~!$&'()*+,;=:[\]<>"-]$/;
const HEX_PAIR = /^[a-fA-F0-9]{2}$/;

function escapedByte(escape, mode) {
  const hex = escape.slice(1);
  if (HEX_PAIR.test(hex)) {
    const byte = String.fromCharCode(Number.parseInt(hex, 16));
    if (escape === '%25') return byte;
    if (mode === 'host' && byte.charCodeAt(0) >= 0x80) return byte;
    if (mode === 'zone' && (byte === ' ' || HOST_ASCII.test(byte))) return byte;
    if (mode === 'plain') return byte;
  }
  throw new ParseError('invalid URL escape ' + quoteBytes(escape));
}

export function unescapeBytes(bytes, mode = 'plain') {
  const pattern = mode === 'plain' ? /%[\s\S]{0,2}/g : /%[\s\S]{0,2}|[\x00-\x7f]/g;
  return bytes.replace(pattern, (part) => {
    if (part.startsWith('%')) return escapedByte(part, mode);
    if (HOST_ASCII.test(part)) return part;
    throw new ParseError('invalid character ' + quoteBytes(part) + ' in host name');
  });
}
