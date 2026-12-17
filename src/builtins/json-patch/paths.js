// JSON pointer paths and array indexes for json.patch (L064-json-patch). Ported from OPA v1.23.0 v1/topdown/json.go
// (parsePath) and internal/edittree/edittree.go (toIndex, util.Atoi64); Open Policy Agent is copyright The OPA
// Authors, Apache License 2.0 (NOTICE.md).

import { RegoNumber, num } from '../../core/number.js';
import { operandError } from '../../core/operands.js';
import { textOf } from '../../core/text.js';
import { arrayOf, isArray, isObject, isSet, isString, typeName } from '../../core/value.js';

const POINTER_WHY = 'must be one of {set, array} containing string paths or array of path segments but got ';

/** OPA's parsePath: a pointer string, or an array of segments any value. */
export function patchPathOf(term) {
  if (isString(term)) return pointerPath(term);
  if (isArray(term)) return term;
  throw operandError('json.patch', 2, `${POINTER_WHY}${typeName(term)}`);
}

function pointerPath(text) {
  if (text === '') return arrayOf([]);
  const segments = text.replace(/^\/+/, '').split('/');
  return arrayOf(segments.map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~')));
}

/** The Rego number term of an array index. */
export function indexTerm(index) {
  return num(BigInt(index));
}

/** A ref of one segment as Go's %v prints it: a string bare, anything else its Rego text. */
export function singleRefText(segment) {
  return isString(segment) ? segment : textOf(segment);
}

/** util.Atoi64: digits (a sign allowed, zeros after one decimal point allowed), at most 19 digits, wrapping int64. */
function atoi64(text) {
  let s = text;
  let negative = false;
  if (s.startsWith('-') || s.startsWith('+')) {
    negative = s.startsWith('-');
    s = s.slice(1);
  }
  if (s.length === 0 || s.length > 19) return null;
  let afterDot = false;
  let n = 0n;
  for (const ch of s) {
    if (ch === '.') {
      if (afterDot) return null;
      afterDot = true;
      continue;
    }
    const d = ch.charCodeAt(0) - 48;
    if (d < 0 || d > 9) return null;
    if (afterDot) {
      if (d !== 0) return null;
      continue;
    }
    n = BigInt.asIntN(64, n * 10n + BigInt(d));
  }
  if (!negative && n < 0n) return null;
  if (negative) {
    n = BigInt.asIntN(64, -n);
    if (n > 0n) return null;
  }
  return n;
}

function numberIndex(term) {
  const i = atoi64(term.text);
  if (i === null) throw new Error('invalid number type for indexing');
  return Number(i);
}

function stringIndex(arrayLength, text) {
  if (text === '-') return arrayLength;
  const i = atoi64(text);
  if (i === null) throw new Error('invalid string for indexing');
  if (text !== '0' && text.startsWith('0')) throw new Error('leading zeros are not allowed in JSON paths');
  return Number(i);
}

/** One key looked up in an original value (ast.Value.Find with a one-segment ref): its value, or undefined. */
export function findOne(value, key) {
  if (isObject(value)) return value.get(key);
  if (isSet(value)) return value.has(key) ? key : undefined;
  return undefined;
}

/** OPA's toIndex: the array slot a key names, a number (integer text) or a string (digits, or "-" for the end). */
export function toIndex(arrayLength, term) {
  if (term instanceof RegoNumber) return numberIndex(term);
  if (typeof term === 'string') return stringIndex(arrayLength, term);
  throw new Error('invalid type for indexing');
}
