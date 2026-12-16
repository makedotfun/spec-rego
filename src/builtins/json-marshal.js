// L065-json-marshal: json.marshal, Go's encoding of a value. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/encoding.go builtinJSONMarshal is `json.Marshal(ast.JSON(value))`:
//
// - ast.JSON (ast/term.go valueToInterface) turns a set into an array of its elements in their order, and an object
//   into a Go map from string keys: a key that is not a string is written as its own JSON text (json.Encoder, which
//   escapes as Marshal does). Two keys that come to the same text are one map entry, the later key in the object's
//   order standing.
// - encoding/json writes a map's keys sorted by their bytes (code point order), a json.Number (OPA's number) as its
//   text, and a string with Go's escapes: `\"`, `\\`, `\b`, `\f`, `\n`, `\r`, `\t`, `\u00XX` for any other control
//   character and for `<`, `>` and `&` (HTML escaping is on), `\u2028` and `\u2029` for those two line
//   separators, and U+FFFD for a lone surrogate.
//
// `marshal(value)` is this leaf's shared export (DESIGN.md "Layers and imports"): the text, for the leaves below.

import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isArray, isNumber, isObject, isSet, isString } from '../core/value.js';

const HEX = '0123456789abcdef';
const SHORT = { 0x22: '\\"', 0x5c: '\\\\', 0x08: '\\b', 0x0c: '\\f', 0x0a: '\\n', 0x0d: '\\r', 0x09: '\\t' };
const HTML = new Set([0x3c, 0x3e, 0x26]);

/** The escape of the UTF-16 unit `c` as `\uXXXX`, lower-case hex as Go writes it. */
const unicodeEscape = (c) => `\\u${HEX[(c >> 12) & 15]}${HEX[(c >> 8) & 15]}${HEX[(c >> 4) & 15]}${HEX[c & 15]}`;

/** The escape Go writes for the UTF-16 unit `c`, or undefined when it is written as itself. */
function escapeOf(c) {
  if (SHORT[c] !== undefined) return SHORT[c];
  if (c < 0x20 || HTML.has(c) || c === 0x2028 || c === 0x2029) return unicodeEscape(c);
  return undefined;
}

/** Whether the unit at `i` of `s` is half of a surrogate pair. */
function paired(s, i) {
  const c = s.charCodeAt(i);
  if (c >= 0xd800 && c <= 0xdbff) {
    const d = s.charCodeAt(i + 1);
    return d >= 0xdc00 && d <= 0xdfff;
  }
  const b = s.charCodeAt(i - 1);
  return b >= 0xd800 && b <= 0xdbff;
}

/** The JSON text of the string `s`, as Go's encoding/json writes it with HTML escaping on. */
export function quoteString(s) {
  let out = '"';
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const lone = c >= 0xd800 && c <= 0xdfff && !paired(s, i);
    const esc = lone ? '\\ufffd' : escapeOf(c);
    if (esc === undefined) continue;
    out += s.slice(start, i) + esc;
    start = i + 1;
  }
  return `${out}${s.slice(start)}"`;
}

/** The text of an object's key in Go's map: a string as itself, any other key as its JSON text. */
const keyText = (key) => (isString(key) ? key : marshal(key));

/** The JSON text of an object: its entries by key text (the later of two equal texts standing), sorted. */
function objectText(obj) {
  const entries = new Map();
  for (const [key, value] of obj) entries.set(keyText(key), value);
  const keys = [...entries.keys()].sort(compareStrings);
  return `{${keys.map((k) => `${quoteString(k)}:${marshal(entries.get(k))}`).join(',')}}`;
}

/** The JSON text of a Rego value, as OPA's json.marshal writes it. */
export function marshal(value) {
  if (value === null || value === true || value === false) return String(value);
  if (isNumber(value)) return value.text;
  if (isString(value)) return quoteString(value);
  if (isArray(value) || isSet(value)) return `[${[...value].map(marshal).join(',')}]`;
  if (isObject(value)) return objectText(value);
  return undefined;
}

defineBuiltin('json.marshal', { fn: ([value]) => marshal(value) });
