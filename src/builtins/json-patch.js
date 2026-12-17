// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included) and json.pointer_escape. Its row is in
// DESIGN.md "Leaves".
//
// OPA's v1/topdown/json.go: builtinJSONPatch hands the document and the array of operations to applyPatches, which
// edits it through the edit tree (json-patch/tree.js) and renders the result; a failure of an operation is the
// builtin's eval_builtin_error in OPA's own words, and a path of the wrong type its eval_type_error (operand 2).
// builtinJSONPointerEscape escapes `~` then `/` in one pass (RFC 6901).

import { RegoError } from '../core/errors.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';
import { applyPatches } from './json-patch/apply.js';

function jsonPatch([source, operations]) {
  if (!isArray(operations)) throw operandTypeError('json.patch', 2, operations, 'array');
  try {
    return applyPatches(source, operations);
  } catch (err) {
    if (err instanceof RegoError) throw err;
    throw builtinError('json.patch', err.message);
  }
}

function pointerEscape([text]) {
  if (!isString(text)) throw operandTypeError('json.pointer_escape', 1, text, 'string');
  return text.replaceAll('~', '~0').replaceAll('/', '~1');
}

defineBuiltin('json.patch', { fn: jsonPatch });
defineBuiltin('json.pointer_escape', { fn: pointerEscape });
