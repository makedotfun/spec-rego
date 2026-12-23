// net/url works on bytes, including an invalid escape's three-byte diagnostic. Keep malformed
// decoded bytes distinct until the final string conversion; Go's JSON encoder replaces each one.

import { quote } from '../../core/text.js';

export function toBytes(text) {
  const escaped = encodeURIComponent(text);
  const bytes = [];
  for (let i = 0; i < escaped.length; i += 1) {
    if (escaped[i] !== '%') bytes.push(escaped.charCodeAt(i));
    else {
      bytes.push(parseInt(escaped.slice(i + 1, i + 3), 16));
      i += 2;
    }
  }
  return bytes;
}

// DecodeRune: a valid scalar and its byte width, or null (the caller consumes one bad byte).
function rune(bytes, offset) {
  const lead = bytes[offset];
  if (lead < 128) return { point: lead, width: 1 };
  if (lead < 194 || lead > 244) return null;
  const width = lead < 224 ? 2 : lead < 240 ? 3 : 4;
  if (offset + width > bytes.length) return null;
  let point = lead & (127 >> width);
  for (let j = 1; j < width; j += 1) {
    const tail = bytes[offset + j];
    if (tail < 128 || tail > 191) return null;
    point = point * 64 + tail - 128;
  }
  const minimum = [0, 0, 128, 2048, 65536][width];
  if (point < minimum || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return null;
  return { point, width };
}

export function fromBytes(bytes) {
  const chars = [];
  for (let i = 0; i < bytes.length; ) {
    const next = rune(bytes, i);
    chars.push(String.fromCodePoint(next === null ? 0xfffd : next.point));
    i += next === null ? 1 : next.width;
  }
  return chars.join('');
}

export function byteQuote(bytes) {
  let body = '';
  for (let i = 0; i < bytes.length; ) {
    const next = rune(bytes, i);
    body += next === null ? `\\x${bytes[i].toString(16).padStart(2, '0')}`
      : quote(String.fromCodePoint(next.point)).slice(1, -1);
    i += next === null ? 1 : next.width;
  }
  return `"${body}"`;
}
