// Finding inside a value the way OPA's ast.Value.Find does, and the index a path segment names (edittree's toIndex),
// with Go's rendering of a value for the messages that quote one.
//
// Derived from OPA v1.23.0 v1/ast/term.go and internal/edittree/edittree.go (Apache-2.0, Copyright 2023 The OPA
// Authors).

import { regoError, CODES } from '../../core/errors.js';
import { RegoNumber } from '../../core/number.js';
import { textOf } from '../../core/text.js';
import { isArray, isObject, isSet, typeName } from '../../core/value.js';

export const isComposite = (v) => isObject(v) || isSet(v) || isArray(v);

/** util.Atoi64: an integer, or a decimal whose fraction is all zeros, of at most 19 characters after the sign. */
export function atoi64(text) {
  const negative = text[0] === '-';
  const s = negative || text[0] === '+' ? text.slice(1) : text;
  if (s.length === 0 || s.length > 19) return null;
  let past = false;
  let n = 0n;
  for (const ch of s) {
    if (ch === '.') {
      if (past) return null;
      past = true;
    } else if (past) {
      if (ch !== '0') return null;
    } else if (ch >= '0' && ch <= '9') n = BigInt.asIntN(64, n * 10n + BigInt(ch.charCodeAt(0) - 48));
    else return null;
  }
  if (!negative && n < 0n) return null;
  if (negative) {
    n = BigInt.asIntN(64, -n);
    if (n > 0n) return null;
  }
  return n;
}

/** The integer util.Atoi64 reads from `text`: a JS number when it is exact there, else a bigint; null if none. */
export function intOf(text) {
  const n = atoi64(text);
  if (n === null) return null;
  return n >= -9007199254740991n && n <= 9007199254740991n ? Number(n) : n;
}

/** ast.Value.Find(path): the value `path` leads to inside `v`, or undefined when it does not. */
export function find(v, path, from = 0) {
  let cur = v;
  for (let i = from; i < path.length; i++) {
    const key = path[i];
    if (isObject(cur)) {
      if (!cur.has(key)) return undefined;
      cur = cur.get(key);
    } else if (isArray(cur)) {
      if (!(key instanceof RegoNumber)) return undefined;
      const idx = intOf(key.text);
      if (idx === null || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else if (isSet(cur)) {
      if (!cur.has(key)) return undefined;
      cur = key;
    } else {
      return undefined;
    }
  }
  return cur;
}

export function fail(message) {
  return regoError(CODES.evalBuiltin, `json.patch: ${message}`);
}

/** edittree toIndex: the array index a path segment names, for an array of `length` elements. */
export function toIndex(length, term) {
  if (term instanceof RegoNumber) {
    const i = intOf(term.text);
    if (i === null) throw fail('invalid number type for indexing');
    return i;
  }
  if (typeof term !== 'string') throw fail('invalid type for indexing');
  if (term === '-') return length;
  const i = intOf(term);
  if (i === null) throw fail('invalid string for indexing');
  if (term !== '0' && term.startsWith('0')) throw fail('leading zeros are not allowed in JSON paths');
  return i;
}

const GO_TYPES = { string: 'ast.String', number: 'ast.Number', boolean: 'ast.Boolean', null: 'ast.Null' };

/** The `%T` Go prints for a scalar value. */
export const goType = (v) => GO_TYPES[typeName(v)];

/** The `%v` of a term or value. */
export const show = (v) => (v === undefined ? '<nil>' : textOf(v));
