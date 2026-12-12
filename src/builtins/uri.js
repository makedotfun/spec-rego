// L072-uri: uri.parse, uri.is_valid (Go's net/url). Its row is in DESIGN.md "Leaves".
//
// uri.parse is Go's url.Parse (uri/parse.js) answering the fields OPA reports, each only when non-empty:
// scheme, hostname, port, path, raw_path, raw_query, fragment; a bad URL is the builtin error in Go's
// words. uri.is_valid is whether the text parses, the empty text answering false as OPA's does, and a
// non-string operand false rather than the type error.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { objectOf } from '../core/value.js';
import { parseURI } from './uri/parse.js';

function uriParse(name, [text]) {
  operandOf(name, 1, text, 'string');
  try {
    return objectOf(Object.entries(parseURI(text)));
  } catch (err) {
    throw builtinError(name, err.message);
  }
}

function uriIsValid([text]) {
  if (typeof text !== 'string' || text === '') return false;
  try {
    parseURI(text);
    return true;
  } catch {
    return false;
  }
}

defineBuiltin('uri.parse', { fn: (args, { name }) => uriParse(name, args) });
defineBuiltin('uri.is_valid', { fn: uriIsValid });
