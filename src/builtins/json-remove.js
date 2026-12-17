// L063-json-remove: json.remove. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/json.go: builtinJSONRemove checks operand 1 is an object, reads operand 2's paths with
// getJSONPaths/parsePath, and drops from the document what pathsToObject's leaf paths name (jsonRemove); Open
// Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md). A leaf path removes the whole value
// under it; a path that only passes through a value recurses into that value (an object or set by member, an array
// by index, closing the gap a dropped member leaves); a path that names nothing leaves the value untouched.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isObject } from '../core/value.js';
import { removalGroups, removeNamed } from './json-remove/leaves.js';

function jsonRemove([doc, paths]) {
  if (!isObject(doc)) throw operandTypeError('json.remove', 1, doc, 'object');
  return removeNamed(doc, removalGroups('json.remove', paths));
}

defineBuiltin('json.remove', { fn: jsonRemove });
