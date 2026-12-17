// L062-json-filter: json.filter. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/json.go: builtinJSONFilter reads operand 1 as an object, turns the paths of operand 2 (a set or array
// of JSON pointer strings or arrays of segments) into a path tree (pathsToObject), and filters the object by it
// (ast.Object.Filter / filterObject). A leaf of the tree keeps the whole value under it; an array or set keeps only
// the members whose index or element the tree names; an object keeps the keys named under it, recursing on each.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isObject } from '../core/value.js';
import { filterObject, pathsOf, pathTree } from './json-filter/paths.js';

function jsonFilter([obj, paths]) {
  if (!isObject(obj)) throw operandTypeError('json.filter', 1, obj, 'object');
  return filterObject(obj, pathTree(pathsOf('json.filter', paths)));
}

defineBuiltin('json.filter', { fn: jsonFilter });
