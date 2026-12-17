// L065-json-marshal: Go's encoding/json string encoding under the v1 defaults (EscapeForHTML):
// quotes and backslashes, \b \f \n \r \t, other control characters as \u00NN, '<', '>' and '&'
// as \u003c, \u003e, \u0026, U+2028 and U+2029 escaped, every other rune raw UTF-8.

const HEX = '0123456789abcdef';
const SHORT = { 8: '\\b', 9: '\\t', 10: '\\n', 12: '\\f', 13: '\\r' };

function escapeChar(ch) {
  const cp = ch.codePointAt(0);
  if (ch === '"') return '\\"';
  if (ch === '\\') return '\\\\';
  if (SHORT[cp] !== undefined) return SHORT[cp];
  if (cp < 0x20) return `\\u00${HEX[cp >> 4]}${HEX[cp & 15]}`;
  if (ch === '<') return '\\u003c';
  if (ch === '>') return '\\u003e';
  if (ch === '&') return '\\u0026';
  if (cp === 0x2028) return '\\u2028';
  if (cp === 0x2029) return '\\u2029';
  if (cp >= 0xd800 && cp <= 0xdfff) return '\ufffd';
  return ch;
}

/** `s` as a JSON string text. */
export function jsonString(s) {
  let out = '"';
  for (const ch of s) out += escapeChar(ch);
  return `${out}"`;
}
