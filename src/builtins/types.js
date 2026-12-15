// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's topdown/types.go: every is_<type> is true of the one type and false of every other (never undefined and
// never an error: the catalogue declares the operand `any`), and type_name reads the value's type as OPA's type
// names go: null, boolean, number, string, array, object, set. core/value.js's predicates and typeName() are those
// exact partition and names, so each builtin is one line over them.

import { defineBuiltin } from '../core/registry.js';
import {
  isArray,
  isBoolean,
  isNumber,
  isObject,
  isSet,
  isString,
  typeName,
} from '../core/value.js';

defineBuiltin('is_array', { fn: ([v]) => isArray(v) });
defineBuiltin('is_boolean', { fn: ([v]) => isBoolean(v) });
defineBuiltin('is_null', { fn: ([v]) => v === null });
defineBuiltin('is_number', { fn: ([v]) => isNumber(v) });
defineBuiltin('is_object', { fn: ([v]) => isObject(v) });
defineBuiltin('is_set', { fn: ([v]) => isSet(v) });
defineBuiltin('is_string', { fn: ([v]) => isString(v) });
defineBuiltin('type_name', { fn: ([v]) => typeName(v) });
