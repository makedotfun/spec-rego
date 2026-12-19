// Path parsing and array index conversion for L064-json-patch.

import { toBigInt } from '../../core/number.js';
import { builtinError, operandError } from '../../core/operands.js';
import { isArray, isNumber, isString, typeName } from '../../core/value.js';

function unescapePointer(seg) {
  return seg.replaceAll('~1', '/').replaceAll('~0', '~');
}

export function parsePatchPath(term, name) {
  if (isString(term)) {
    if (term === '') return [];
    return term.replace(/^\/+/, '').split('/').map(unescapePointer);
  }
  if (isArray(term)) return [...term];
  const msg = `must be one of {set, array} containing string paths or array of path segments but got ${typeName(term)}`;
  throw operandError(name, 2, msg);
}

function parseIntString(str, name) {
  if (!/^-?\d+$/.test(str)) {
    const n = Number(str);
    if (!Number.isFinite(n) || !Number.isInteger(n) || str.trim() !== str || str === '') {
      throw builtinError(name, 'invalid string for indexing');
    }
    if (str !== '0' && str.startsWith('0')) {
      throw builtinError(name, 'leading zeros are not allowed in JSON paths');
    }
    return n;
  }
  if (str !== '0' && str.startsWith('0')) {
    throw builtinError(name, 'leading zeros are not allowed in JSON paths');
  }
  const parsed = Number(str);
  if (!Number.isSafeInteger(parsed)) {
    throw builtinError(name, 'invalid string for indexing');
  }
  return parsed;
}

export function toArrayIndex(arrayLen, term, name) {
  if (isNumber(term)) {
    const bi = toBigInt(term);
    if (bi === null || bi > BigInt(Number.MAX_SAFE_INTEGER) || bi < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw builtinError(name, 'invalid number type for indexing');
    }
    return Number(bi);
  }
  if (isString(term)) {
    if (term === '-') return arrayLen;
    return parseIntString(term, name);
  }
  throw builtinError(name, 'invalid type for indexing');
}
