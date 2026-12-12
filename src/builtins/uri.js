// L072-uri: uri.parse and uri.is_valid, Go's net/url. uri.parse reports the non-empty parts: scheme, hostname,
// port, path, raw_path, raw_query and fragment. An empty string is not a valid URI.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { objectOf } from '../core/value.js';
import { BadURL, parseURL } from './uri/parse.js';

const FIELDS = [
  ['scheme', 'scheme'],
  ['hostname', 'hostname'],
  ['port', 'port'],
  ['path', 'path'],
  ['rawPath', 'raw_path'],
  ['rawQuery', 'raw_query'],
  ['fragment', 'fragment'],
];

function uriParse(text) {
  operandOf('uri.parse', 1, text, 'string');
  let parts;
  try {
    parts = parseURL(text);
  } catch (err) {
    if (err instanceof BadURL) throw builtinError('uri.parse', err.message);
    throw err;
  }
  return objectOf(FIELDS.filter(([key]) => parts[key] !== '').map(([key, name]) => [name, parts[key]]));
}

function uriIsValid(text) {
  operandOf('uri.is_valid', 1, text, 'string');
  if (text === '') return false;
  try {
    parseURL(text);
    return true;
  } catch (err) {
    if (err instanceof BadURL) return false;
    throw err;
  }
}

defineBuiltin('uri.parse', { fn: ([text]) => uriParse(text) });
defineBuiltin('uri.is_valid', { fn: ([text]) => uriIsValid(text) });
